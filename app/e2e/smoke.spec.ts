import { expect, test } from '@playwright/test';

import { collectConsoleProblems } from './support/console';

// The e2e build runs on the mocked API (architecture.md §7, test-strategy.md §2).
test('the app loads on the mocked API without console errors', async ({ page }) => {
  const problems = collectConsoleProblems(page);

  await page.goto('/');

  await expect(page).toHaveTitle(/VikasAI/);
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  const workerUrl = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return registration.active?.scriptURL ?? '';
  });
  expect(workerUrl).toMatch(/\/mockServiceWorker\.js$/);
  const me = await page.evaluate(async () => (await fetch('/api/v1/auth/me')).json());
  expect(me.full_name).toBe('Test User 01');
  expect(problems).toEqual([]);
});
