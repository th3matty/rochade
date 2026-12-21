import { defineConfig, devices } from '@playwright/test'
import { SUPABASE_KEY, SUPABASE_URL } from './e2e/fake-supabase.ts'

/**
 * End-to-end tests: a production build of the app, served locally, with the Supabase project
 * replaced by the stand-in in e2e/fake-supabase.ts. The build goes to dist-e2e, so it neither
 * touches dist nor needs the dev server's port.
 */
const PORT = 4183

export default defineConfig({
  testDir: 'e2e',
  // Not *.test.ts or *.spec.ts: those names belong to the unit tests.
  testMatch: '**/*.e2e.ts',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'en-US',
    // The build under test has no service worker; without this the app's attempt to register one logs an error.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    // A plain narrow window. Phone emulation shrinks a page to fit and so hides sideways overflow.
    { name: 'phone', use: { ...devices['Desktop Chrome'], viewport: { width: 360, height: 740 } } },
  ],
  webServer: {
    command: `pnpm exec vite build --outDir dist-e2e && pnpm exec vite preview --outDir dist-e2e --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    // Values given here win over .env.local, so the tests never reach a real project.
    env: { VITE_SUPABASE_URL: SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY: SUPABASE_KEY, VITE_SUPABASE_ANON_KEY: '' },
    reuseExistingServer: false,
    timeout: 180_000,
  },
})
