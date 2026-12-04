import type { Config } from 'tailwindcss'

// The redesign's palette, named for what each colour is for rather than what it
// looks like, so a page reads `text-ink` and `border-line` instead of a hex.
// Neutral warm greys carry the interface; orange is kept for the main action on
// a screen and a handful of accents, so it still stands out when it appears.
const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        ink: '#37352F',
        muted: '#6F6E69',
        line: '#E9E9E7',
        canvas: '#F7F7F5',
        hover: '#EFEFED',
        accent: { DEFAULT: '#C2410C', hover: '#9A3412', soft: '#FFF4ED' },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
export default config
