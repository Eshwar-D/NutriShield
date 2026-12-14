"""Live Amazon India & Flipkart HTML scraping helpers powered by httpx and BeautifulSoup."""

from __future__ import annotations

import asyncio
import json
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Optional
from urllib.parse import parse_qs, quote_plus, urljoin, urlparse

import httpx
from bs4 import BeautifulSoup, Tag

from services.audit_engine import evaluate_regulatory_bans, find_independent_lab_report

BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
    "Accept-Language": "en-IN,en;q=0.9",
    "Cache-Control": "no-cache",
}

BOT_BLOCK_RE = re.compile(
    r"validateCaptcha|Robot Check|Enter the characters you see|sorry, we just need to make sure you['’]re not a robot|g-recaptcha|cf-challenge",
    re.I,
)

SKIP_PRICE_TEXT_RE = re.compile(
    r"\b(?:delivery|shipping|emi|off|save|cashback|coupon|discount|exchange|bank\s+offer|fee|protect|assured|/mo|per\s+month)\b",
    re.I,
)

CLAIM_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"sugar[-\s]*free", re.I), "Sugar-Free"),
    (re.compile(r"no\s+added\s+sugar|zero\s+sugar", re.I), "No Added Sugar"),
    (re.compile(r"100%\s*natural|all\s*natural", re.I), "100% Natural"),
    (re.compile(r"no\s+maida|maida[-\s]*free", re.I), "No Maida"),
    (re.compile(r"no\s+palm\s*oil|zero\s+palm\s*oil", re.I), "No Palm Oil"),
    (re.compile(r"preservative[-\s]*free|zero\s+preservatives?", re.I), "Preservative-Free"),
    (re.compile(r"paraben[-\s]*free", re.I), "Paraben-Free"),
    (re.compile(r"sul[fp]hate[-\s]*free|sls[-\s]*free", re.I), "Sulfate-Free"),
    (re.compile(r"fragrance[-\s]*free", re.I), "Fragrance-Free"),
    (re.compile(r"hypoallergenic", re.I), "Hypoallergenic"),
    (re.compile(r"gluten[-\s]*free", re.I), "Gluten-Free"),
    (re.compile(r"real\s+fruit", re.I), "Real Fruit"),
    (re.compile(r"\borganic\b", re.I), "Organic"),
    (re.compile(r"\bgentle\b", re.I), "Gentle"),
]


def is_supported_marketplace_url(url: str) -> tuple[bool, str]:
    """Validate URL host as Amazon India (amazon.in / amzn.in) or Flipkart (flipkart.com)."""
    try:
        parsed = urlparse(url.strip())
    except Exception:
        return False, ""

    if parsed.scheme not in {"http", "https"}:
        return False, ""

    host = (parsed.hostname or "").lower()
    if host == "amazon.in" or host.endswith(".amazon.in") or host == "amzn.in":
        return True, "Amazon India"
    if host == "flipkart.com" or host.endswith(".flipkart.com"):
        return True, "Flipkart"
    return False, ""


def _parse_inr_price(raw: Optional[str]) -> float:
    if not raw:
        return 0.0
    cleaned = re.sub(r"[^0-9.]", "", raw)
    if not cleaned:
        return 0.0
    try:
        val = float(cleaned)
    except ValueError:
        return 0.0
    return val if 0 < val < 500000 else 0.0


def _extract_rupee_from_text(text: str) -> float:
    if not text or "₹" not in text:
        return 0.0
    if SKIP_PRICE_TEXT_RE.search(text):
        return 0.0
    for m in re.finditer(r"₹\s*([0-9,]+(?:\.[0-9]{1,2})?)", text):
        val = _parse_inr_price(m.group(1))
        if val > 0:
            return val
    return 0.0


def _extract_claims(*texts: str) -> list[str]:
    combined = " ".join(t for t in texts if t)
    found: list[str] = []
    for pat, label in CLAIM_PATTERNS:
        if pat.search(combined) and label not in found:
            found.append(label)
    return found


def _upgrade_amazon_img(src: str) -> str:
    return re.sub(r"\._[^./]+_\.(jpe?g|png|webp)$", r".\1", src.strip(), flags=re.I)


def _upgrade_flipkart_img(src: str) -> str:
    return re.sub(r"/image/\d+/\d+/", "/image/832/832/", src.strip())


