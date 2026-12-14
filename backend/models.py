from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, JSON, String, Text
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
    sugar_sensitivity: Mapped[str] = mapped_column(
        String(32), default="standard", nullable=False
    )
    sodium_sensitivity: Mapped[str] = mapped_column(
        String(32), default="standard", nullable=False
    )
    skin_type: Mapped[str] = mapped_column(
        String(64), default="Normal", nullable=False
    )
    scalp_type: Mapped[str] = mapped_column(
        String(64), default="Normal", nullable=False
    )
    custom_avoid_ingredients: Mapped[list[str]] = mapped_column(
        JSON, default=list, nullable=False
    )

    # Metabolic & Ingested Flags (10 booleans)
    diabetes: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    celiac: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    hypertension: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    nut_allergy: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    lactose_intolerance: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    soy_allergy: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    histamine_intolerance: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    fructose_malabsorption: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    sulfite_sensitivity: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    artificial_additive_sensitivity: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    # Dermatological & Cosmetic Flags (8 booleans)
    eczema: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    psoriasis: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    fragrance_allergy: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    sulfate_intolerance: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    paraben_sensitivity: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    acne_comedogenic_prone: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    rosacea_sensitivity: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    silicone_sensitivity: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    user: Mapped["User"] = relationship("User", back_populates="profile")


class Product(Base):
    __tablename__ = "products"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    main_category: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    subcategory: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(220), nullable=False, index=True)
    brand: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    source_store: Mapped[str] = mapped_column(
        String(64), default="Amazon India", nullable=False, index=True
    )
    price_inr: Mapped[float] = mapped_column(Float, nullable=False)
    mrp_inr: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    rating: Mapped[float] = mapped_column(Float, default=4.2, nullable=False)
    review_count: Mapped[int] = mapped_column(Integer, default=120, nullable=False)
    image_url: Mapped[str] = mapped_column(String(500), nullable=False)
    store_url: Mapped[str] = mapped_column(String(600), default="", nullable=False)
    claims: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    raw_ingredients: Mapped[str] = mapped_column(Text, nullable=False)
    lab_report_source: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)

    @property
    def category(self) -> str:
        """Backward-compatible category alias mapped to subcategory."""
        return self.subcategory
