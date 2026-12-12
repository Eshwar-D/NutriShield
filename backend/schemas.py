from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field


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
    custom_avoid_ingredients: list[str]
    diabetes: bool
    celiac: bool
    hypertension: bool
    nut_allergy: bool
    lactose_intolerance: bool
    eczema: bool
    psoriasis: bool
    fragrance_allergy: bool
    sulfate_intolerance: bool


class UserProfileUpdate(BaseModel):
    age_group: Optional[str] = Field(default=None, min_length=1, max_length=32)
    dietary_preference: Optional[str] = Field(default=None, min_length=1, max_length=64)
    custom_avoid_ingredients: Optional[list[str]] = None
    diabetes: Optional[bool] = None
    celiac: Optional[bool] = None
    hypertension: Optional[bool] = None
    nut_allergy: Optional[bool] = None
    lactose_intolerance: Optional[bool] = None
    eczema: Optional[bool] = None
    psoriasis: Optional[bool] = None
    fragrance_allergy: Optional[bool] = None
    sulfate_intolerance: Optional[bool] = None


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class ProfileMeResponse(BaseModel):
    user: UserOut
    profile: UserProfileOut