def infer_categories(name: str, ingredients: str, breadcrumb_text: str = "") -> tuple[str, str]:
    """Infer (main_category, subcategory) from product title, ingredients, and breadcrumbs."""
    hay = f"{name} {breadcrumb_text} {ingredients}".lower()
    if any(k in hay for k in ("shampoo", "conditioner", "hair cleanser", "scalp", "anti-dandruff")):
        return "Cosmetics & Personal Care", "Shampoos & Hair Cleansers"
    if any(k in hay for k in ("face wash", "facial cleanser", "micellar", "face cleanser")):
        return "Cosmetics & Personal Care", "Face Wash & Cleansers"
    if any(k in hay for k in ("sunscreen", "spf", "sunblock", "uv gel")):
        return "Cosmetics & Personal Care", "Sunscreens"
    if any(k in hay for k in ("moistur", "lotion", "body butter", "face cream", "night cream")):
        return "Cosmetics & Personal Care", "Moisturizers & Lotions"
    if any(k in hay for k in ("soap", "body wash", "shower gel", "bathing bar")):
        return "Cosmetics & Personal Care", "Soaps & Body Wash"
    if any(k in hay for k in ("lip balm", "lip care", "deodorant", "roll on", "antiperspirant")):
        return "Cosmetics & Personal Care", "Lip Care & Deodorants"
    if any(k in hay for k in ("aqua", "parfum", "sodium lauryl sulfate", "niacinamide", "salicylic", "dimethicone")):
        return "Cosmetics & Personal Care", "Face Wash & Cleansers"

    if any(k in hay for k in ("oats", "muesli", "corn flakes", "granola", "cereal", "porridge")):
        return "Packaged Food Items", "Breakfast & Cereals"
    if any(k in hay for k in ("chips", "namkeen", "bhujia", "makhana", "nachos", "popcorn", "mixture")):
        return "Packaged Food Items", "Snacks & Namkeen"
    if any(k in hay for k in ("biscuit", "cookie", "rusk", "wafer", "cracker")):
        return "Packaged Food Items", "Biscuits & Cookies"
    if any(k in hay for k in ("ketchup", "sauce", "peanut butter", "almond butter", "spread", "jam", "mayo")):
        return "Packaged Food Items", "Sauces, Spreads & Condiments"
    if any(k in hay for k in ("whey", "protein", "mass gainer", "creatine", "nutrition powder")):
        return "Packaged Food Items", "Protein & Nutrition"
    if any(k in hay for k in ("juice", "drink", "beverage", "tea", "coffee", "soda", "cola")):
        return "Packaged Food Items", "Beverages & Health Drinks"
    return "Packaged Food Items", "Breakfast & Cereals"


def extract_slug_keywords(url: str) -> str:
    """Extract clean readable product keywords from an Amazon or Flipkart URL path."""
    try:
        parsed = urlparse(url)
        parts = [
            seg
            for seg in parsed.path.split("/")
            if seg and seg.lower() not in {"dp", "gp", "product", "p", "s", "itm"} and not re.fullmatch(r"B0[A-Z0-9]{8}", seg, re.I)
        ]
        if parts:
            return re.sub(r"[-_+]+", " ", parts[0]).strip()
    except Exception:
        pass
    return ""


def _parse_json_ld_product(soup: BeautifulSoup) -> dict[str, Any]:
    for script in soup.select('script[type="application/ld+json"]'):
        raw = (script.string or script.get_text() or "").strip()
        if not raw:
            continue
        try:
            parsed = json.loads(raw)
        except Exception:
            continue
        items = parsed if isinstance(parsed, list) else [parsed]
        for entry in items:
            if not isinstance(entry, dict):
                continue
            if str(entry.get("@type", "")).lower() != "product":
                continue
            brand_raw = entry.get("brand")
            brand = (
                brand_raw.get("name")
                if isinstance(brand_raw, dict)
                else brand_raw
                if isinstance(brand_raw, str)
                else None
            )
            offers = entry.get("offers")
            offer = offers[0] if isinstance(offers, list) and offers else offers
            price = 0.0
            if isinstance(offer, dict):
                price = _parse_inr_price(str(offer.get("price") or offer.get("lowPrice") or ""))
            agg = entry.get("aggregateRating") or {}
            rating = None
            review_count = None
            if isinstance(agg, dict):
                try:
                    rv = float(agg.get("ratingValue") or 0)
                    if 0 < rv <= 5:
                        rating = rv
                    rc = int(str(agg.get("reviewCount") or 0))
                    if rc > 0:
                        review_count = rc
                except Exception:
                    pass
            return {
                "name": entry.get("name"),
                "brand": brand,
                "price": price,
                "rating": rating,
                "review_count": review_count,
                "description": entry.get("description") or "",
                "image": entry.get("image")[0] if isinstance(entry.get("image"), list) and entry.get("image") else entry.get("image"),
            }
    return {}


