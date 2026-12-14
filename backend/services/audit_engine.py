"""Deterministic biological risk, regulatory ban, lab-test, and Clean-Label scoring engine."""

import re
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from models import Product
from services.tokenizer import tokenize_ingredient_list

REGULATORY_DATABASE: list[dict[str, Any]] = [
    {
        "id": "titanium_dioxide",
        "canonicalName": "Titanium Dioxide",
        "codeLabel": "INS 171",
        "patterns": [re.compile(r"\bins[\s-]*171\b|\be[\s-]*171\b|\btitanium\s+dioxide\b|\bci\s*77891\b", re.I)],
        "banLevel": "banned_restricted",
        "badgeText": "BANNED IN EU / US RESTRICTED",
        "jurisdictions": ["EU (EFSA)", "France", "Switzerland"],
        "rationale": "Banned as a food additive in the EU (EFSA 2021) because genotoxicity and nanoparticle DNA damage concerns could not be ruled out.",
    },
    {
        "id": "potassium_bromate",
        "canonicalName": "Potassium Bromate",
        "codeLabel": "INS 924",
        "patterns": [re.compile(r"\bins[\s-]*924\b|\be[\s-]*924\b|\bpotassium\s+bromate\b", re.I)],
        "banLevel": "banned_restricted",
        "badgeText": "BANNED IN EU / US RESTRICTED",
        "jurisdictions": ["EU", "UK", "Canada", "Brazil", "China"],
        "rationale": "Classified as a possible human carcinogen (IARC Group 2B); banned across EU, UK, and Canada.",
    },
    {
        "id": "tartrazine",
        "canonicalName": "Tartrazine",
        "codeLabel": "INS 102",
        "patterns": [re.compile(r"\bins[\s-]*102\b|\be[\s-]*102\b|\btartrazine\b|\bfd&c\s+yellow\s*#?5\b", re.I)],
        "banLevel": "banned_restricted",
        "badgeText": "BANNED IN EU / US RESTRICTED",
        "jurisdictions": ["EU (Mandatory Warning)", "Norway", "Austria"],
        "rationale": "Requires mandatory EU warning ('may have an adverse effect on activity and attention in children'); linked to hyperactivity.",
    },
    {
        "id": "sunset_yellow",
        "canonicalName": "Sunset Yellow FCF",
        "codeLabel": "INS 110",
        "patterns": [re.compile(r"\bins[\s-]*110\b|\be[\s-]*110\b|\bsunset\s+yellow\b|\bfd&c\s+yellow\s*#?6\b", re.I)],
        "banLevel": "banned_restricted",
        "badgeText": "BANNED IN EU / US RESTRICTED",
        "jurisdictions": ["EU (Mandatory Warning)", "Norway", "Finland"],
        "rationale": "Carries mandatory EU child neurobehavioral warning label and faces strict Nordic restrictions.",
    },
    {
        "id": "carmoisine",
        "canonicalName": "Carmoisine (Azorubine)",
        "codeLabel": "INS 122",
        "patterns": [re.compile(r"\bins[\s-]*122\b|\be[\s-]*122\b|\bcarmoisine\b|\bazorubine\b", re.I)],
        "banLevel": "banned_restricted",
        "badgeText": "BANNED IN EU / US RESTRICTED",
        "jurisdictions": ["US (FDA Unapproved)", "EU (Mandatory Warning)", "Japan", "Norway"],
        "rationale": "Not approved for food use by US FDA and Japan; carries mandatory EU child hyperactivity warning labeling.",
    },
    {
        "id": "allura_red",
        "canonicalName": "Allura Red AC",
        "codeLabel": "INS 129",
        "patterns": [re.compile(r"\bins[\s-]*129\b|\be[\s-]*129\b|\ballura\s+red\b|\b(?:fd&c\s+)?red\s*#?40\b", re.I)],
        "banLevel": "banned_restricted",
        "badgeText": "BANNED IN EU / US RESTRICTED",
        "jurisdictions": ["EU (Mandatory Warning)", "Denmark", "Belgium", "Switzerland"],
        "rationale": "Carries mandatory EU warning for adverse effects on children's attention and activity; restricted in multiple European states.",
    },
    {
        "id": "bha_bht",
        "canonicalName": "BHA / BHT Antioxidants",
        "codeLabel": "INS 320 / 321",
        "patterns": [re.compile(r"\bins[\s-]*32[01]\b|\be[\s-]*32[01]\b|\bbutylated\s+hydroxy(?:anisole|toluene)\b|\bbha\b|\bbht\b", re.I)],
        "banLevel": "banned_restricted",
        "badgeText": "BANNED IN EU / US RESTRICTED",
        "jurisdictions": ["EU (Restricted)", "California Prop 65", "Japan"],
        "rationale": "Listed under California Prop 65 for carcinogenicity (BHA) and flagged in EU evaluations for endocrine-disrupting potential.",
    },
    {
        "id": "bvo",
        "canonicalName": "Brominated Vegetable Oil (BVO)",
        "codeLabel": "INS 443",
        "patterns": [re.compile(r"\bbrominated\s+vegetable\s+oil\b|\bbvo\b|\bins[\s-]*443\b|\be[\s-]*443\b", re.I)],
        "banLevel": "banned_restricted",
        "badgeText": "BANNED IN EU / US RESTRICTED",
        "jurisdictions": ["US (FDA Revoked)", "EU", "UK", "Japan"],
        "rationale": "Revoked by US FDA and banned in EU/Japan due to bromine bioaccumulation and thyroid/neurological toxicity.",
    },
    {
        "id": "propyl_butyl_paraben",
        "canonicalName": "Propylparaben / Butylparaben",
        "codeLabel": "E216",
        "patterns": [re.compile(r"\b(?:propyl|butyl|isobutyl|isopropyl)paraben\b|\bins[\s-]*216\b|\be[\s-]*216\b", re.I)],
        "banLevel": "banned_restricted",
        "badgeText": "BANNED IN EU / US RESTRICTED",
        "jurisdictions": ["EU (Food Banned / Cosmetics Restricted)", "Denmark"],
        "rationale": "Propylparaben was removed from EU food use (E216) and long-chain parabens are strictly restricted in EU cosmetics for endocrine disruption.",
    },
    {
        "id": "triclosan",
        "canonicalName": "Triclosan",
        "codeLabel": "TCS",
        "patterns": [re.compile(r"\btriclosan\b", re.I)],
        "banLevel": "banned_restricted",
        "badgeText": "BANNED IN EU / US RESTRICTED",
        "jurisdictions": ["US (FDA Consumer Wash Ban)", "EU (Restricted)"],
        "rationale": "Banned by US FDA in OTC consumer washes and restricted in EU due to thyroid hormone disruption and antimicrobial resistance.",
    },
    {
        "id": "hydrogenated_oil",
        "canonicalName": "Hydrogenated Vegetable Oil (Trans Fats)",
        "codeLabel": "Trans Fat",
        "patterns": [re.compile(r"\bpartially\s+hydrogenated\b|\bhydrogenated\s+vegetable\s+oil\b|\bvanaspati\b|\btrans\s*fats?\b", re.I)],
        "banLevel": "banned_restricted",
        "badgeText": "BANNED IN EU / US RESTRICTED",
        "jurisdictions": ["US (FDA PHO Ban)", "EU (2% Cap)", "WHO Eliminate"],
        "rationale": "Industrial partially hydrogenated oils are banned in the US and capped in the EU due to cardiovascular disease risk.",
    },
    {
        "id": "refined_palmolein",
        "canonicalName": "Refined Palmolein Oil",
        "codeLabel": "Palm Oil",
        "patterns": [re.compile(r"\brefined\s+palmolein\b|\bpalmolein\b|\brefined\s+palm\s+oil\b|\bpalm\s+oil\b", re.I)],
        "banLevel": "scrutiny",
        "badgeText": "CLEAN-LABEL SCRUTINY",
        "jurisdictions": ["EFSA 3-MCPD Scrutiny"],
        "rationale": "High-temperature refining of palmolein generates 3-MCPD and glycidyl esters scrutinized by EFSA alongside saturated fat load.",
    },
    {
        "id": "maltodextrin_scrutiny",
        "canonicalName": "Maltodextrin",
        "codeLabel": "GI 110",
        "patterns": [re.compile(r"\bmaltodextrin\b", re.I)],
        "banLevel": "scrutiny",
        "badgeText": "CLEAN-LABEL SCRUTINY",
        "jurisdictions": ["Metabolic / Clean-Label Scrutiny"],
        "rationale": "Ultra-processed starch filler (Glycemic Index ~110) linked to rapid postprandial glucose spikes.",
    },
    {
        "id": "hfcs_scrutiny",
        "canonicalName": "High-Fructose Corn Syrup (HFCS)",
        "codeLabel": "HFCS",
        "patterns": [re.compile(r"\bhigh[-\s]*fructose\s+corn\s+syrup\b|\bhfcs\b|\bcorn\s+syrup\s+solids\b", re.I)],
        "banLevel": "scrutiny",
        "badgeText": "CLEAN-LABEL SCRUTINY",
        "jurisdictions": ["Metabolic / Clean-Label Scrutiny"],
        "rationale": "Industrial fructose-glucose syrup associated with insulin resistance and hepatic lipogenesis.",
    },
    {
        "id": "sls_scrutiny",
        "canonicalName": "Sodium Lauryl Sulfate (SLS)",
        "codeLabel": "SLS / SLES",
        "patterns": [re.compile(r"\bsodium\s+laur(?:yl|eth)\s+sulfate\b|\bsls\b|\bsles\b", re.I)],
        "banLevel": "scrutiny",
        "badgeText": "CLEAN-LABEL SCRUTINY",
        "jurisdictions": ["Dermatological Scrutiny"],
        "rationale": "Harsh anionic surfactant known to strip skin barrier lipids and trigger irritant contact dermatitis.",
    },
]

