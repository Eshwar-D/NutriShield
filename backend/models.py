from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, JSON, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from database import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    profile: Mapped[Optional["UserProfile"]] = relationship(
        "UserProfile",
        back_populates="user",
        uselist=False,
        cascade="all, delete-orphan",
    )


class UserProfile(Base):
    __tablename__ = "user_profiles"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
    )
    age_group: Mapped[str] = mapped_column(String(32), default="26-35", nullable=False)
    dietary_preference: Mapped[str] = mapped_column(
        String(64), default="Vegetarian", nullable=False
    )
    custom_avoid_ingredients: Mapped[list[str]] = mapped_column(
        JSON, default=list, nullable=False
    )

    # Metabolic & Dietary constraints
    diabetes: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    celiac: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    hypertension: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    nut_allergy: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    lactose_intolerance: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    # Dermatological & Topical vulnerabilities
    eczema: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    psoriasis: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    fragrance_allergy: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    sulfate_intolerance: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    user: Mapped["User"] = relationship("User", back_populates="profile")
