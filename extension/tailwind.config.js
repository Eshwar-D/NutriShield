/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './popup.html',
    './src/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        ns: {
          bg: '#FAF9F6',
          surface: '#FFFFFF',
          border: '#E5E7EB',
          text: '#111827',
          muted: '#4B5563',
          primary: '#14532D',
          'primary-hover': '#166534',
          'primary-soft': '#F0FDF4',
          'risk-high': '#B91C1C',
          'risk-high-bg': '#FEF2F2',
          'risk-high-border': '#FECACA',
          'risk-mod': '#B45309',
          'risk-mod-bg': '#FFFBEB',
          'risk-mod-border': '#FDE68A',
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
        mono: [
          '"JetBrains Mono"',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          'monospace',
        ],
      },
    },
  },
  plugins: [],
};
