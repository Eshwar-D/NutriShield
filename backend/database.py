import os
from collections.abc import Generator

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

DATABASE_URL = (
    os.getenv("NUTRISHIELD_DB_PATH")
    or os.getenv("NUTRISHIELD_DATABASE_URL")
    or "sqlite:///./nutrishield.db"
)

engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {},
)

if DATABASE_URL.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    """Shared SQLAlchemy 2.0 declarative base for all NutriShield tables."""


def get_db() -> Generator[Session, None, None]:
    """Yield a scoped database session and ensure closure after request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """Import all ORM models, migrate table columns if needed, and seed catalog data."""
    import models  # noqa: F401
    from seed import seed_products

    inspector = inspect(engine)

    if inspector.has_table("user_profiles"):
        existing_profile_cols = {
            col["name"] for col in inspector.get_columns("user_profiles")
        }
        required_profile_cols = {
            "sugar_sensitivity",
            "sodium_sensitivity",
            "soy_allergy",
            "histamine_intolerance",
            "fructose_malabsorption",
            "sulfite_sensitivity",
            "artificial_additive_sensitivity",
            "paraben_sensitivity",
            "acne_comedogenic_prone",
            "rosacea_sensitivity",
            "silicone_sensitivity",
        }
        if not required_profile_cols.issubset(existing_profile_cols):
            models.UserProfile.__table__.drop(bind=engine)
        else:
            with engine.begin() as conn:
                if "skin_type" not in existing_profile_cols:
                    conn.execute(
                        text(
                            "ALTER TABLE user_profiles ADD COLUMN skin_type VARCHAR(64) NOT NULL DEFAULT 'Normal'"
                        )
                    )
                if "scalp_type" not in existing_profile_cols:
                    conn.execute(
                        text(
                            "ALTER TABLE user_profiles ADD COLUMN scalp_type VARCHAR(64) NOT NULL DEFAULT 'Normal'"
                        )
                    )

    if inspector.has_table("products"):
        existing_product_cols = {
            col["name"] for col in inspector.get_columns("products")
        }
        required_product_cols = {
            "main_category",
            "subcategory",
            "source_store",
            "mrp_inr",
            "store_url",
        }
        if not required_product_cols.issubset(existing_product_cols):
            models.Product.__table__.drop(bind=engine)

    Base.metadata.create_all(bind=engine)
    seed_products()
