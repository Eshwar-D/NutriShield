"""Back-of-pack OCR pipeline using Pillow preprocessing + EasyOCR / RapidOCR."""

import io
import threading

import httpx
import numpy as np
from PIL import Image, ImageFilter, ImageOps, ImageStat, UnidentifiedImageError

from services.tokenizer import tokenize_ingredient_list

MAX_IMAGE_BYTES = 8 * 1024 * 1024
_READER_LOCK = threading.Lock()
_EASYOCR_READER = None
_RAPIDOCR_ENGINE = None


def _get_easyocr_reader():
    """Lazily initialize EasyOCR reader when installed."""
    global _EASYOCR_READER
    if _EASYOCR_READER is None:
        with _READER_LOCK:
            if _EASYOCR_READER is None:
                import easyocr

                _EASYOCR_READER = easyocr.Reader(["en"], gpu=False, verbose=False)
    return _EASYOCR_READER


def _get_rapidocr_engine():
    """Lazily initialize pure-Python RapidOCR ONNX engine."""
    global _RAPIDOCR_ENGINE
    if _RAPIDOCR_ENGINE is None:
        with _READER_LOCK:
            if _RAPIDOCR_ENGINE is None:
                from rapidocr_onnxruntime import RapidOCR

                _RAPIDOCR_ENGINE = RapidOCR()
    return _RAPIDOCR_ENGINE


def preprocess_label_image(image_bytes: bytes) -> Image.Image:
    """Normalize orientation, invert dark labels, upscale, and sharpen text for OCR."""
    with Image.open(io.BytesIO(image_bytes)) as src:
        img = ImageOps.exif_transpose(src).convert("L")

    mean_luminance = ImageStat.Stat(img).mean[0]
    if mean_luminance < 105:
        img = ImageOps.invert(img)

    width, height = img.size
    target_min_width = 1280
    if width > 0 and width < target_min_width:
        scale = target_min_width / float(width)
        new_size = (max(1, int(width * scale)), max(1, int(height * scale)))
        img = img.resize(new_size, Image.Resampling.LANCZOS)

    img = ImageOps.autocontrast(img, cutoff=1)
    img = img.filter(ImageFilter.UnsharpMask(radius=1.4, percent=135, threshold=3))
    return img


def _run_ocr_array(img_array: np.ndarray) -> tuple[list[str], list[float]]:
    """Run EasyOCR if available, otherwise RapidOCR (both pure Python, no external binary)."""
    try:
        reader = _get_easyocr_reader()
        detections = reader.readtext(img_array, detail=1, paragraph=False)
        lines: list[str] = []
        confidences: list[float] = []
        for entry in detections:
            if len(entry) >= 3:
                cleaned = str(entry[1]).strip()
                if cleaned:
                    lines.append(cleaned)
                    confidences.append(float(entry[2]))
        return lines, confidences
    except ImportError:
        engine = _get_rapidocr_engine()
        result, _elapsed = engine(img_array)
        lines = []
        confidences = []
        for entry in result or []:
            if len(entry) >= 3:
                cleaned = str(entry[1]).strip()
                if cleaned:
                    lines.append(cleaned)
                    confidences.append(float(entry[2]))
        return lines, confidences


def extract_text_and_tokens(image_bytes: bytes) -> dict:
    """Run Pillow preprocessing + OCR engine and tokenize detected label text."""
    if not image_bytes:
        raise ValueError("Empty image payload.")
    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise ValueError("Image exceeds 8 MB limit.")

    try:
        processed = preprocess_label_image(image_bytes)
        img_array = np.array(processed.convert("RGB"))
        lines, confidences = _run_ocr_array(img_array)
    except (UnidentifiedImageError, OSError, Exception):
        # Graceful fallback when image bytes are unreadable or no OCR text can be decoded
        return {
            "raw_text": "",
            "normalized_tokens": [],
            "extracted_tokens": [],
            "confidence_score": 0.0,
        }

    raw_text = " ".join(lines).strip()
    token_bundle = tokenize_ingredient_list(raw_text)
    confidence_score = (
        round(sum(confidences) / len(confidences), 4) if confidences else 0.0
    )

    return {
        "raw_text": raw_text,
        "normalized_tokens": token_bundle["normalized_tokens"],
        "extracted_tokens": token_bundle["extracted_tokens"],
        "confidence_score": confidence_score,
    }


def fetch_remote_image_bytes(image_url: str, timeout: float = 12.0) -> bytes:
    """Download a product label image from an HTTP/HTTPS URL."""
    url = (image_url or "").strip()
    if not (url.startswith("http://") or url.startswith("https://")):
        raise ValueError("Image URL must begin with http:// or https://")

    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
        )
    }

    with httpx.Client(timeout=timeout, follow_redirects=True) as client:
        resp = client.get(url, headers=headers)
        resp.raise_for_status()
        if len(resp.content) > MAX_IMAGE_BYTES:
            raise ValueError("Remote image exceeds 8 MB limit.")
        return resp.content
