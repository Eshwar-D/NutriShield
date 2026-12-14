from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field

DietaryPreference = Literal["Vegetarian", "Vegan", "Eggetarian", "Non-Vegetarian"]
SugarSensitivity = Literal["standard", "low_gi", "strict_sugar_free"]
SodiumSensitivity = Literal["standard", "low_sodium"]
SkinType = Literal["Normal", "Dry", "Oily", "Combination", "Sensitive"]
ScalpType = Literal["Normal", "Dry & Flaky", "Oily", "Sensitive / Dandruff-Prone"]


class UserCreate(BaseModel):
    full_name: str = Field(..., min_length=1, max_length=120)
    email: EmailStr
    password: str = Field(..., min_length=6, max_length=128)


class UserLogin(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    email: str
    created_at: datetime


class UserProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    age_group: str
    dietary_preference: str
    sugar_sensitivity: str
    sodium_sensitivity: str
    skin_type: str = "Normal"
    scalp_type: str = "Normal"
    custom_avoid_ingredients: list[str]

    # Metabolic & Ingested Flags (10)
    diabetes: bool
    celiac: bool
    hypertension: bool
    nut_allergy: bool
    lactose_intolerance: bool
    soy_allergy: bool
    histamine_intolerance: bool
    fructose_malabsorption: bool
    sulfite_sensitivity: bool
    artificial_additive_sensitivity: bool

    # Dermatological & Cosmetic Flags (8)
    eczema: bool
    psoriasis: bool
    fragrance_allergy: bool
    sulfate_intolerance: bool
    paraben_sensitivity: bool
    acne_comedogenic_prone: bool
    rosacea_sensitivity: bool
    silicone_sensitivity: bool


class UserProfileUpdate(BaseModel):
    age_group: Optional[str] = Field(default=None, min_length=1, max_length=32)
    dietary_preference: Optional[DietaryPreference] = None
    sugar_sensitivity: Optional[SugarSensitivity] = None
    sodium_sensitivity: Optional[SodiumSensitivity] = None
    skin_type: Optional[SkinType] = None
    scalp_type: Optional[ScalpType] = None
    custom_avoid_ingredients: Optional[list[str]] = None

    # Metabolic & Ingested Flags (10)
    diabetes: Optional[bool] = None
    celiac: Optional[bool] = None
    hypertension: Optional[bool] = None
    nut_allergy: Optional[bool] = None
    lactose_intolerance: Optional[bool] = None
    soy_allergy: Optional[bool] = None
    histamine_intolerance: Optional[bool] = None
    fructose_malabsorption: Optional[bool] = None
    sulfite_sensitivity: Optional[bool] = None
    artificial_additive_sensitivity: Optional[bool] = None

    # Dermatological & Cosmetic Flags (8)
    eczema: Optional[bool] = None
    psoriasis: Optional[bool] = None
    fragrance_allergy: Optional[bool] = None
    sulfate_intolerance: Optional[bool] = None
    paraben_sensitivity: Optional[bool] = None
    acne_comedogenic_prone: Optional[bool] = None
    rosacea_sensitivity: Optional[bool] = None
    silicone_sensitivity: Optional[bool] = None


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class ProfileMeResponse(BaseModel):
    user: UserOut
    profile: UserProfileOut


class ProductOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    main_category: str
    subcategory: str
    category: str
    name: str
    brand: str
    source_store: str
    price_inr: float
    mrp_inr: float
    rating: float
    review_count: int
    image_url: str
    store_url: str
    claims: list[str]
    raw_ingredients: str
    lab_report_source: Optional[str] = None


class ProductDetailOut(ProductOut):
    audit: dict[str, Any]
    substitutes: list[dict[str, Any]]


class ResolveIngredientsRequest(BaseModel):
    title: str = Field(..., min_length=1)
    brand: Optional[str] = None
    category: Optional[str] = None
    gallery_image_urls: list[str] = Field(default_factory=list)


class ResolveIngredientsResponse(BaseModel):
    found: bool
    source: str
    raw_ingredients: str
    normalized_tokens: list[str]
    confidence: Optional[str] = None
    matched_image_url: Optional[str] = None


class ProductAiSummaryRequest(BaseModel):
    product_name: str = Field(..., min_length=1)
    brand: Optional[str] = None
    category: Optional[str] = None
    price_inr: float = 0.0
    claims: list[str] = Field(default_factory=list)
    ingredients: str = ""
    audit_summary: dict[str, Any] = Field(default_factory=dict)
    profile: dict[str, Any] = Field(default_factory=dict)


class ProductAiSummaryResponse(BaseModel):
    source: str
    headline: str
    plain_english_breakdown: str
    profile_fit: str
    marketing_vs_reality: str


class OcrExtractUrlRequest(BaseModel):
    image_url: Optional[str] = None
    url: Optional[str] = None


class OcrExtractResponse(BaseModel):
    raw_text: str
    normalized_tokens: list[str]
    extracted_tokens: list[str]
    confidence_score: float


class InspectUrlRequest(BaseModel):
    url: str = Field(..., min_length=8)
    profile: dict[str, Any] = Field(default_factory=dict)


class HealthProfileInput(BaseModel):
    age_group: str = "26-35"
    dietary_preference: str = "Vegetarian"
    sugar_sensitivity: str = "standard"
    sodium_sensitivity: str = "standard"
    skin_type: str = "Normal"
    scalp_type: str = "Normal"

    diabetes: bool = False
    celiac: bool = False
    hypertension: bool = False
    nut_allergy: bool = False
    lactose_intolerance: bool = False
    soy_allergy: bool = False
    histamine_intolerance: bool = False
    fructose_malabsorption: bool = False
    sulfite_sensitivity: bool = False
    artificial_additive_sensitivity: bool = False

    eczema: bool = False
    psoriasis: bool = False
    fragrance_allergy: bool = False
    sulfate_intolerance: bool = False
    paraben_sensitivity: bool = False
    acne_comedogenic_prone: bool = False
    rosacea_sensitivity: bool = False
    silicone_sensitivity: bool = False

    custom_avoid_ingredients: list[str] = Field(default_factory=list)


class AuditCartItemRequest(BaseModel):
    id: Any
    name: str
    brand: Optional[str] = None
    main_category: Optional[str] = None
    subcategory: Optional[str] = None
    category: str = "General"
    price_inr: float = 0.0
    qty: int = 1
    claims: list[str] = Field(default_factory=list)
    ingredients: str = ""
    raw_ingredients: Optional[str] = None
    image_url: Optional[str] = None
    productUrl: Optional[str] = None
    product_url: Optional[str] = None
    rating: Optional[float] = None
    reviewCount: Optional[int] = None


class AuditCartRequest(BaseModel):
    items: list[AuditCartItemRequest] = Field(default_factory=list)
    profile: Optional[HealthProfileInput] = None


class AuditAnalyzeRequest(BaseModel):
    ingredients: str = ""
    normalized_tokens: Optional[list[str]] = None
    claims: list[str] = Field(default_factory=list)
    category: Optional[str] = None
    price_inr: float = 0.0
    profile: Optional[HealthProfileInput] = None


class CheckoutSummaryRequest(BaseModel):
    items: list[dict[str, Any]] = Field(default_factory=list)
    item_audits: list[dict[str, Any]] = Field(default_factory=list)
    cumulative_alerts: list[dict[str, Any]] = Field(default_factory=list)
    original_total_inr: float = 0.0
    optimized_total_inr: float = 0.0
    average_clean_label_score: float = 100.0
    profile: Optional[HealthProfileInput] = None
