from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from database import get_db
from models import User, UserProfile
from schemas import (
    AuthResponse,
    ProfileMeResponse,
    UserCreate,
    UserLogin,
    UserOut,
    UserProfileOut,
    UserProfileUpdate,
)
from security import create_access_token, get_current_user, hash_password, verify_password

router = APIRouter(prefix="/api", tags=["Auth & Profile"])


def _ensure_user_profile(db: Session, user: User) -> UserProfile:
    """Return the user's UserProfile, creating a default record if missing."""
    profile = db.scalar(select(UserProfile).where(UserProfile.user_id == user.id))
    if profile is None:
        profile = UserProfile(user_id=user.id)
        db.add(profile)
        db.commit()
        db.refresh(profile)
    return profile


def _sanitize_avoid_list(items: list[str]) -> list[str]:
    cleaned: list[str] = []
    seen: set[str] = set()
    for raw in items:
        item = raw.strip()
        if not item:
            continue
        key = item.lower()
        if key not in seen:
            seen.add(key)
            cleaned.append(item)
    return cleaned


@router.post(
    "/auth/register",
    response_model=AuthResponse,
    status_code=status.HTTP_201_CREATED,
)
def register_user(payload: UserCreate, db: Session = Depends(get_db)) -> AuthResponse:
    normalized_email = payload.email.strip().lower()
    existing = db.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = User(
        full_name=payload.full_name.strip(),
        email=normalized_email,
        hashed_password=hash_password(payload.password),
    )
    db.add(user)
    db.flush()

    orphan_profile = db.scalar(select(UserProfile).where(UserProfile.user_id == user.id))
    if orphan_profile is not None:
        db.delete(orphan_profile)
        db.flush()

    profile = UserProfile(user_id=user.id)
    db.add(profile)
    db.commit()
    db.refresh(user)

    token = create_access_token(user)
    return AuthResponse(
        access_token=token,
        token_type="bearer",
        user=UserOut.model_validate(user),
    )


@router.post("/auth/login", response_model=AuthResponse)
def login_user(payload: UserLogin, db: Session = Depends(get_db)) -> AuthResponse:
    normalized_email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    _ensure_user_profile(db, user)
    token = create_access_token(user)
    return AuthResponse(
        access_token=token,
        token_type="bearer",
        user=UserOut.model_validate(user),
    )


@router.get("/profile/me", response_model=ProfileMeResponse)
def get_my_profile(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProfileMeResponse:
    profile = _ensure_user_profile(db, current_user)
    return ProfileMeResponse(
        user=UserOut.model_validate(current_user),
        profile=UserProfileOut.model_validate(profile),
    )


@router.put("/profile/me", response_model=ProfileMeResponse)
def update_my_profile(
    payload: UserProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProfileMeResponse:
    profile = _ensure_user_profile(db, current_user)
    updates = payload.model_dump(exclude_unset=True)

    for field, value in updates.items():
        if value is None:
            continue
        if field == "custom_avoid_ingredients":
            setattr(profile, field, _sanitize_avoid_list(value))
        elif isinstance(value, str):
            setattr(profile, field, value.strip())
        else:
            setattr(profile, field, value)

    db.add(profile)
    db.commit()
    db.refresh(profile)

    return ProfileMeResponse(
        user=UserOut.model_validate(current_user),
        profile=UserProfileOut.model_validate(profile),
    )
