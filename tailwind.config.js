/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#F8FAFC',
        surface: '#FFFFFF',
        borderSubtle: '#E2E8F0',
        ink: '#0F172A',
        inkMuted: '#475569',
        brand: '#2563EB',
        success: '#16A34A',
        warning: '#D97706',
        danger: '#DC2626',
        vip: '#7C3AED',
      },
      fontFamily: {
        headline: ['"Plus Jakarta Sans"', 'sans-serif'],
        sans: ['Inter', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
      },
    },
  },
  plugins: [],
};
