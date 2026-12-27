import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const errors = [];
test.beforeEach(async ({ page, context }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', (d) => errors.push(`dialog: ${d.message()}`));
  context.on('request', (r) => {
    if (!/^(blob:|data:|http:\/\/localhost:4177\/)/.test(r.url())) errors.push(`outside request: ${r.url()}`);
  });
  await page.goto('./');
});
test.afterEach(() => expect(errors).toEqual([]));

const nav = (page, name) => page.getByRole('navigation').getByRole('button', { name }).click();
const press = (page, name) => page.getByRole('button', { name, exact: true }).click();
const status = (page) => page.getByRole('status');
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('fundraiser-tracker')));
const field = (page, label) => page.getByLabel(label, { exact: true });

async function addSeller(page, name) {
  await nav(page, 'Setup');
  await field(page, 'Seller’s first name or initials').fill(name);
  await press(page, 'Add seller');
  await expect(status(page)).toContainText('Added');
}
async function addItem(page, name, price) {
  await nav(page, 'Setup');
  await field(page, 'Item name').fill(name);
  await field(page, 'Price in dollars').fill(price);
  await press(page, 'Add item');
  await expect(status(page)).toContainText('Added');
}
async function sell(page, seller, qty) {
  await nav(page, 'Sales');
  await field(page, 'Seller').selectOption({ label: seller });
  await field(page, 'Item').selectOption({ index: 1 });
  await field(page, 'Quantity').fill(qty);
  await press(page, 'Add sale');
}
async function pay(page, seller, amount) {
  await nav(page, 'Money');
  await field(page, 'Who paid').selectOption({ label: seller });
  await field(page, 'Amount received').fill(amount);
  await press(page, 'Add payment');
}
async function basics(page) {
  await addSeller(page, 'A.B.');
  await addItem(page, 'Bar', '2.50');
}
const download = async (page, name) => {
  const [file] = await Promise.all([page.waitForEvent('download'), press(page, name)]);
  return readFile(await file.path(), 'utf8');
};

test('goal, sale, payment, price change, reload', async ({ page }) => {
  await basics(page);
  await page.getByLabel('Goal in dollars').fill('20');
  await press(page, 'Save name and goal');
  await sell(page, 'A.B.', '4');
  await expect(status(page)).toContainText('Added $10.00 sale for A.B.');
  await expect(page.locator('#view-sales .goal-line')).toHaveText('$0.00 collected of the $20.00 goal. $20.00 to go. $10.00 more is sold but not yet collected.');
  await pay(page, 'A.B.', '12');
  await expect(field(page, 'Amount received')).toHaveAccessibleDescription('A.B. only owes $10.00.');
  await expect(field(page, 'Amount received')).toBeFocused();
  await field(page, 'Amount received').fill('6');
  await press(page, 'Add payment');
  await expect(page.locator('#balance-list li')).toContainText('Still owes $4.00');

  await nav(page, 'Setup');
  await press(page, 'Edit Bar');
  await field(page, 'Price in dollars').fill('3');
  await press(page, 'Save item');
  await page.reload();
  await expect(page.locator('#sale-list li')).toContainText('4 × Bar at $2.50 = $10.00');
  await expect(page.locator('#view-sales .goal-line')).toContainText('$6.00 collected of the $20.00 goal. $14.00 to go. $4.00 more');
});

test('validation, rename, refused removal, delete and undo', async ({ page }) => {
  await basics(page);
  await field(page, 'Seller’s first name or initials').fill('a.b.');
  await press(page, 'Add seller');
  await expect(field(page, 'Seller’s first name or initials')).toHaveAccessibleDescription('That name is already in the list.');
  await nav(page, 'Sales');
  await press(page, 'Add sale');
  await expect(field(page, 'Seller')).toBeFocused();
  await expect(field(page, 'Seller')).toHaveAttribute('aria-invalid', 'true');
  await sell(page, 'A.B.', '2');

  await nav(page, 'Setup');
  await press(page, 'Rename A.B.');
  await field(page, 'Seller’s first name or initials').fill('Robin');
  await press(page, 'Save name');
  await press(page, 'Remove Robin');
  await expect(status(page)).toContainText('Delete those first');
  await press(page, 'Remove Bar');
  await expect(status(page)).toContainText('Delete those first');

  await nav(page, 'Sales');
  const before = await stored(page);
  await page.getByRole('button', { name: /^Delete sale: Robin/ }).click();
  expect((await stored(page)).sales).toHaveLength(0);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await stored(page)).toEqual(before);
});

test('summary, print and CSV', async ({ page }) => {
  await press(page, 'Load sample data');
  await nav(page, 'Summary');
  const record = page.locator('#record');
  await expect(record).toContainText('Spring band trip (sample)');
  for (const line of ['Sold: $230.00', 'Collected: $165.00', 'Still owed: $65.00']) await expect(record.getByText(line, { exact: true })).toBeVisible();
  expect((await download(page, 'Download sellers (CSV)')).split('\r\n').at(-2)).toBe('Total,45,230.00,165.00,65.00,0.00');
  expect((await download(page, 'Download all sales and payments (CSV)')).trim().split('\r\n')).toHaveLength(8);
  await page.evaluate(() => { window.printed = 0; window.print = () => window.printed++; });
  await press(page, 'Print summary');
  expect(await page.evaluate(() => window.printed)).toBe(1);
  await page.emulateMedia({ media: 'print' });
  await expect(record).toBeVisible();
  for (const hidden of ['header', '#view-sales', '#status', '#print', '#csv-sellers']) await expect(page.locator(hidden)).toBeHidden();
  for (const format of ['Letter', 'A4']) expect((await page.pdf({ format })).length).toBeGreaterThan(1000);
});

