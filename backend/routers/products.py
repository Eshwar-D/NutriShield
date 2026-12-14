import re
from typing import Any, Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from database import get_db
from models import Product, User
from routers.audit import resolve_user_profile
from schemas import (
    HealthProfileInput,
    InspectUrlRequest,
    ProductDetailOut,
    ProductOut,
    ResolveIngredientsRequest,
    ResolveIngredientsResponse,
)
from security import get_optional_current_user
from services.audit_engine import (
    audit_single_item,
    find_best4_substitutes,
    find_independent_lab_report,
)
from services.live_marketplace import (
    estimate_quick_title_clean_score,
    extract_slug_keywords,
    fetch_and_parse_marketplace_url,
    fetch_live_internet_search_async,
    infer_categories,
    is_supported_marketplace_url,
)
from services.ocr_service import extract_text_and_tokens, fetch_remote_image_bytes
from services.tokenizer import strip_label_headers, tokenize_ingredient_list

router = APIRouter(prefix="/api/products", tags=["products"])


@router.get("", response_model=list[ProductOut])
def list_products(
    main_category: Optional[str] = Query(
        default=None, description="Filter by main category (Packaged Food Items or Cosmetics & Personal Care)"
    ),
    subcategory: Optional[str] = Query(default=None, description="Filter by subcategory"),
    category: Optional[str] = Query(
        default=None, description="Optional category filter matching main_category or subcategory"
    ),
    store: Optional[str] = Query(
        default=None, description="Filter by source store (Amazon India or Flipkart)"
    ),
    search: Optional[str] = Query(
        default=None, description="Search by name, brand, subcategory, or ingredients"
    ),
    db: Session = Depends(get_db),
) -> list[Product]:
    stmt = select(Product)

    if main_category and main_category.strip() and main_category.strip().lower() not in {"all", "all categories"}:
        main_clean = main_category.strip()
        stmt = stmt.where(Product.main_category.ilike(f"%{main_clean}%"))

    if subcategory and subcategory.strip() and subcategory.strip().lower() not in {"all", "all subcategories"}:
        sub_clean = subcategory.strip()
        stmt = stmt.where(Product.subcategory.ilike(f"%{sub_clean}%"))

    if category and category.strip() and category.strip().lower() not in {"all", "all categories"}:
        cat_clean = category.strip()
        stmt = stmt.where(
            or_(
                Product.main_category.ilike(f"%{cat_clean}%"),
                Product.subcategory.ilike(f"%{cat_clean}%"),
            )
        )

    if store and store.strip() and store.strip().lower() not in {"all", "all stores"}:
        store_clean = store.strip()
        stmt = stmt.where(Product.source_store.ilike(f"%{store_clean}%"))

    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Product.name.ilike(q),
                Product.brand.ilike(q),
                Product.main_category.ilike(q),
                Product.subcategory.ilike(q),
                Product.raw_ingredients.ilike(q),
            )
        )

    stmt = stmt.order_by(Product.id.asc())
    return list(db.scalars(stmt).all())


_STOP_WORDS = {
    "the",
    "and",
    "with",
    "for",
    "pack",
    "combo",
    "item",
    "items",
    "india",
    "new",
    "free",
    "best",
    "pure",
    "real",
    "original",
    "classic",
}
_ING_MARKER_RE = re.compile(r"\b(?:ingredients?|composition)\b|\bcontains\s*:", re.I)
_COSMETIC_CAT_RE = re.compile(
    r"(?:cosmetic|personal\s*care|shampoo|cleanser|face\s*wash|moistur|lotion|sunscreen|soap|body\s*wash|lip|deodorant|skin|hair)",
    re.I,
)


def _match_tokens(text: str) -> set[str]:
    return {
        tok
        for tok in re.findall(r"[a-z0-9]{3,}", (text or "").lower())
        if tok not in _STOP_WORDS
    }


