"""Defines an `AbstractClassifier` class"""

import hashlib
import json
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any

import numpy as np
from essentia.standard import MonoLoader

from ..cache import Cache

ROOT = Path(__file__).resolve().parents[2]

MODELS = ROOT / "models"

class AbstractClassifier(ABC):
  """A blueprint for audio inference classifiers"""

  embedding_model_file: str | Path

  genre_model_file: str | Path

  genre_metadata_file: str | Path

  sample_rate: int = 16000

  embedding_dimensions: int = 1280

  @property
  def cache(self) -> Cache:
    """A local,file-based caching mechanism"""
    return Cache()
  
  @property
  @abstractmethod
  def version(self) -> str:
    """A model version identifier, used for cache key hashing"""

  @abstractmethod
  def analyze_audio(
    self,
    audio: np.ndarray,
    top_k: int = 20,
    include_embedding: bool = True,
  ) -> dict:
    """Analyzes audio and uses inference to identify genres"""

  def analyze_file(
    self,
    filename: str | Path,
    top_k: int = 20,
    include_embedding: bool = True,
    use_cache: bool = True,
  ) -> dict:
    """Decodes and analyzes the given audio file to infer genre metadata"""
    filename = Path(filename)

    # Decode, downmix to mono, and resample to 16 kHz.
    audio = MonoLoader(
      filename=str(filename),
      sampleRate=self.sample_rate,
      resampleQuality=4,
    )()

    if len(audio) == 0:
      raise ValueError(f"Audio file is empty: {filename}")

    audio_hash = AbstractClassifier.get_audio_hash(audio)
    cache_key = self.cache.get_cache_key(audio_hash, self.version)

    cached = self.cache.get(cache_key) if use_cache else None

    if cached is not None:
      result = cached

    else:
      # Generate complete results for cache storage.
      result = self.analyze_audio(
        audio,
        top_k=len(self.classes),
        include_embedding=True,
      )

      result["audio_hash"] = audio_hash
      result["cache_key"] = cache_key
      self.cache.set(cache_key, result)

    # Return only the requested number of genres.
    result["top_genres"] = result["all_genres"][:top_k]

    # Embeddings are stored in the cache but are optional in responses.
    if not include_embedding:
      result.pop("embedding", None)

    return result

  def validate_model_files(self) -> None:
    """Validates expected model files are available locally"""  
    required = [
      self.embedding_model_file,
      self.genre_model_file,
      self.genre_metadata_file,
    ]

    missing = [Path(path).name for path in required if not Path(path).is_file()]

    if missing:
      raise FileNotFoundError(
      "Missing model file(s): "
      + ", ".join(missing)
      + ". Run 'yarn setup' to fix."
      )

  embedding_model: Any

  genre_model: Any

  @abstractmethod
  def construct_embedding_model(self) -> Any:
    """A Tensorflow model for audio embeddings"""

  @abstractmethod
  def construct_genre_model(self) -> Any:
    """A Tensorflow model for genre predictions"""

  classes: list[str]

  def construct_models_once(self) -> None:
    """Loads models files once and reuses them for all audio inferences"""
    self.validate_model_files()

    with Path(self.genre_metadata_file).open("r", encoding="utf-8") as file:
      metadata = json.load(file)

    self.classes = metadata["classes"]

    if len(self.classes) != 400:
      raise ValueError(
        f"Expected 400 genre labels, found {len(self.classes)}"
      )

    # Load each model once and reuse it for every track.
    self.embedding_model = self.construct_embedding_model()
    self.genre_model = self.construct_genre_model()

  @staticmethod
  def get_audio_hash(audio: np.ndarray) -> str:
    """Computes a hash for a given audio"""
    normalized = np.asarray(audio, dtype="<f4")
    return hashlib.sha256(normalized.tobytes()).hexdigest()
  