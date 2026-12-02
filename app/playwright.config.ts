import { existsSync } from 'node:fs';

import { defineConfig, devices } from '@playwright/test';

// End-to-end journeys (test-strategy.md §4) run against a production build of the app.
// The mocked API (MSW browser worker) is wired in by T-101; no real backend is ever used.
const port = 4300;

/**
 * Edge (architecture.md §8: current Chrome, Edge and Firefox) runs only where it is
 * installed, through Playwright's `msedge` channel (T-702). Chromium covers Edge's engine
 * everywhere else.
 */
const EDGE_PATHS = [
  '/opt/microsoft/msedge/msedge',
  '/usr/bin/microsoft-edge',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const edgeInstalled = EDGE_PATHS.some((path) => existsSync(path));

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  // Two workers: Firefox can take several seconds to start the mock service worker when
  // more browsers run at once.
  workers: 2,
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env['CI'],
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        viewport: { width: 1280, height: 800 },
        // Firefox warns that localhost "has been classified as a bounce tracker" after the
        // sign-in redirect: a browser privacy notice about the test host, not app output.
        launchOptions: { firefoxUserPrefs: { 'privacy.bounceTrackingProtection.mode': 0 } },
      },
    },
    ...(edgeInstalled
      ? [
          {
            name: 'edge',
            use: {
              ...devices['Desktop Edge'],
              channel: 'msedge',
              viewport: { width: 1280, height: 800 },
            },
          },
        ]
      : []),
  ],
  webServer: {
    command: `npx ng serve --configuration e2e --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env['CI'],
    timeout: 180_000,
  },
});
