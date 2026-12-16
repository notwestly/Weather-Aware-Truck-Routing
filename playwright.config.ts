import { defineConfig } from "@playwright/test";
export default defineConfig({
  use: {
    baseURL: "http://127.0.0.1:5173",
    viewport: { width: 1340, height: 820 },
  },
  projects: [
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "chrome", use: { browserName: "chromium", channel: "chrome" } },
  ],
  timeout: 60000,
});
