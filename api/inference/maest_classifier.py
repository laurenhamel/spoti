from typing import Any

import numpy as np
from essentia import Pool
from essentia.standard import (
  TensorflowPredict,
  TensorflowPredictMAEST,
)

from .abstract_classifier import MODELS, AbstractClassifier


class MaestClassifier(AbstractClassifier):
  """An audio inference classifier that uses Discogs' Maest models"""
  
  def __init__(self):
    self.embedding_model_file = MODELS / "discogs-maest-30s-pw-2.pb"
    self.genre_model_file = MODELS / "genre_discogs400-discogs-maest-30s-pw-1.pb"
    self.genre_metadata_file = MODELS / "genre_discogs400-discogs-maest-30s-pw-1.json"
    self.construct_models_once()

  @property
  def version(self) -> str:
    return "discogs-maest-genre-discogs400-v1"

  def construct_embedding_model(self) -> Any:
    """A Tensorflow model for audio embeddings"""
    return TensorflowPredictMAEST(
      graphFilename=str(self.embedding_model_file),
      input="melspectrogram",
      output="PartitionedCall/Identity_12",
    )
  
  def construct_genre_model(self) -> Any:
    """A Tensorflow model for genre predictions"""
    return TensorflowPredict(
      graphFilename=str(self.genre_model_file),
      inputs=["embeddings"],
      outputs=["PartitionedCall/Identity_1"],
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

    # Extract MAEST embeddings.
    embeddings = self.embedding_model(audio)

    # Pass embeddings to the classification head.
    pool = Pool()
    pool.set("embeddings", embeddings)

    prediction_pool = self.genre_model(pool)

    predictions = np.asarray(
      prediction_pool["PartitionedCall/Identity_1"]
    )

    predictions = np.squeeze(predictions)

    if predictions.ndim == 1:
      mean_scores = predictions
    elif predictions.ndim == 2:
      mean_scores = np.mean(predictions, axis=0)
    else:
      raise ValueError(
        f"Unexpected MAEST prediction shape: "
        f"{predictions.shape}"
      )

    if len(mean_scores) != len(self.classes):
      raise ValueError(
        "MAEST prediction dimensions do not match "
        "the number of genre classes."
      )

    ranked_indices = np.argsort(mean_scores)[::-1]

    all_genres = []

    for index in ranked_indices:
      label = self.classes[index]
      category, separator, style = label.partition("---")

      all_genres.append({
        "label": label,
        "category": category if separator else None,
        "style": style if separator else label,
        "score": float(mean_scores[index]),
      })

    return {
      "model": self.version,
      "duration_seconds": round(float(duration_seconds), 3),
      "sample_rate": self.sample_rate,
      "patch_count": (
        predictions.shape[0]
        if predictions.ndim == 2
        else 1
      ),
      "embedding_dimensions": (
        int(embeddings.shape[-1])
      ),
      "top_genres": all_genres[:top_k],
      "all_genres": all_genres,
    }