test('backup round trip and undo; hostile and bad files', async ({ page }) => {
  await basics(page);
  const mine = await stored(page);
  await nav(page, 'Backup');
  const backup = JSON.parse(await download(page, 'Save backup file'));
  expect(backup).toEqual(mine);
  const restore = (text) => field(page, 'Restore from backup').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await restore('{broken');
  await expect(status(page)).toContainText('Nothing was changed');
  expect(await stored(page)).toEqual(mine);
  backup.items[0].name = '<img src=x onerror=alert(1)>';
  await restore(JSON.stringify(backup));
  expect(await stored(page)).toEqual(mine);
  await press(page, 'Yes, replace it');
  await expect(status(page)).toContainText('Backup restored');
  await nav(page, 'Setup');
  await expect(page.locator('#item-list')).toContainText('<img src=x onerror=alert(1)>');
  await expect(page.locator('main img')).toHaveCount(0);
  await press(page, 'Undo');
  expect(await stored(page)).toEqual(mine);
});

test('damaged saved data is kept and not overwritten', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('fundraiser-tracker', '{broken'));
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('could not be read');
  await nav(page, 'Setup');
  await field(page, 'Item name').fill('Bar');
  await field(page, 'Price in dollars').fill('1');
  await press(page, 'Add item');
  await expect(status(page)).toContainText('NOT SAVED');
  await expect(field(page, 'Item name')).toHaveValue('Bar');
  expect(await download(page, 'Download the saved data')).toBe('{broken');
  expect(await page.evaluate(() => localStorage.getItem('fundraiser-tracker'))).toBe('{broken');
});

test('a full disk keeps what was typed', async ({ page }) => {
  await basics(page);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await sell(page, 'A.B.', '3');
  await expect(status(page)).toContainText('NOT SAVED');
  await expect(field(page, 'Quantity')).toHaveValue('3');
});

test('two tabs do not overwrite each other', async ({ page, context }) => {
  await basics(page);
  const second = await context.newPage();
  await second.goto('./');
  await sell(page, 'A.B.', '1');
  await sell(second, 'A.B.', '2');
  await expect(page.locator('#sale-list li')).toHaveCount(2);
  await nav(page, 'Setup');
  await press(page, 'Rename A.B.');
  await addSeller(second, 'C.D.');
  await field(page, 'Seller’s first name or initials').fill('Robin');
  await press(page, 'Save name');
  expect((await stored(page)).sellers.map((s) => s.name)).toEqual(['Robin', 'C.D.']);
});

test('works offline after the first load', async ({ page, context }) => {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r));
  });
  await context.setOffline(true);
  await page.reload();
  await addSeller(page, 'Offline');
  await expect(page.locator('#seller-list')).toContainText('Offline');
});

test('keyboard only: set up and record a sale', async ({ page }) => {
  const tabTo = async (locator) => {
    for (let i = 0; i < 40; i++) {
      if (await locator.evaluate((n) => n === document.activeElement)) return;
      await page.keyboard.press('Tab');
    }
    throw new Error('not reachable by Tab');
  };
  const type = async (label, text) => {
    await tabTo(field(page, label));
    await page.keyboard.type(text);
  };
  const tabNav = async (name) => {
    for (let i = 0; i < 40; i++) {
      const tab = page.getByRole('navigation').getByRole('button', { name });
      if (await tab.evaluate((n) => n === document.activeElement)) return page.keyboard.press('Enter');
      await page.keyboard.press('Shift+Tab');
    }
    throw new Error('tab not reachable');
  };
  await tabTo(page.getByRole('navigation').getByRole('button', { name: 'Setup' }));
  await page.keyboard.press('Enter');
  await type('Seller’s first name or initials', 'A.B.');
  await page.keyboard.press('Enter');
  await type('Item name', 'Bar');
  await type('Price in dollars', '2');
  await page.keyboard.press('Enter');
  await expect(status(page)).toContainText('Added Bar');
  await tabNav('Sales');
  await type('Seller', 'A');
  await type('Item', 'B');
  await type('Quantity', '3');
  await page.keyboard.press('Enter');
  await expect(status(page)).toContainText('Added $6.00');
});

for (const fontSize of ['18px', '36px']) {
  test(`no sideways scrolling at 320px, ${fontSize} text`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await press(page, 'Load sample data');
    await addSeller(page, 'Averyveryveryveryveryveryveryveryveryverylongunbrokennam');
    await addItem(page, 'Unbrokenunbrokenunbrokenunbrokenunbrokenunbroken', '10000');
    await page.evaluate((size) => { document.documentElement.style.fontSize = size; }, fontSize);
    for (const view of ['Sales', 'Money', 'Setup', 'Summary', 'Backup']) {
      await nav(page, view);
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect(extra, view).toBeLessThanOrEqual(0);
      const small = await page.evaluate(() => [...document.querySelectorAll('button, input, select')]
        .filter((n) => n.offsetParent && n.getBoundingClientRect().height < 44).map((n) => n.outerHTML));
      expect(small, view).toEqual([]);
    }
  });
}
