
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Literal

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from starlette.concurrency import run_in_threadpool

from .inference.effnet_classifier import EffnetClassifier
from .inference.maest_classifier import MaestClassifier

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

MAX_UPLOAD_BYTES = 100 * 1024 * 1024  # 100 MB

ModelName = Literal["effnet", "maest"]

DEFAULT_MODEL: ModelName = 'maest'

@asynccontextmanager
async def lifespan(app: FastAPI):
  """Initialize inference models when the API starts."""

  logger.info("Loading Essentia genre classifier...")

  app.state.classifiers = {
    "effnet": EffnetClassifier(),
    "maest": MaestClassifier(),
  }

  yield

  # Release references when the application shuts down.
  app.state.classifiers.clear()

  logger.info("Inference API shutting down.")


api = FastAPI(
  title="Spoti Inference API",
  version="0.1.0",
  lifespan=lifespan,
)

@api.get("/health")
def health():
  """Indicates health status of API"""
  classifiers = getattr(api.state, "classifiers", {})

  return {
    "status": "ok",
    "title": api.title,
    "version": api.version,
    "models": {
      name: True
      for name in classifiers
    },
  }


@api.post("/analyze")
async def analyze_audio(
  file: UploadFile = File(...),
  model: ModelName = Query(default=DEFAULT_MODEL),
  top_k: int = Query(default=20, ge=1, le=100),
  include_embedding: bool = Query(default=True),
  use_cache: bool = True,
):
  """Analyze an uploaded audio file using the selected model."""

  classifiers = getattr(api.state, "classifiers", {})

  classifier = classifiers.get(model)

  if classifier is None:
    raise HTTPException(
        status_code=503,
        detail=f"The {model} model is not available.",
    )

  if not file.filename:
    raise HTTPException(
      status_code=400,
      detail="A filename is required.",
    )

  contents = await file.read(MAX_UPLOAD_BYTES + 1)

  if not contents:
    raise HTTPException(
      status_code=400,
      detail="The uploaded file is empty.",
    )

  if len(contents) > MAX_UPLOAD_BYTES:
    raise HTTPException(
      status_code=413,
      detail="Audio files must be 100 MB or smaller.",
    )

  suffix = Path(file.filename).suffix or ".audio"
  temp_path = None

  try:
    with NamedTemporaryFile(
      suffix=suffix,
      delete=False,
    ) as temp_file:
      temp_file.write(contents)
      temp_path = Path(temp_file.name)

    result = await run_in_threadpool(
      classifier.analyze_file,
      temp_path,
      top_k,
      include_embedding,
      use_cache
    )

    return {
      "filename": file.filename,
      "status": "success",
      **result,
    }

  except ValueError as error:
    raise HTTPException(
      status_code=422,
      detail=str(error),
    ) from error

  except Exception as error:
    logger.exception("Audio inference failed")

    raise HTTPException(
      status_code=500,
      detail="Audio inference failed. Check the API logs.",
    ) from error

  finally:
    if temp_path is not None:
      temp_path.unlink(missing_ok=True)

    await file.close()
