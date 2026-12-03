import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  projects: [
    { name: "chromium", use: { browserName: "chromium", channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL } },
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
