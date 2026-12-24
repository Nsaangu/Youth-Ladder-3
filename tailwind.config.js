// Build-time Tailwind config (the browser no longer downloads Tailwind: `npm run build:css` makes public/tailwind.css).
module.exports = {
  content: ['./public/index.html', './public/welcome.html', './public/*.js'],
  theme: {
    extend: {
      colors: {
        safe: { 50: '#f0fdf4', 100: '#dcfce7', 500: '#22c55e', 600: '#16a34a' },
        calm: { 50: '#eff6ff', 100: '#dbeafe', 500: '#3b82f6', 600: '#2563eb' },
        warn: { 500: '#f59e0b', 600: '#d97706' },
        danger: { 500: '#ef4444', 600: '#dc2626' },
        admin: { 500: '#8b5cf6', 600: '#7c3aed' },
        mod: { 500: '#0ea5e9', 600: '#0284c7' },
        dev: { 500: '#ec4899', 600: '#db2777' },
        scrap: { 100: '#fffbeb', 200: '#fef3c7', 300: '#fde68a', note: '#fff9c4', sticky: '#ffcc80' },
      },
      fontFamily: { scrap: ['Caveat', 'cursive'] },
    },
  },
};
