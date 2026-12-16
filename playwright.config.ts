import { defineConfig } from "@playwright/test";
export default defineConfig({
  use: {
    browserName: "firefox",
    baseURL: "http://127.0.0.1:5173",
    viewport: { width: 1340, height: 820 },
  },
  timeout: 60000,
});