LAB_REPORT_REGISTRY: list[dict[str, Any]] = [
    {"brand": "The Whole Truth", "reportSource": "Trustified / NABL Lab Report", "verifiedMetrics": ["Macro Accuracy", "Heavy-Metal Safety", "Zero Amino Spiking"]},
    {"brand": "Naturaltein", "reportSource": "Eurofins / Cologne List / Trustified", "verifiedMetrics": ["Protein Purity", "Zero Amino Spiking", "Heavy-Metal Safety"]},
    {"brand": "Avvatar", "reportSource": "Trustified / NABL Lab Report", "verifiedMetrics": ["Macro Accuracy", "Heavy-Metal Safety", "Batch Purity"]},
    {"brand": "Nakpro", "productKeyword": "isolate", "reportSource": "Trustified / NABL Lab Report", "verifiedMetrics": ["Protein Accuracy", "Heavy-Metal Safety"]},
    {"brand": "Nakpro", "productKeyword": "perform", "reportSource": "Trustified / NABL Lab Report", "verifiedMetrics": ["Protein Accuracy", "Heavy-Metal Safety"]},
    {"brand": "MuscleBlaze", "productKeyword": "biozyme", "reportSource": "Trustified / Labdoor / NABL Lab Report", "verifiedMetrics": ["Protein Accuracy", "Zero Amino Spiking"]},
    {"brand": "Organic India", "reportSource": "SGS / NABL Batch Test Report", "verifiedMetrics": ["Pesticide-Free", "Heavy-Metal Safety", "Botanical Purity"]},
    {"brand": "24 Mantra", "reportSource": "Eurofins / NABL Organic Residue Report", "verifiedMetrics": ["Pesticide Residue Compliance", "Heavy-Metal Safety"]},
    {"brand": "Pintola", "productKeyword": "all natural", "reportSource": "Trustified / NABL Lab Report", "verifiedMetrics": ["Aflatoxin Safe", "Macro Accuracy", "Zero Palm Oil"]},
    {"brand": "TrueGrain", "reportSource": "NABL Accredited Batch Test Report", "verifiedMetrics": ["Wholegrain Purity", "Heavy-Metal Safety"]},
    {"brand": "DermaCalm", "reportSource": "SGS Dermatological Patch & Purity Report", "verifiedMetrics": ["Sulfate-Free Purity", "Heavy-Metal Safety"]},
]

