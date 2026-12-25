import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [vue()],
  // One script file. Nothing is loaded later, so an old page that is still open never asks for a file a release removed.
  build: { target: "es2023", modulePreload: false, assetsInlineLimit: 0, rolldownOptions: { output: { codeSplitting: false } } },
  server: { watch: { ignored: ["**/data/**"] } }, // the database and the photos are not source code
});
