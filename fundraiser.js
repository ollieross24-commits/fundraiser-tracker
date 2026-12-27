// Pure logic. No DOM, no storage. All money is whole cents; "today" is always passed in.
export const VERSION = 1;
export const MAX_SELLERS = 200;
export const MAX_ITEMS = 100;
export const MAX_RECORDS = 5000; // sales, and separately payments
export const MAX_TEXT = 60;
export const MAX_QTY = 999;
export const MAX_PRICE = 1_000_000; // $10,000.00
export const MAX_MONEY = 100_000_000; // $1,000,000.00, for one payment or the goal
export const MAX_BYTES = 10_000_000;

export const emptyState = () => ({ version: VERSION, title: '', goalCents: null, sellers: [], items: [], sales: [], payments: [] });

export class FieldError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}
const must = (ok, message = 'That is no longer there. It may have been removed in another tab.') => {
  if (!ok) throw new Error(message);
  return ok;
};
const fail = (errors) => {
  if (errors.length) throw Object.assign(new FieldError(errors[0].field, errors[0].message), { errors });
};

// ---- dates and money ----
const pad = (n) => String(n).padStart(2, '0');
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const isDate = (s) => typeof s === 'string' && /^20\d\d-\d\d-\d\d$/.test(s)
  && new Date(`${s}T00:00Z`).getUTCDate() === Number(s.slice(8));

// Cents to "1234.50": digits only, for inputs and CSV.
export const plainMoney = (cents) => `${Math.floor(cents / 100)}.${pad(cents % 100)}`;
export const formatMoney = (cents) => `$${plainMoney(cents).replace(/\B(?=(\d{3})+\.)/g, ',')}`;
// "$1,234.5" to 123450, without going through a decimal number. Returns null if unclear (for example "1,5").
export function parseMoney(text) {
  const m = /^\$?\s*(\d{1,3}(?:,\d{3})+|\d{1,7})(?:\.(\d{1,2}))?$/.exec(String(text).trim());
  return m ? Number(m[1].replaceAll(',', '')) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}

export const clean = (s) => String(s).trim().replace(/\s+/g, ' ');
const fold = (s) => clean(s).toLocaleLowerCase();

// ---- setup ----
function checkName(errors, field, list, name, id, missing) {
  if (!name) errors.push({ field, message: missing });
  else if (name.length > MAX_TEXT) errors.push({ field, message: `Use ${MAX_TEXT} characters or fewer.` });
  else if (list.some((x) => x.id !== id && fold(x.name) === fold(name))) errors.push({ field, message: 'That name is already in the list.' });
}

export function setGoal(state, { title = '', goal = '' }) {
  const value = { title: clean(title), goalCents: goal.trim() === '' ? null : parseMoney(goal) };
  const errors = [];
  if (value.title.length > MAX_TEXT) errors.push({ field: 'title', message: `Use ${MAX_TEXT} characters or fewer.` });
  if (goal.trim() !== '' && !(value.goalCents >= 1 && value.goalCents <= MAX_MONEY)) {
    errors.push({ field: 'goal', message: 'Type an amount such as 500 or 500.00, up to $1,000,000, or leave it empty.' });
  }
  fail(errors);
  Object.assign(state, value);
}

// Adds a seller, or renames one when `id` is given.
export function saveSeller(state, { name = '' }, newId, id = null) {
  const value = clean(name);
  const errors = [];
  checkName(errors, 'seller-name', state.sellers, value, id, 'Type a first name or initials.');
  fail(errors);
  if (id) return Object.assign(must(state.sellers.find((s) => s.id === id)), { name: value });
  must(state.sellers.length < MAX_SELLERS, `There are already ${MAX_SELLERS} sellers, which is the most this app holds.`);
  const seller = { id: newId(), name: value };
  state.sellers.push(seller);
  return seller;
}

// Adds an item, or changes one when `id` is given. Past sales keep the price they were sold at.
export function saveItem(state, { name = '', price = '' }, newId, id = null) {
  const value = { name: clean(name), priceCents: parseMoney(price) };
  const errors = [];
  checkName(errors, 'item-name', state.items, value.name, id, 'Type the name of the item.');
  if (!(value.priceCents >= 1 && value.priceCents <= MAX_PRICE)) {
    errors.push({ field: 'item-price', message: 'Type a price such as 5 or 2.50, from $0.01 to $10,000.' });
  }
  fail(errors);
  if (id) return Object.assign(must(state.items.find((i) => i.id === id)), value);
  must(state.items.length < MAX_ITEMS, `There are already ${MAX_ITEMS} items, which is the most this app holds.`);
  const item = { id: newId(), ...value };
  state.items.push(item);
  return item;
}