CHEMICAL_RULES: list[dict[str, Any]] = [
    {
        "pattern": re.compile(r"\bmaltodextrin\b", re.I),
        "canonicalName": "Maltodextrin",
        "insCode": None,
        "additiveClass": None,
        "defaultSeverity": "moderate",
        "profileTriggers": ["diabetes", "sugar_restricted", "artificial_additive_sensitivity"],
        "profileSeverity": "high",
        "profileRationale": "Contains Maltodextrin (Glycemic Index: 110), inducing faster blood glucose spikes than table sugar.",
        "generalRationale": "High-glycemic refined starch (GI: 110) that rapidly elevates post-meal blood glucose.",
        "contradicts": [(re.compile(r"sugar[-\s]?free|no\s+added\s+sugar|zero\s+sugar", re.I), "Sugar-Free / No Added Sugar")],
    },
    {
        "pattern": re.compile(r"\b(?:dextrose|high[-\s]*fructose\s+corn\s+syrup|hfcs|invert\s+syrup|honey|agave)\b", re.I),
        "canonicalName": "High-GI / Free Fructose Sweetener",
        "insCode": None,
        "additiveClass": None,
        "defaultSeverity": "moderate",
        "profileTriggers": ["diabetes", "fructose_malabsorption", "sugar_restricted"],
        "profileSeverity": "high",
        "profileRationale": "Contains rapidly absorbed sugars or excess free fructose flagged by your glycemic / fructose profile.",
        "generalRationale": "Refined high-glycemic or free-fructose sweetener.",
        "contradicts": [(re.compile(r"sugar[-\s]?free|no\s+added\s+sugar|zero\s+sugar", re.I), "Sugar-Free / No Added Sugar")],
    },
    {
        "pattern": re.compile(r"(?<!no\s)(?<!added\s)(?<!zero\s)\bsugar\b", re.I),
        "canonicalName": "Added Cane / Refined Sugar",
        "insCode": None,
        "additiveClass": None,
        "defaultSeverity": "safe",
        "profileTriggers": ["diabetes", "sugar_restricted"],
        "profileSeverity": "high",
        "profileRationale": "Contains added sugar flagged by your glycemic / sugar sensitivity setting.",
        "generalRationale": "Contains added sugar.",
        "contradicts": [(re.compile(r"sugar[-\s]?free|no\s+added\s+sugar|zero\s+sugar|unsweetened", re.I), "Sugar-Free / Unsweetened")],
    },
    {
        "pattern": re.compile(r"\b(?:iodised\s+salt|pink\s+himalayan\s+salt|rock\s+salt|sea\s+salt|salt|sodium\s+phosphate)\b", re.I),
        "canonicalName": "Added Sodium / Salt",
        "insCode": None,
        "additiveClass": None,
        "defaultSeverity": "safe",
        "profileTriggers": ["sodium_low", "hypertension"],
        "profileSeverity": "moderate",
        "profileRationale": "Adds sodium chloride / sodium salts flagged by your Low Sodium / Hypertension profile.",
        "generalRationale": "Contains added salt.",
        "contradicts": [],
    },
    {
        "pattern": re.compile(r"\bins[\s-]*211\b|\be[\s-]*211\b|\bsodium\s+benzoate\b|\bbenzoic\s+acid\b", re.I),
        "canonicalName": "Sodium Benzoate",
        "insCode": "INS 211",
        "additiveClass": "benzoate",
        "defaultSeverity": "moderate",
        "profileTriggers": ["hypertension", "histamine_intolerance", "artificial_additive_sensitivity", "sodium_low"],
        "profileSeverity": "moderate",
        "profileRationale": "Contains Sodium Benzoate (INS 211), adding to synthetic preservative, sodium, and histamine-mediator load.",
        "generalRationale": "Synthetic benzoate preservative (INS 211 / E211) tracked in cumulative basket monitoring.",
        "contradicts": [(re.compile(r"100%\s*natural|all\s*natural|chemical[-\s]?free|preservative[-\s]?free", re.I), "100% Natural / Chemical-Free")],
    },
    {
        "pattern": re.compile(r"\bins[\s-]*22[0-8]\b|\be[\s-]*22[0-8]\b|\bsodium\s+metabisulfite\b|\bsulp?hites?\b", re.I),
        "canonicalName": "Sulfite Preservative",
        "insCode": "INS 220/223",
        "additiveClass": "sulfite",
        "defaultSeverity": "moderate",
        "profileTriggers": ["hypertension", "sulfite_sensitivity", "histamine_intolerance", "artificial_additive_sensitivity"],
        "profileSeverity": "high",
        "profileRationale": "Contains Sulfite preservatives linked to respiratory/histamine sensitivity and cumulative additive load.",
        "generalRationale": "Synthetic sulfite preservative flagged in cumulative basket monitoring.",
        "contradicts": [(re.compile(r"100%\s*natural|all\s*natural|chemical[-\s]?free|preservative[-\s]?free", re.I), "100% Natural / Chemical-Free")],
    },
    {
        "pattern": re.compile(r"\bins[\s-]*(?:102|110|122|129)\b|\be[\s-]*(?:102|110|122|129)\b|\btartrazine\b|\bsunset\s+yellow\b|\bcarmoisine\b|\ballura\s+red\b|\bred\s*#?40\b", re.I),
        "canonicalName": "Synthetic Azo Colorant (INS 102 / 110 / 122 / 129)",
        "insCode": "INS 102/110/129",
        "additiveClass": "colorant",
        "defaultSeverity": "moderate",
        "profileTriggers": ["eczema", "psoriasis", "histamine_intolerance", "artificial_additive_sensitivity"],
        "profileSeverity": "high",
        "profileRationale": "Contains synthetic azo dyes associated with hypersensitivity, histamine release, and inflammatory flare-ups.",
        "generalRationale": "Synthetic azo food colorant carrying EU child hyperactivity warning labeling.",
        "contradicts": [(re.compile(r"100%\s*natural|all\s*natural|chemical[-\s]?free|no\s+artificial\s+colou?rs", re.I), "100% Natural / Chemical-Free")],
    },
    {
        "pattern": re.compile(r"\b(?:methyl|propyl|butyl)paraben\b|\bparabens?\b", re.I),
        "canonicalName": "Parabens",
        "insCode": None,
        "additiveClass": "paraben",
        "defaultSeverity": "moderate",
        "profileTriggers": ["eczema", "psoriasis", "paraben_sensitivity"],
        "profileSeverity": "high",
        "profileRationale": "Contains Paraben preservatives linked to endocrine concerns and compromised skin sensitization.",
        "generalRationale": "Synthetic paraben preservative tracked under cumulative additive load.",
        "contradicts": [(re.compile(r"100%\s*natural|paraben[-\s]?free|hypoallergenic|gentle", re.I), "Paraben-Free / Hypoallergenic")],
    },
    {
        "pattern": re.compile(r"\bsodium\s+laur(?:yl|eth)\s+sulfate\b|\bsls\b|\bsles\b", re.I),
        "canonicalName": "Sodium Lauryl Sulfate (SLS)",
        "insCode": None,
        "additiveClass": None,
        "defaultSeverity": "moderate",
        "profileTriggers": ["eczema", "psoriasis", "sulfate_intolerance", "rosacea_sensitivity", "barrier_sensitive"],
        "profileSeverity": "high",
        "profileRationale": "Contains harsh anionic sulfate surfactant (SLS/SLES) known to strip barrier lipids on dry/sensitive skin or scalp and trigger flares.",
        "generalRationale": "Aggressive anionic surfactant that can strip skin barrier lipids.",
        "contradicts": [
            (re.compile(r"gentle|hypoallergenic|sulfate[-\s]?free|sls\s*free", re.I), "Gentle / Sulfate-Free"),
            (re.compile(r"100%\s*natural|all\s*natural", re.I), "100% Natural"),
        ],
    },
    {
        "pattern": re.compile(r"\bparfum\b|\bfragrance\b|\bartificial\s+(?:[a-z]+\s+)*flavou?r", re.I),
        "canonicalName": "Synthetic Parfum / Flavour",
        "insCode": None,
        "additiveClass": None,
        "defaultSeverity": "moderate",
        "profileTriggers": ["fragrance_allergy", "eczema", "psoriasis", "rosacea_sensitivity", "artificial_additive_sensitivity", "barrier_sensitive"],
        "profileSeverity": "high",
        "profileRationale": "Contains undisclosed Synthetic Parfum / Fragrance known to trigger barrier irritation on dry/sensitive skin or scalp.",
        "generalRationale": "Synthetic fragrance or artificial flavouring masking undisclosed aroma chemicals.",
        "contradicts": [
            (re.compile(r"gentle|hypoallergenic|fragrance[-\s]?free", re.I), "Gentle / Fragrance-Free"),
            (re.compile(r"100%\s*natural|all\s*natural|real\s+fruit", re.I), "100% Natural / Real Fruit"),
        ],
    },
    {
        "pattern": re.compile(r"\b(?:soy|soya|soy\s+lecithin|soy\s+protein)\b", re.I),
        "canonicalName": "Soy Derivatives",
        "insCode": None,
        "additiveClass": None,
        "defaultSeverity": "safe",
        "profileTriggers": ["soy_allergy"],
        "profileSeverity": "high",
        "profileRationale": "Contains soy-derived proteins or lecithin flagged by your Soy Allergy profile.",
        "generalRationale": "Contains soy ingredient.",
        "contradicts": [],
    },
    {
        "pattern": re.compile(r"\b(?:monosodium\s+glutamate|msg|ins[\s-]*621|ins[\s-]*635)\b", re.I),
        "canonicalName": "Glutamate / Ribonucleotide Flavour Enhancer",
        "insCode": "INS 621 / 635",
        "additiveClass": None,
        "defaultSeverity": "moderate",
        "profileTriggers": ["histamine_intolerance", "artificial_additive_sensitivity", "sodium_low", "hypertension"],
        "profileSeverity": "high",
        "profileRationale": "Contains MSG / INS 635 sodium glutamate enhancers that trigger histamine sensitivity and elevate dietary sodium.",
        "generalRationale": "Synthetic umami flavour enhancer.",
        "contradicts": [(re.compile(r"no\s+added\s+msg|msg[-\s]?free|100%\s*natural", re.I), "No Added MSG")],
    },
    {
        "pattern": re.compile(r"\b(?:paraffinum\s+liquidum|mineral\s+oil|petrolatum|isopropyl\s+myristate)\b", re.I),
        "canonicalName": "Mineral Oil / Comedogenic Petrolatum",
        "insCode": None,
        "additiveClass": None,
        "defaultSeverity": "moderate",
        "profileTriggers": ["acne_comedogenic_prone", "skin_oily_comedogenic"],
        "profileSeverity": "high",
        "profileRationale": "Contains heavy comedogenic occlusives (Mineral Oil / Petrolatum / Isopropyl Myristate) flagged for Oily / Acne-Prone skin.",
        "generalRationale": "Petroleum-derived occlusive emollient.",
        "contradicts": [(re.compile(r"non[-\s]?comedogenic|oil[-\s]?free", re.I), "Non-Comedogenic")],
    },
    {
        "pattern": re.compile(r"\b(?:dimethicone|dimethiconol|cyclopentasiloxane|amodimethicone)\b", re.I),
        "canonicalName": "Synthetic Silicones",
        "insCode": None,
        "additiveClass": None,
        "defaultSeverity": "safe",
        "profileTriggers": ["silicone_sensitivity", "scalp_buildup_prone"],
        "profileSeverity": "high",
        "profileRationale": "Contains heavy film-forming silicones (e.g. Dimethicone) that cause follicle buildup on oily/dandruff-prone scalps or silicone-sensitive skin.",
        "generalRationale": "Contains synthetic silicone polymer.",
        "contradicts": [(re.compile(r"silicone[-\s]?free", re.I), "Silicone-Free")],
    },
    {
        "pattern": re.compile(r"\b(?:alcohol\s+denat|denatured\s+alcohol)\b", re.I),
        "canonicalName": "Denatured Alcohol",
        "insCode": None,
        "additiveClass": None,
        "defaultSeverity": "moderate",
        "profileTriggers": ["rosacea_sensitivity", "eczema", "psoriasis", "barrier_sensitive"],
        "profileSeverity": "high",
        "profileRationale": "Contains drying Alcohol Denat capable of stripping barrier lipids on dry/sensitive skin or scalp and triggering rosacea flushing.",
        "generalRationale": "Volatile denatured alcohol solvent.",
        "contradicts": [(re.compile(r"gentle|hydrating|alcohol[-\s]?free", re.I), "Gentle / Alcohol-Free")],
    },
    {
        "pattern": re.compile(r"\b(?:refined\s+wheat\s+flour|maida)\b", re.I),
        "canonicalName": "Refined Wheat Flour (Maida)",
        "insCode": None,
        "additiveClass": None,
        "defaultSeverity": "moderate",
        "profileTriggers": ["celiac", "diabetes"],
        "profileSeverity": "high",
        "profileRationale": "Contains Refined Wheat Flour (Maida), supplying gluten protein and high-glycemic refined starch.",
        "generalRationale": "Ultra-refined wheat starch stripped of wheat bran and germ fiber.",
        "contradicts": [(re.compile(r"no\s+maida|maida[-\s]?free|100%\s*wholegrain", re.I), "No Maida / Wholegrain")],
    },
    {
        "pattern": re.compile(r"\b(?:wheat\s+gluten|gluten|barley|rye)\b", re.I),
        "canonicalName": "Wheat Gluten",
        "insCode": None,
        "additiveClass": None,
        "defaultSeverity": "safe",
        "profileTriggers": ["celiac"],
        "profileSeverity": "high",
        "profileRationale": "Contains gluten proteins capable of triggering autoimmune intestinal inflammation in Celiac Disease.",
        "generalRationale": "Contains cereal gluten protein.",
        "contradicts": [(re.compile(r"gluten[-\s]?free", re.I), "Gluten-Free")],
    },
    {
        "pattern": re.compile(r"\b(?:peanuts?|almonds?|cashews?|hazelnuts?|tree\s+nuts?|groundnut)\b", re.I),
        "canonicalName": "Peanuts / Tree Nuts",
        "insCode": None,
        "additiveClass": None,
        "defaultSeverity": "safe",
        "profileTriggers": ["nut_allergy"],
        "profileSeverity": "high",
        "profileRationale": "Contains nut allergen proteins flagged by your Nut Allergy profile.",
        "generalRationale": "Contains nut ingredients.",
        "contradicts": [],
    },
    {
        "pattern": re.compile(r"\b(?:lactose|milk\s+solids|whey|skimmed\s+milk)\b", re.I),
        "canonicalName": "Dairy / Lactose",
        "insCode": None,
        "additiveClass": None,
        "defaultSeverity": "safe",
        "profileTriggers": ["lactose_intolerance"],
        "profileSeverity": "high",
        "profileRationale": "Contains dairy lactose / milk solids flagged by your Lactose Intolerance profile.",
        "generalRationale": "Contains dairy-derived lactose.",
        "contradicts": [],
    },
    {
        "pattern": re.compile(r"\b(?:refined\s+palmolein|palmolein|palm\s+oil)\b", re.I),
        "canonicalName": "Refined Palmolein Oil",
        "insCode": None,
        "additiveClass": None,
        "defaultSeverity": "moderate",
        "profileTriggers": [],
        "profileSeverity": "moderate",
        "profileRationale": "Contains refined palmolein oil.",
        "generalRationale": "Refined palm oil adds saturated palmitic acid load and processing contaminants.",
        "contradicts": [(re.compile(r"no\s+palm\s+oil|zero\s+palm\s+oil|palm\s*oil\s*free", re.I), "No Palm Oil")],
    },
]