def _amazon_price_in_root(root: Tag | BeautifulSoup) -> tuple[float, float]:
    selling = 0.0
    mrp = 0.0

    for box_sel in (
        "#corePriceDisplay_desktop_feature_div",
        "#corePrice_feature_div",
        "#apex_desktop",
        "#tp_price_block_total_price_ww",
        "#centerCol",
    ):
        box = root.select_one(box_sel)
        if not box:
            continue

        for node in box.select(".a-price:not(.a-text-price)"):
            whole = node.select_one(".a-price-whole")
            if whole:
                w = re.sub(r"[^0-9]", "", whole.get_text())
                frac = node.select_one(".a-price-fraction")
                f = re.sub(r"[^0-9]", "", frac.get_text()) if frac else ""
                if w:
                    val = _parse_inr_price(f"{w}.{f}" if f else w)
                    if val > 0:
                        selling = val
                        break
            off = node.select_one(".a-offscreen")
            if off:
                val = _parse_inr_price(off.get_text())
                if val > 0:
                    selling = val
                    break

        if selling > 0:
            mrp_el = box.select_one(".a-price.a-text-price .a-offscreen, span[data-a-strike='true'] .a-offscreen")
            if mrp_el:
                mrp = _parse_inr_price(mrp_el.get_text())
            break

    if selling <= 0:
        for sel in ("#priceblock_ourprice", "#priceblock_dealprice", "#priceblock_saleprice", ".a-price:not(.a-text-price) .a-offscreen"):
            el = root.select_one(sel)
            if el:
                val = _parse_inr_price(el.get_text())
                if val > 0:
                    selling = val
                    break

    return selling, mrp if mrp > selling else 0.0


def _flipkart_price_in_root(root: Tag | BeautifulSoup, ld_price: float = 0.0) -> tuple[float, float]:
    selling = 0.0
    mrp = 0.0

    for sel in ("div.Nx9bqj.CxhGGd", "div.Nx9bqj", "div.hl05eU", "div._30jeq3._16Jk6d", "div._30jeq3", "[class*='price']"):
        for el in root.select(sel):
            if el.find_parent(["s", "del", "strike"]):
                continue
            classes = " ".join(el.get("class") or [])
            if any(bad in classes for bad in ("yRaY8j", "_3I9_wc", "_2p6lqe")):
                continue
            # Clone without crossed-out child nodes
            text_parts: list[str] = []
            for s_node in el.find_all(string=True):
                parent = s_node.parent
                if parent and (parent.name in {"s", "del", "strike"} or any(c in (parent.get("class") or []) for c in ("yRaY8j", "_3I9_wc"))):
                    continue
                text_parts.append(str(s_node))
            clean_txt = " ".join(text_parts).strip()
            if not clean_txt or SKIP_PRICE_TEXT_RE.search(clean_txt):
                continue
            val = _extract_rupee_from_text(clean_txt) if "₹" in clean_txt else _parse_inr_price(clean_txt)
            if val > 0:
                selling = val
                break
        if selling > 0:
            break

    if selling <= 0 and ld_price > 0:
        selling = ld_price

    if selling <= 0:
        for text_node in root.find_all(string=re.compile(r"₹")):
            parent = text_node.parent
            if parent and parent.name in {"s", "del", "strike", "script", "style"}:
                continue
            if parent and any(c in (parent.get("class") or []) for c in ("yRaY8j", "_3I9_wc")):
                continue
            val = _extract_rupee_from_text(str(text_node))
            if val > 0:
                selling = val
                break

    mrp_el = root.select_one(".yRaY8j, ._3I9_wc, s, del")
    if mrp_el:
        mrp_val = _extract_rupee_from_text(mrp_el.get_text()) or _parse_inr_price(mrp_el.get_text())
        if mrp_val > selling:
            mrp = mrp_val

    return selling, mrp


