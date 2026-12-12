"""Defines a `Cache` class"""

import hashlib
import json
import os
import tempfile
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]

CACHE =  ROOT / ".spoti/cache/inference"

class Cache:
  """Enables a local, file-based caching mechanism"""

  def __init__(self):
    self.dir = Path(CACHE)

  def path(self, key: str) -> Path:
    """Returns the file path of the given key within the cache"""
    return self.dir / f"{key}.json"

  def has(self, key: str) -> bool:
    """Determines whether given key exists within the cache"""
    path = self.path(key)
    
    return path.is_file()
    
  def get(self, key: str) -> dict[str, Any] | None:
    """Gets the cache contents for the given key"""
    path = self.path(key)

    if not path.is_file():
      return None

    try:
      return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
      # Treat incomplete or corrupted entries as cache misses.
      return None

  def set(self, key: str, value: dict[str, Any]) -> None:
    """Sets the cache contents for the given key"""
    self.dir.mkdir(parents=True, exist_ok=True)

    dest = self.path(key)

    # Write to a temporary file, then atomically replace the destination.
    fd, temp = tempfile.mkstemp(
      dir=self.dir,
      prefix=f".{key}.",
      suffix=".tmp",
    )

    try:
      with os.fdopen(fd, "w", encoding="utf-8") as file:
        json.dump(value, file, separators=(",", ":"))
        file.flush()
        os.fsync(file.fileno())

      os.replace(temp, dest)

    except Exception:
      try:
        os.unlink(temp)
      except FileNotFoundError:
        pass
      raise

  @staticmethod
  def get_cache_key(
    audio_hash: str,
    model_version: str,
    pipeline_version: int = 1,
    sample_rate: int = 16000,
    channels: int = 1,
  ) -> str:
    """Computes a cache key from a given audio hash"""
    config = {
      "audio_hash": audio_hash,
      "model_version": model_version,
      "pipeline_version": pipeline_version,
      "sample_rate": sample_rate,
      "channels": channels,
    }

    serialized = json.dumps(config, sort_keys=True, separators=(",", ":"))

    return hashlib.sha256(serialized.encode()).hexdigest()

  
