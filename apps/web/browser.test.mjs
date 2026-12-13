import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';

const saves = {
  'merchant-globe.mvp.save.v1': 'classic test save',
  'merchant-globe.realtime.save.v1': 'realtime legacy test save',
  'merchant-globe.realtime.save.v0.9.1': 'realtime v0.9.1 test save',
};

test('built web client renders at mobile and desktop widths and preserves legacy saves', async (t) => {
  const server = await preview({
    root: fileURLToPath(new URL('.', import.meta.url)),
    preview: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => server.close());
  const { port } = server.httpServer.address();
  const url = `http://127.0.0.1:${port}/`;
  const browser = await chromium.launch();
  t.after(() => browser.close());

  for (const width of [320, 360, 390, 430, 1280]) {
    await t.test(`${width}px`, async (t) => {
      const page = await browser.newPage({ viewport: { width, height: 720 } });
      t.after(() => page.close());
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));

      // Seed an isolated browser context once, so reload detects removed keys.
      await page.route(`${url}setup`, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
      await page.goto(`${url}setup`);
      await page.evaluate((entries) => {
        for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
      }, saves);

      await page.goto(url);
      await checkShell(page);
      await page.reload();
      await checkShell(page);
      assert.deepEqual(await page.evaluate(() => Object.fromEntries(Object.entries(localStorage))), saves);
      assert.deepEqual(errors, []);
    });
  }

  await t.test('sandboxed 390 × 640 iframe', async (t) => {
    const page = await browser.newPage({ viewport: { width: 430, height: 720 } });
    t.after(() => page.close());
    await page.route(`${url}embed`, (route) => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><iframe src="/" width="390" height="640" sandbox="allow-scripts allow-same-origin"></iframe>',
    }));
    await page.goto(`${url}embed`);
    await checkShell(page.frameLocator('iframe'));
  });
});

async function checkShell(target) {
  const heading = target.getByRole('heading', { name: 'Merchant Globe', exact: true });
  await heading.waitFor({ timeout: 10_000 });
  assert.equal(await target.getByRole('heading', { name: '경제 기준 v0.9.1' }).isVisible(), true);
  assert.equal(await target.getByRole('list', { name: '기준 도시' }).getByRole('listitem').count(), 5);
  assert.equal(await heading.evaluate((element) => {
    const root = element.ownerDocument.documentElement;
    return root.scrollWidth <= root.clientWidth;
  }), true);
}
