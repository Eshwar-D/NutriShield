from fastapi import APIRouter, File, HTTPException, UploadFile, status

from schemas import OcrExtractResponse, OcrExtractUrlRequest
from services.ocr_service import extract_text_and_tokens, fetch_remote_image_bytes

router = APIRouter(prefix="/api/ocr", tags=["ocr"])


@router.post("/extract-file", response_model=OcrExtractResponse)
async def extract_ocr_from_file(file: UploadFile = File(...)) -> OcrExtractResponse:
    """Extract and normalize ingredient tokens from an uploaded label image."""
    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded image file is empty.",
        )

    try:
        result = extract_text_and_tokens(image_bytes)
        return OcrExtractResponse(**result)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"OCR extraction failed: {exc}",
        ) from exc


@router.post("/extract-url", response_model=OcrExtractResponse)
def extract_ocr_from_url(payload: OcrExtractUrlRequest) -> OcrExtractResponse:
    """Fetch a remote back-of-pack image URL and run ingredient OCR."""
    target_url = (payload.image_url or payload.url or "").strip()
    if not target_url:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Either image_url or url is required.",
        )

    try:
        image_bytes = fetch_remote_image_bytes(target_url)
        result = extract_text_and_tokens(image_bytes)
        return OcrExtractResponse(**result)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Unable to fetch or decode image URL: {exc}",
        ) from exc