def _find_catalog_ingredient_match(
    db: Session,
    title: str,
    brand: Optional[str],
) -> Optional[Product]:
    title_tokens = _match_tokens(title)
    brand_tokens = _match_tokens(brand or "")
    if not title_tokens and not brand_tokens:
        return None

    best_product: Optional[Product] = None
    best_score = 0.0

    for prod in db.scalars(select(Product)).all():
        if not prod.raw_ingredients or len(prod.raw_ingredients.strip()) <= 10:
            continue

        prod_brand_tokens = _match_tokens(prod.brand)
        prod_name_tokens = _match_tokens(prod.name)

        brand_overlap = len(brand_tokens & prod_brand_tokens) if brand_tokens else 0
        brand_in_title = len(prod_brand_tokens & title_tokens) > 0
        title_overlap = len(title_tokens & prod_name_tokens)

        if brand_overlap > 0 or brand_in_title:
            if title_overlap < 2:
                continue
            score = title_overlap * 2.0 + 3.0
        else:
            if title_overlap < 2:
                continue
            ratio = title_overlap / max(1, min(len(title_tokens), len(prod_name_tokens)))
            if ratio < 0.5:
                continue
            score = title_overlap * 2.0 + ratio * 3.0

        if score > best_score:
            best_score = score
            best_product = prod

    return best_product


@router.post("/resolve-ingredients", response_model=ResolveIngredientsResponse)
def resolve_missing_ingredients(
    payload: ResolveIngredientsRequest,
    db: Session = Depends(get_db),
) -> ResolveIngredientsResponse:
    """3-step resolver cascade: SQLite catalog -> Gallery image OCR -> Open Food/Beauty Facts."""
    # Step 1: Local SQLite Catalog Match
    matched_prod = _find_catalog_ingredient_match(db, payload.title, payload.brand)
    if matched_prod is not None:
        toks = tokenize_ingredient_list(matched_prod.raw_ingredients)["normalized_tokens"]
        return ResolveIngredientsResponse(
            found=True,
            source="nutrishield_catalog",
            raw_ingredients=matched_prod.raw_ingredients.strip(),
            normalized_tokens=toks,
            confidence="high",
        )

    # Step 2: Gallery Back-of-Pack Image OCR (up to first 4 images)
    for image_url in (payload.gallery_image_urls or [])[:4]:
        clean_url = (image_url or "").strip()
        if not clean_url:
            continue
        try:
            img_bytes = fetch_remote_image_bytes(clean_url, timeout=6.0)
            ocr = extract_text_and_tokens(img_bytes)
            raw_text = (ocr.get("raw_text") or "").strip()
            if len(raw_text) > 10 and _ING_MARKER_RE.search(raw_text):
                stripped = strip_label_headers(raw_text)
                final_ing = stripped if len(stripped) > 10 else raw_text
                toks = tokenize_ingredient_list(final_ing)["normalized_tokens"]
                return ResolveIngredientsResponse(
                    found=True,
                    source="gallery_ocr",
                    matched_image_url=clean_url,
                    raw_ingredients=final_ing,
                    normalized_tokens=toks or ocr.get("normalized_tokens", []),
                    confidence="medium",
                )
        except Exception:
            continue

    # Step 3: Open Food Facts / Open Beauty Facts Public API fallback (4s timeout)
    query_parts = [p.strip() for p in (payload.brand or "", payload.title) if p and p.strip()]
    search_query = " ".join(query_parts).strip()
    if search_query:
        is_cosmetic = bool(
            _COSMETIC_CAT_RE.search(f"{payload.category or ''} {payload.title}")
        )
        api_url = (
            "https://world.openbeautyfacts.org/cgi/search.pl"
            if is_cosmetic
            else "https://in.openfoodfacts.org/cgi/search.pl"
        )
        try:
            with httpx.Client(timeout=4.0, follow_redirects=True) as client:
                resp = client.get(
                    api_url,
                    params={
                        "search_terms": search_query,
                        "search_simple": 1,
                        "action": "process",
                        "json": 1,
                        "page_size": 3,
                    },
                )
                if resp.is_success:
                    data = resp.json()
                    for ext_prod in data.get("products") or []:
                        raw_ext = (
                            ext_prod.get("ingredients_text_en")
                            or ext_prod.get("ingredients_text")
                            or ""
                        ).strip()
                        if len(raw_ext) > 10:
                            toks = tokenize_ingredient_list(raw_ext)["normalized_tokens"]
                            return ResolveIngredientsResponse(
                                found=True,
                                source="open_food_facts",
                                raw_ingredients=raw_ext,
                                normalized_tokens=toks,
                                confidence="unverified_external",
                            )
        except Exception:
            pass

    return ResolveIngredientsResponse(
        found=False,
        source="none",
        raw_ingredients="",
        normalized_tokens=[],
    )


