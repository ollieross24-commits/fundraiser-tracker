process.env.TZ = 'America/Halifax';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fr from '../fundraiser.js';

const TODAY = '2026-06-10';
let n = 0;
const id = () => `id-${++n}`;

function setup() {
  const s = fr.emptyState();
  const seller = fr.saveSeller(s, { name: 'A.B.' }, id);
  const item = fr.saveItem(s, { name: 'Bar', price: '2.50' }, id);
  const sale = (over) => fr.addSale(s, { sellerId: seller.id, itemId: item.id, qty: '4', date: TODAY, ...over }, TODAY, id);
  const pay = (amount, over) => fr.addPayment(s, { sellerId: seller.id, amount, date: TODAY, ...over }, TODAY, id);
  return { s, seller, item, sale, pay };
}
const roundTrip = (s) => fr.parseData(JSON.stringify(s));

test('money is read and shown as whole cents', () => {
  const cases = { '12': 1200, '12.5': 1250, '$12.50': 1250, ' 0.07 ': 7, '1,234.56': 123456, '19.99': 1999, '1.005': null, '1,5': null, '12,34': null, '-1': null, '1e3': null, '.5': null, '': null };
  for (const [text, cents] of Object.entries(cases)) assert.equal(fr.parseMoney(text), cents, text);
  assert.equal(fr.formatMoney(5), '$0.05');
  assert.equal(fr.formatMoney(123456789), '$1,234,567.89');
});

test('a price change does not change past sales', () => {
  const { s, item, sale } = setup();
  sale();
  fr.saveItem(s, { name: 'Bar', price: '3' }, id, item.id);
  sale({ qty: '1' });
  assert.deepEqual(s.sales.map(fr.amountOf), [1000, 300]);
  assert.equal(fr.totals(s).sold, 1300);
});

test('sold, collected, owed; no paying more than owed', () => {
  const { s, seller, sale, pay } = setup();
  assert.throws(() => pay('1'), /owes nothing/);
  const first = sale();
  assert.throws(() => pay('10.01'), /only owes \$10\.00/);
  pay('6');
  assert.deepEqual(fr.sellerTotals(s, seller.id), { qty: 4, sold: 1000, collected: 600, owed: 400, extra: 0 });
  fr.removeRecord(s, 'sales', first.id);
  assert.deepEqual(fr.sellerTotals(s, seller.id), { qty: 0, sold: 0, collected: 600, owed: 0, extra: 600 });
});

test('one seller paid over does not hide what another owes', () => {
  const { s, item, sale, pay } = setup();
  const first = sale();
  pay('10');
  fr.removeRecord(s, 'sales', first.id);
  const other = fr.saveSeller(s, { name: 'C.D.' }, id);
  fr.addSale(s, { sellerId: other.id, itemId: item.id, qty: '2', date: TODAY }, TODAY, id);
  const sum = fr.totals(s);
  assert.equal(sum.owed, 500);
  assert.equal(sum.extra, 1000);
});

test('input rules', () => {
  const { s, seller, item, sale } = setup();
  const fields = (run) => {
    try { run(); } catch (e) { return e.errors.map((x) => x.field); }
    return [];
  };
  assert.deepEqual(fields(() => sale({ sellerId: '', itemId: 'x', qty: '1.5', date: '2026-06-11' })), ['sale-seller', 'sale-item', 'sale-qty', 'sale-date']);
  for (const qty of ['0', '1000', '']) assert.deepEqual(fields(() => sale({ qty })), ['sale-qty'], qty);
  assert.deepEqual(fields(() => fr.saveSeller(s, { name: ' a.b. ' }, id)), ['seller-name']);
  assert.deepEqual(fields(() => fr.saveSeller(s, { name: 'a.b.' }, id, seller.id)), []);
  assert.deepEqual(fields(() => fr.saveItem(s, { name: '', price: '0' }, id)), ['item-name', 'item-price']);
  assert.deepEqual(fields(() => fr.saveItem(s, { name: 'Bar', price: '10000.01' }, id, item.id)), ['item-price']);
  assert.deepEqual(fields(() => fr.setGoal(s, { goal: '0' })), ['goal']);
  assert.deepEqual(fields(() => fr.setGoal(s, { goal: '' })), []);
});

