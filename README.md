# NutriShield — Context-Aware Ingredient Intelligence & Cart Optimizer

NutriShield is a full-stack consumer health comparison platform and Chrome Manifest V3 extension that audits packaged foods and personal care formulations against a user's personalized health rules, flags EU/US internationally restricted additives, uncovers deceptive front-of-pack claims, tracks cumulative additive load across shopping carts, and discovers budget-safe (`±25%`) clean alternatives (`Best 4`).

## System Overview

- **Chrome MV3 Extension (`/extension`):** Isolated Shadow DOM floating pill (`440px` slide-out drawer) and `400px` popup (`popup.html`), built as self-contained IIFE bundles (`dist/content.js`, `dist/background.js`) for `localhost:5173`, `amazon.in`, `flipkart.com`, and general e-commerce pages.
- **Web Discovery & Comparison Hub (`/web`):** React 18 + TypeScript + Vite + Tailwind CSS portal (`http://localhost:5173`) featuring `/` (Home / Discover), `/store` (Catalog & Preservative Overlap Cart Simulator), `/scanner` (Back-of-Pack OCR Label Scanner), `/profile` (18-Rule Health Profile Manager), `/login`, and `/register`.
- **Analytical Backend API (`/backend`):** FastAPI + SQLAlchemy SQLite (`nutrishield.db`) service (`http://localhost:8000`) providing JWT authentication, 18-rule profile sync, `41` seeded Indian CPG marketplace products, multi-source ingredient resolution, Pillow + EasyOCR back-of-pack extraction, deterministic clean-label scoring, and optional Gemini synthesis.

## Core Capabilities

- **2 Main Categories × 12 Subcategories Across Amazon India & Flipkart:**
  - **Packaged Food Items:** `Breakfast & Cereals`, `Snacks & Namkeen`, `Biscuits & Cookies`, `Sauces, Spreads & Condiments`, `Beverages & Health Drinks`, `Protein & Nutrition`.
  - **Cosmetics & Personal Care:** `Shampoos & Hair Cleansers`, `Face Wash & Cleansers`, `Moisturizers & Lotions`, `Sunscreens`, `Soaps & Body Wash`, `Lip Care & Deodorants`.
- **3-Stage Ingredient Extraction (`POST /api/products/resolve-ingredients`):**
  1. Direct DOM scraping (Amazon/Flipkart product specs & ingredients, local `data-ns-*` hooks, JSON-LD).
  2. Automatic Back-of-Pack Gallery Image OCR (Pillow preprocessing + EasyOCR + FSSAI INS/E-number tokenizer).
  3. Open Food Facts / Open Beauty Facts public API fallback when pack text and gallery OCR yield no ingredient block.
- **International Regulatory Bans, Lab Reports & 100-Point Clean-Label Scoring:**
  - Highlights additives permitted locally but banned or restricted by EFSA (EU) or US FDA (`INS 171`, `INS 924`, `INS 102/110/122/129`, `INS 320/321`, `BVO`, `Propylparaben`, `Triclosan`, `Trans Fats`).
  - Conditionally displays **`INDEPENDENT LAB-TESTED`** badges only when verified third-party batch lab report metadata exists.
  - Evaluates brand honesty (front-of-pack claim contradictions vs. back-of-pack declarations), whole-food percentage transparency, synthetic fillers, and custom avoided ingredients on a `0–100` Clean-Label Scale.
- **Compulsory vs. Optional Best 4 (`±25%`) + Anti-Bot Catalog Fallback:**
  - Automatically displays **Best 4 Clean Alternatives** (`0.75x–1.25x` INR price range) on flagged items, or expands **Best 4** on demand for safe items via `"View Similar Best 4 Products"`.
  - If live marketplace search encounters CAPTCHA / anti-bot protection or zero parsed items, seamlessly falls back to `GET /api/products` and displays **`Best 4 from NutriShield Verified Catalog`**.
- **Unified 3-Platform Cart & On-Demand AI Breakdown:**
  - Persists audited carts across the local Store, Amazon.in, and Flipkart (`nutrishield_platform_carts`) with a **Current Site Cart** vs. **All 3 Platforms** checkout summary toggle (`POST /api/checkout-summary`).
  - Provides a click-triggered **`Get AI Product Breakdown`** card (`POST /api/products/ai-summary`) grounded strictly in deterministic audit findings (using Gemini 2.5 Flash when `GEMINI_API_KEY` is configured or deterministic synthesis offline).
  - Syncs `NUTRISHIELD_AUTH_TOKEN` and profile changes in real time via `chrome.storage.onChanged` across all open retailer tabs without page reloads.

## Setup & Run Instructions

### One-Command Windows Launch

```powershell
.\start.ps1
```

`start.ps1` sets up `/backend/.venv` and installs `/backend/requirements.txt` if needed, ensures `/web` dependencies and `/extension/dist` exist, launches FastAPI on port `8000`, and launches Vite on port `5173`.

### Manual Component Commands

```powershell
# 1. Backend API (FastAPI + SQLite)
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m uvicorn main:app --reload --port 8000

# 2. Web Portal (React + Vite)
cd web
npm install
npm run dev -- --port 5173

# 3. Chrome Extension Build (outputs /extension/dist)
cd extension
npm install
npm run build
```

### Load Chrome Extension (Manifest V3)

1. Open `chrome://extensions` in Google Chrome.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select `/extension/dist`.

## Workflow Walkthrough

1. **Register & Customize Profile (`/register` -> `/profile`):** Create an account at `http://localhost:5173/register`, toggle any of the 18 metabolic/dermatological sensitivities or add custom INS codes on `/profile`, and click **Save Health Profile**—the extension popup and open tabs sync immediately to `Synced`.
2. **Browse, Compare & Simulate Cart (`/` or `/store`):** Search products, paste an Amazon/Flipkart URL or ingredient string, inspect ingredient breakdowns, click **`Get AI Product Breakdown`**, add multiple products to the Cart drawer, and run **Run Checkout Health Summary** or **Swap in Cart**.
3. **Back-of-Pack OCR Scanner (`/scanner`):** Upload a label image (or test files inside `/backend/sample_labels/`), paste a product image URL, or paste raw ingredients to normalize INS tokens and rank cleaner catalog alternatives.
4. **Live Shopping (`amazon.in` & `flipkart.com`):** Open product pages or `/gp/cart` / `/viewcart` to view floating pill alerts, Best 4 (`±25%`) recommendations, and unified 3-platform checkout summaries.