def _norm_store_filter(store: Optional[str]) -> Optional[str]:
    if not store:
        return None
    s = store.strip().lower()
    if s in {"", "all", "all stores"}:
        return None
    if "amazon" in s:
        return "Amazon India"
    if "flipkart" in s:
        return "Flipkart"
    return store.strip()


@router.get("/live-search")
async def live_search_products(
    q: str = Query(..., min_length=1, description="Product search query"),
    store: Optional[str] = Query(default="all", description="all, Amazon India, or Flipkart"),
    main_category: Optional[str] = Query(default=None, description="Optional main category filter"),
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_current_user),
) -> dict[str, Any]:
    """Search local NutriShield catalog + Open Food/Beauty Facts + live Amazon/Flipkart concurrently."""
    query_clean = q.strip()
    norm_store = _norm_store_filter(store)
    cat_filter = (
        main_category.strip()
        if main_category and main_category.strip().lower() not in {"all", "all categories"}
        else None
    )

    profile_dict = resolve_user_profile(None, current_user)

    stmt = select(Product).where(
        or_(
            Product.name.ilike(f"%{query_clean}%"),
            Product.brand.ilike(f"%{query_clean}%"),
            Product.subcategory.ilike(f"%{query_clean}%"),
            Product.raw_ingredients.ilike(f"%{query_clean}%"),
        )
    )
    if norm_store:
        stmt = stmt.where(Product.source_store.ilike(f"%{norm_store}%"))
    if cat_filter:
        stmt = stmt.where(Product.main_category.ilike(f"%{cat_filter}%"))
    catalog_rows = list(db.scalars(stmt.order_by(Product.id.asc())).all())

    combined: list[dict[str, Any]] = []
    seen_keys: set[str] = set()
    sources_used: set[str] = set()

    if catalog_rows:
        sources_used.add("NutriShield Catalog")

    for row in catalog_rows:
        audit_res = audit_single_item(
            ingredients_text=row.raw_ingredients,
            claims=row.claims or [],
            profile=profile_dict,
            product_name=row.name,
            brand=row.brand,
            lab_report_source=row.lab_report_source,
        )
        key = re.sub(r"[^a-z0-9]+", " ", row.name.lower()).strip()
        seen_keys.add(key)
        item = ProductOut.model_validate(row).model_dump()
        item["source"] = "catalog"
        item["is_external_web"] = False
        item["web_source"] = "NutriShield Catalog"
        item["clean_label_score"] = audit_res["cleanLabelScore"]
        item["estimated_clean_label_score"] = audit_res["cleanLabelScore"]
        item["audit_preview"] = {
            "cleanLabelScore": audit_res["cleanLabelScore"],
            "overallSeverity": audit_res["overallSeverity"],
            "isFlagged": audit_res["isFlagged"],
        }
        combined.append(item)

    live_hits = await fetch_live_internet_search_async(query_clean, norm_store or "all")
    web_count = 0
    for hit in live_hits:
        if cat_filter and cat_filter.lower() not in (hit.get("main_category") or "").lower():
            continue
        title_key = re.sub(r"[^a-z0-9]+", " ", (hit.get("name") or "").lower()).strip()
        if not title_key:
            continue
        short_key = " ".join(title_key.split()[:5])
        if title_key in seen_keys or (short_key and len(short_key) >= 12 and short_key in seen_keys):
            continue
        seen_keys.add(title_key)
        if short_key and len(short_key) >= 12:
            seen_keys.add(short_key)

        raw_ing = (hit.get("raw_ingredients") or "").strip()
        if raw_ing:
            audit_res = audit_single_item(
                ingredients_text=raw_ing,
                claims=hit.get("claims") or [],
                profile=profile_dict,
                product_name=hit.get("name", ""),
                brand=hit.get("brand", ""),
                lab_report_source=hit.get("lab_report_source"),
            )
            score_val = audit_res["cleanLabelScore"]
            hit["clean_label_score"] = score_val
            hit["estimated_clean_label_score"] = score_val
            hit["audit_preview"] = {
                "cleanLabelScore": score_val,
                "overallSeverity": audit_res["overallSeverity"],
                "isFlagged": audit_res["isFlagged"],
            }
        else:
            score_val = int(
                hit.get("estimated_clean_label_score")
                or estimate_quick_title_clean_score(hit.get("name", ""), hit.get("brand", ""))
            )
            hit["clean_label_score"] = score_val
            hit["estimated_clean_label_score"] = score_val

        hit["is_external_web"] = True
        src_name = str(hit.get("web_source") or hit.get("source_store") or "Web")
        sources_used.add(src_name)
        web_count += 1
        combined.append(hit)

    return {
        "query": query_clean,
        "count": len(combined),
        "total_results": len(combined),
        "catalog_count": len(catalog_rows),
        "local_count": len(catalog_rows),
        "live_count": web_count,
        "web_count": web_count,
        "sources_used": sorted(sources_used),
        "results": combined,
    }


