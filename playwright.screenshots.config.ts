import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "scripts",
  reporter: "list",
  use: {
    baseURL: "http://localhost:5174/",
    viewport: { width: 390, height: 760 },
    locale: "ja-JP",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: {
    command: "pnpm exec vite --port 5174 --strictPort",
    url: "http://localhost:5174/index.html",
  },
});