PERCENTAGE_DISCLOSURE_RE = re.compile(r"\(\s*\d+(?:\.\d+)?\s*%\s*\)|\b100%\s+[a-z]{3,}", re.I)
INS_OR_E_RE = re.compile(r"\b(?:ins|e)[\s-]*\d{3,4}[a-z]?\b", re.I)
LOW_FRUIT_PULP_RE = re.compile(
    r"(?:fruit|mango|apple|orange|strawberry|berry|pulp|juice\s+concentrate)[^,;]*\(\s*[0-4](?:\.\d+)?\s*%\s*\)",
    re.I,
)
SYNTHETIC_FILLER_PATTERNS = [
    re.compile(r"\bartificial\s+(?:spice\s+|fruit\s+|vanilla\s+)?flavou?r", re.I),
    re.compile(r"\bartificial\s+colou?r", re.I),
    re.compile(r"\bparfum\b|\bfragrance\b", re.I),
    re.compile(r"\b(?:methyl|propyl|butyl)paraben\b", re.I),
    re.compile(r"\bsodium\s+laur(?:yl|eth)\s+sulfate\b|\bsls\b|\bsles\b", re.I),
]

ADDITIVE_CLASS_LABELS = {
    "benzoate": "Benzoates (INS 211 / E211)",
    "sulfite": "Sulfites (INS 220-228)",
    "colorant": "Synthetic Colorants (INS 102/110/122/129)",
    "paraben": "Parabens",
}