def parse_amazon_product_soup(html: str, final_url: str) -> dict[str, Any]:
    soup = BeautifulSoup(html, "html.parser")
    ld = _parse_json_ld_product(soup)

    title_el = soup.select_one("#productTitle") or soup.select_one("meta[property='og:title']")
    if title_el and title_el.name == "meta":
        name = (title_el.get("content") or "").strip()
    else:
        name = re.sub(r"\s+", " ", (title_el.get_text() if title_el else "") or str(ld.get("name") or "")).strip()

    byline = soup.select_one("#bylineInfo")
    brand_raw = byline.get_text().strip() if byline else str(ld.get("brand") or "")
    brand = re.sub(r"^(?:visit\s+the\s+|brand:\s*)", "", brand_raw, flags=re.I)
    brand = re.sub(r"\s+store$", "", brand, flags=re.I).strip()

    price_inr, mrp_inr = _amazon_price_in_root(soup)
    if price_inr <= 0 and ld.get("price"):
        price_inr = float(ld["price"])

    gallery: list[str] = []
    seen_imgs: set[str] = set()
    main_img = soup.select_one("#landingImage, #imgTagWrapperId img")
    if main_img:
        src = main_img.get("data-old-hires") or main_img.get("src") or ""
        if src.startswith("http"):
            hi = _upgrade_amazon_img(src)
            seen_imgs.add(hi)
            gallery.append(hi)
    for img in soup.select("#altImages img"):
        src = img.get("data-old-hires") or img.get("src") or ""
        if not src.startswith("http") or any(x in src for x in ("play-icon", "360_icon")):
            continue
        hi = _upgrade_amazon_img(src)
        if hi not in seen_imgs:
            seen_imgs.add(hi)
            gallery.append(hi)

    bullets = [re.sub(r"\s+", " ", li.get_text()).strip() for li in soup.select("#feature-bullets li")]
    claims = _extract_claims(name, *bullets)

    raw_ingredients = ""
    imp = soup.select_one("#important-information")
    if imp:
        for block in imp.select("div, p, span"):
            txt = re.sub(r"\s+", " ", block.get_text()).strip()
            if re.search(r"\bingredients?\s*:", txt, re.I) and 12 < len(txt) < 2000:
                raw_ingredients = re.sub(r"^.*?ingredients?\s*:\s*", "", txt, flags=re.I).strip()
                break
        if not raw_ingredients:
            full_imp = re.sub(r"\s+", " ", imp.get_text()).strip()
            m = re.search(r"ingredients?\s*:?\s*([^.]{8,1200})", full_imp, re.I)
            if m:
                raw_ingredients = m.group(1).strip()

    if not raw_ingredients:
        for row in soup.select("#productDetails_techSpec_section_1 tr, #detailBullets_feature_div li, table tr"):
            txt = re.sub(r"\s+", " ", row.get_text()).strip()
            if re.search(r"\b(?:ingredients?|composition)\b", txt, re.I) and len(txt) < 2000:
                cleaned = re.sub(r"^.*?\b(?:ingredients?|composition)\b\s*:?\s*", "", txt, flags=re.I).strip()
                if len(cleaned) > 4:
                    raw_ingredients = cleaned
                    break

    rating = ld.get("rating") or 4.2
    review_count = ld.get("review_count") or 0
    r_el = soup.select_one("#acrPopover .a-icon-alt")
    if r_el:
        rm = re.search(r"(\d+(?:\.\d+)?)\s+out\s+of\s+5", r_el.get_text(), re.I)
        if rm:
            rating = float(rm.group(1))
    rc_el = soup.select_one("#acrCustomerReviewText")
    if rc_el:
        digits = re.sub(r"[^0-9]", "", rc_el.get_text())
        if digits:
            review_count = int(digits)

    crumbs = " ".join(a.get_text().strip() for a in soup.select("#wayfinding-breadcrumbs_feature_div li a"))
    main_cat, subcat = infer_categories(name, raw_ingredients, crumbs)

    return {
        "name": name,
        "brand": brand or "Amazon Brand",
        "source_store": "Amazon India",
        "main_category": main_cat,
        "subcategory": subcat,
        "category": subcat,
        "price_inr": round(price_inr, 2),
        "mrp_inr": round(mrp_inr if mrp_inr > price_inr else price_inr, 2),
        "rating": rating,
        "review_count": review_count,
        "image_url": gallery[0] if gallery else "",
        "gallery_image_urls": gallery[:6],
        "store_url": final_url,
        "claims": claims,
        "raw_ingredients": raw_ingredients,
    }


def parse_flipkart_product_soup(html: str, final_url: str) -> dict[str, Any]:
    soup = BeautifulSoup(html, "html.parser")
    ld = _parse_json_ld_product(soup)

    title_el = soup.select_one("span.VU-ZEz, .VU-ZEz, .B_NuCI, h1 span, h1")
    name = re.sub(r"\s+", " ", (title_el.get_text() if title_el else "") or str(ld.get("name") or "")).strip()

    brand = str(ld.get("brand") or "").strip()
    raw_ingredients = ""

    for row in soup.select("table tr, .WJdYP6 tr, ._14cfVK tr"):
        cells = row.select("td, th")
        if len(cells) < 2:
            continue
        label = re.sub(r"\s+", " ", cells[0].get_text()).strip()
        val = re.sub(r"\s+", " ", cells[1].get_text()).strip()
        if not brand and re.fullmatch(r"brand", label, re.I):
            brand = val
        if not raw_ingredients and re.search(r"\b(?:ingredients?|composition|key\s*ingredients?|contents)\b", label, re.I):
            raw_ingredients = val

    if not brand:
        b_el = soup.select_one(".mEh187, ._2WkVRV")
        if b_el:
            brand = b_el.get_text().strip()

    if not raw_ingredients:
        desc_el = soup.select_one(".yN\\+eNk, ._1mXcCf, .X3BRps")
        desc = (desc_el.get_text() if desc_el else "") or str(ld.get("description") or "")
        m = re.search(r"(?:ingredients?|composition)\s*[:\-]\s*([^.\n]{8,300})", desc, re.I)
        if m:
            raw_ingredients = m.group(1).strip()

    price_inr, mrp_inr = _flipkart_price_in_root(soup, float(ld.get("price") or 0.0))

    gallery: list[str] = []
    seen_imgs: set[str] = set()
    for img in soup.select("img[src*='rukminim'], ul.ZqtVYK img, img.DByuf4"):
        src = img.get("src") or img.get("data-src") or ""
        if not src.startswith("http"):
            continue
        hi = _upgrade_flipkart_img(src)
        if hi not in seen_imgs:
            seen_imgs.add(hi)
            gallery.append(hi)
    if ld.get("image") and isinstance(ld["image"], str) and ld["image"].startswith("http"):
        hi = _upgrade_flipkart_img(ld["image"])
        if hi not in seen_imgs:
            gallery.insert(0, hi)

    highlights = [li.get_text().strip() for li in soup.select("._21Ahn-, .xFVion li, ._2418kt li")]
    claims = _extract_claims(name, *highlights)

    rating = ld.get("rating") or 4.2
    r_el = soup.select_one(".XQDdHH, ._3LWZlK")
    if r_el:
        try:
            rv = float(r_el.get_text().strip())
            if 0 < rv <= 5:
                rating = rv
        except ValueError:
            pass

    crumbs = " ".join(a.get_text().strip() for a in soup.select(".r2CdBx a, ._2whKao"))
    main_cat, subcat = infer_categories(name, raw_ingredients, crumbs)

    return {
        "name": name,
        "brand": brand or "Flipkart Brand",
        "source_store": "Flipkart",
        "main_category": main_cat,
        "subcategory": subcat,
        "category": subcat,
        "price_inr": round(price_inr, 2),
        "mrp_inr": round(mrp_inr if mrp_inr > price_inr else price_inr, 2),
        "rating": rating,
        "review_count": ld.get("review_count") or 0,
        "image_url": gallery[0] if gallery else "",
        "gallery_image_urls": gallery[:6],
        "store_url": final_url,
        "claims": claims,
        "raw_ingredients": raw_ingredients,
    }