// kind is 'sellers' or 'items'. Returns what restore() needs.
export function removeListed(state, kind, id) {
  const index = state[kind].findIndex((x) => x.id === id);
  must(index >= 0);
  const key = kind === 'sellers' ? 'sellerId' : 'itemId';
  must(!state.sales.some((s) => s[key] === id) && !(kind === 'sellers' && state.payments.some((p) => p.sellerId === id)),
    `Not removed. ${state[kind][index].name} has ${kind === 'sellers' ? 'sales or payments' : 'sales'}. Delete those first.`);
  return { kind, index, record: state[kind].splice(index, 1)[0] };
}

// ---- sales and payments ----
const checkWhen = (errors, field, date, today) => {
  if (!isDate(date)) errors.push({ field, message: 'Pick a date.' });
  else if (date > today) errors.push({ field, message: 'That date is in the future.' });
};

export function addSale(state, { sellerId = '', itemId = '', qty = '', date = '' }, today, newId) {
  const errors = [];
  const item = state.items.find((i) => i.id === itemId);
  const n = /^\d{1,3}$/.test(qty.trim()) ? Number(qty) : 0;
  if (!state.sellers.some((s) => s.id === sellerId)) errors.push({ field: 'sale-seller', message: 'Pick a seller.' });
  if (!item) errors.push({ field: 'sale-item', message: 'Pick an item.' });
  if (n < 1) errors.push({ field: 'sale-qty', message: `Type a whole number from 1 to ${MAX_QTY}.` });
  checkWhen(errors, 'sale-date', date, today);
  fail(errors);
  must(state.sales.length < MAX_RECORDS, `There are already ${MAX_RECORDS} sales, which is the most this app holds.`);
  const sale = { id: newId(), sellerId, itemId, qty: n, priceCents: item.priceCents, date };
  state.sales.push(sale);
  return sale;
}

export function addPayment(state, { sellerId = '', amount = '', date = '' }, today, newId) {
  const errors = [];
  const cents = parseMoney(amount);
  const seller = state.sellers.find((s) => s.id === sellerId);
  if (!seller) errors.push({ field: 'pay-seller', message: 'Pick a seller.' });
  if (!(cents >= 1 && cents <= MAX_MONEY)) errors.push({ field: 'pay-amount', message: 'Type an amount such as 20 or 12.50.' });
  else if (seller) {
    const { owed } = sellerTotals(state, sellerId);
    if (cents > owed) {
      errors.push({ field: 'pay-amount', message: owed ? `${seller.name} only owes ${formatMoney(owed)}.` : `${seller.name} owes nothing. Record the sale first.` });
    }
  }
  checkWhen(errors, 'pay-date', date, today);
  fail(errors);
  must(state.payments.length < MAX_RECORDS, `There are already ${MAX_RECORDS} payments, which is the most this app holds.`);
  const payment = { id: newId(), sellerId, cents, date };
  state.payments.push(payment);
  return payment;
}

// kind is 'sales' or 'payments'.
export function removeRecord(state, kind, id) {
  const index = state[kind].findIndex((x) => x.id === id);
  must(index >= 0);
  return { kind, index, record: state[kind].splice(index, 1)[0] };
}

// Undo for removeListed and removeRecord.
export function restore(state, { kind, index, record }) {
  const has = (list, id) => list.some((x) => x.id === id);
  must(!has(state[kind], record.id), 'Cannot undo: that is already there.');
  if (record.name !== undefined) must(!state[kind].some((x) => fold(x.name) === fold(record.name)), 'Cannot undo: that name is in the list again.');
  if (record.sellerId) must(has(state.sellers, record.sellerId), 'Cannot undo: the seller was removed.');
  if (record.itemId) must(has(state.items, record.itemId), 'Cannot undo: the item was removed.');
  state[kind].splice(index, 0, record);
}

// ---- totals ----
const sum = (list, value) => list.reduce((total, x) => total + value(x), 0);
export const amountOf = (sale) => sale.qty * sale.priceCents;

// `owed` is still to collect; `extra` is money paid beyond sales (after a sale was deleted).
export function sellerTotals(state, id) {
  const sales = state.sales.filter((s) => s.sellerId === id);
  const sold = sum(sales, amountOf);
  const collected = sum(state.payments.filter((p) => p.sellerId === id), (p) => p.cents);
  return { qty: sum(sales, (s) => s.qty), sold, collected, owed: Math.max(0, sold - collected), extra: Math.max(0, collected - sold) };
}

export const byName = (list) => [...list].sort((a, b) => a.name.localeCompare(b.name));
export const bySeller = (state) => byName(state.sellers).map((s) => ({ ...s, ...sellerTotals(state, s.id) }));
export const byItem = (state) => byName(state.items).map((item) => {
  const sales = state.sales.filter((s) => s.itemId === item.id);
  return { ...item, qty: sum(sales, (s) => s.qty), sold: sum(sales, amountOf) };
});

export function totals(state) {
  const sellers = bySeller(state);
  return Object.fromEntries(['qty', 'sold', 'collected', 'owed', 'extra'].map((k) => [k, sum(sellers, (s) => s[k])]));
}

