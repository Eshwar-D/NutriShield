import json
import re
from typing import Any, Optional

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from database import get_db
from models import User
from schemas import (
    AuditAnalyzeRequest,
    AuditCartRequest,
    HealthProfileInput,
    ProductAiSummaryRequest,
    ProductAiSummaryResponse,
)
from security import get_optional_current_user
from services.audit_engine import audit_single_item, find_best4_substitutes, run_cart_audit
from services.gemini_client import generate_with_gemini_fallback

router = APIRouter(prefix="/api", tags=["audit"])


def resolve_user_profile(
    explicit: Optional[HealthProfileInput],
    current_user: Optional[User],
) -> dict[str, Any]:
    if explicit is not None:
        return explicit.model_dump()
    if current_user and current_user.profile:
        p = current_user.profile
        return {
            "age_group": p.age_group,
            "dietary_preference": p.dietary_preference,
            "sugar_sensitivity": p.sugar_sensitivity,
            "sodium_sensitivity": p.sodium_sensitivity,
            "skin_type": p.skin_type,
            "scalp_type": p.scalp_type,
            "diabetes": p.diabetes,
            "celiac": p.celiac,
            "hypertension": p.hypertension,
            "nut_allergy": p.nut_allergy,
            "lactose_intolerance": p.lactose_intolerance,
            "soy_allergy": p.soy_allergy,
            "histamine_intolerance": p.histamine_intolerance,
            "fructose_malabsorption": p.fructose_malabsorption,
            "sulfite_sensitivity": p.sulfite_sensitivity,
            "artificial_additive_sensitivity": p.artificial_additive_sensitivity,
            "eczema": p.eczema,
            "psoriasis": p.psoriasis,
            "fragrance_allergy": p.fragrance_allergy,
            "sulfate_intolerance": p.sulfate_intolerance,
            "paraben_sensitivity": p.paraben_sensitivity,
            "acne_comedogenic_prone": p.acne_comedogenic_prone,
            "rosacea_sensitivity": p.rosacea_sensitivity,
            "silicone_sensitivity": p.silicone_sensitivity,
            "custom_avoid_ingredients": p.custom_avoid_ingredients or [],
        }
    return HealthProfileInput().model_dump()


@router.post("/audit-cart")
def audit_cart(
    payload: AuditCartRequest,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_current_user),
) -> dict[str, Any]:
    profile_dict = resolve_user_profile(payload.profile, current_user)
    items_dicts = [item.model_dump() for item in payload.items]
    return run_cart_audit(db=db, items=items_dicts, profile=profile_dict)


@router.post("/audit/analyze")
def analyze_single_label(
    payload: AuditAnalyzeRequest,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_current_user),
) -> dict[str, Any]:
    profile_dict = resolve_user_profile(payload.profile, current_user)
    result = audit_single_item(
        ingredients_text=payload.ingredients,
        claims=payload.claims,
        profile=profile_dict,
        pre_tokens=payload.normalized_tokens,
    )

    ing_lower = payload.ingredients.lower()
    inferred_main = (
        "Cosmetics & Personal Care"
        if any(
            k in ing_lower
            for k in (
                "aqua",
                "sodium lauryl sulfate",
                "sodium laureth sulfate",
                "paraben",
                "parfum",
                "salicylic",
                "niacinamide",
                "zinc oxide",
                "triclosan",
                "dimethicone",
            )
        )
        else "Packaged Food Items"
    )
    target_sub = payload.category.strip() if payload.category and payload.category.strip() else None
    substitutes = find_best4_substitutes(
        db=db,
        item_id="ocr-scan",
        item_name="Scanned Product",
        category=target_sub or "",
        price_inr=payload.price_inr,
        profile=profile_dict,
        subcategory=target_sub,
        main_category=None if target_sub else inferred_main,
    )

    return {
        "overall_severity": result["overallSeverity"],
        "clean_label_score": result["cleanLabelScore"],
        "disqualified": result["disqualified"],
        "honesty_issues": result["honestyIssues"],
        "lab_report": result["labReport"],
        "regulatory_alerts": result["regulatoryAlerts"],
        "normalized_tokens": result["normalizedTokens"],
        "risk_flags": result["riskFlags"],
        "greenwashing_alerts": result["greenwashingAlerts"],
        "substitutes": substitutes,
    }