def find_independent_lab_report(
    product_name: str,
    brand: Optional[str] = None,
    db_source: Optional[str] = None,
) -> Optional[dict[str, Any]]:
    """Return verified independent lab report metadata ONLY when a match exists."""
    if db_source and db_source.strip():
        return {
            "brand": brand or product_name,
            "reportSource": db_source.strip(),
            "verifiedMetrics": ["Batch Purity", "Macro Accuracy", "Heavy-Metal Safety"],
        }

    combined = f"{brand or ''} {product_name}".lower()
    if not combined.strip():
        return None

    for record in LAB_REPORT_REGISTRY:
        if record["brand"].lower() not in combined:
            continue
        keyword = record.get("productKeyword")
        if keyword and keyword.lower() not in combined:
            continue
        return record
    return None


def evaluate_regulatory_bans(ingredients_text: str) -> list[dict[str, Any]]:
    if not ingredients_text or not ingredients_text.strip():
        return []

    matches: list[dict[str, Any]] = []
    for entry in REGULATORY_DATABASE:
        if any(pat.search(ingredients_text) for pat in entry["patterns"]):
            matches.append(
                {
                    "id": entry["id"],
                    "canonicalName": entry["canonicalName"],
                    "codeLabel": entry["codeLabel"],
                    "banLevel": entry["banLevel"],
                    "badgeText": entry["badgeText"],
                    "jurisdictions": entry["jurisdictions"],
                    "rationale": entry["rationale"],
                }
            )
    return matches


