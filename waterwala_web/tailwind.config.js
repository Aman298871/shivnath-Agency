/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Afacad Flux"', 'system-ui', 'sans-serif'],
        sans: ['"Instrument Sans"', 'system-ui', 'sans-serif'],
      },
      colors: {
        brand: {
          50: '#eef8ff',
          100: '#C1E0FF',
          200: '#93CCFF',
          500: '#007BB9',
          600: '#006194',
          700: '#00517D',
          900: '#003351',
        },
      },
    },
  },
  plugins: [],
};
