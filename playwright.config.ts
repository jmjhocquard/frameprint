import { defineConfig, devices } from '@playwright/test';

/** Set FRAMEPRINT_URL to run the tests against a server that is already there. */
const elsewhere = process.env.FRAMEPRINT_URL;
const url = elsewhere ?? 'http://localhost:4331/frameprint/';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL: url, trace: 'retain-on-failure' },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } },
      grep: /@mobile/,
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 900 } },
      // Playwright can only grant clipboard permissions in Chromium.
      grepInvert: /@chromium/,
    },
    // Runs on GitHub, where its system libraries can be installed.
    ...(process.env.WEBKIT
      ? [
          {
            name: 'webkit',
            // One screen pixel to a CSS pixel, as in the other two.
            use: {
              ...devices['Desktop Safari'],
              viewport: { width: 1440, height: 900 },
              deviceScaleFactor: 1,
            },
            grepInvert: /@chromium/,
          },
        ]
      : []),
  ],
  // Tests run against the production build, served from the GitHub Pages subpath.
  ...(!elsewhere && {
    webServer: { command: 'pnpm preview', url, reuseExistingServer: false },
  }),
});
