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
          bg: '#F8F7F4',
          surface: '#FFFFFF',
          sand: '#F2EFE9',
          border: '#E2E0D8',
          text: '#0F172A',
          muted: '#475569',
          primary: '#134E2A',
          'primary-hover': '#166534',
          'primary-soft': '#ECFDF5',
          safe: '#15803D',
          'safe-bg': '#F0FDF4',
          'safe-border': '#BBF7D0',
          'risk-high': '#B91C1C',
          'risk-high-bg': '#FEF2F2',
          'risk-high-border': '#FECACA',
          'risk-mod': '#B45309',
          'risk-mod-bg': '#FFFBEB',
          'risk-mod-border': '#FDE68A',
        },
      },
      fontFamily: {
        display: [
          '"Plus Jakarta Sans"',
          'Inter',
          'system-ui',
          '-apple-system',
          'sans-serif',
        ],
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