def fetch_and_parse_marketplace_url(url: str) -> tuple[Optional[dict[str, Any]], bool, str]:
    """Fetch live marketplace product HTML and parse via BeautifulSoup.

    Returns (parsed_product_or_None, is_bot_blocked, store_label).
    """
    valid, store_label = is_supported_marketplace_url(url)
    if not valid:
        raise ValueError("URL must belong to amazon.in, amzn.in, or flipkart.com.")

    with httpx.Client(timeout=8.0, follow_redirects=True, headers=BROWSER_HEADERS) as client:
        resp = client.get(url.strip())
        final_url = str(resp.url)
        html = resp.text or ""
        if resp.status_code in {403, 429, 503} or BOT_BLOCK_RE.search(html):
            return None, True, store_label
        if not resp.is_success:
            return None, False, store_label

    _, resolved_store = is_supported_marketplace_url(final_url)
    effective_store = resolved_store or store_label
    parsed = (
        parse_flipkart_product_soup(html, final_url)
        if effective_store == "Flipkart"
        else parse_amazon_product_soup(html, final_url)
    )
    if not parsed.get("name"):
        return None, False, effective_store
    return parsed, False, effective_store


def estimate_quick_title_clean_score(name: str, brand: str = "") -> int:
    """Fast heuristic clean-label preview for live search cards missing full ingredients."""
    score = 84
    if evaluate_regulatory_bans(name):
        return 25
    if find_independent_lab_report(name, brand):
        score += 10
    lower = name.lower()
    if any(w in lower for w in ("sugar-free", "sugar free", "instant masala", "flavored", "flavour")):
        score -= 10
    if any(w in lower for w in ("100%", "pure", "organic", "cold pressed", "sulfate-free", "sulphate-free")):
        score += 6
    return max(0, min(100, score))


def _parse_amazon_search_html(html: str) -> list[dict[str, Any]]:
    soup = BeautifulSoup(html, "html.parser")
    results: list[dict[str, Any]] = []
    seen: set[str] = set()
    for card in soup.select(".s-result-item[data-asin]"):
        asin = (card.get("data-asin") or "").strip().upper()
        if not re.fullmatch(r"[A-Z0-9]{10}", asin) or asin in seen:
            continue
        title_el = card.select_one("h2 a span, h2 span, h2")
        title = re.sub(r"\s+", " ", title_el.get_text()).strip() if title_el else ""
        if not title:
            continue
        price, mrp = _amazon_price_in_root(card)
        if price <= 0:
            continue
        img_el = card.select_one("img.s-image")
        img_url = img_el.get("src", "").strip() if img_el else ""
        rating = 4.2
        r_el = card.select_one(".a-icon-alt")
        if r_el:
            rm = re.search(r"(\d+(?:\.\d+)?)\s+out\s+of\s+5", r_el.get_text(), re.I)
            if rm:
                rating = float(rm.group(1))
        main_cat, subcat = infer_categories(title, "")
        brand_guess = title.split()[0] if title else "Amazon Brand"
        lab = find_independent_lab_report(title, brand_guess)
        seen.add(asin)
        product_url = f"https://www.amazon.in/dp/{asin}"
        results.append(
            {
                "id": f"amz-{asin}",
                "source": "live",
                "is_external_web": True,
                "web_source": "Amazon.in Live",
                "main_category": main_cat,
                "subcategory": subcat,
                "category": subcat,
                "name": title,
                "brand": brand_guess,
                "source_store": "Amazon India",
                "price_inr": round(price, 2),
                "mrp_inr": round(mrp if mrp > price else price, 2),
                "rating": rating,
                "review_count": 0,
                "image_url": img_url,
                "store_url": product_url,
                "amazon_url": product_url,
                "flipkart_url": f"https://www.flipkart.com/search?q={quote_plus(title)}",
                "claims": _extract_claims(title),
                "raw_ingredients": "",
                "lab_report_source": lab["reportSource"] if lab else None,
                "estimated_clean_label_score": estimate_quick_title_clean_score(title, brand_guess),
            }
        )
        if len(results) >= 12:
            break
    return results


