/** @type {import("tailwindcss").Config} */
module.exports = {
  darkMode: "class",
  content: ["./app/**/*.{js,jsx}", "./components/**/*.{js,jsx}", "./lib/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        // Brand palette: Midnight Black (base), Electric Blue (primary),
        // Sunset Orange (premium accent).
        midnight: {
          DEFAULT: "#090A10",
          950: "#090A10",
          900: "#10121B",
          800: "#191C28",
          700: "#252A3A",
        },
        electric: {
          DEFAULT: "#2F6BFF",
          50: "#EEF3FF",
          100: "#DCE6FF",
          200: "#BED0FF",
          300: "#90AFFF",
          400: "#5C89FF",
          500: "#2F6BFF",
          600: "#1D54D9",
          700: "#1A43AE",
          800: "#19398B",
          900: "#18316D",
          950: "#0E1C40",
        },
        sunset: {
          DEFAULT: "#FF7A1A",
          50: "#FFF5ED",
          100: "#FFE8D6",
          200: "#FFCDA3",
          400: "#FF9A52",
          500: "#FF7A1A",
          600: "#E25F05",
          700: "#B84A04",
        },
        ink: "#090A10",
        mist: "#F4F7FB",
      },
    },
  },
  plugins: [],
};
