import type { Config } from 'tailwindcss';

/**
 * GIGA AI VOICE — brend tokeni.
 *
 * Boje su izvučene iz giga.ba logotipa:
 *   crvena  #E9242E  (glavni akcenat)
 *   crna    #171717  (tekst / tamna pozadina)
 *   bijela  #FFFFFF  (svjetla pozadina)
 *
 * `ink` i `line` se čitaju iz CSS varijabli, pa se sami mijenjaju u dark/light režimu.
 */
const config: Config = {
  darkMode: 'class',
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#fff1f2',
          100: '#ffe1e3',
          200: '#ffc8cb',
          300: '#ffa0a6',
          400: '#fb6771',
          500: '#f23a47',
          600: '#e9242e', // giga.ba crvena
          700: '#c41c25',
          800: '#a21a22',
          900: '#861b22',
          950: '#4a0a0e',
          DEFAULT: '#e9242e',
        },
        ink: {
          950: 'rgb(var(--ink-950) / <alpha-value>)',
          900: 'rgb(var(--ink-900) / <alpha-value>)',
          850: 'rgb(var(--ink-850) / <alpha-value>)',
          800: 'rgb(var(--ink-800) / <alpha-value>)',
          700: 'rgb(var(--ink-700) / <alpha-value>)',
          600: 'rgb(var(--ink-600) / <alpha-value>)',
        },
        line: 'rgb(var(--line) / <alpha-value>)',
        fg: {
          DEFAULT: 'rgb(var(--fg) / <alpha-value>)',
          muted: 'rgb(var(--fg-muted) / <alpha-value>)',
          faint: 'rgb(var(--fg-faint) / <alpha-value>)',
        },
        accent: {
          DEFAULT: '#e9242e',
          soft: '#4a0a0e',
          dim: '#c41c25',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
        display: ['var(--font-display)', 'Georgia', 'serif'],
      },
      borderRadius: {
        none: '0',
        sm: '2px',
        DEFAULT: '3px',
        md: '3px',
        lg: '4px',
        xl: '6px',
        '2xl': '8px',
        '3xl': '10px',
      },
      boxShadow: {
        panel: 'var(--shadow-panel)',
        glow: '0 0 0 1px rgba(233,36,46,0.35), 0 12px 40px -12px rgba(233,36,46,0.45)',
      },
      keyframes: {
        pulseRing: {
          '0%': { transform: 'scale(0.9)', opacity: '0.7' },
          '70%': { transform: 'scale(1.5)', opacity: '0' },
          '100%': { transform: 'scale(1.5)', opacity: '0' },
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
        floaty: {
          '0%,100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-4px)' },
        },
      },
      animation: {
        pulseRing: 'pulseRing 1.8s cubic-bezier(0.24, 0.6, 0.35, 1) infinite',
        shimmer: 'shimmer 1.6s infinite',
        floaty: 'floaty 6s ease-in-out infinite',
      },
      transitionTimingFunction: {
        giga: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [],
};

export default config;
