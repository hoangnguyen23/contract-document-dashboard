/** @type {import('tailwindcss').Config} */

// One accent colour for the whole app: a deep, calm "bank" blue. It replaces Tailwind's indigo,
// so every indigo-* class in the screens picks it up without touching them one by one.
const brand = {
  50: '#eef4ff',
  100: '#dae6ff',
  200: '#bdd3ff',
  300: '#90b6fd',
  400: '#5c8ff9',
  500: '#386bf3',
  600: '#234fe6',
  700: '#1c3dc9',
  800: '#1d35a3',
  900: '#1d3281',
  950: '#15204e',
};

// A cool, slightly blue grey for text, borders and surfaces, so neutrals sit well next to the accent.
const neutral = {
  50: '#f6f8fa',
  100: '#eef1f5',
  200: '#e1e6ed',
  300: '#cbd3de',
  400: '#97a3b6',
  500: '#66738a',
  600: '#4b576c',
  700: '#384357',
  800: '#232c3d',
  900: '#161d2b',
  950: '#0c111c',
};

export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand,
        indigo: brand,
        slate: neutral,
      },
      fontFamily: {
        sans: ['"Segoe UI Variable Text"', '"Segoe UI"', 'Inter', 'system-ui', '-apple-system', 'Roboto', '"Helvetica Neue"', 'Arial', 'sans-serif'],
        display: ['"Segoe UI Variable Display"', '"Segoe UI"', 'Inter', 'system-ui', '-apple-system', 'Roboto', 'sans-serif'],
        mono: ['"Cascadia Mono"', 'ui-monospace', 'SFMono-Regular', 'Consolas', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px 0 rgb(16 24 40 / 0.04), 0 1px 3px 0 rgb(16 24 40 / 0.04)',
        raised: '0 4px 12px -2px rgb(16 24 40 / 0.08), 0 2px 4px -2px rgb(16 24 40 / 0.04)',
        overlay: '0 24px 48px -12px rgb(16 24 40 / 0.25)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'pop-in': { from: { opacity: '0', transform: 'translateY(8px) scale(0.98)' }, to: { opacity: '1', transform: 'none' } },
      },
      animation: {
        'fade-in': 'fade-in 150ms ease-out',
        'pop-in': 'pop-in 180ms cubic-bezier(0.2, 0.8, 0.2, 1)',
      },
    },
  },
  plugins: [],
}
