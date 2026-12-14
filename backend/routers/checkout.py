from typing import Any

from fastapi import APIRouter

from schemas import CheckoutSummaryRequest
from services.gemini_client import generate_with_gemini_fallback

router = APIRouter(prefix="/api", tags=["checkout"])


def _synthesize_deterministic(payload: CheckoutSummaryRequest) -> dict[str, Any]:
    audits = payload.item_audits or []
    cumulative = payload.cumulative_alerts or []

    banned_set: list[str] = []
    honesty_set: list[str] = []
    high_risk_count = 0
    moderate_count = 0
    swappable_count = 0
    projected_sum = 0.0

    for entry in audits:
        sev = str(entry.get("overallSeverity") or entry.get("overall_severity") or "safe").lower()
        disq = bool(entry.get("disqualified"))
        if sev == "high" or disq:
            high_risk_count += 1
        elif sev == "moderate":
            moderate_count += 1

        for reg in entry.get("regulatoryAlerts") or entry.get("regulatory_alerts") or []:
            if reg.get("banLevel") == "banned_restricted":
                jurisdictions = reg.get("jurisdictions") or ["EU/US"]
                label = f'{reg.get("canonicalName", "Restricted Additive")} ({jurisdictions[0]})'
                if label not in banned_set:
                    banned_set.append(label)

        item_obj = entry.get("item") or {}
        item_name = str(item_obj.get("name", "Product"))
        for issue in entry.get("honestyIssues") or entry.get("honesty_issues") or []:
            entry_str = f"{item_name}: {issue}"
            if entry_str not in honesty_set:
                honesty_set.append(entry_str)

        subs = entry.get("substitutes") or []
        best_sub = subs[0] if subs else None
        is_flagged = bool(entry.get("isFlagged") or entry.get("is_flagged"))
        if is_flagged and best_sub:
            swappable_count += 1
            projected_sum += float(best_sub.get("cleanLabelScore") or best_sub.get("clean_label_score") or 90)
        else:
            projected_sum += float(entry.get("cleanLabelScore") or entry.get("clean_label_score") or 90)

    count = len(audits)
    current_avg = int(round(payload.average_clean_label_score))
    projected_avg = int(round(projected_sum / count)) if count > 0 else 100
    savings = round(payload.original_total_inr - payload.optimized_total_inr, 2)

    if high_risk_count > 0 or len(banned_set) > 0 or any(c.get("severity") == "high" for c in cumulative) or current_avg < 60:
        verdict_level = "high_risk"
        verdict_label = "High Health Risk — Swap Recommended"
    elif moderate_count > 0 or len(cumulative) > 0 or len(honesty_set) > 0 or current_avg < 80:
        verdict_level = "caution"
        verdict_label = "Proceed with Caution"
    else:
        verdict_level = "recommended"
        verdict_label = "Recommended"

    if cumulative:
        labels = ", ".join(str(c.get("label", "Additive")) for c in cumulative)
        noun = "class" if len(cumulative) == 1 else "classes"
        cumulative_summary = f"{len(cumulative)} overlapping preservative/additive {noun} detected across basket items ({labels})."
    else:
        cumulative_summary = "No overlapping multi-product preservative classes detected across this basket."

    parts: list[str] = []
    if count == 0:
        parts.append("Your basket is empty. Add items to generate a checkout verdict.")
    elif verdict_level == "recommended":
        parts.append(
            f"All {count} basket items meet clean-label, brand honesty, and personal health profile checks (Avg Score: {current_avg}/100)."
        )
    else:
        parts.append(
            f"Out of {count} basket items, {high_risk_count} carry high health or regulatory risks and {moderate_count} carry moderate clean-label concerns (Avg Score: {current_avg}/100)."
        )
        if banned_set:
            parts.append(f'Internationally restricted compounds detected: {", ".join(banned_set)}.')
        if honesty_set:
            parts.append(f"{len(honesty_set)} brand honesty or synthetic-filler issue(s) flagged.")
        if swappable_count > 0:
            delta_text = (
                f"saving INR {int(round(savings))}"
                if savings > 0
                else f"adding only INR {abs(int(round(savings)))}"
                if savings < 0
                else "at zero extra cost"
            )
            parts.append(
                f"Switching {swappable_count} flagged item(s) to top Best 4 alternatives raises your basket Clean-Label Score to {projected_avg}/100 while {delta_text}."
            )

    return {
        "source": "backend-deterministic",
        "verdict_level": verdict_level,
        "verdict_label": verdict_label,
        "summary_text": " ".join(parts),
        "cumulative_load_summary": cumulative_summary,
        "banned_additives_found": banned_set,
        "brand_honesty_issues": honesty_set,
        "current_avg_score": current_avg,
        "projected_avg_score": projected_avg,
        "original_total_inr": payload.original_total_inr,
        "optimized_total_inr": payload.optimized_total_inr,
        "potential_savings_inr": savings,
        "swappable_count": swappable_count,
    }


def _try_gemini_synthesis(base: dict[str, Any], payload: CheckoutSummaryRequest) -> dict[str, Any]:
    if len(payload.item_audits) == 0:
        return base

    prompt = (
        "You are NutriShield's clinical nutrition and toxicology checkout auditor. "
        "Write an honest, direct 2-3 sentence plain-English checkout verdict (no emojis, no markdown bullets) "
        f"based on this verified basket audit data: Verdict={base['verdict_label']}, "
        f"CurrentAvgScore={base['current_avg_score']}/100, ProjectedAvgScore={base['projected_avg_score']}/100, "
        f"BannedAdditives={base['banned_additives_found']}, Cumulative={base['cumulative_load_summary']}, "
        f"SwappableCount={base['swappable_count']}, SavingsINR={base['potential_savings_inr']}."
    )

    try:
        text, model_used = generate_with_gemini_fallback(
            prompt, json_mode=False, temperature=0.2
        )
        if text:
            base["summary_text"] = text
            base["source"] = model_used or "gemini-3.5-flash-lite"
    except Exception:
        pass

    return base


@router.post("/checkout-summary")
def generate_checkout_summary(payload: CheckoutSummaryRequest) -> dict[str, Any]:
    deterministic = _synthesize_deterministic(payload)
    return _try_gemini_synthesis(deterministic, payload)
