/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        display: ['Sora', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      colors: {
        // Brand palette — "signal" theme: deep navy ink with an amber signal accent.
        ink: {
          950: '#070C17',
          900: '#0B1220',
          800: '#111A2E',
          700: '#1B2740',
          600: '#2A3A5A',
          500: '#41537A',
        },
        signal: {
          50: '#FFF7E8',
          100: '#FFEBC4',
          200: '#FFD68A',
          300: '#FCBE5B',
          400: '#F5A524',
          500: '#E28C0B',
          600: '#C17207',
          700: '#96560A',
          800: '#6E3F0C',
        },
        recover: {
          50: '#E9FBF3',
          100: '#CFF7E5',
          400: '#34D399',
          500: '#10B981',
          600: '#059669',
          700: '#047857',
        },
        flag: {
          50: '#FFF1F3',
          100: '#FFE1E6',
          400: '#FB7185',
          500: '#E11D48',
          600: '#BE123C',
        },
        haze: {
          50: '#F7F9FC',
          100: '#EFF3F9',
          200: '#E2E8F2',
          300: '#CBD5E5',
          400: '#94A3BD',
          500: '#64748B',
          600: '#475569',
          700: '#334155',
        },
      },
      boxShadow: {
        card: '0 1px 2px rgba(11,18,32,0.06), 0 8px 24px -12px rgba(11,18,32,0.14)',
        lift: '0 2px 4px rgba(11,18,32,0.06), 0 18px 44px -18px rgba(11,18,32,0.28)',
        glow: '0 0 0 4px rgba(245,165,36,0.18)',
      },
      borderRadius: {
        xl2: '1.25rem',
      },
      keyframes: {
        rise: {
          '0%': { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        sweep: {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(200%)' },
        },
        ping2: {
          '0%': { transform: 'scale(1)', opacity: '0.55' },
          '80%,100%': { transform: 'scale(2.2)', opacity: '0' },
        },
      },
      animation: {
        rise: 'rise 0.45s cubic-bezier(0.16,1,0.3,1) both',
        sweep: 'sweep 1.6s ease-in-out infinite',
        ping2: 'ping2 2s cubic-bezier(0,0,0.2,1) infinite',
      },
    },
  },
  plugins: [],
};
