import type { Config } from "tailwindcss";

// Tokens do core de design UEA · ver docs/prompt-nextjs.md
const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        uea: {
          dark: "#2E4A3D",
          leaf: "#3C8C4E",
          lime: "#C6F24E",
          slate: "#4A4F6B",
          bg: "#F4F6F4",
          border: "#E4E9E5",
          text: "#1F2A24",
          muted: "#6B7280",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        display: ["var(--font-fraunces)", "serif"],
      },
    },
  },
  plugins: [],
};
export default config;
