"""Defines an `EffnetClassifier` class"""
from typing import Any

import numpy as np
from essentia.standard import (
  TensorflowPredict2D,
  TensorflowPredictEffnetDiscogs,
)

from .abstract_classifier import MODELS, AbstractClassifier


class EffnetClassifier(AbstractClassifier):
  """An audio inference classifier that uses Discogs' EfficientNet models"""

  def __init__(self) -> None:
    self.embedding_model_file = MODELS / "discogs-effnet-bs64-1.pb"
    self.genre_model_file = MODELS / "genre_discogs400-discogs-effnet-1.pb"
    self.genre_metadata_file = MODELS / "genre_discogs400-discogs-effnet-1.json"
    self.construct_models_once()

  @property
  def version(self) -> str:
    return "discogs-effnet-genre-discogs400-v1"

  def construct_embedding_model(self) -> Any:
    """A Tensorflow model for audio embeddings"""
    return TensorflowPredictEffnetDiscogs(
      graphFilename=str(self.embedding_model_file),
      output="PartitionedCall:1",
    )
  
  def construct_genre_model(self) -> Any:
    """A Tensorflow model for genre predictions"""
    return TensorflowPredict2D(
      graphFilename=str(self.genre_model_file),
      input="serving_default_model_Placeholder",
      output="PartitionedCall:0",
    )

  def analyze_audio(
    self,
    audio: np.ndarray,
    top_k: int = 20,
    include_embedding: bool = True,
  ) -> dict:
    """Analyzes audio and uses inference to identify genres"""
    if len(audio) == 0:
      raise ValueError("Audio input is empty.")

    duration_seconds = len(audio) / self.sample_rate

    # Generate one 1280-dimensional embedding per audio patch.
    embeddings = np.asarray(
      self.embedding_model(audio),
      dtype=np.float32,
    )

    if (
      embeddings.ndim != 2
      or embeddings.shape[1] != self.embedding_dimensions
    ):
      raise ValueError(
        f"Unexpected embedding shape: {embeddings.shape}"
      )

    # Predict all 400 genre scores for each patch.
    patch_predictions = np.asarray(
      self.genre_model(embeddings),
      dtype=np.float32,
    )

    if (
      patch_predictions.ndim != 2
      or patch_predictions.shape[1] != len(self.classes)
    ):
      raise ValueError(
        f"Unexpected prediction shape: {patch_predictions.shape}"
      )

    # Aggregate patch-level predictions into track-level predictions.
    mean_scores = np.mean(patch_predictions, axis=0)
    mean_embedding = np.mean(embeddings, axis=0)

    ranked_indices = np.argsort(mean_scores)[::-1]

    all_genres = []

    for index in ranked_indices:
      label = self.classes[int(index)]
      category, separator, style = label.partition("---")

      all_genres.append({
        "label": label,
        "category": category if separator else None,
        "style": style if separator else label,
        "score": float(mean_scores[index]),
      })

    result = {
      "model": self.version,
      "duration_seconds": round(float(duration_seconds), 3),
      "sample_rate": self.sample_rate,
      "patch_count": int(embeddings.shape[0]),
      "embedding_dimensions": self.embedding_dimensions,
      "top_genres": all_genres[:top_k],
      "all_genres": all_genres,
    }

    if include_embedding:
      result["embedding"] = mean_embedding.tolist()

    return result

  
