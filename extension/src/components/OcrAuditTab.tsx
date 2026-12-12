import React, { useState } from 'react';
import type { AuditFlag, AuditResult, GreenwashingAlert, HealthProfile, OcrExtractResponse } from '../types';
import { API_BASE_URL } from '../utils/profileStorage';
import { runLocalFallbackAudit } from '../utils/localFallbackAudit';

interface OcrAuditTabProps {
  token: string | null;
  profile: HealthProfile;
}

const SAMPLE_DECEPTIVE_INGREDIENTS =
  'Rolled Oats, Maltodextrin, Preservative (INS 211), Artificial Flavour';
const SAMPLE_DECEPTIVE_CLAIMS = 'Sugar-Free, 100% Natural';

export const OcrAuditTab: React.FC<OcrAuditTabProps> = ({ token, profile }) => {
  const [ingredientsText, setIngredientsText] = useState('');
  const [claimsText, setClaimsText] = useState('');
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrTokens, setOcrTokens] = useState<string[]>([]);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditResult, setAuditResult] = useState<AuditResult | null>(null);

  const parseClaims = (rawClaims: string): string[] =>
    rawClaims
      .split(',')
      .map((c) => c.trim())
      .filter((c) => c.length > 0);

  const executeAudit = async (
    rawIngredients: string,
    rawClaims: string,
    preNormalizedTokens?: string[],
  ) => {
    const claimsList = parseClaims(rawClaims);
    if (!rawIngredients.trim() && (!preNormalizedTokens || preNormalizedTokens.length === 0)) {
      return;
    }

    setAuditLoading(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const response = await fetch(`${API_BASE_URL}/api/audit/analyze`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ingredients: rawIngredients,
          normalized_tokens: preNormalizedTokens,
          claims: claimsList,
          profile,
        }),
      });

      if (response.ok) {
        const data = (await response.json()) as {
          overall_severity?: 'safe' | 'moderate' | 'high';
          overallSeverity?: 'safe' | 'moderate' | 'high';
          normalized_tokens?: string[];
          normalizedTokens?: string[];
          risk_flags?: AuditFlag[];
          riskFlags?: AuditFlag[];
          greenwashing_alerts?: GreenwashingAlert[];
          greenwashingAlerts?: GreenwashingAlert[];
        };

        const rawRiskFlags = data.riskFlags ?? data.risk_flags;
        const rawGreenwashing = data.greenwashingAlerts ?? data.greenwashing_alerts;
        const rawTokens = data.normalizedTokens ?? data.normalized_tokens ?? preNormalizedTokens;

        const riskFlags = Array.isArray(rawRiskFlags) ? rawRiskFlags : [];
        const greenwashingAlerts = Array.isArray(rawGreenwashing) ? rawGreenwashing : [];
        const normalizedTokens = Array.isArray(rawTokens) ? rawTokens : [];

        const localEnrich = runLocalFallbackAudit(
          rawIngredients,
          claimsList,
          profile,
          normalizedTokens,
        );

        const overallSeverity =
          data.overallSeverity ??
          data.overall_severity ??
          (riskFlags.some((f) => f.severity === 'high') ||
          greenwashingAlerts.length > 0 ||
          localEnrich.regulatoryAlerts.some((r) => r.banLevel === 'banned_restricted')
            ? 'high'
            : riskFlags.some((f) => f.severity === 'moderate') || localEnrich.cleanLabelScore < 75
              ? 'moderate'
              : 'safe');

        setAuditResult({
          source: 'backend',
          overallSeverity,
          cleanLabelScore: localEnrich.cleanLabelScore,
          disqualified: localEnrich.disqualified,
          honestyIssues: localEnrich.honestyIssues,
          labReport: localEnrich.labReport,
          regulatoryAlerts: localEnrich.regulatoryAlerts,
          normalizedTokens,
          riskFlags,
          greenwashingAlerts,
        });
        return;
      }
    } catch {
      // Backend audit endpoint unavailable — fall through to local deterministic analyzer
    } finally {
      setAuditLoading(false);
    }

    const fallback = runLocalFallbackAudit(
      rawIngredients,
      claimsList,
      profile,
      preNormalizedTokens,
    );
    setAuditResult(fallback);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedFileName(file.name);
    setOcrError(null);
    setOcrLoading(true);
    setOcrTokens([]);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const headers: Record<string, string> = {};
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const response = await fetch(`${API_BASE_URL}/api/ocr/extract-file`, {
        method: 'POST',
        headers,
        body: formData,
      });

      if (!response.ok) {
        throw new Error(`OCR service returned HTTP ${response.status}`);
      }

      const data = (await response.json()) as OcrExtractResponse;
      const extracted = data.normalized_tokens ?? data.extracted_tokens ?? [];
      const rawText =
        typeof data.raw_text === 'string' && data.raw_text.trim().length > 0
          ? data.raw_text
          : extracted.join(', ');

      setOcrTokens(extracted);
      if (rawText) {
        setIngredientsText(rawText);
      }

      await executeAudit(rawText, claimsText, extracted);
    } catch (err: unknown) {
      const message =
        err instanceof TypeError
          ? 'OCR backend (localhost:8000) is offline. Paste raw ingredients below to run the local fallback audit.'
          : err instanceof Error
            ? err.message
            : 'Unable to extract label text from image.';
      setOcrError(message);
    } finally {
      setOcrLoading(false);
      e.target.value = '';
    }
  };

  const handleFillSample = () => {
    setIngredientsText(SAMPLE_DECEPTIVE_INGREDIENTS);
    setClaimsText(SAMPLE_DECEPTIVE_CLAIMS);
    setOcrTokens([]);
    setOcrError(null);
  };

  const handleManualAudit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeAudit(ingredientsText, claimsText, ocrTokens.length > 0 ? ocrTokens : undefined);
  };

  return (
    <div className="space-y-3">
      {/* Mode 1: Upload Label Photo */}
      <section className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[12px] font-semibold text-[#111827]">
            Upload Label Photo (OCR)
          </h2>
          <span className="ns-mono rounded border border-[#E5E7EB] bg-[#FAF9F6] px-2 py-0.5 text-[10px] font-medium text-[#4B5563]">
            /api/ocr/extract-file
          </span>
        </div>

        <label className="mt-2.5 block cursor-pointer rounded border border-dashed border-[#D1D5DB] bg-[#FAF9F6] px-3 py-3.5 text-center transition-colors hover:border-[#14532D]">
          <input
            type="file"
            accept="image/*"
            onChange={handlePhotoUpload}
            className="hidden"
          />
          <div className="text-[12px] font-semibold text-[#14532D]">
            {ocrLoading ? 'Extracting Ingredients...' : 'Choose Back-of-Pack Image'}
          </div>
          <div className="ns-mono mt-1 truncate text-[10px] text-[#4B5563]">
            {selectedFileName ?? 'PNG, JPG, WEBP supported'}
          </div>
        </label>

        {ocrError && (
          <div className="mt-2 rounded border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-2 text-[11px] text-[#B45309]">
            {ocrError}
          </div>
        )}

        {(ocrTokens ?? []).length > 0 && (
          <div className="mt-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[#4B5563]">
              Extracted Normalized Tokens
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {(ocrTokens ?? []).map((tok, idx) => (
                <span
                  key={`${tok}-${idx}`}
                  className="ns-mono rounded border border-[#E5E7EB] bg-[#FAF9F6] px-1.5 py-0.5 text-[10px] text-[#111827]"
                >
                  {tok}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Mode 2: Paste Raw Ingredients */}
      <section className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[12px] font-semibold text-[#111827]">
            Paste Raw Ingredients
          </h2>
          <button
            type="button"
            onClick={handleFillSample}
            className="rounded border border-[#E5E7EB] bg-[#FAF9F6] px-2 py-1 text-[10px] font-semibold text-[#14532D] transition-colors hover:border-[#14532D]"
          >
            Fill Sample Deceptive Label
          </button>
        </div>

        <form onSubmit={handleManualAudit} className="mt-2.5 space-y-2.5">
          <div>
            <label
              htmlFor="ns-raw-ingredients"
              className="block text-[11px] font-medium text-[#4B5563]"
            >
              Ingredient List
            </label>
            <textarea
              id="ns-raw-ingredients"
              rows={3}
              value={ingredientsText}
              onChange={(e) => setIngredientsText(e.target.value)}
              placeholder="e.g. Rolled Oats, Maltodextrin, Preservative (INS 211)"
              className="ns-mono mt-1 w-full rounded border border-[#E5E7EB] bg-[#FAF9F6] p-2 text-[11px] text-[#111827] placeholder-[#9CA3AF] focus:border-[#14532D] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="ns-claims-input"
              className="block text-[11px] font-medium text-[#4B5563]"
            >
              Front-of-Pack Claims (Optional)
            </label>
            <input
              id="ns-claims-input"
              type="text"
              value={claimsText}
              onChange={(e) => setClaimsText(e.target.value)}
              placeholder="Sugar-Free, 100% Natural"
              className="mt-1 w-full rounded border border-[#E5E7EB] bg-[#FAF9F6] px-2.5 py-1.5 text-[12px] text-[#111827] placeholder-[#9CA3AF] focus:border-[#14532D] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={auditLoading || (!ingredientsText.trim() && ocrTokens.length === 0)}
            className="w-full rounded-md bg-[#14532D] px-3.5 py-2 text-[12px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {auditLoading ? 'Auditing Label...' : 'Audit Label'}
          </button>
        </form>
      </section>

      {/* Audit Result Panel */}
      {auditResult && (
        <section className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`ns-mono rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                auditResult.overallSeverity === 'high'
                  ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                  : auditResult.overallSeverity === 'moderate'
                    ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]'
                    : 'border-[#14532D]/20 bg-[#F0FDF4] text-[#14532D]'
              }`}
            >
              {auditResult.overallSeverity === 'high'
                ? 'High Risk Detected'
                : auditResult.overallSeverity === 'moderate'
                  ? 'Moderate Additive Alert'
                  : 'Profile Safe'}
            </span>
            <span className="ns-mono text-[10px] text-[#4B5563]">
              {auditResult.source === 'backend' ? 'Backend API' : 'Local Fallback'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`ns-mono rounded border px-2 py-0.5 text-[10px] font-semibold ${
                auditResult.cleanLabelScore >= 80
                  ? 'border-[#14532D]/20 bg-[#F0FDF4] text-[#14532D]'
                  : auditResult.cleanLabelScore >= 60
                    ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]'
                    : 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
              }`}
            >
              Clean-Label: {auditResult.cleanLabelScore}/100
            </span>
            {auditResult.labReport && (
              <span
                title={`Verified via ${auditResult.labReport.reportSource}`}
                className="ns-mono rounded border border-[#14532D]/20 bg-[#F0FDF4] px-2 py-0.5 text-[10px] font-semibold text-[#14532D]"
              >
                INDEPENDENT LAB-TESTED
              </span>
            )}
          </div>

          {/* International Regulatory Bans */}
          {(Array.isArray(auditResult.regulatoryAlerts) ? auditResult.regulatoryAlerts : []).length >
            0 && (
            <div className="space-y-1.5">
              {(Array.isArray(auditResult.regulatoryAlerts)
                ? auditResult.regulatoryAlerts
                : []
              ).map((reg) => (
                <div
                  key={reg.id}
                  className={`rounded border p-2.5 ${
                    reg.banLevel === 'banned_restricted'
                      ? 'border-[#FECACA] bg-[#FEF2F2]'
                      : 'border-[#FDE68A] bg-[#FFFBEB]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span
                      className={`ns-mono text-[9px] font-semibold uppercase ${
                        reg.banLevel === 'banned_restricted'
                          ? 'text-[#B91C1C]'
                          : 'text-[#B45309]'
                      }`}
                    >
                      {reg.badgeText}
                    </span>
                    <span className="ns-mono text-[10px] font-semibold text-[#111827]">
                      {reg.canonicalName}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-[#111827]">
                    {reg.rationale}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Normalized Tokens */}
          {(auditResult.normalizedTokens ?? []).length > 0 && (
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[#4B5563]">
                Normalized Chemical Tokens
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {(auditResult.normalizedTokens ?? []).map((tokenItem, idx) => (
                  <span
                    key={`${tokenItem}-${idx}`}
                    className="ns-mono rounded border border-[#E5E7EB] bg-[#FAF9F6] px-1.5 py-0.5 text-[10px] text-[#111827]"
                  >
                    {tokenItem}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Greenwashing Contradictions */}
          {(auditResult.greenwashingAlerts ?? []).length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[#B91C1C]">
                Greenwashing Contradictions
              </div>
              {(auditResult.greenwashingAlerts ?? []).map((gw, idx) => (
                <div
                  key={`${gw.claim}-${idx}`}
                  className="rounded border border-[#FECACA] bg-[#FEF2F2] p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#B91C1C]">
                      Claim: {gw.claim}
                    </span>
                    <span className="ns-mono text-[10px] font-medium text-[#B91C1C]">
                      {gw.contradictedBy}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-[#111827]">
                    {gw.rationale}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Biological Risk Flags */}
          {(auditResult.riskFlags ?? []).length > 0 ? (
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[#4B5563]">
                Biological Risk Flags
              </div>
              {(auditResult.riskFlags ?? []).map((flag, idx) => (
                <div
                  key={`${flag.compound}-${idx}`}
                  className={`rounded border p-2.5 ${
                    flag.severity === 'high'
                      ? 'border-[#FECACA] bg-[#FEF2F2]'
                      : 'border-[#FDE68A] bg-[#FFFBEB]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`ns-mono text-[11px] font-semibold ${
                        flag.severity === 'high' ? 'text-[#B91C1C]' : 'text-[#B45309]'
                      }`}
                    >
                      {flag.compound}
                    </span>
                    <span
                      className={`ns-mono text-[10px] font-semibold uppercase ${
                        flag.severity === 'high' ? 'text-[#B91C1C]' : 'text-[#B45309]'
                      }`}
                    >
                      {flag.severity}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-[#111827]">
                    {flag.rationale}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            (auditResult.greenwashingAlerts ?? []).length === 0 && (
              <div className="rounded border border-[#14532D]/20 bg-[#F0FDF4] p-2.5 text-[11px] text-[#14532D]">
                No flagged ingredients or marketing contradictions detected for your active profile.
              </div>
            )
          )}
        </section>
      )}
    </div>
  );
};
