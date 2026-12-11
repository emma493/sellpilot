/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Plus Jakarta Sans', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      colors: {
        brand: {
          50: '#FFF4EE',
          100: '#FFE6D5',
          200: '#FFC9A8',
          500: '#FF7A00',
          600: '#FF5C00',
          700: '#EA4A00',
        },
        canvas: '#E8EBEE',
        cardbg: '#F4F5F7',
        ink: '#111827',
        muted: '#6B7280',
        faint: '#9CA3AF',
      },
      boxShadow: {
        shell: '0 20px 50px rgba(0, 0, 0, 0.05)',
        soft: '0 8px 30px rgb(0,0,0,0.04)',
        glow: '0 10px 30px rgba(255, 92, 0, 0.35)',
      },
    },
  },
  plugins: [],
}

