import { expect, test } from '@playwright/test';

// covers: FE-FND-15
test.describe('theme (FE-FND-15)', () => {
  test('fonts, including a Gujarati-capable one, come only from the app’s own origin', async ({
    page,
    baseURL,
  }) => {
    const fontRequests: string[] = [];
    page.on('request', (request) => {
      if (request.resourceType() === 'font') fontRequests.push(request.url());
    });

    await page.goto('/');
    // Put Gujarati text on the page so the browser loads the Gujarati font.
    await page.evaluate(() => {
      const p = document.createElement('p');
      p.textContent = 'આ પરીક્ષણ માટેનું વાક્ય છે';
      document.body.append(p);
    });
    const gujaratiReady = await page.evaluate(async () => {
      await document.fonts.load('16px "Noto Sans Gujarati"', 'આ');
      return document.fonts.check('16px "Noto Sans Gujarati"', 'આ');
    });

    expect(gujaratiReady).toBe(true);
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain(
      'Noto Sans Gujarati',
    );
    expect(fontRequests.length).toBeGreaterThan(0);
    for (const url of fontRequests) expect(new URL(url).origin).toBe(new URL(baseURL!).origin);
  });

  test('below 1280 px the page scrolls sideways instead of reflowing', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.goto('/');

    const widths = await page.evaluate(() => ({
      body: document.body.getBoundingClientRect().width,
      scroll: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }));

    expect(widths.body).toBe(1280);
    expect(widths.scroll).toBeGreaterThanOrEqual(1280);
    expect(widths.scroll).toBeGreaterThan(widths.viewport);
  });
});