def _build_deterministic_ai_summary(
    payload: ProductAiSummaryRequest,
    audit_data: dict[str, Any],
    profile_dict: dict[str, Any],
) -> ProductAiSummaryResponse:
    score = int(audit_data.get("cleanLabelScore") or audit_data.get("clean_label_score") or 90)
    reg_alerts = audit_data.get("regulatoryAlerts") or audit_data.get("regulatory_alerts") or []
    risk_flags = audit_data.get("riskFlags") or audit_data.get("risk_flags") or []
    greenwashing = (
        audit_data.get("greenwashingAlerts") or audit_data.get("greenwashing_alerts") or []
    )
    banned = [r for r in reg_alerts if r.get("banLevel") == "banned_restricted"]
    profile_triggers = [f for f in risk_flags if f.get("isProfileTrigger")]

    # 1. Headline
    if banned and greenwashing:
        headline = (
            f'Contains internationally restricted {banned[0].get("canonicalName")} despite '
            f'"{greenwashing[0].get("claim")}" front-of-pack claims.'
        )
    elif banned:
        headline = (
            f'Flagged for {banned[0].get("canonicalName")} ({banned[0].get("codeLabel")}), '
            f'restricted outside India.'
        )
    elif greenwashing:
        headline = (
            f'Contradictory "{greenwashing[0].get("claim")}" marketing claim masked by '
            f'{greenwashing[0].get("contradictedBy")}.'
        )
    elif profile_triggers:
        headline = (
            f'Conflicts with your active health sensitivities via {profile_triggers[0].get("compound")}.'
        )
    elif score >= 85:
        headline = (
            f"Clean, minimally processed formulation scoring {score}/100 with transparent ingredients."
        )
    else:
        headline = (
            f"Moderate clean-label concerns ({score}/100) due to refined fillers or synthetic additives."
        )

    # 2. Plain English breakdown
    if reg_alerts or risk_flags:
        top_rationales = [
            str(item.get("rationale", "")).strip()
            for item in (banned + risk_flags)[:3]
            if item.get("rationale")
        ]
        breakdown = " ".join(top_rationales)
    elif payload.ingredients.strip():
        breakdown = (
            f"{payload.product_name} relies on straightforward whole-food or mild ingredients "
            "without harsh synthetic dyes, industrial trans fats, or aggressive preservatives."
        )
    else:
        breakdown = "No full ingredient list was provided for granular metabolic or dermal breakdown."

    # 3. Profile fit
    active_keys = [
        k.replace("_", " ")
        for k, v in profile_dict.items()
        if isinstance(v, bool) and v is True
    ]
    if profile_triggers:
        triggered_names = ", ".join(str(f.get("compound")) for f in profile_triggers)
        profile_fit = (
            f"High conflict for your saved sensitivity profile: triggers {triggered_names}. "
            "Avoid regular consumption or topical application and prefer a clean alternative."
        )
    elif active_keys:
        profile_fit = (
            f"No direct conflicts triggered for your active rules ({', '.join(active_keys[:5])}), "
            f"though overall product Clean-Label Score is {score}/100."
        )
    else:
        profile_fit = (
            f"Evaluated for general adult daily consumption (Clean-Label Score: {score}/100); "
            + (
                "moderate frequency recommended due to flagged additives."
                if score < 75
                else "suitable for regular daily use."
            )
        )

    # 4. Marketing vs Reality
    if greenwashing:
        gw_notes = "; ".join(str(g.get("rationale", "")).strip() for g in greenwashing[:2])
        marketing_vs_reality = f"Deceptive labeling detected: {gw_notes}"
    elif payload.claims:
        marketing_vs_reality = (
            f'Front-of-pack claims ({", ".join(payload.claims)}) align reasonably with the declared '
            "back-of-pack ingredient sequence."
        )
    else:
        marketing_vs_reality = (
            "No front-of-pack health claims declared; evaluation is driven solely by back-of-pack composition."
        )

    return ProductAiSummaryResponse(
        source="deterministic",
        headline=headline,
        plain_english_breakdown=breakdown,
        profile_fit=profile_fit,
        marketing_vs_reality=marketing_vs_reality,
    )


@router.post("/products/ai-summary", response_model=ProductAiSummaryResponse)
def generate_product_ai_summary(
    payload: ProductAiSummaryRequest,
    current_user: Optional[User] = Depends(get_optional_current_user),
) -> ProductAiSummaryResponse:
    """Return verified-grounded Gemini/Gemma or deterministic consumer verdict."""
    profile_dict = (
        dict(payload.profile)
        if payload.profile
        else resolve_user_profile(None, current_user)
    )

    if payload.audit_summary:
        audit_data = payload.audit_summary
    else:
        audit_data = audit_single_item(
            ingredients_text=payload.ingredients,
            claims=payload.claims,
            profile=profile_dict,
            product_name=payload.product_name,
            brand=payload.brand,
        )

    fallback = _build_deterministic_ai_summary(payload, audit_data, profile_dict)

    prompt = (
        "You are NutriShield's uncompromising clinical nutrition and toxicology auditor. "
        "Base your response strictly on the verified toxicological findings below—never invent banned "
        "substances or ignore flagged contradictions.\n\n"
        f"Product: {payload.product_name} ({payload.brand or 'Unknown Brand'}, INR {payload.price_inr})\n"
        f"Claims: {payload.claims}\n"
        f"Ingredients: {payload.ingredients}\n"
        f"Verified Audit Summary: {json.dumps(audit_data, default=str)}\n"
        f"Active User Profile Flags: {json.dumps(profile_dict, default=str)}\n\n"
        "Respond ONLY with valid JSON containing these 4 string keys:\n"
        '- "headline": 1-sentence direct consumer verdict\n'
        '- "plain_english_breakdown": 2-3 sentences explaining what key ingredients do in the body/skin\n'
        '- "profile_fit": specific impact for the user\'s active health conditions or general daily advice\n'
        '- "marketing_vs_reality": honest comparison of front-of-pack claims vs declared formulation'
    )

    try:
        raw_json, model_used = generate_with_gemini_fallback(
            prompt, json_mode=True, temperature=0.2
        )
        if raw_json:
            match = re.search(r"\{.*\}", raw_json, re.S)
            parsed = json.loads(match.group(0) if match else raw_json)

            headline = str(parsed.get("headline") or "").strip()
            breakdown = str(parsed.get("plain_english_breakdown") or "").strip()
            profile_fit = str(parsed.get("profile_fit") or "").strip()
            marketing = str(parsed.get("marketing_vs_reality") or "").strip()

            if headline and breakdown and profile_fit and marketing:
                return ProductAiSummaryResponse(
                    source=model_used or "gemini-3.5-flash-lite",
                    headline=headline,
                    plain_english_breakdown=breakdown,
                    profile_fit=profile_fit,
                    marketing_vs_reality=marketing,
                )
    except Exception:
        pass

    return fallback
