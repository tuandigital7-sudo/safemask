/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './landing.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // 2027 Signature Palette: Luminous Midnight Titanium + Bio-Emerald Jade + Electric Cyan
        obsidian: '#050811',
        graphite: '#0B1120',
        surface: '#10192D',
        elevated: '#17233D',
        borderdark: '#223354',
        emeraldbrand: {
          DEFAULT: '#00E599',
          bright: '#2AF5B5',
          soft: '#6EE7C8',
          deep: '#059669',
          muted: 'rgba(0, 229, 153, 0.14)',
        },
        luminous: {
          DEFAULT: '#2563EB',
          bright: '#38BDF8',
          soft: '#93C5FD',
        },
        solar: {
          DEFAULT: '#F59E0B',
          bright: '#FBBF24',
        },
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"SF Pro Display"',
          '"Inter"',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
        mono: [
          '"SF Mono"',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'monospace',
        ],
      },
      boxShadow: {
        emerald: '0 0 28px rgba(0, 229, 153, 0.26), 0 0 56px rgba(37, 99, 235, 0.16)',
        card: '0 10px 30px rgba(2, 5, 14, 0.55), inset 0 1px 0 rgba(186, 230, 253, 0.12)',
      },
    },
  },
  plugins: [],
};