test('remove is refused while records use it; undo restores in place', () => {
  const { s, seller, item, sale, pay } = setup();
  const a = sale();
  pay('2');
  assert.throws(() => fr.removeListed(s, 'sellers', seller.id), /Delete those first/);
  assert.throws(() => fr.removeListed(s, 'items', item.id), /Delete those first/);
  const before = structuredClone(s);
  const gone = fr.removeRecord(s, 'sales', a.id);
  fr.restore(s, gone);
  assert.deepEqual(s, before);
  assert.throws(() => fr.restore(s, gone), /already there/);
  fr.removeRecord(s, 'sales', a.id);
  const lost = fr.removeListed(s, 'items', item.id);
  assert.throws(() => fr.restore(s, gone), /item was removed/);
  fr.saveItem(s, { name: 'bar', price: '1' }, id);
  assert.throws(() => fr.restore(s, lost), /name is in the list/);
});

test('CSV totals, order and formula guard', () => {
  const { s, item, sale, pay } = setup();
  sale({ date: '2026-06-02' });
  pay('5', { date: '2026-06-01' });
  const bad = fr.saveSeller(s, { name: '=1+1,"x"' }, id);
  fr.addSale(s, { sellerId: bad.id, itemId: item.id, qty: '1', date: TODAY }, TODAY, id);
  assert.equal(fr.sellersCsv(s), '\uFEFFSeller,Items sold,Sold,Collected,Still owed,Paid over\r\n"\'=1+1,""x""",1,2.50,0.00,2.50,0.00\r\nA.B.,4,10.00,5.00,5.00,0.00\r\nTotal,5,12.50,5.00,7.50,0.00\r\n');
  assert.deepEqual(fr.recordsCsv(s).split('\r\n').slice(1, 3), ['2026-06-01,Payment,A.B.,,,,5.00', '2026-06-02,Sale,A.B.,Bar,4,2.50,10.00']);
  for (const name of ['+x', '-x', '@x']) assert.ok(fr.sellersCsv({ ...fr.emptyState(), sellers: [{ id: 'a', name }] }).includes(`'${name},`), name);
});

test('saved data is checked', () => {
  const { s, sale, pay } = setup();
  sale();
  pay('1');
  assert.deepEqual(roundTrip(s), s);
  const broken = (change) => {
    const copy = structuredClone(s);
    change(copy);
    assert.throws(() => roundTrip(copy), Error, change.toString());
  };
  broken((d) => { d.version = 2; });
  broken((d) => { d.extra = 1; });
  broken((d) => { d.goalCents = 1.5; });
  broken((d) => { d.sellers.push({ id: 'z', name: 'a.b.' }); });
  broken((d) => { d.items[0].priceCents = -1; });
  broken((d) => { d.sales[0].sellerId = 'nobody'; });
  broken((d) => { d.sales[0].qty = 0; });
  broken((d) => { d.sales[0].date = '2026-02-30'; });
  broken((d) => { d.payments[0].cents = '100'; });
  broken((d) => { d.payments[0].id = d.sales[0].id; });
  for (const text of ['', '{', 'null', '[]']) assert.throws(() => fr.parseData(text), Error, text);
  assert.throws(() => fr.parseData(' '.repeat(fr.MAX_BYTES + 1)), /too big/);
});

test('sample data is valid', () => {
  const s = fr.sampleData(TODAY, id);
  roundTrip(s);
  assert.deepEqual(fr.totals(s), { qty: 45, sold: 23000, collected: 16500, owed: 6500, extra: 0 });
});

test('a full record of the largest size still fits the file limit', () => {
  const s = fr.emptyState();
  const uuid = () => crypto.randomUUID();
  s.sellers = Array.from({ length: fr.MAX_SELLERS }, (_, i) => ({ id: uuid(), name: `${'é'.repeat(55)}${i}` }));
  s.items = [{ id: uuid(), name: 'x', priceCents: fr.MAX_PRICE }];
  s.sales = Array.from({ length: fr.MAX_RECORDS }, () => ({ id: uuid(), sellerId: s.sellers[0].id, itemId: s.items[0].id, qty: 999, priceCents: fr.MAX_PRICE, date: TODAY }));
  s.payments = Array.from({ length: fr.MAX_RECORDS }, () => ({ id: uuid(), sellerId: s.sellers[0].id, cents: fr.MAX_MONEY, date: TODAY }));
  roundTrip(s);
  assert.ok(JSON.stringify(s, null, 2).length < fr.MAX_BYTES);
  assert.ok(Number.isSafeInteger(fr.totals(s).sold));
});