def audit_single_item(
    ingredients_text: str,
    claims: list[str],
    profile: dict[str, Any],
    product_name: str = "",
    brand: Optional[str] = None,
    lab_report_source: Optional[str] = None,
    pre_tokens: Optional[list[str]] = None,
) -> dict[str, Any]:
    """Run complete biological, regulatory, honesty, and lab verification audit on a single item."""
    token_bundle = tokenize_ingredient_list(ingredients_text)
    normalized_tokens = (
        pre_tokens if pre_tokens and len(pre_tokens) > 0 else token_bundle["normalized_tokens"]
    )

    regulatory_alerts = evaluate_regulatory_bans(ingredients_text)
    lab_report = find_independent_lab_report(product_name, brand, lab_report_source)

    risk_flags: list[dict[str, Any]] = []
    greenwashing_alerts: list[dict[str, Any]] = []
    additive_classes: set[str] = set()
    has_profile_trigger = False

    # Derive virtual boolean trigger keys from sugar_sensitivity, sodium_sensitivity, skin_type, and scalp_type
    eval_profile = dict(profile)
    if str(profile.get("sugar_sensitivity") or "standard") in {"low_gi", "strict_sugar_free"}:
        eval_profile["sugar_restricted"] = True
    if str(profile.get("sodium_sensitivity") or "standard") == "low_sodium":
        eval_profile["sodium_low"] = True

    skin_type = str(profile.get("skin_type") or "Normal").strip()
    scalp_type = str(profile.get("scalp_type") or "Normal").strip()
    if skin_type in {"Dry", "Sensitive"} or scalp_type in {"Dry & Flaky", "Sensitive / Dandruff-Prone"}:
        eval_profile["barrier_sensitive"] = True
    if skin_type in {"Oily", "Combination"} or bool(profile.get("acne_comedogenic_prone")):
        eval_profile["skin_oily_comedogenic"] = True
    if scalp_type in {"Oily", "Sensitive / Dandruff-Prone"}:
        eval_profile["scalp_buildup_prone"] = True

    # Conditional face-product check for Coconut Oil on Oily / Acne-Prone Skin
    is_face_or_skin_cosmetic = bool(
        re.search(
            r"\b(?:face\s*wash|facial|cleanser|moistur|cream|lotion|serum|sunscreen|spf|aqua)\b",
            f"{product_name} {ingredients_text}",
            re.I,
        )
    )
    if eval_profile.get("skin_oily_comedogenic") and is_face_or_skin_cosmetic:
        if re.search(r"\b(?:coconut\s+oil|cocos\s+nucifera(?:\s*\(coconut\))?(?:\s+seed)?\s+oil)\b", ingredients_text, re.I):
            has_profile_trigger = True
            risk_flags.append(
                {
                    "compound": "Coconut Oil (Comedogenic)",
                    "canonicalName": "Coconut Oil",
                    "insCode": None,
                    "severity": "high",
                    "rationale": "Contains Coconut Oil (high comedogenic rating ~4) inside a face/skin formulation, which can clog pores for Oily / Acne-Prone skin.",
                    "isProfileTrigger": True,
                }
            )

    for rule in CHEMICAL_RULES:
        if not rule["pattern"].search(ingredients_text):
            continue

        if rule["additiveClass"]:
            additive_classes.add(rule["additiveClass"])

        triggered_conditions = [
            cond for cond in rule["profileTriggers"] if bool(eval_profile.get(cond))
        ]
        is_trigger = len(triggered_conditions) > 0
        severity = rule["profileSeverity"] if is_trigger else rule["defaultSeverity"]
        if is_trigger:
            has_profile_trigger = True

        if is_trigger or severity != "safe":
            risk_flags.append(
                {
                    "compound": rule["canonicalName"],
                    "canonicalName": rule["canonicalName"],
                    "insCode": rule["insCode"],
                    "severity": severity,
                    "rationale": rule["profileRationale"] if is_trigger else rule["generalRationale"],
                    "isProfileTrigger": is_trigger,
                }
            )

        for claim in claims:
            for claim_pat, claim_label in rule["contradicts"]:
                if claim_pat.search(claim):
                    greenwashing_alerts.append(
                        {
                            "claim": claim,
                            "contradictedBy": rule["canonicalName"],
                            "rationale": f'Front-of-pack claim "{claim}" contradicts presence of {rule["canonicalName"]} ({claim_label}).',
                        }
                    )
                    break

    # Real-fruit low pulp check
    for claim in claims:
        if re.search(r"real\s+fruit|made\s+with\s+fruit", claim, re.I) and LOW_FRUIT_PULP_RE.search(ingredients_text):
            greenwashing_alerts.append(
                {
                    "claim": claim,
                    "contradictedBy": "Concentrate / Pulp < 5%",
                    "rationale": f'Claim "{claim}" relies on <5% diluted fruit pulp/concentrate.',
                }
            )

    # Custom avoided ingredients check
    for custom in profile.get("custom_avoid_ingredients") or []:
        term = str(custom).strip()
        if not term:
            continue
        if re.search(re.escape(term), ingredients_text, re.I) or any(
            term.lower() in tok.lower() for tok in normalized_tokens
        ):
            has_profile_trigger = True
            risk_flags.append(
                {
                    "compound": term,
                    "canonicalName": term,
                    "severity": "high",
                    "rationale": f'Matches your custom avoided ingredient rule ("{term}").',
                    "isProfileTrigger": True,
                }
            )

    # 100-Point Clean-Label & Brand Honesty Score
    honesty_issues = [
        f'Deceptive claim "{gw["claim"]}" contradicted by {gw["contradictedBy"]}'
        for gw in greenwashing_alerts
    ]
    banned_matches = [r for r in regulatory_alerts if r["banLevel"] == "banned_restricted"]

    if has_profile_trigger or len(banned_matches) > 0:
        clean_score = 0
        disqualified = True
    else:
        disqualified = False
        score = 92
        discloses_pct = bool(PERCENTAGE_DISCLOSURE_RE.search(ingredients_text))
        ins_matches = INS_OR_E_RE.findall(ingredients_text)

        if discloses_pct and len(ins_matches) == 0 and len(greenwashing_alerts) == 0:
            score += 6
        if greenwashing_alerts:
            score -= len(greenwashing_alerts) * 28
        if ins_matches:
            score -= min(24, len(ins_matches) * 8)
            honesty_issues.append(f"Uses {len(ins_matches)} INS/E-number chemical additive code(s)")

        scrutiny_alerts = [r for r in regulatory_alerts if r["banLevel"] == "scrutiny"]
        for s in scrutiny_alerts:
            score -= 16
            honesty_issues.append(f'Contains {s["canonicalName"]}')

        synth_hits = sum(1 for pat in SYNTHETIC_FILLER_PATTERNS if pat.search(ingredients_text))
        if synth_hits > 0:
            score -= min(30, synth_hits * 12)
            honesty_issues.append("Contains synthetic surfactant, fragrance, or artificial flavouring")

        for flag in risk_flags:
            if flag["severity"] == "moderate":
                score -= 6

        tok_count = len(normalized_tokens)
        if 0 < tok_count <= 5 and not scrutiny_alerts and synth_hits == 0:
            score += 4
        elif tok_count > 20:
            score -= 12
        elif tok_count > 12:
            score -= 6

        if lab_report:
            score += 4

        clean_score = max(0, min(100, int(round(score))))

    if disqualified or any(f["severity"] == "high" for f in risk_flags) or greenwashing_alerts or banned_matches:
        overall_severity = "high"
    elif any(f["severity"] == "moderate" for f in risk_flags) or clean_score < 75:
        overall_severity = "moderate"
    else:
        overall_severity = "safe"

    is_flagged = bool(
        disqualified
        or risk_flags
        or greenwashing_alerts
        or regulatory_alerts
        or clean_score < 75
    )

    return {
        "overallSeverity": overall_severity,
        "cleanLabelScore": clean_score,
        "disqualified": disqualified,
        "honestyIssues": honesty_issues,
        "labReport": lab_report,
        "regulatoryAlerts": regulatory_alerts,
        "normalizedTokens": normalized_tokens,
        "riskFlags": risk_flags,
        "greenwashingAlerts": greenwashing_alerts,
        "additiveClasses": additive_classes,
        "isFlagged": is_flagged,
    }


