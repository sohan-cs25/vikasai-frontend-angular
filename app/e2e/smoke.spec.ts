import { expect, test } from '@playwright/test';

// Toolchain smoke test (T-001): the built app loads in each browser without console errors.
// The user journeys of test-strategy.md §4 replace this from T-101 onwards.
test('the app loads without console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');

  await expect(page).toHaveTitle('VikasAI');
  await expect(page.locator('app-root')).toBeAttached();
  expect(errors).toEqual([]);
});
