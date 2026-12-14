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
          clean_label_score?: number;
          cleanLabelScore?: number;
          disqualified?: boolean;
          honesty_issues?: string[];
          honestyIssues?: string[];
          lab_report?: typeof localEnrich.labReport;
          labReport?: typeof localEnrich.labReport;
          regulatory_alerts?: typeof localEnrich.regulatoryAlerts;
          regulatoryAlerts?: typeof localEnrich.regulatoryAlerts;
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

        const regAlerts =
          Array.isArray(data.regulatoryAlerts)
            ? data.regulatoryAlerts
            : Array.isArray(data.regulatory_alerts)
              ? data.regulatory_alerts
              : localEnrich.regulatoryAlerts;

        const honestyIssues =
          Array.isArray(data.honestyIssues)
            ? data.honestyIssues
            : Array.isArray(data.honesty_issues)
              ? data.honesty_issues
              : localEnrich.honestyIssues;

        const labReport =
          data.labReport !== undefined
            ? data.labReport
            : data.lab_report !== undefined
              ? data.lab_report
              : localEnrich.labReport;

        const cleanLabelScore =
          typeof data.cleanLabelScore === 'number'
            ? data.cleanLabelScore
            : typeof data.clean_label_score === 'number'
              ? data.clean_label_score
              : localEnrich.cleanLabelScore;

        const disqualified =
          typeof data.disqualified === 'boolean'
            ? data.disqualified
            : localEnrich.disqualified;

        const overallSeverity =
          data.overallSeverity ??
          data.overall_severity ??
          (riskFlags.some((f) => f.severity === 'high') ||
          greenwashingAlerts.length > 0 ||
          regAlerts.some((r) => r.banLevel === 'banned_restricted')
            ? 'high'
            : riskFlags.some((f) => f.severity === 'moderate') || cleanLabelScore < 75
              ? 'moderate'
              : 'safe');

        setAuditResult({
          source: 'backend',
          overallSeverity,
          cleanLabelScore,
          disqualified,
          honestyIssues,
          labReport,
          regulatoryAlerts: regAlerts,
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
    <div className="space-y-3.5">
      {/* Mode 1: Upload Label Photo */}
      <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex items-center justify-between gap-2">
          <h2 className="ns-display text-[15px] font-bold text-[#0F172A]">
            Upload Label Photo (OCR)
          </h2>
          <span className="ns-mono rounded-md border border-[#E2E0D8] bg-[#F2EFE9] px-2.5 py-0.5 text-[11px] font-medium text-[#475569]">
            /api/ocr/extract-file
          </span>
        </div>

        <label className="mt-3 block cursor-pointer rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8F7F4] px-3.5 py-4 text-center transition-colors hover:border-[#134E2A]">
          <input
            type="file"
            accept="image/*"
            onChange={handlePhotoUpload}
            className="hidden"
          />
          <div className="text-[14px] font-semibold text-[#134E2A]">
            {ocrLoading ? 'Extracting Ingredients...' : 'Choose Back-of-Pack Image'}
          </div>
          <div className="ns-mono mt-1 truncate text-[12px] text-[#475569]">
            {selectedFileName ?? 'PNG, JPG, WEBP supported'}
          </div>
        </label>

        {ocrError && (
          <div className="mt-2.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-[13px] text-[#B45309]">
            {ocrError}
          </div>
        )}

        {(ocrTokens ?? []).length > 0 && (
          <div className="mt-3">
            <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#475569]">
              Extracted Normalized Tokens
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {(ocrTokens ?? []).map((tok, idx) => (
                <span
                  key={`${tok}-${idx}`}
                  className="ns-mono rounded-md border border-[#E2E0D8] bg-[#F2EFE9] px-2 py-0.5 text-[12px] text-[#0F172A]"
                >
                  {tok}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Mode 2: Paste Raw Ingredients */}
      <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex items-center justify-between gap-2">
          <h2 className="ns-display text-[15px] font-bold text-[#0F172A]">
            Paste Raw Ingredients
          </h2>
          <button
            type="button"
            onClick={handleFillSample}
            className="rounded-md border border-[#E2E0D8] bg-[#F2EFE9] px-2.5 py-1 text-[11px] font-semibold text-[#134E2A] transition-colors hover:border-[#134E2A]"
          >
            Sample Label
          </button>
        </div>

        <form onSubmit={handleManualAudit} className="mt-3 space-y-3">
          <div>
            <label
              htmlFor="ns-raw-ingredients"
              className="block text-[13px] font-medium text-[#475569]"
            >
              Ingredient List
            </label>
            <textarea
              id="ns-raw-ingredients"
              rows={3}
              value={ingredientsText}
              onChange={(e) => setIngredientsText(e.target.value)}
              placeholder="e.g. Rolled Oats, Maltodextrin, Preservative (INS 211)"
              className="ns-mono mt-1 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] p-2.5 text-[13px] text-[#0F172A] placeholder-[#94A3B8] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="ns-claims-input"
              className="block text-[13px] font-medium text-[#475569]"
            >
              Front-of-Pack Claims (Optional)
            </label>
            <input
              id="ns-claims-input"
              type="text"
              value={claimsText}
              onChange={(e) => setClaimsText(e.target.value)}
              placeholder="Sugar-Free, 100% Natural"
              className="mt-1 w-full rounded-lg border border-[#E2E0D8] bg-[#F8F7F4] px-3 py-2 text-[14px] text-[#0F172A] placeholder-[#94A3B8] focus:border-[#134E2A] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={auditLoading || (!ingredientsText.trim() && ocrTokens.length === 0)}
            className="w-full rounded-lg bg-[#134E2A] px-4 py-2.5 text-[14px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {auditLoading ? 'Auditing Label...' : 'Audit Label'}
          </button>
        </form>
      </section>

      {/* Audit Result Panel */}
      {auditResult && (
        <section className="rounded-xl border border-[#E2E0D8] bg-[#FFFFFF] p-4 space-y-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`ns-mono rounded-md border px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                auditResult.overallSeverity === 'high'
                  ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                  : auditResult.overallSeverity === 'moderate'
                    ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]'
                    : 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
              }`}
            >
              {auditResult.overallSeverity === 'high'
                ? 'High Risk Detected'
                : auditResult.overallSeverity === 'moderate'
                  ? 'Moderate Additive Alert'
                  : 'Profile Safe'}
            </span>
            <span className="ns-mono text-[12px] text-[#475569]">
              {auditResult.source === 'backend' ? 'Backend API' : 'Local Fallback'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`ns-mono rounded-md border px-2.5 py-0.5 text-[12px] font-semibold ${
                auditResult.cleanLabelScore >= 80
                  ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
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
                className="ns-mono rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-0.5 text-[11px] font-semibold text-[#15803D]"
              >
                INDEPENDENT LAB-TESTED
              </span>
            )}
          </div>

          {/* International Regulatory Bans */}
          {(Array.isArray(auditResult.regulatoryAlerts) ? auditResult.regulatoryAlerts : []).length >
            0 && (
            <div className="space-y-2">
              {(Array.isArray(auditResult.regulatoryAlerts)
                ? auditResult.regulatoryAlerts
                : []
              ).map((reg) => (
                <div
                  key={reg.id}
                  className={`rounded-lg border p-3 ${
                    reg.banLevel === 'banned_restricted'
                      ? 'border-[#FECACA] bg-[#FEF2F2]'
                      : 'border-[#FDE68A] bg-[#FFFBEB]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span
                      className={`ns-mono text-[11px] font-semibold uppercase ${
                        reg.banLevel === 'banned_restricted'
                          ? 'text-[#B91C1C]'
                          : 'text-[#B45309]'
                      }`}
                    >
                      {reg.badgeText}
                    </span>
                    <span className="ns-mono text-[12px] font-semibold text-[#0F172A]">
                      {reg.canonicalName}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[13px] leading-snug text-[#0F172A]">
                    {reg.rationale}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Normalized Tokens */}
          {(auditResult.normalizedTokens ?? []).length > 0 && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#475569]">
                Normalized Chemical Tokens
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {(auditResult.normalizedTokens ?? []).map((tokenItem, idx) => (
                  <span
                    key={`${tokenItem}-${idx}`}
                    className="ns-mono rounded-md border border-[#E2E0D8] bg-[#F2EFE9] px-2 py-0.5 text-[12px] text-[#0F172A]"
                  >
                    {tokenItem}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Greenwashing Contradictions */}
          {(auditResult.greenwashingAlerts ?? []).length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#B91C1C]">
                Greenwashing Contradictions
              </div>
              {(auditResult.greenwashingAlerts ?? []).map((gw, idx) => (
                <div
                  key={`${gw.claim}-${idx}`}
                  className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-[#B91C1C]">
                      Claim: {gw.claim}
                    </span>
                    <span className="ns-mono text-[12px] font-medium text-[#B91C1C]">
                      {gw.contradictedBy}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[13px] leading-snug text-[#0F172A]">
                    {gw.rationale}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Biological Risk Flags */}
          {(auditResult.riskFlags ?? []).length > 0 ? (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#475569]">
                Biological Risk Flags
              </div>
              {(auditResult.riskFlags ?? []).map((flag, idx) => (
                <div
                  key={`${flag.compound}-${idx}`}
                  className={`rounded-lg border p-3 ${
                    flag.severity === 'high'
                      ? 'border-[#FECACA] bg-[#FEF2F2]'
                      : 'border-[#FDE68A] bg-[#FFFBEB]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`ns-mono text-[13px] font-semibold ${
                        flag.severity === 'high' ? 'text-[#B91C1C]' : 'text-[#B45309]'
                      }`}
                    >
                      {flag.compound}
                    </span>
                    <span
                      className={`ns-mono text-[11px] font-semibold uppercase ${
                        flag.severity === 'high' ? 'text-[#B91C1C]' : 'text-[#B45309]'
                      }`}
                    >
                      {flag.severity}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[13px] leading-snug text-[#0F172A]">
                    {flag.rationale}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            (auditResult.greenwashingAlerts ?? []).length === 0 && (
              <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3 text-[13px] text-[#15803D]">
                No flagged ingredients or marketing contradictions detected for your active profile.
              </div>
            )
          )}
        </section>
      )}
    </div>
  );
};
