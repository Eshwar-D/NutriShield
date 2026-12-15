import os
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

load_dotenv(Path(__file__).resolve().parent / ".env")

from database import init_db
from routers.audit import router as audit_router
from routers.auth_profile import router as auth_profile_router
from routers.checkout import router as checkout_router
from routers.ocr import router as ocr_router
from routers.products import router as products_router


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="NutriShield Analytical API",
    version="0.1.0",
    description="Context-aware e-commerce cart auditing, health profile sync, and ingredient safety engine.",
    lifespan=lifespan,
)

_default_origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
    "https://www.amazon.in",
    "https://www.flipkart.com",
]
_env_origins = [
    origin.strip().rstrip("/")
    for origin in os.getenv("ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
]
_allowed_origins = list(dict.fromkeys([*_default_origins, *_env_origins]))

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_origin_regex=(
        r"^(chrome-extension://.*|"
        r"https://.*\.vercel\.app|"
        r"https://.*\.netlify\.app|"
        r"https://.*\.onrender\.com|"
        r"https://.*\.trycloudflare\.com|"
        r"https://.*|"
        r"http://localhost:\d+|"
        r"http://127\.0\.0\.1:\d+)$"
    ),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_profile_router)
app.include_router(products_router)
app.include_router(ocr_router)
app.include_router(audit_router)
app.include_router(checkout_router)


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}