def _scrape_amazon_search(query: str) -> list[dict[str, Any]]:
    search_url = f"https://www.amazon.in/s?k={quote_plus(query)}"
    try:
        with httpx.Client(timeout=5.0, follow_redirects=True, headers=BROWSER_HEADERS) as client:
            resp = client.get(search_url)
            html = resp.text or ""
            if not resp.is_success or BOT_BLOCK_RE.search(html):
                return []
    except Exception:
        return []
    return _parse_amazon_search_html(html)


def _parse_flipkart_search_html(html: str) -> list[dict[str, Any]]:
    soup = BeautifulSoup(html, "html.parser")
    results: list[dict[str, Any]] = []
    seen: set[str] = set()
    for card in soup.select("[data-id], div._1AtVbE, .slAVV4, .tUxRFH, ._75nlfW"):
        link = card.select_one('a[href*="/p/"]')
        if not link:
            continue
        href = (link.get("href") or "").strip()
        if not href:
            continue
        full_url = urljoin("https://www.flipkart.com", href)
        pid_m = re.search(r"pid=([a-zA-Z0-9]+)", full_url) or re.search(r"/p/([a-zA-Z0-9]+)", full_url)
        item_id = (card.get("data-id") or (pid_m.group(1) if pid_m else "")).strip()
        if not item_id or item_id in seen:
            continue

        title_el = card.select_one(".wjcEIp, .KzDlHZ, .WKTcLC, a[title]")
        title = re.sub(
            r"\s+",
            " ",
            (title_el.get("title") or title_el.get_text()) if title_el else (link.get("title") or link.get_text()),
        ).strip()
        if len(title) < 3:
            continue
        price, mrp = _flipkart_price_in_root(card)
        if price <= 0:
            continue
        img_el = card.select_one("img[src*='rukminim'], img")
        img_url = _upgrade_flipkart_img(img_el.get("src") or img_el.get("data-src") or "") if img_el else ""
        rating = 4.2
        r_el = card.select_one(".XQDdHH, ._3LWZlK")
        if r_el:
            try:
                rv = float(r_el.get_text().strip())
                if 0 < rv <= 5:
                    rating = rv
            except ValueError:
                pass
        main_cat, subcat = infer_categories(title, "")
        brand_guess = title.split()[0] if title else "Flipkart Brand"
        lab = find_independent_lab_report(title, brand_guess)
        seen.add(item_id)
        results.append(
            {
                "id": f"fk-{item_id}",
                "source": "live",
                "is_external_web": True,
                "web_source": "Flipkart Live",
                "main_category": main_cat,
                "subcategory": subcat,
                "category": subcat,
                "name": title,
                "brand": brand_guess,
                "source_store": "Flipkart",
                "price_inr": round(price, 2),
                "mrp_inr": round(mrp if mrp > price else price, 2),
                "rating": rating,
                "review_count": 0,
                "image_url": img_url,
                "store_url": full_url,
                "amazon_url": f"https://www.amazon.in/s?k={quote_plus(title)}",
                "flipkart_url": full_url,
                "claims": _extract_claims(title),
                "raw_ingredients": "",
                "lab_report_source": lab["reportSource"] if lab else None,
                "estimated_clean_label_score": estimate_quick_title_clean_score(title, brand_guess),
            }
        )
        if len(results) >= 12:
            break
    return results


def _scrape_flipkart_search(query: str) -> list[dict[str, Any]]:
    search_url = f"https://www.flipkart.com/search?q={quote_plus(query)}"
    try:
        with httpx.Client(timeout=5.0, follow_redirects=True, headers=BROWSER_HEADERS) as client:
            resp = client.get(search_url)
            html = resp.text or ""
            if not resp.is_success or BOT_BLOCK_RE.search(html):
                return []
    except Exception:
        return []
    return _parse_flipkart_search_html(html)


