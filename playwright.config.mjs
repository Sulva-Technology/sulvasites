import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  // A blocked tap says what blocked it, instead of only running out of time.
  use: { actionTimeout: 10_000 },
  projects: [
    { name: "chromium", use: { browserName: "chromium", channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL } },
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