export const newestFirst = (records) => [...records].reverse().sort((a, b) => b.date.localeCompare(a.date));

// ---- CSV ----
const csvCell = (value) => {
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheets running it as a formula
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
const csv = (table) => `\uFEFF${table.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;

export function sellersCsv(state) {
  const row = (name, t) => [name, t.qty, ...[t.sold, t.collected, t.owed, t.extra].map(plainMoney)];
  return csv([['Seller', 'Items sold', 'Sold', 'Collected', 'Still owed', 'Paid over'],
    ...bySeller(state).map((s) => row(s.name, s)), row('Total', totals(state))]);
}

export function recordsCsv(state) {
  const name = (list, id) => list.find((x) => x.id === id).name;
  const rows = [
    ...state.sales.map((s) => [s.date, 'Sale', name(state.sellers, s.sellerId), name(state.items, s.itemId), s.qty, plainMoney(s.priceCents), plainMoney(amountOf(s))]),
    ...state.payments.map((p) => [p.date, 'Payment', name(state.sellers, p.sellerId), '', '', '', plainMoney(p.cents)]),
  ].sort((a, b) => a[0].localeCompare(b[0]));
  return csv([['Date', 'Type', 'Seller', 'Item', 'Quantity', 'Price', 'Amount'], ...rows]);
}

// ---- saved data and backups ----
// Throws with a plain message unless the text is a complete, correct record.
export function parseData(text) {
  const bad = (why) => { throw new Error(why); };
  if (new TextEncoder().encode(text).length > MAX_BYTES) bad('The file is too big.');
  let data;
  try { data = JSON.parse(text); } catch { bad('The file is not readable JSON.'); }
  const only = (o, keys) => o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every((k) => keys.includes(k));
  const int = (n, max) => Number.isInteger(n) && n >= 1 && n <= max;
  const isName = (s) => typeof s === 'string' && s !== '' && s === clean(s) && s.length <= MAX_TEXT;
  const isId = (s) => typeof s === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(s);

  if (!only(data, Object.keys(emptyState()))) bad('This is not a fundraiser backup.');
  if (data.version !== VERSION) bad('This file is from a different version of the app.');
  if (!(data.title === '' || isName(data.title))) bad('The fundraiser name is not right.');
  if (data.goalCents !== null && !int(data.goalCents, MAX_MONEY)) bad('The goal is not right.');

  const ids = new Set();
  const list = (kind, max, keys, check) => {
    const rows = data[kind];
    if (!Array.isArray(rows) || rows.length > max) bad(`The list of ${kind} is missing or too long.`);
    for (const row of rows) {
      if (!only(row, keys) || !isId(row.id) || ids.has(row.id) || !check(row)) bad(`One of the ${kind} is not right.`);
      ids.add(row.id);
    }
    return new Set(rows.map((r) => r.id));
  };
  const names = new Set();
  const newName = (kind, name) => {
    const key = `${kind}:${fold(name)}`;
    return isName(name) && !names.has(key) && Boolean(names.add(key));
  };
  const sellers = list('sellers', MAX_SELLERS, ['id', 'name'], (s) => newName('s', s.name));
  const items = list('items', MAX_ITEMS, ['id', 'name', 'priceCents'], (i) => newName('i', i.name) && int(i.priceCents, MAX_PRICE));
  list('sales', MAX_RECORDS, ['id', 'sellerId', 'itemId', 'qty', 'priceCents', 'date'],
    (s) => sellers.has(s.sellerId) && items.has(s.itemId) && int(s.qty, MAX_QTY) && int(s.priceCents, MAX_PRICE) && isDate(s.date));
  list('payments', MAX_RECORDS, ['id', 'sellerId', 'cents', 'date'],
    (p) => sellers.has(p.sellerId) && int(p.cents, MAX_MONEY) && isDate(p.date));
  return data;
}

// Made-up sellers, items and amounts.
export function sampleData(today, newId) {
  const state = emptyState();
  setGoal(state, { title: 'Spring band trip (sample)', goal: '500' });
  const ago = (n) => new Date(Date.parse(`${today}T00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  const [ab, cd, sam] = ['A.B.', 'C.D.', 'Sam (sample)'].map((name) => saveSeller(state, { name }, newId).id);
  const [bar, candle] = [['Chocolate bar', '3.00'], ['Candle', '12.50']].map(([name, price]) => saveItem(state, { name, price }, newId).id);
  for (const [days, sellerId, itemId, qty] of [[9, ab, bar, '20'], [7, cd, candle, '6'], [4, sam, bar, '15'], [2, ab, candle, '4']]) {
    addSale(state, { sellerId, itemId, qty, date: ago(days) }, today, newId);
  }
  for (const [days, sellerId, amount] of [[6, ab, '60'], [3, cd, '75'], [1, sam, '30']]) {
    addPayment(state, { sellerId, amount, date: ago(days) }, today, newId);
  }
  return state;
}