def find_best4_substitutes(
    db: Session,
    item_id: str,
    item_name: str,
    category: str,
    price_inr: float,
    profile: dict[str, Any],
    subcategory: Optional[str] = None,
    main_category: Optional[str] = None,
) -> list[dict[str, Any]]:
    """Query SQLite catalog for cleanest top 4 substitutes strictly within +/-25% budget."""
    products = list(db.scalars(select(Product)).all())
    ranked: list[tuple[float, dict[str, Any]]] = []

    target_sub = (subcategory or category or "").strip().lower()
    target_main = (main_category or "").strip().lower()

    for p in products:
        if str(p.id) == str(item_id) or p.name.strip().lower() == item_name.strip().lower():
            continue

        p_sub = p.subcategory.strip().lower()
        p_main = p.main_category.strip().lower()
        if target_sub and target_sub != "general":
            if p_sub != target_sub and target_sub not in p_sub and p_sub not in target_sub:
                continue
        elif target_main and p_main != target_main:
            continue

        if price_inr > 0:
            if p.price_inr < price_inr * 0.75 or p.price_inr > price_inr * 1.25:
                continue

        audit = audit_single_item(
            ingredients_text=p.raw_ingredients,
            claims=p.claims or [],
            profile=profile,
            product_name=p.name,
            brand=p.brand,
            lab_report_source=p.lab_report_source,
        )
        has_banned = any(r["banLevel"] == "banned_restricted" for r in audit["regulatoryAlerts"])
        if audit["disqualified"] or audit["riskFlags"] or audit["greenwashingAlerts"] or has_banned:
            continue

        delta_pct = (
            round(((p.price_inr - price_inr) / price_inr) * 100.0, 1)
            if price_inr > 0
            else 0.0
        )
        lab_bonus = 12.0 if audit["labReport"] else 0.0
        composite_rank = audit["cleanLabelScore"] + lab_bonus + (p.rating * 4.0)

        ranked.append(
            (
                composite_rank,
                {
                    "id": str(p.id),
                    "name": p.name,
                    "brand": p.brand,
                    "main_category": p.main_category,
                    "subcategory": p.subcategory,
                    "category": p.subcategory,
                    "source_store": p.source_store,
                    "price_inr": p.price_inr,
                    "mrp_inr": p.mrp_inr,
                    "price_delta_pct": delta_pct,
                    "claims": p.claims or [],
                    "ingredients": p.raw_ingredients,
                    "image_url": (
                        f"http://localhost:5173{p.image_url}"
                        if p.image_url and p.image_url.startswith("/")
                        else p.image_url
                    ),
                    "store_url": p.store_url,
                    "product_url": f"http://localhost:5173/store#product-{p.id}",
                    "safetyBadge": "Verified Clean",
                    "cleanLabelScore": audit["cleanLabelScore"],
                    "labReport": audit["labReport"],
                    "rating": p.rating,
                    "reviewCount": p.review_count,
                },
            )
        )

    ranked.sort(key=lambda pair: pair[0], reverse=True)
    return [pair[1] for pair in ranked[:4]]


