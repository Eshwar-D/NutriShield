export interface LabReportRecord {
  brand: string;
  productKeyword?: string;
  reportSource: string;
  verifiedMetrics: string[];
}

const INDEPENDENT_LAB_REPORTS: LabReportRecord[] = [
  {
    brand: 'The Whole Truth',
    reportSource: 'Trustified / NABL Lab Report',
    verifiedMetrics: ['Macro Accuracy', 'Heavy-Metal Safety', 'Zero Amino Spiking'],
  },
  {
    brand: 'Whole Truth',
    reportSource: 'Trustified / NABL Lab Report',
    verifiedMetrics: ['Macro Accuracy', 'Heavy-Metal Safety', 'Clean Label Purity'],
  },
  {
    brand: 'Naturaltein',
    reportSource: 'Eurofins / Cologne List / Trustified',
    verifiedMetrics: ['Protein Purity', 'Zero Amino Spiking', 'Heavy-Metal Safety'],
  },
  {
    brand: 'Avvatar',
    reportSource: 'Trustified / NABL Lab Report',
    verifiedMetrics: ['Macro Accuracy', 'Heavy-Metal Safety', 'Batch Purity'],
  },
  {
    brand: 'Nakpro',
    productKeyword: 'isolate',
    reportSource: 'Trustified / NABL Lab Report',
    verifiedMetrics: ['Protein Accuracy', 'Heavy-Metal Safety'],
  },
  {
    brand: 'Nakpro',
    productKeyword: 'perform',
    reportSource: 'Trustified / NABL Lab Report',
    verifiedMetrics: ['Protein Accuracy', 'Heavy-Metal Safety'],
  },
  {
    brand: 'MuscleBlaze',
    productKeyword: 'biozyme',
    reportSource: 'Trustified / Labdoor / NABL Lab Report',
    verifiedMetrics: ['Protein Accuracy', 'Heavy-Metal Safety', 'Zero Amino Spiking'],
  },
  {
    brand: 'Organic India',
    reportSource: 'SGS / NABL Batch Test Report',
    verifiedMetrics: ['Pesticide-Free', 'Heavy-Metal Safety', 'Botanical Purity'],
  },
  {
    brand: '24 Mantra',
    reportSource: 'Eurofins / NABL Organic Residue Report',
    verifiedMetrics: ['Pesticide Residue Compliance', 'Heavy-Metal Safety'],
  },
  {
    brand: 'Pintola',
    productKeyword: 'all natural',
    reportSource: 'Trustified / NABL Lab Report',
    verifiedMetrics: ['Aflatoxin Safe', 'Macro Accuracy', 'Zero Palm Oil'],
  },
  {
    brand: 'Pintola',
    productKeyword: 'unsweetened',
    reportSource: 'Trustified / NABL Lab Report',
    verifiedMetrics: ['Aflatoxin Safe', 'Macro Accuracy', 'Zero Hydrogenated Fat'],
  },
  {
    brand: 'TrueGrain',
    reportSource: 'NABL Accredited Batch Test Report',
    verifiedMetrics: ['Wholegrain Purity', 'Heavy-Metal Safety'],
  },
  {
    brand: 'PureHarvest',
    reportSource: 'NABL Accredited Batch Test Report',
    verifiedMetrics: ['Preservative-Free Verification', 'Microbial Safety'],
  },
  {
    brand: 'DermaCalm',
    reportSource: 'SGS Dermatological Patch & Purity Report',
    verifiedMetrics: ['Sulfate-Free Purity', 'Heavy-Metal Safety'],
  },
];

export function findIndependentLabReport(
  productName: string,
  brand?: string,
): LabReportRecord | null {
  const combined = `${brand ?? ''} ${productName}`.toLowerCase();
  if (!combined.trim()) return null;

  for (const record of INDEPENDENT_LAB_REPORTS) {
    if (!combined.includes(record.brand.toLowerCase())) {
      continue;
    }

    if (record.productKeyword) {
      if (!combined.includes(record.productKeyword.toLowerCase())) {
        continue;
      }
    }

    return record;
  }

  return null;
}
