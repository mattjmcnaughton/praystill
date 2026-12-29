import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}", "./.storybook/*.tsx"],
  theme: {
    extend: {
      // Room for words on one side of the wall and controls on the other.
      screens: { wide: "700px" },
      fontFamily: { sans: ['"Libre Franklin Variable"', "system-ui", "sans-serif"] },
      // Set by .screen in index.css, which turns them light when the wall is dark.
      colors: { ink: "var(--ink)", dim: "var(--dim)", rule: "var(--rule)" },
    },
  },
  plugins: [],
} satisfies Config;