def run_cart_audit(
    db: Session,
    items: list[dict[str, Any]],
    profile: dict[str, Any],
    include_safe_alternatives: bool = False,
) -> dict[str, Any]:
    """Audit an entire basket, compute cumulative preservative stacking, and rank Best 4 swaps."""
    class_tracker: dict[str, list[str]] = {
        "benzoate": [],
        "sulfite": [],
        "colorant": [],
        "paraben": [],
    }

    item_audits: list[dict[str, Any]] = []
    original_total = 0.0
    optimized_total = 0.0
    total_risks = 0

    for item in items:
        ing = item.get("ingredients") or item.get("raw_ingredients") or ""
        claims = item.get("claims") or []
        qty = max(1, int(item.get("qty") or 1))
        price = float(item.get("price_inr") or 0.0)

        audited = audit_single_item(
            ingredients_text=ing,
            claims=claims,
            profile=profile,
            product_name=item.get("name", ""),
            brand=item.get("brand"),
        )

        for cls_name in audited["additiveClasses"]:
            if cls_name in class_tracker:
                class_tracker[cls_name].append(item.get("name", "Product"))

        substitutes: list[dict[str, Any]] = []
        if audited["isFlagged"] or include_safe_alternatives:
            substitutes = find_best4_substitutes(
                db=db,
                item_id=str(item.get("id", "")),
                item_name=item.get("name", ""),
                category=item.get("category", "General"),
                price_inr=price,
                profile=profile,
                subcategory=item.get("subcategory"),
                main_category=item.get("main_category"),
            )

        best_swap = substitutes[0] if (audited["isFlagged"] and substitutes) else None
        original_total += price * qty
        optimized_total += (best_swap["price_inr"] if best_swap else price) * qty

        banned_count = sum(
            1 for r in audited["regulatoryAlerts"] if r["banLevel"] == "banned_restricted"
        )
        total_risks += len(audited["riskFlags"]) + len(audited["greenwashingAlerts"]) + banned_count

        item_audits.append(
            {
                "item": {
                    "id": str(item.get("id", "")),
                    "name": item.get("name", ""),
                    "brand": item.get("brand"),
                    "category": item.get("category", "General"),
                    "price_inr": price,
                    "qty": qty,
                    "claims": claims,
                    "ingredients": ing,
                    "image_url": item.get("image_url"),
                    "product_url": item.get("product_url") or item.get("productUrl"),
                    "rating": item.get("rating"),
                    "reviewCount": item.get("reviewCount"),
                },
                "overallSeverity": audited["overallSeverity"],
                "cleanLabelScore": audited["cleanLabelScore"],
                "disqualified": audited["disqualified"],
                "honestyIssues": audited["honestyIssues"],
                "labReport": audited["labReport"],
                "regulatoryAlerts": audited["regulatoryAlerts"],
                "normalizedTokens": audited["normalizedTokens"],
                "riskFlags": audited["riskFlags"],
                "greenwashingAlerts": audited["greenwashingAlerts"],
                "substitutes": substitutes,
                "isFlagged": audited["isFlagged"],
            }
        )

    cumulative_alerts: list[dict[str, Any]] = []
    for cls_name, names in class_tracker.items():
        if len(names) >= 2:
            label = ADDITIVE_CLASS_LABELS[cls_name]
            cumulative_alerts.append(
                {
                    "additiveClass": cls_name,
                    "label": label,
                    "itemCount": len(names),
                    "itemNames": names,
                    "severity": "high" if len(names) >= 3 else "moderate",
                    "rationale": f"{len(names)} items in your cart contain {label}. Stacking the same preservative/additive class across multiple daily products increases cumulative toxic load.",
                }
            )

    total_risks += len(cumulative_alerts)
    budget_delta = (
        round(((optimized_total - original_total) / original_total) * 100.0, 1)
        if original_total > 0
        else 0.0
    )
    avg_score = (
        int(round(sum(a["cleanLabelScore"] for a in item_audits) / len(item_audits)))
        if item_audits
        else 100
    )

    return {
        "totalRisks": total_risks,
        "originalTotalInr": round(original_total, 2),
        "optimizedTotalInr": round(optimized_total, 2),
        "budgetDeltaPct": budget_delta,
        "averageCleanLabelScore": avg_score,
        "cumulativeAlerts": cumulative_alerts,
        "itemAudits": item_audits,
    }
