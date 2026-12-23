/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef2ff',
          100: '#e0e7ff',
          500: '#4338ca',
          600: '#3730a3',
          700: '#312e81',
        },
        accent: {
          DEFAULT: '#22c55e',
          dark: '#15803d',
          soft: '#86efac',
        },
        app: {
          border: '#312e81',
        },
        slate: {
          950: '#0f0f23',
          900: '#1b1b30',
          800: '#27273b',
          700: '#334155',
          400: '#94a3b8',
        },
      },
      fontFamily: {
        sans: ['Noto Sans', 'Be Vietnam Pro', 'ui-sans-serif', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Arial', 'sans-serif'],
        display: ['Be Vietnam Pro', 'Noto Sans', 'ui-sans-serif', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Arial', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
