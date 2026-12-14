"""Shared Gemini / Gemma client with automatic 429 rate-limit fallback."""

from __future__ import annotations

import os
from typing import Optional

PRIMARY_GEMINI_MODEL = "gemini-3.5-flash-lite"
FALLBACK_GEMMA_MODEL = "gemma-4-31b-it"


def is_rate_limit_error(exc: Exception) -> bool:
    """Detect HTTP 429 / RESOURCE_EXHAUSTED / quota exhaustion errors from google-genai."""
    code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    if code == 429:
        return True
    msg = str(exc).lower()
    return any(
        marker in msg
        for marker in ("429", "resource_exhausted", "rate limit", "ratelimit", "quota")
    )


def _call_model(
    client: object,
    model_name: str,
    prompt: str,
    json_mode: bool,
    temperature: float,
) -> Optional[str]:
    from google.genai import types

    config_kwargs: dict[str, object] = {"temperature": temperature}
    if json_mode and model_name.startswith("gemini-"):
        config_kwargs["response_mime_type"] = "application/json"

    response = client.models.generate_content(  # type: ignore[attr-defined]
        model=model_name,
        contents=prompt,
        config=types.GenerateContentConfig(**config_kwargs),
    )
    text = (getattr(response, "text", None) or "").strip()
    return text or None


def generate_with_gemini_fallback(
    prompt: str,
    *,
    json_mode: bool = False,
    temperature: float = 0.2,
) -> tuple[Optional[str], Optional[str]]:
    """Call gemini-3.5-flash-lite, falling back to gemma-4-31b-it on 429 rate limits.

    Returns (response_text, model_used) or (None, None) when GEMINI_API_KEY is unset or offline.
    """
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None, None

    try:
        from google import genai

        client = genai.Client(api_key=api_key)
    except Exception:
        return None, None

    try:
        text = _call_model(client, PRIMARY_GEMINI_MODEL, prompt, json_mode, temperature)
        if text:
            return text, PRIMARY_GEMINI_MODEL
    except Exception as primary_exc:
        if not is_rate_limit_error(primary_exc):
            return None, None

        # Automatic fallback to high-RPD Gemma tier on 429 rate limit
        try:
            fallback_text = _call_model(
                client, FALLBACK_GEMMA_MODEL, prompt, json_mode=False, temperature=temperature
            )
            if fallback_text:
                return fallback_text, FALLBACK_GEMMA_MODEL
        except Exception:
            return None, None

    return None, None
