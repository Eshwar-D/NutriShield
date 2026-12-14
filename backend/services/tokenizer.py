"""Ingredient tokenization and FSSAI INS / EU E-number normalization."""

import re

CANONICAL_CODE_MAP: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b(?:ins|e)[\s\-]*171\b|\btitanium\s+dioxide\b|\bci\s*77891\b", re.I), "INS 171 / Titanium Dioxide"),
    (re.compile(r"\b(?:ins|e)[\s\-]*924\b|\bpotassium\s+bromate\b", re.I), "INS 924 / Potassium Bromate"),
    (re.compile(r"\b(?:ins|e)[\s\-]*102\b|\btartrazine\b|\bfd&c\s+yellow\s*#?5\b", re.I), "INS 102 / Tartrazine"),
    (re.compile(r"\b(?:ins|e)[\s\-]*110\b|\bsunset\s+yellow\b|\bfd&c\s+yellow\s*#?6\b", re.I), "INS 110 / Sunset Yellow"),
    (re.compile(r"\b(?:ins|e)[\s\-]*122\b|\bcarmoisine\b|\bazorubine\b", re.I), "INS 122 / Carmoisine"),
    (re.compile(r"\b(?:ins|e)[\s\-]*129\b|\ballura\s+red\b|\b(?:fd&c\s+)?red\s*#?40\b", re.I), "INS 129 / Allura Red"),
    (re.compile(r"\b(?:ins|e)[\s\-]*211\b|\bsodium\s+benzoate\b", re.I), "INS 211 / Sodium Benzoate"),
    (re.compile(r"\b(?:ins|e)[\s\-]*202\b|\bpotassium\s+sorbate\b", re.I), "INS 202 / Potassium Sorbate"),
    (re.compile(r"\b(?:ins|e)[\s\-]*22[0-8]\b|\bsodium\s+metabisulfite\b|\bsulp?hites?\b", re.I), "INS 220-228 / Sulfites"),
    (re.compile(r"\b(?:ins|e)[\s\-]*319\b|\btbhq\b|\btert[\-\s]*butylhydroquinone\b", re.I), "INS 319 / TBHQ"),
    (re.compile(r"\b(?:ins|e)[\s\-]*320\b|\bbutylated\s+hydroxyanisole\b|\bbha\b", re.I), "INS 320 / BHA"),
    (re.compile(r"\b(?:ins|e)[\s\-]*321\b|\bbutylated\s+hydroxytoluene\b|\bbht\b", re.I), "INS 321 / BHT"),
    (re.compile(r"\b(?:ins|e)[\s\-]*443\b|\bbrominated\s+vegetable\s+oil\b|\bbvo\b", re.I), "INS 443 / BVO"),
    (re.compile(r"\b(?:ins|e)[\s\-]*621\b|\bmonosodium\s+glutamate\b|\bmsg\b", re.I), "INS 621 / Monosodium Glutamate"),
    (re.compile(r"\b(?:ins|e)[\s\-]*635\b", re.I), "INS 635 / Disodium Ribonucleotides"),
    (re.compile(r"\b(?:ins|e)[\s\-]*150[a-d]?\b|\bcaramel\s+colou?r\b", re.I), "INS 150 / Caramel Color"),
    (re.compile(r"\b(?:ins|e)[\s\-]*330\b|\bcitric\s+acid\b", re.I), "INS 330 / Citric Acid"),
    (re.compile(r"\bsodium\s+lauryl\s+sulfate\b|\bsls\b", re.I), "Sodium Lauryl Sulfate (SLS)"),
    (re.compile(r"\bsodium\s+laureth\s+sulfate\b|\bsles\b", re.I), "Sodium Laureth Sulfate (SLES)"),
    (re.compile(r"\bpropylparaben\b", re.I), "Propylparaben"),
    (re.compile(r"\bbutylparaben\b", re.I), "Butylparaben"),
    (re.compile(r"\bmethylparaben\b", re.I), "Methylparaben"),
    (re.compile(r"\btriclosan\b", re.I), "Triclosan"),
    (re.compile(r"\bmaltodextrin\b", re.I), "Maltodextrin"),
    (re.compile(r"\bhigh[\-\s]*fructose\s+corn\s+syrup\b|\bhfcs\b", re.I), "High-Fructose Corn Syrup (HFCS)"),
    (re.compile(r"\bpartially\s+hydrogenated\b|\bhydrogenated\s+vegetable\s+oil\b|\bvanaspati\b", re.I), "Hydrogenated Vegetable Oil (Trans Fat)"),
    (re.compile(r"\brefined\s+palmolein\b|\bpalmolein\b|\bpalm\s+oil\b", re.I), "Refined Palmolein / Palm Oil"),
    (re.compile(r"\bparfum\b|\bfragrance\b", re.I), "Parfum / Fragrance"),
    (re.compile(r"\bartificial\s+(?:[a-z]+\s+)*flavou?r(?:ing)?\b", re.I), "Artificial Flavouring"),
]

