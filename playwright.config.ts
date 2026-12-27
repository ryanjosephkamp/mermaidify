import { defineConfig, devices } from "@playwright/test";

/** The port the built site is served on for the tests: E2E_PORT, or 4372. */
const port = Number(process.env.E2E_PORT) || 4372;

/** Set WEBKIT to look at fit.spec.ts in Safari's engine too: to the path of a build of it, or to 1 for Playwright's own. */
const webkit = process.env.WEBKIT ? { launchOptions: process.env.WEBKIT === "1" ? {} : { executablePath: process.env.WEBKIT } } : null;

/** The built site, served the way a host serves it, at a phone's size and a computer's. */
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${port}/`,
    trace: "retain-on-failure",
    // The ink turns into its diagram at once, so each test looks at where it lands; motion.spec.ts watches the way.
    contextOptions: { reducedMotion: "reduce" },
    ...(process.env.CHROME ? { launchOptions: { executablePath: process.env.CHROME } } : {}),
  },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"], browserName: "chromium" } },
    { name: "desktop", use: { browserName: "chromium", viewport: { width: 1280, height: 860 } } },
    ...(webkit
      ? [
          { name: "phone-webkit", testMatch: "fit.spec.ts", use: { ...devices["iPhone 14"], ...webkit } },
          { name: "desktop-webkit", testMatch: "fit.spec.ts", use: { ...devices["Desktop Safari"], ...webkit } },
        ]
      : []),
  ],
  webServer: {
    command: `npx vite preview --port ${port} --strictPort`,
    url: `http://localhost:${port}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
