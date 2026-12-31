/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['"Space Grotesk"', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        canvas: '#07080c',
        surface: {
          DEFAULT: '#0d1017',
          elevated: '#121621',
          hover: '#171c2a',
        },
        line: {
          subtle: 'rgba(255, 255, 255, 0.07)',
          strong: 'rgba(255, 255, 255, 0.13)',
        },
        accent: {
          indigo: '#6366f1',
          violet: '#8b5cf6',
          cyan: '#22d3ee',
        },
      },
      boxShadow: {
        panel: '0 1px 0 0 rgba(255,255,255,0.04) inset, 0 20px 50px -24px rgba(0,0,0,0.85)',
        glow: '0 0 40px -12px rgba(99, 102, 241, 0.4)',
      },
      backgroundImage: {
        'studio-radial':
          'radial-gradient(60% 45% at 18% 0%, rgba(99, 102, 241, 0.14), transparent 70%), radial-gradient(50% 40% at 88% 8%, rgba(34, 211, 238, 0.09), transparent 70%)',
      },
    },
  },
  plugins: [],
};
