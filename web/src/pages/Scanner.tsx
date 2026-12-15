import React, { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { API_BASE_URL } from '../config/api';
import { getStoredToken } from '../lib/authBridge';
import {
  type AuditFlagItem,
  type GreenwashingAlertItem,
  type RegulatoryAlertItem,
  type SubstituteOptionItem,
  formatInr,
  getScorePillClasses,
  getStoreButtonClasses,
  getStoreBuyLabel,
  getStoreSearchUrl,
} from '../lib/productScoring';

type ScanMode = 'upload' | 'url' | 'text';

interface OcrResponse {
  raw_text: string;
  normalized_tokens: string[];
  extracted_tokens: string[];
  confidence_score: number;
}

interface ScanAuditResponse {
  overall_severity: 'safe' | 'moderate' | 'high';
  clean_label_score: number;
  disqualified: boolean;
  honesty_issues: string[];
  regulatory_alerts: RegulatoryAlertItem[];
  normalized_tokens: string[];
  risk_flags: AuditFlagItem[];
  greenwashing_alerts: GreenwashingAlertItem[];
  substitutes?: SubstituteOptionItem[];
}

const SUBCATEGORY_OPTIONS = [
  'Auto-Detect from Ingredients',
  'Breakfast & Cereals',
  'Snacks & Namkeen',
  'Biscuits & Cookies',
  'Sauces, Spreads & Condiments',
  'Beverages & Health Drinks',
  'Protein & Nutrition',
  'Shampoos & Hair Cleansers',
  'Face Wash & Cleansers',
  'Moisturizers & Lotions',
  'Sunscreens',
  'Soaps & Body Wash',
  'Lip Care & Deodorants',
] as const;

export const Scanner: React.FC = () => {
  const [mode, setMode] = useState<ScanMode>('upload');
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [rawIngredients, setRawIngredients] = useState('');
  const [claimsInput, setClaimsInput] = useState('');
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>(
    'Auto-Detect from Ingredients',
  );
  const [targetPriceInput, setTargetPriceInput] = useState('');

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [ocrLoading, setOcrLoading] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [ocrResult, setOcrResult] = useState<OcrResponse | null>(null);
  const [auditResult, setAuditResult] = useState<ScanAuditResponse | null>(null);

  const runLiveAudit = async (
    ingredientsText: string,
    preTokens?: string[],
  ) => {
    const cleaned = ingredientsText.trim();
    if (!cleaned && (!preTokens || preTokens.length === 0)) {
      setErrorMsg('No ingredients found to audit. Paste ingredient text or try a clearer photo.');
      return;
    }

    setAuditLoading(true);
    setErrorMsg(null);
    try {
      const token = getStoredToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const claims = claimsInput
        .split(',')
        .map((c) => c.trim())
        .filter((c) => c.length > 0);
      const parsedPrice = parseFloat(targetPriceInput);
      const priceInr = Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : 0;

      const res = await fetch(`${API_BASE_URL}/api/audit/analyze`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ingredients: cleaned,
          normalized_tokens: preTokens,
          claims,
          category:
            selectedSubcategory !== 'Auto-Detect from Ingredients'
              ? selectedSubcategory
              : undefined,
          price_inr: priceInr,
        }),
      });

      if (!res.ok) {
        throw new Error(`Audit endpoint returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as ScanAuditResponse;
      setAuditResult(data);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : `Unable to audit label against ${API_BASE_URL}.`,
      );
    } finally {
      setAuditLoading(false);
    }
  };

  const processUploadedFile = async (file: File) => {
    setSelectedFileName(file.name);
    setErrorMsg(null);
    setOcrResult(null);
    setAuditResult(null);

    const localObjectUrl = URL.createObjectURL(file);
    setPreviewUrl((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return localObjectUrl;
    });

    setOcrLoading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch(`${API_BASE_URL}/api/ocr/extract-file`, {
        method: 'POST',
        body: formData,
      });
      if (!res.ok) {
        throw new Error(`OCR service returned HTTP ${res.status}`);
      }
      const ocr = (await res.json()) as OcrResponse;
      setOcrResult(ocr);

      const resolvedText =
        ocr.raw_text?.trim() || (ocr.normalized_tokens ?? []).join(', ');
      setRawIngredients(resolvedText);

      if (!resolvedText) {
        setErrorMsg(
          'No ingredient text could be read from this image. Try cropping closer to the Ingredients box or paste text manually.',
        );
        return;
      }

      await runLiveAudit(resolvedText, ocr.normalized_tokens);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to process image via OCR backend.',
      );
    } finally {
      setOcrLoading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processUploadedFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processUploadedFile(file);
    }
  };

  const handleUrlOcrSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = imageUrlInput.trim();
    if (!trimmed) {
      setErrorMsg('Enter a valid image URL (https://...)');
      return;
    }

    setErrorMsg(null);
    setOcrResult(null);
    setAuditResult(null);
    setPreviewUrl(trimmed);
    setSelectedFileName(null);
    setOcrLoading(true);

    try {
      const res = await fetch(`${API_BASE_URL}/api/ocr/extract-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image_url: trimmed }),
      });
      if (!res.ok) {
        throw new Error(`Image URL OCR failed (HTTP ${res.status})`);
      }
      const ocr = (await res.json()) as OcrResponse;
      setOcrResult(ocr);

      const resolvedText =
        ocr.raw_text?.trim() || (ocr.normalized_tokens ?? []).join(', ');
      setRawIngredients(resolvedText);

      if (!resolvedText) {
        setErrorMsg('No readable ingredient text found at that image URL.');
        return;
      }

      await runLiveAudit(resolvedText, ocr.normalized_tokens);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to extract label from URL.',
      );
    } finally {
      setOcrLoading(false);
    }
  };

  const handleTextAuditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setOcrResult(null);
    await runLiveAudit(rawIngredients);
  };

  const normalizedTokens =
    auditResult?.normalized_tokens ?? ocrResult?.normalized_tokens ?? [];
  const regAlerts = auditResult?.regulatory_alerts ?? [];
  const riskFlags = auditResult?.risk_flags ?? [];
  const greenwashingAlerts = auditResult?.greenwashing_alerts ?? [];
  const substitutes = auditResult?.substitutes ?? [];

  return (
    <div className="mx-auto max-w-6xl px-6 py-10 space-y-6">
      {/* Page Header */}
      <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-7 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#134E2A]">
          Back-of-Pack Vision &amp; Token Normalizer
        </div>
        <h1 className="font-display mt-1.5 text-[28px] font-bold tracking-tight text-[#0F172A]">
          Back-of-Pack OCR Label Scanner
        </h1>
        <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-[#475569]">
          Upload a back-of-pack product photo, paste an image URL, or enter raw ingredient text to
          normalize FSSAI INS / E-numbers and audit against your synced Health Profile and EU/US
          regulatory standards.
        </p>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Input Panel */}
        <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] lg:col-span-5 space-y-5">
          {/* 3 Input Mode Tabs */}
          <div
            role="tablist"
            aria-label="OCR Input Mode"
            className="grid grid-cols-3 rounded-lg border border-[#E2E0D8] bg-[#F2EFE9] p-1"
          >
            {(
              [
                { id: 'upload', label: 'Upload Photo' },
                { id: 'url', label: 'Image URL' },
                { id: 'text', label: 'Paste Text' },
              ] as const
            ).map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setMode(tab.id);
                    setErrorMsg(null);
                  }}
                  className={`rounded-md px-3 py-2 text-sm font-semibold transition-colors ${
                    active
                      ? 'bg-[#134E2A] text-[#FFFFFF]'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Optional Audit Context Controls */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="scanner-subcat"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#475569]"
              >
                Category (For Best 4 Swaps)
              </label>
              <select
                id="scanner-subcat"
                value={selectedSubcategory}
                onChange={(e) => setSelectedSubcategory(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3 py-2.5 text-sm text-[#0F172A] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
              >
                {SUBCATEGORY_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="scanner-price"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#475569]"
              >
                Item Price ₹ (Optional ±25%)
              </label>
              <input
                id="scanner-price"
                type="number"
                min={0}
                value={targetPriceInput}
                onChange={(e) => setTargetPriceInput(e.target.value)}
                placeholder="e.g. 240"
                className="font-mono mt-1.5 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="scanner-claims"
              className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#475569]"
            >
              Front-of-Pack Claims (Optional, comma-separated)
            </label>
            <input
              id="scanner-claims"
              type="text"
              value={claimsInput}
              onChange={(e) => setClaimsInput(e.target.value)}
              placeholder="Sugar-Free, 100% Natural, No Palm Oil"
              className="mt-1.5 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          {/* Mode 1: Drag-and-Drop / File Upload */}
          {mode === 'upload' && (
            <div className="space-y-3">
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed p-8 text-center transition-colors ${
                  isDragging
                    ? 'border-[#134E2A] bg-[#ECFDF5]'
                    : 'border-[#CBD5E1] bg-[#F8F7F4] hover:border-[#134E2A]'
                }`}
              >
                <svg
                  width="32"
                  height="32"
                  viewBox="0 0 24 24"
                  fill="none"
                  className="text-[#134E2A]"
                  aria-hidden="true"
                >
                  <path
                    d="M12 16V4M12 4L7 9M12 4L17 9M4 16V18C4 19.1046 4.89543 20 6 20H18C19.1046 20 20 19.1046 20 18V16"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span className="mt-3 text-[15px] font-semibold text-[#0F172A]">
                  {ocrLoading ? 'Running Pillow + OCR...' : 'Drop label photo or click to upload'}
                </span>
                <span className="mt-1 font-mono text-xs text-[#475569]">
                  Supports PNG, JPG, WEBP (max 8 MB)
                </span>
                {selectedFileName && (
                  <span className="mt-2.5 rounded-md border border-[#E2E0D8] bg-[#FFFFFF] px-3 py-1 font-mono text-xs font-medium text-[#134E2A]">
                    {selectedFileName}
                  </span>
                )}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
            </div>
          )}

          {/* Mode 2: Image URL */}
          {mode === 'url' && (
            <form onSubmit={(e) => void handleUrlOcrSubmit(e)} className="space-y-3.5">
              <div>
                <label
                  htmlFor="scanner-img-url"
                  className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#475569]"
                >
                  Product Back-of-Pack Image URL
                </label>
                <input
                  id="scanner-img-url"
                  type="url"
                  required
                  value={imageUrlInput}
                  onChange={(e) => setImageUrlInput(e.target.value)}
                  placeholder="https://m.media-amazon.com/images/..."
                  className="font-mono mt-1.5 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={ocrLoading || auditLoading}
                className="w-full rounded-lg bg-[#134E2A] px-4 py-3 text-[15px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534] disabled:opacity-60"
              >
                {ocrLoading ? 'Fetching & Extracting OCR...' : 'Fetch & Audit Image URL'}
              </button>
            </form>
          )}

          {/* Mode 3: Direct Ingredient Text */}
          {mode === 'text' && (
            <form onSubmit={(e) => void handleTextAuditSubmit(e)} className="space-y-3.5">
              <div>
                <label
                  htmlFor="scanner-raw-text"
                  className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#475569]"
                >
                  Ingredient Declaration Text
                </label>
                <textarea
                  id="scanner-raw-text"
                  rows={6}
                  required
                  value={rawIngredients}
                  onChange={(e) => setRawIngredients(e.target.value)}
                  placeholder="Refined Wheat Flour (Maida), Palm Oil, Maltodextrin, Preservative (INS 211), Tartrazine (INS 102), Artificial Flavour"
                  className="font-mono mt-1.5 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] p-3.5 text-sm leading-relaxed text-[#0F172A] placeholder-[#94A3B8] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={auditLoading}
                className="w-full rounded-lg bg-[#134E2A] px-4 py-3 text-[15px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534] disabled:opacity-60"
              >
                {auditLoading ? 'Analyzing Ingredients...' : 'Run Clinical Ingredient Audit'}
              </button>
            </form>
          )}

          {/* Image Preview */}
          {previewUrl && (
            <div className="rounded-xl border border-[#E2E0D8] bg-[#F8F7F4] p-3.5">
              <div className="mb-2 font-mono text-xs font-semibold uppercase text-[#475569]">
                Uploaded / Target Label Preview
              </div>
              <img
                src={previewUrl}
                alt="Back of pack preview"
                className="max-h-48 w-full rounded-lg border border-[#E2E0D8] bg-[#FFFFFF] object-contain p-1.5"
              />
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-sm font-medium text-[#B91C1C]">
              {errorMsg}
            </div>
          )}
        </section>

        {/* Right Live Audit Output Panel */}
        <section className="space-y-5 lg:col-span-7">
          {!ocrResult && !auditResult ? (
            <div className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-10 text-center shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
              <div className="font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#475569]">
                Ready to Audit
              </div>
              <h2 className="font-display mt-2 text-xl font-bold text-[#0F172A]">
                Upload a photo, paste a URL, or enter ingredients on the left
              </h2>
              <p className="mt-2 text-[15px] leading-relaxed text-[#475569]">
                Extracted raw text, normalized FSSAI INS/E-numbers, Clean-Label Score (0–100), EU/US
                regulatory ban checks, and Best 4 cleaner catalog swaps will appear here.
              </p>
            </div>
          ) : (
            <>
              {/* Score & Extracted Tokens Card */}
              <div className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-6 space-y-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E0D8] pb-4">
                  <div>
                    <div className="font-mono text-xs font-semibold uppercase tracking-[0.05em] text-[#475569]">
                      Live Toxicological &amp; Label Verdict
                    </div>
                    <h2 className="font-display mt-1 text-[22px] font-bold text-[#0F172A]">
                      {auditResult
                        ? auditResult.overall_severity === 'high'
                          ? 'High Risk / Restricted Formulation'
                          : auditResult.overall_severity === 'moderate'
                            ? 'Moderate Clean-Label Concerns'
                            : 'Passes Clean-Label & Safety Checks'
                        : 'Extracting Text...'}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {ocrResult && (
                      <span className="font-mono rounded-md border border-[#E2E0D8] bg-[#F2EFE9] px-3 py-1 text-[13px] font-medium text-[#475569]">
                        OCR Conf: {Math.round(ocrResult.confidence_score * 100)}%
                      </span>
                    )}
                    {auditResult && (
                      <span
                        className={`font-mono rounded-md border px-3 py-1 text-[15px] font-semibold ${getScorePillClasses(
                          auditResult.clean_label_score,
                        )}`}
                      >
                        Score: {auditResult.clean_label_score}/100
                      </span>
                    )}
                  </div>
                </div>

                {/* Extracted Raw Text */}
                {(ocrResult?.raw_text || rawIngredients) && (
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-[0.04em] text-[#475569]">
                      Extracted Raw Text
                    </div>
                    <p className="font-mono mt-1.5 rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] p-3.5 text-[13px] leading-relaxed text-[#0F172A]">
                      {ocrResult?.raw_text || rawIngredients}
                    </p>
                  </div>
                )}

                {/* Normalized INS / E-Number Tokens */}
                {normalizedTokens.length > 0 && (
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-[0.04em] text-[#475569]">
                      Normalized INS / Ingredient Tokens ({normalizedTokens.length})
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {normalizedTokens.map((tok) => (
                        <span
                          key={tok}
                          className="font-mono rounded-md border border-[#E2E0D8] bg-[#F2EFE9] px-3 py-1 text-[13px] font-medium text-[#0F172A]"
                        >
                          {tok}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* EU / US Regulatory Bans & Health Triggers */}
              {auditResult && (
                <div className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-6 space-y-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                  <h3 className="font-display text-lg font-bold text-[#0F172A]">
                    Regulatory Bans, Claims &amp; Health Profile Diagnostics
                  </h3>

                  {regAlerts.map((reg) => (
                    <div
                      key={reg.id}
                      className={`rounded-lg border p-3.5 ${
                        reg.banLevel === 'banned_restricted'
                          ? 'border-[#FECACA] bg-[#FEF2F2]'
                          : 'border-[#FDE68A] bg-[#FFFBEB]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`font-mono rounded-md border px-2.5 py-0.5 text-xs font-semibold uppercase ${
                            reg.banLevel === 'banned_restricted'
                              ? 'border-[#FECACA] bg-[#FFFFFF] text-[#B91C1C]'
                              : 'border-[#FDE68A] bg-[#FFFFFF] text-[#B45309]'
                          }`}
                        >
                          {reg.badgeText}
                        </span>
                        <span className="font-mono text-[13px] font-semibold text-[#0F172A]">
                          {reg.canonicalName} ({reg.codeLabel}) · {reg.jurisdictions.join(', ')}
                        </span>
                      </div>
                      <p className="mt-2 text-sm leading-relaxed text-[#0F172A]">{reg.rationale}</p>
                    </div>
                  ))}

                  {greenwashingAlerts.map((gw, idx) => (
                    <div
                      key={`${gw.claim}-${idx}`}
                      className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3.5"
                    >
                      <div className="font-mono text-sm font-semibold text-[#B91C1C]">
                        Deceptive Claim &quot;{gw.claim}&quot; contradicted by {gw.contradictedBy}
                      </div>
                      <p className="mt-1.5 text-sm text-[#0F172A]">{gw.rationale}</p>
                    </div>
                  ))}

                  {riskFlags.map((flag, idx) => (
                    <div
                      key={`${flag.compound}-${idx}`}
                      className={`rounded-lg border p-3.5 ${
                        flag.severity === 'high'
                          ? 'border-[#FECACA] bg-[#FEF2F2]'
                          : 'border-[#FDE68A] bg-[#FFFBEB]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-mono text-sm font-semibold ${
                            flag.severity === 'high' ? 'text-[#B91C1C]' : 'text-[#B45309]'
                          }`}
                        >
                          {flag.compound}
                          {flag.isProfileTrigger ? ' · Personal Profile Trigger' : ''}
                        </span>
                        <span className="font-mono text-xs font-semibold uppercase text-[#475569]">
                          {flag.severity}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm text-[#0F172A]">{flag.rationale}</p>
                    </div>
                  ))}

                  {regAlerts.length === 0 &&
                    greenwashingAlerts.length === 0 &&
                    riskFlags.length === 0 && (
                      <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-sm font-medium text-[#15803D]">
                        No EU/US restricted additives, deceptive claims, or personal health profile
                        triggers detected on this label.
                      </div>
                    )}
                </div>
              )}

              {/* Best 4 Cleaner Alternatives */}
              {substitutes.length > 0 && (
                <div className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-6 space-y-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-lg font-bold text-[#0F172A]">
                      Best 4 Cleaner Catalog Alternatives (±25% Range)
                    </h3>
                    <span className="font-mono text-sm font-semibold text-[#134E2A]">
                      Top {substitutes.length}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    {substitutes.map((sub, idx) => {
                      const subUrl = getStoreSearchUrl({
                        name: sub.name,
                        source_store: sub.source_store,
                        store_url: sub.store_url,
                      });
                      return (
                        <div
                          key={sub.id}
                          className="flex flex-col justify-between rounded-xl border border-[#E2E0D8] bg-[#F8F7F4] p-4"
                        >
                          <div className="flex items-start gap-3">
                            <img
                              src={sub.image_url || '/images/f5.jpg'}
                              alt={sub.name}
                              className="h-16 w-16 shrink-0 rounded-lg border border-[#E2E0D8] bg-[#FFFFFF] object-contain p-1"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono rounded bg-[#134E2A] px-2 py-0.5 text-xs font-semibold text-[#FFFFFF]">
                                  #{idx + 1}
                                </span>
                                <span className="font-mono text-xs text-[#475569]">
                                  {sub.source_store || sub.category}
                                </span>
                                <span
                                  className={`font-mono ml-auto rounded border px-2 py-0.5 text-xs font-semibold ${getScorePillClasses(
                                    sub.cleanLabelScore,
                                  )}`}
                                >
                                  {sub.cleanLabelScore}/100
                                </span>
                              </div>
                              <div className="mt-1.5 line-clamp-2 text-[15px] font-semibold text-[#0F172A]">
                                {sub.name}
                              </div>
                              <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[13px]">
                                <span className="font-semibold text-[#0F172A]">
                                  {formatInr(sub.price_inr)}
                                </span>
                                {sub.labReport && (
                                  <span className="rounded border border-[#BBF7D0] bg-[#F0FDF4] px-2 py-0.5 text-xs font-semibold text-[#15803D]">
                                    INDEPENDENT LAB-TESTED
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="mt-3 flex justify-end border-t border-[#E2E0D8] pt-2.5">
                            <a
                              href={subUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[13px] transition-colors ${getStoreButtonClasses(
                                sub.source_store || 'Amazon India',
                              )}`}
                            >
                              <span>{getStoreBuyLabel(sub.source_store || 'Amazon India')}</span>
                              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
};