async def _fetch_open_facts_catalog_async(
    api_url: str,
    query: str,
    page_size: int,
    source_label: str,
    default_store: str,
    force_cosmetic_fallback: bool = False,
) -> list[dict[str, Any]]:
    try:
        async with httpx.AsyncClient(timeout=6.0, follow_redirects=True, headers=BROWSER_HEADERS) as client:
            resp = await client.get(
                api_url,
                params={
                    "search_terms": query,
                    "search_simple": 1,
                    "action": "process",
                    "json": 1,
                    "page_size": page_size,
                },
            )
            if not resp.is_success:
                return []
            payload = resp.json()
    except Exception:
        return []

    items: list[dict[str, Any]] = []
    for idx, prod in enumerate(payload.get("products") or []):
        name = (prod.get("product_name_en") or prod.get("product_name") or "").strip()
        if len(name) < 3:
            continue
        brands_raw = (prod.get("brands") or "").strip()
        brand = brands_raw.split(",")[0].strip() if brands_raw else name.split()[0]
        img_url = (
            prod.get("image_front_url")
            or prod.get("image_url")
            or prod.get("image_front_small_url")
            or ""
        ).strip()
        raw_ing = (prod.get("ingredients_text_en") or prod.get("ingredients_text") or "").strip()
        cats_text = f"{name} {prod.get('categories', '')}"
        main_cat, subcat = infer_categories(cats_text, raw_ing)
        if force_cosmetic_fallback and main_cat == "Packaged Food Items" and "cosmetic" not in cats_text.lower():
            main_cat = "Cosmetics & Personal Care"
            subcat = "Face Wash & Cleansers"
        barcode = str(prod.get("code") or prod.get("_id") or idx)
        amazon_link = f"https://www.amazon.in/s?k={quote_plus(f'{brand} {name}'.strip())}"
        flipkart_link = f"https://www.flipkart.com/search?q={quote_plus(f'{brand} {name}'.strip())}"
        lab = find_independent_lab_report(name, brand)
        items.append(
            {
                "id": f"off-{source_label[:3].lower()}-{barcode}",
                "source": "live",
                "is_external_web": True,
                "web_source": source_label,
                "main_category": main_cat,
                "subcategory": subcat,
                "category": subcat,
                "name": name,
                "brand": brand,
                "source_store": default_store,
                "price_inr": 0.0,
                "mrp_inr": 0.0,
                "rating": 4.2,
                "review_count": 0,
                "image_url": img_url,
                "store_url": amazon_link if default_store == "Amazon India" else flipkart_link,
                "amazon_url": amazon_link,
                "flipkart_url": flipkart_link,
                "claims": _extract_claims(name),
                "raw_ingredients": raw_ing,
                "lab_report_source": lab["reportSource"] if lab else None,
                "estimated_clean_label_score": estimate_quick_title_clean_score(name, brand),
            }
        )
    return items


def _unwrap_ddg_url(raw_href: str) -> str:
    if not raw_href:
        return ""
    if "uddg=" in raw_href:
        try:
            parsed = urlparse(raw_href)
            qs = parse_qs(parsed.query)
            if qs.get("uddg"):
                return qs["uddg"][0]
        except Exception:
            pass
    return raw_href


def _clean_ddg_title(raw_title: str) -> str:
    cleaned = re.sub(r"^Amazon\.in:\s*Buy\s+", "", raw_title.strip(), flags=re.I)
    cleaned = re.sub(r"^Buy\s+", "", cleaned, flags=re.I)
    cleaned = re.sub(r"\s*[-|:]\s*(?:Amazon\.in|Flipkart\.com).*$", "", cleaned, flags=re.I)
    cleaned = re.sub(r"\s+Online\s+at\s+Best\s+Price.*$", "", cleaned, flags=re.I)
    return re.sub(r"\s+", " ", cleaned).strip(" :-|")


async def _fetch_ddg_site_async(query: str, site_expr: str, store_name: str) -> list[dict[str, Any]]:
    url = "https://html.duckduckgo.com/html/"
    try:
        async with httpx.AsyncClient(timeout=6.0, follow_redirects=True, headers=BROWSER_HEADERS) as client:
            resp = await client.get(url, params={"q": f"{site_expr} {query}"})
            html = resp.text or ""
            if not resp.is_success:
                return []
    except Exception:
        return []

    soup = BeautifulSoup(html, "html.parser")
    results: list[dict[str, Any]] = []
    seen_urls: set[str] = set()
    for block in soup.select(".result"):
        link_el = block.select_one("a.result__a")
        if not link_el:
            continue
        target_url = _unwrap_ddg_url((link_el.get("href") or "").strip())
        if not target_url.startswith("http"):
            continue
        if store_name == "Amazon India" and not re.search(r"amazon\.in/(?:.+/)?(?:dp|gp/product)/", target_url, re.I):
            continue
        if store_name == "Flipkart" and not re.search(r"flipkart\.com/.+/(?:p/|pid=)", target_url, re.I):
            continue
        if target_url in seen_urls:
            continue
        seen_urls.add(target_url)

        title = _clean_ddg_title(link_el.get_text(" ", strip=True))
        if len(title) < 4:
            continue
        snippet_el = block.select_one(".result__snippet")
        snippet = snippet_el.get_text(" ", strip=True) if snippet_el else ""
        price = _extract_rupee_from_text(f"{title} {snippet}")
        main_cat, subcat = infer_categories(f"{title} {snippet}", "")
        brand_guess = title.split()[0] if title else store_name
        lab = find_independent_lab_report(title, brand_guess)
        slug_id = re.sub(r"[^a-zA-Z0-9]", "", target_url[-16:])
        results.append(
            {
                "id": f"ddg-{'amz' if store_name == 'Amazon India' else 'fk'}-{slug_id}",
                "source": "live",
                "is_external_web": True,
                "web_source": f"{store_name} Web Index",
                "main_category": main_cat,
                "subcategory": subcat,
                "category": subcat,
                "name": title,
                "brand": brand_guess,
                "source_store": store_name,
                "price_inr": round(price, 2) if price > 0 else 0.0,
                "mrp_inr": round(price, 2) if price > 0 else 0.0,
                "rating": 4.2,
                "review_count": 0,
                "image_url": "",
                "store_url": target_url,
                "amazon_url": target_url if store_name == "Amazon India" else f"https://www.amazon.in/s?k={quote_plus(title)}",
                "flipkart_url": target_url if store_name == "Flipkart" else f"https://www.flipkart.com/search?q={quote_plus(title)}",
                "claims": _extract_claims(title),
                "raw_ingredients": "",
                "lab_report_source": lab["reportSource"] if lab else None,
                "estimated_clean_label_score": estimate_quick_title_clean_score(title, brand_guess),
            }
        )
        if len(results) >= 6:
            break
    return results


