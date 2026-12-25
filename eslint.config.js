const js = require("@eslint/js");
const globals = require("globals");

module.exports = [
  { ignores: ["downloads/", "tmp-downloads/", "user_data/"] },
  js.configs.recommended,
  {
    languageOptions: {
      globals: globals.node,
      sourceType: "commonjs",
    },
  },
];
