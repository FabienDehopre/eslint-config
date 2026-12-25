import assert from 'node:assert/strict';
import process from 'node:process';

import { chromium } from 'playwright';

const baseUrl = process.env.BASE_URL ?? 'http://localhost:8091';

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const failures: string[] = [];
  page.on('response', (response) => {
    if (response.status() >= 400) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });
  page.on('pageerror', (error) => failures.push(error.message));

  const home = await page.goto(baseUrl);
  await page.getByText('fabdeh/', { exact: false }).first().waitFor();
  assert.equal(home?.headers()['cache-control'], 'public, max-age=0, must-revalidate');
  assert.deepEqual(failures, [], 'the home page loads without a failed request or a script error');

  const script = await page.locator('script[type="module"][src]').first().getAttribute('src');
  const asset = await page.request.get(new URL(script ?? '', baseUrl).href);
  assert.equal(asset.headers()['cache-control'], 'public, max-age=31536000, immutable');

  const missing = await page.request.get(new URL('/does-not-exist', baseUrl).href);
  assert.equal(missing.status(), 404);
  assert.equal(missing.headers()['cache-control'], 'no-store');

  console.log(`✅ ${baseUrl} serves the config inspector`);
} finally {
  await browser.close();
}
