/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{js,jsx,ts,tsx}', './components/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        // Careerwill + Hindi Bhaskar Editorial EdTech Palette
        brand: {
          crimson: '#D9232D',   // Bhaskar headline crimson & LIVE badge
          crimsonDark: '#B91C1C',
          saffron: '#F59E0B',   // High-energy Careerwill offer/highlight gold
          saffronSoft: '#FEF3C7',
          indigo: '#1E293B',    // Authoritative slate-navy primary
          ink: '#0F172A',       // Crisp Devanagari & Latin body ink
          muted: '#64748B',
          paper: '#F8FAFC',     // Clean editorial paper background
          card: '#FFFFFF',
          border: '#E2E8F0',
          live: '#EF4444',
          success: '#059669',
        },
      },
    },
  },
  plugins: [],
};