@router.post("/inspect-url")
def inspect_marketplace_url(
    payload: InspectUrlRequest,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_current_user),
) -> dict[str, Any]:
    """Fetch a live Amazon India or Flipkart product URL, extract details & ingredients, audit, and rank Best 4."""
    url_clean = payload.url.strip()
    valid, store_label = is_supported_marketplace_url(url_clean)
    if not valid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only Amazon India (amazon.in / amzn.in) and Flipkart (flipkart.com) product URLs are supported.",
        )

    explicit_profile: Optional[HealthProfileInput] = None
    if payload.profile:
        try:
            explicit_profile = HealthProfileInput(**payload.profile)
        except Exception:
            explicit_profile = None
    profile_dict = resolve_user_profile(explicit_profile, current_user)

    try:
        parsed, is_bot_blocked, effective_store = fetch_and_parse_marketplace_url(url_clean)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception:
        parsed, is_bot_blocked, effective_store = None, False, store_label

    ingredient_source = "page_html"
    scrape_status = "live_parsed"

    if parsed is None:
        slug_query = extract_slug_keywords(url_clean)
        catalog_match = _find_catalog_ingredient_match(db, slug_query, None) if slug_query else None
        if catalog_match is None:
            reason = (
                f"{effective_store} temporarily blocked automated page retrieval (CAPTCHA / rate limit)."
                if is_bot_blocked
                else f"Could not read product details from that {effective_store} page."
            )
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"{reason} Please try the Label OCR Scanner or search by product name.",
            )

        scrape_status = "catalog_fallback"
        ingredient_source = "nutrishield_catalog"
        parsed = {
            "name": catalog_match.name,
            "brand": catalog_match.brand,
            "main_category": catalog_match.main_category,
            "subcategory": catalog_match.subcategory,
            "source_store": effective_store or catalog_match.source_store,
            "price_inr": catalog_match.price_inr,
            "mrp_inr": catalog_match.mrp_inr,
            "rating": catalog_match.rating,
            "review_count": catalog_match.review_count,
            "image_url": catalog_match.image_url,
            "gallery_image_urls": [catalog_match.image_url] if catalog_match.image_url else [],
            "store_url": url_clean,
            "claims": catalog_match.claims or [],
            "raw_ingredients": catalog_match.raw_ingredients,
        }
    else:
        raw_ing = (parsed.get("raw_ingredients") or "").strip()
        if len(raw_ing) <= 10:
            resolved = resolve_missing_ingredients(
                ResolveIngredientsRequest(
                    title=parsed["name"],
                    brand=parsed.get("brand"),
                    category=parsed.get("subcategory") or parsed.get("main_category"),
                    gallery_image_urls=parsed.get("gallery_image_urls") or [],
                ),
                db=db,
            )
            if resolved.found and resolved.raw_ingredients:
                parsed["raw_ingredients"] = resolved.raw_ingredients
                ingredient_source = resolved.source
            else:
                ingredient_source = "none"

        if not parsed.get("main_category") or not parsed.get("subcategory"):
            mc, sc = infer_categories(parsed["name"], parsed.get("raw_ingredients", ""))
            parsed["main_category"] = parsed.get("main_category") or mc
            parsed["subcategory"] = parsed.get("subcategory") or sc

    lab = find_independent_lab_report(parsed["name"], parsed.get("brand", ""))
    lab_source = lab["reportSource"] if lab else None

    audit_raw = audit_single_item(
        ingredients_text=parsed.get("raw_ingredients", ""),
        claims=parsed.get("claims") or [],
        profile=profile_dict,
        product_name=parsed["name"],
        brand=parsed.get("brand", ""),
        lab_report_source=lab_source,
    )
    audit_payload = {
        "overallSeverity": audit_raw["overallSeverity"],
        "cleanLabelScore": audit_raw["cleanLabelScore"],
        "disqualified": audit_raw["disqualified"],
        "honestyIssues": audit_raw["honestyIssues"],
        "labReport": audit_raw["labReport"],
        "regulatoryAlerts": audit_raw["regulatoryAlerts"],
        "normalizedTokens": audit_raw["normalizedTokens"],
        "riskFlags": audit_raw["riskFlags"],
        "greenwashingAlerts": audit_raw["greenwashingAlerts"],
        "isFlagged": audit_raw["isFlagged"],
    }

    price_val = float(parsed.get("price_inr") or 0.0)
    substitutes = find_best4_substitutes(
        db=db,
        item_id=parsed["name"],
        item_name=parsed["name"],
        category=parsed.get("subcategory") or "General",
        price_inr=price_val if price_val > 0 else 450.0,
        profile=profile_dict,
        subcategory=parsed.get("subcategory"),
        main_category=parsed.get("main_category"),
    )

    product_out = {
        "id": parsed.get("store_url") or url_clean,
        "main_category": parsed["main_category"],
        "subcategory": parsed["subcategory"],
        "category": parsed["subcategory"],
        "name": parsed["name"],
        "brand": parsed.get("brand") or "",
        "source_store": parsed.get("source_store") or store_label,
        "price_inr": round(price_val, 2),
        "mrp_inr": round(float(parsed.get("mrp_inr") or price_val), 2),
        "rating": float(parsed.get("rating") or 4.2),
        "review_count": int(parsed.get("review_count") or 0),
        "image_url": parsed.get("image_url") or "",
        "store_url": parsed.get("store_url") or url_clean,
        "claims": parsed.get("claims") or [],
        "raw_ingredients": parsed.get("raw_ingredients") or "",
        "lab_report_source": lab_source,
        "ingredient_source": ingredient_source,
        "scrape_status": scrape_status,
    }

    return {
        "product": product_out,
        "audit": audit_payload,
        "substitutes": substitutes,
    }