HEADER_PREFIX_RE = re.compile(
    r"^(?:ingredients|composition|contains|active\s+ingredients)\s*[:\-]\s*",
    re.I,
)
GENERIC_CODE_RE = re.compile(r"\b(ins|e)[\s\-]*(\d{3,4}[a-z]?)\b", re.I)


def strip_label_headers(raw_text: str) -> str:
    """Extract the ingredient segment when OCR text includes a title header."""
    cleaned = raw_text.replace("\n", " ").strip()
    match = re.search(r"\bingredients\s*[:\-]\s*(.+)", cleaned, re.I)
    if match:
        return HEADER_PREFIX_RE.sub("", match.group(1)).strip()
    return HEADER_PREFIX_RE.sub("", cleaned).strip()


def split_top_level_ingredients(text: str) -> list[str]:
    """Split an ingredient string by commas/semicolons while preserving nested parentheses."""
    tokens: list[str] = []
    current: list[str] = []
    depth = 0

    for ch in text:
        if ch == "(":
            depth += 1
            current.append(ch)
        elif ch == ")":
            if depth > 0:
                depth -= 1
            current.append(ch)
        elif ch in {",", ";", "•", "|"} and depth == 0:
            segment = "".join(current).strip(" .\t\r\n")
            if segment:
                tokens.append(segment)
            current = []
        else:
            current.append(ch)

    tail = "".join(current).strip(" .\t\r\n")
    if tail:
        tokens.append(tail)
    return tokens


def normalize_token(token: str) -> str:
    """Normalize an individual token into canonical chemical/additive form."""
    cleaned = HEADER_PREFIX_RE.sub("", token).strip(" .\t\r\n")
    if not cleaned:
        return ""

    for pattern, canonical in CANONICAL_CODE_MAP:
        if pattern.search(cleaned):
            return canonical

    code_match = GENERIC_CODE_RE.search(cleaned)
    if code_match:
        return f"INS {code_match.group(2).upper()}"

    return re.sub(r"\s+", " ", cleaned)


def tokenize_ingredient_list(raw_text: str) -> dict[str, list[str]]:
    """Return both raw extracted chunks and deduplicated normalized tokens."""
    if not raw_text or not raw_text.strip():
        return {"extracted_tokens": [], "normalized_tokens": []}

    body = strip_label_headers(raw_text)
    raw_chunks = split_top_level_ingredients(body)

    extracted_tokens: list[str] = []
    normalized_tokens: list[str] = []
    seen_norm: set[str] = set()

    for chunk in raw_chunks:
        chunk_clean = re.sub(r"\s+", " ", chunk).strip()
        if not chunk_clean:
            continue
        extracted_tokens.append(chunk_clean)

        norm = normalize_token(chunk_clean)
        if norm and norm.lower() not in seen_norm:
            seen_norm.add(norm.lower())
            normalized_tokens.append(norm)

        # Also extract any embedded canonical INS/chemical matches inside parenthetical lists
        for pattern, canonical in CANONICAL_CODE_MAP:
            if pattern.search(chunk_clean) and canonical.lower() not in seen_norm:
                seen_norm.add(canonical.lower())
                normalized_tokens.append(canonical)

    return {
        "extracted_tokens": extracted_tokens,
        "normalized_tokens": normalized_tokens,
    }
