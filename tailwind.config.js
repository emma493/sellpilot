/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Plus Jakarta Sans', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      colors: {
        brand: Object.fromEntries(
          [50, 100, 200, 500, 600, 700].map((n) => [n, `rgb(var(--brand-${n}) / <alpha-value>)`]),
        ),
        canvas: '#E8EBEE',
        cardbg: '#F4F5F7',
        ink: '#111827',
        muted: '#6B7280',
        faint: '#9CA3AF',
      },
      keyframes: {
        rise: { from: { opacity: '0', transform: 'translateY(14px)' }, to: { opacity: '1', transform: 'none' } },
        pop: { '0%': { transform: 'scale(.6)', opacity: '0' }, '70%': { transform: 'scale(1.08)' }, '100%': { transform: 'scale(1)', opacity: '1' } },
        float: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-12px)' } },
        fall: { from: { transform: 'translateY(-10vh) rotate(0)' }, to: { transform: 'translateY(110vh) rotate(720deg)' } },
      },
      animation: {
        rise: 'rise .45s ease-out both',
        pop: 'pop .4s ease-out both',
        float: 'float 5s ease-in-out infinite',
        fall: 'fall 2.6s linear both',
      },
      boxShadow: {
        shell: '0 20px 50px rgba(0, 0, 0, 0.05)',
        soft: '0 8px 30px rgb(0,0,0,0.04)',
        glow: '0 10px 30px rgb(var(--brand-600) / 0.35)',
      },
    },
  },
  plugins: [],
}

