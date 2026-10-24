import js from "@eslint/js";
import globals from "globals";
import pluginVue from "eslint-plugin-vue";
import { defineConfigWithVueTs, vueTsConfigs } from "@vue/eslint-config-typescript";

// ESLint 10 flat config. Replaces the former .eslintrc.json and the
// "eslintConfig" block in package.json, which ESLint 10 no longer reads.
export default defineConfigWithVueTs(
  {
    name: "app/ignores",
    ignores: [
      "dist/**",
      "build/**",
      "node_modules/**",
      "backend/build/**",
      "backend/node_modules/**",
      "imageServerConfig.ts"
    ]
  },
  js.configs.recommended,
  pluginVue.configs["flat/essential"],
  vueTsConfigs.recommended,
  {
    name: "app/rules",
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: {
        ...globals.browser,
        ...globals.node,
        // Vue Macros reactivity-transform macros
        $: "readonly",
        $$: "readonly",
        $ref: "readonly",
        $shallowRef: "readonly",
        $computed: "readonly",
        $customRef: "readonly",
        $toRef: "readonly",
        // Injected at build time via vite.config.mjs `define`
        APP_VERSION: "readonly"
      }
    },
    rules: {
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": "error",
      "no-console": "warn",
      "no-debugger": "warn",
      "indent": ["warn", 2, { "SwitchCase": 1 }],
      "quotes": ["warn", "double", { "avoidEscape": true }],
      "semi": ["error", "always"]
    }
  }
);