@router.get("/{product_id}", response_model=ProductDetailOut)
def get_product(
    product_id: int,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_current_user),
) -> ProductDetailOut:
    product = db.get(Product, product_id)
    if not product:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Product {product_id} not found.",
        )

    profile_dict = resolve_user_profile(None, current_user)
    audit_raw = audit_single_item(
        ingredients_text=product.raw_ingredients,
        claims=product.claims or [],
        profile=profile_dict,
        product_name=product.name,
        brand=product.brand,
        lab_report_source=product.lab_report_source,
    )
    audit_payload = {
        "overallSeverity": audit_raw["overallSeverity"],
        "cleanLabelScore": audit_raw["cleanLabelScore"],
        "disqualified": audit_raw["disqualified"],
        "honestyIssues": audit_raw["honestyIssues"],
        "labReport": audit_raw["labReport"],
        "regulatoryAlerts": audit_raw["regulatoryAlerts"],
        "normalizedTokens": audit_raw["normalizedTokens"],
        "riskFlags": audit_raw["riskFlags"],
        "greenwashingAlerts": audit_raw["greenwashingAlerts"],
        "isFlagged": audit_raw["isFlagged"],
    }
    substitutes = find_best4_substitutes(
        db=db,
        item_id=str(product.id),
        item_name=product.name,
        category=product.subcategory,
        price_inr=product.price_inr,
        profile=profile_dict,
        subcategory=product.subcategory,
        main_category=product.main_category,
    )

    base = ProductOut.model_validate(product).model_dump()
    return ProductDetailOut(
        **base,
        audit=audit_payload,
        substitutes=substitutes,
    )
