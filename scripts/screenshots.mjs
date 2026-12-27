// Phone-size screenshots for the README, made from sample data.
import { spawn } from 'node:child_process';
import { chromium, devices } from '@playwright/test';

const root = new URL('..', import.meta.url);
const server = spawn(process.execPath, ['test/serve.mjs'], { cwd: root, env: { ...process.env, PORT: '4178' } });
await new Promise((resolve) => server.stdout.once('data', resolve));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const context = await browser.newContext({ ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'en-CA' });
  const page = await context.newPage();
  await page.goto('http://localhost:4178/');
  const shot = async (name) => {
    await page.evaluate(() => { document.activeElement.blur(); document.querySelector('#status').classList.add('empty'); scrollTo(0, 0); });
    await page.screenshot({ path: `docs/${name}.png`, fullPage: true });
  };
  const nav = (name) => page.getByRole('navigation').getByRole('button', { name }).click();
  await page.getByRole('button', { name: 'Load sample data' }).click();
  await shot('sales');
  for (const [tab, name] of [['Money', 'money'], ['Setup', 'setup'], ['Summary', 'summary']]) {
    await nav(tab);
    await shot(name);
  }
} finally {
  await browser.close();
  server.kill();
}