async def _async_scrape_marketplace(url: str, parser: Any) -> list[dict[str, Any]]:
    try:
        async with httpx.AsyncClient(timeout=6.0, follow_redirects=True, headers=BROWSER_HEADERS) as client:
            resp = await client.get(url)
            html = resp.text or ""
            if not resp.is_success or BOT_BLOCK_RE.search(html):
                return []
        return parser(html)
    except Exception:
        return []


async def fetch_live_internet_search_async(query: str, store: str = "all") -> list[dict[str, Any]]:
    """Run parallel 3-tier external search: Open Food/Beauty Facts + Direct Marketplace + DuckDuckGo Web Index."""
    norm_store = (store or "all").strip().lower()
    want_amazon = norm_store in {"all", "all stores", "amazon", "amazon india", "amazon.in"}
    want_flipkart = norm_store in {"all", "all stores", "flipkart"}

    tasks = [
        _fetch_open_facts_catalog_async(
            "https://in.openfoodfacts.org/cgi/search.pl",
            query,
            8,
            "Open Food Facts",
            "Flipkart" if (want_flipkart and not want_amazon) else "Amazon India",
            False,
        ),
        _fetch_open_facts_catalog_async(
            "https://world.openbeautyfacts.org/cgi/search.pl",
            query,
            6,
            "Open Beauty Facts",
            "Flipkart" if (want_flipkart and not want_amazon) else "Amazon India",
            True,
        ),
    ]

    if want_amazon:
        tasks.append(
            _async_scrape_marketplace(
                f"https://www.amazon.in/s?k={quote_plus(query)}",
                _parse_amazon_search_html,
            )
        )
        tasks.append(_fetch_ddg_site_async(query, "site:amazon.in/dp", "Amazon India"))

    if want_flipkart:
        tasks.append(
            _async_scrape_marketplace(
                f"https://www.flipkart.com/search?q={quote_plus(query)}",
                _parse_flipkart_search_html,
            )
        )
        tasks.append(_fetch_ddg_site_async(query, "site:flipkart.com", "Flipkart"))

    gathered = await asyncio.gather(*tasks, return_exceptions=True)
    # Order: [OFF, OBF, (Amz direct, Amz DDG)?, (Fk direct, Fk DDG)?]
    # Prefer direct marketplace hits (with INR prices + thumbnails), then OFF/OBF (rich ingredients + photos), then DDG index
    ordered: list[dict[str, Any]] = []
    direct_and_ddg: list[dict[str, Any]] = []
    open_facts_hits: list[dict[str, Any]] = []

    for idx, chunk in enumerate(gathered):
        if isinstance(chunk, Exception) or not isinstance(chunk, list):
            continue
        if idx < 2:
            open_facts_hits.extend(chunk)
        else:
            direct_and_ddg.extend(chunk)

    direct_first = [x for x in direct_and_ddg if "Live" in str(x.get("web_source", ""))]
    ddg_rest = [x for x in direct_and_ddg if "Web Index" in str(x.get("web_source", ""))]
    ordered.extend(direct_first)
    ordered.extend(open_facts_hits)
    ordered.extend(ddg_rest)
    return ordered


def fetch_live_marketplace_search(query: str, store: str = "all") -> list[dict[str, Any]]:
    """Fetch live Amazon.in and/or Flipkart search results concurrently (5s timeout)."""
    norm_store = (store or "all").strip().lower()
    want_amazon = norm_store in {"all", "all stores", "amazon", "amazon india", "amazon.in"}
    want_flipkart = norm_store in {"all", "all stores", "flipkart"}

    results: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = []
        if want_amazon:
            futures.append(pool.submit(_scrape_amazon_search, query))
        if want_flipkart:
            futures.append(pool.submit(_scrape_flipkart_search, query))
        for fut in futures:
            try:
                results.extend(fut.result())
            except Exception:
                continue
    return results
