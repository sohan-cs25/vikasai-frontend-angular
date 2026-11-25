import { expect, test } from '@playwright/test';

// The e2e build runs on the mocked API (architecture.md §7, test-strategy.md §2).
test('the app loads on the mocked API without console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');

  await expect(page).toHaveTitle('VikasAI');
  await expect(page.locator('app-root')).toBeAttached();
  const workerUrl = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return registration.active?.scriptURL ?? '';
  });
  expect(workerUrl).toMatch(/\/mockServiceWorker\.js$/);
  const me = await page.evaluate(async () => (await fetch('/api/v1/auth/me')).json());
  expect(me.full_name).toBe('Test User 01');
  expect(errors).toEqual([]);
});
