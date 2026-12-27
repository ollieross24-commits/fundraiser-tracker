import * as fr from './fundraiser.js';

const KEY = 'fundraiser-tracker';
const $ = (selector) => document.querySelector(selector);

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const attrs = (node, values) => {
  for (const [name, value] of Object.entries(values)) node.setAttribute(name, value);
  return node;
};
const button = (text, label, focus, onclick, className = '') => {
  const b = attrs(el('button', { type: 'button', textContent: text, className, onclick }), { 'aria-label': label });
  b.dataset.focus = focus;
  return b;
};

let state = fr.emptyState();
let damaged = null; // raw text of saved data we could not read; never overwritten by normal actions
let askedToPersist = false;

const today = () => fr.localDate();
const newId = () => crypto.randomUUID?.() ?? [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, '0')).join('');
const money = fr.formatMoney;

function read() {
  const raw = localStorage.getItem(KEY);
  return raw === null ? fr.emptyState() : fr.parseData(raw);
}

function load() {
  try {
    state = read();
    damaged = null;
  } catch (error) {
    state = fr.emptyState();
    try { damaged = localStorage.getItem(KEY) ?? ''; } catch { damaged = ''; }
    $('#damaged-why').textContent = error.message;
  }
  $('#damaged').hidden = damaged === null;
}

function write(next) {
  const text = JSON.stringify(next);
  fr.parseData(text); // never save something we could not load again
  try {
    localStorage.setItem(KEY, text);
  } catch {
    throw new Error('NOT SAVED. This browser has no room or does not allow saving. Nothing was changed.');
  }
  state = next;
  if (!askedToPersist) {
    askedToPersist = true;
    navigator.storage?.persist?.().catch(() => {});
  }
}

// Every change starts from what is saved right now, so another open tab is never overwritten.
function commit(change) {
  if (damaged !== null) throw new Error('NOT SAVED. The saved data could not be read. See the warning at the top.');
  const next = read();
  const result = change(next);
  write(next);
  return result;
}

// ---- messages ----
let undoAction = null;
function say(message, undo = null, isError = false) {
  $('#status-text').textContent = message;
  $('#status').classList.toggle('error', isError);
  $('#status').classList.toggle('empty', !message);
  undoAction = undo;
  $('#undo').hidden = !undo;
}
function fail(error) {
  load();
  render();
  say(error.message, null, true);
}

$('#undo').onclick = () => {
  if (!undoAction) return;
  try {
    undoAction();
    render();
    say('Undone.');
  } catch (error) {
    fail(error);
  }
  $('.view:not([hidden]) h2').focus();
};

// ---- forms ----
function clearErrors(form) {
  for (const node of form.querySelectorAll('[aria-invalid]')) node.removeAttribute('aria-invalid');
  for (const node of form.querySelectorAll('.field-error')) node.hidden = true;
}
function showErrors(form, errors) {
  clearErrors(form);
  for (const { field, message } of errors) {
    $(`#${field}`).setAttribute('aria-invalid', 'true');
    $(`#${field}-error`).textContent = message;
    $(`#${field}-error`).hidden = false;
  }
  $(`#${errors[0].field}`).focus();
  say('Not saved yet. Please fix the marked box.', null, true);
}
// Runs a change for a form. Returns true if it was saved.
function submit(form, change) {
  try {
    commit(change);
  } catch (error) {
    if (error.field) {
      load();
      render();
      showErrors(form, error.errors ?? [error]);
    } else fail(error);
    return false;
  }
  clearErrors(form);
  return true;
}

// ---- views ----
let current = 'sales';
function show(name) {
  current = name;
  for (const view of document.querySelectorAll('.view')) view.hidden = view.id !== `view-${name}`;
  for (const tab of document.querySelectorAll('nav button')) {
    if (tab.dataset.view === name) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  render();
  $(`#view-${current} h2`).focus();
}
for (const tab of document.querySelectorAll('nav button')) tab.onclick = () => show(tab.dataset.view);

const niceDate = (s) => new Date(`${s}T12:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const nameOf = (list, id) => list.find((x) => x.id === id)?.name ?? '';

function options(select, rows, label, placeholder) {
  const chosen = select.value;
  select.replaceChildren(el('option', { value: '', textContent: placeholder }), ...rows.map((r) => el('option', { value: r.id, textContent: label(r) })));
  select.value = rows.some((r) => r.id === chosen) ? chosen : '';
}

function remove(action, message) {
  let gone;
  try {
    gone = commit(action);
  } catch (error) {
    return fail(error);
  }
  render();
  say(message, () => commit((s) => fr.restore(s, gone)));
  $('#undo').focus();
}

const card = (title, lines, buttons = [], className = '') => el('li', { className: `card ${className}` },
  el('h3', { textContent: title }),
  ...lines.map((textContent) => el('p', { textContent })),
  el('div', { className: 'row' }, ...buttons),
);

const deleteButton = (kind, id, what, message) => button('Delete', `Delete ${what}`, `delete:${id}`,
  () => remove((s) => fr.removeRecord(s, kind, id), message), 'quiet');

const balanceText = (t) => [`Sold ${money(t.sold)} · Collected ${money(t.collected)}`,
  t.extra ? `Paid ${money(t.extra)} more than sold` : t.owed ? `Still owes ${money(t.owed)}` : 'Nothing owed'];

function preview() {
  const item = state.items.find((i) => i.id === $('#sale-item').value);
  const qty = $('#sale-qty').value.trim();
  $('#sale-preview').textContent = item && /^[1-9]\d{0,2}$/.test(qty) ? `${qty} × ${money(item.priceCents)} = ${money(qty * item.priceCents)}` : '';
  const id = $('#pay-seller').value;
  $('#pay-owes').textContent = id ? `${nameOf(state.sellers, id)} owes ${money(fr.sellerTotals(state, id).owed)}.` : '';
}
for (const id of ['#sale-item', '#sale-qty', '#pay-seller']) $(id).addEventListener('input', preview);

function goalText(sum) {
  const { goalCents } = state;
  const later = sum.owed ? ` ${money(sum.owed)} more is sold but not yet collected.` : '';
  if (goalCents === null) return `${money(sum.collected)} collected.${later}`;
  const left = goalCents - sum.collected;
  return `${money(sum.collected)} collected of the ${money(goalCents)} goal. ${left > 0 ? `${money(left)} to go.` : 'Goal reached.'}${later}`;
}

let renderedOn = today();
function render() {
  const day = today();
  for (const date of [$('#sale-date'), $('#pay-date')]) {
    date.max = day;
    if (!date.value || date.value === renderedOn) date.value = day;
  }
  renderedOn = day;
  const active = document.activeElement?.dataset?.focus;
  const { sellers, items } = state;
  const sum = fr.totals(state);

  $('.goal-line').textContent = goalText(sum);
  const bar = $('.goal-bar');
  bar.hidden = state.goalCents === null;
  if (!bar.hidden) Object.assign(bar, { max: state.goalCents, value: Math.min(sum.collected, state.goalCents) });
  $('#sample').hidden = damaged !== null || JSON.stringify(state) !== JSON.stringify(fr.emptyState());

  const ready = sellers.length && items.length;
  $('#sale-form').hidden = !ready;
  $('#sale-need').textContent = ready ? '' : 'Add at least one seller and one item on the Setup page to record a sale.';
  $('#pay-form').hidden = !sellers.length;
  $('#pay-need').textContent = sellers.length ? '' : 'Add sellers on the Setup page first.';
  options($('#sale-seller'), fr.byName(sellers), (s) => s.name, 'Pick a seller');
  options($('#sale-item'), fr.byName(items), (i) => `${i.name} (${money(i.priceCents)})`, 'Pick an item');
  options($('#pay-seller'), fr.byName(sellers), (s) => s.name, 'Pick a seller');
  preview();

  $('#sale-list').replaceChildren(...fr.newestFirst(state.sales).map((sale) => {
    const who = nameOf(sellers, sale.sellerId);
    const what = `${sale.qty} × ${nameOf(items, sale.itemId)}`;
    return card(who, [`${what} at ${money(sale.priceCents)} = ${money(fr.amountOf(sale))}`, niceDate(sale.date)],
      [deleteButton('sales', sale.id, `sale: ${who}, ${what}, ${niceDate(sale.date)}`, 'Sale deleted.')]);
  }));
  $('#pay-list').replaceChildren(...fr.newestFirst(state.payments).map((p) => {
    const who = nameOf(sellers, p.sellerId);
    return card(who, [`${money(p.cents)} · ${niceDate(p.date)}`],
      [deleteButton('payments', p.id, `payment: ${who}, ${money(p.cents)}, ${niceDate(p.date)}`, 'Payment deleted.')]);
  }));
  const balances = fr.bySeller(state);
  $('#balance-list').replaceChildren(...balances.map((s) => card(s.name, balanceText(s), [], s.owed || s.extra ? 'open' : 'done')));

  $('#seller-list').replaceChildren(...fr.byName(sellers).map((s) => card(s.name, [], [
    button('Rename', `Rename ${s.name}`, `edit:${s.id}`, () => sellerEditor.start(s.id)),
    button('Remove', `Remove ${s.name}`, `delete:${s.id}`, () => remove((st) => fr.removeListed(st, 'sellers', s.id), `${s.name} removed.`), 'quiet'),
  ])));
  $('#item-list').replaceChildren(...fr.byName(items).map((i) => card(i.name, [money(i.priceCents)], [
    button('Edit', `Edit ${i.name}`, `edit:${i.id}`, () => itemEditor.start(i.id)),
    button('Remove', `Remove ${i.name}`, `delete:${i.id}`, () => remove((st) => fr.removeListed(st, 'items', i.id), `${i.name} removed.`), 'quiet'),
  ])));

  if (!goalDirty) {
    $('#title').value = state.title;
    $('#goal').value = state.goalCents === null ? '' : fr.plainMoney(state.goalCents);
  }
  renderSummary(sum, balances);
  for (const id of ['#print', '#csv-sellers', '#csv-records']) $(id).disabled = !state.sales.length && !state.payments.length;

  if (active) {
    const target = document.querySelector(`.view:not([hidden]) [data-focus="${CSS.escape(active)}"]`);
    if (target) target.focus();
    else if (document.activeElement === document.body) $('.view:not([hidden]) h2').focus();
  }
}

// ---- sales and payments ----
$('#sale-form').onsubmit = (event) => {
  event.preventDefault();
  const form = event.target;
  const raw = { sellerId: $('#sale-seller').value, itemId: $('#sale-item').value, qty: $('#sale-qty').value, date: $('#sale-date').value };
  // shortcut: the price is the one saved now; if another tab changed it, the list shows the saved price.
  let sale;
  if (!submit(form, (s) => { sale = fr.addSale(s, raw, today(), newId); })) return;
  $('#sale-qty').value = '';
  render();
  say(`Added ${money(fr.amountOf(sale))} sale for ${nameOf(state.sellers, sale.sellerId)}.`);
  $('#sale-item').focus();
};

$('#pay-form').onsubmit = (event) => {
  event.preventDefault();
  const form = event.target;
  const raw = { sellerId: $('#pay-seller').value, amount: $('#pay-amount').value, date: $('#pay-date').value };
  let payment;
  if (!submit(form, (s) => { payment = fr.addPayment(s, raw, today(), newId); })) return;
  $('#pay-amount').value = '';
  render();
  say(`Added ${money(payment.cents)} from ${nameOf(state.sellers, payment.sellerId)}.`);
  $('#pay-seller').focus();
};

// ---- setup ----
let goalDirty = false;
const goalForm = $('#goal-form');
goalForm.oninput = () => { goalDirty = true; };
goalForm.onsubmit = (event) => {
  event.preventDefault();
  const raw = { title: $('#title').value, goal: $('#goal').value };
  // render() during submit() must not wipe what was typed; goalDirty stays true until saved.
  if (!submit(goalForm, (s) => fr.setGoal(s, raw))) return;
  goalDirty = false;
  render();
  say('Name and goal saved.');
};

// One form that adds, or changes the record picked from the list.
function editor({ kind, prefix, fields, addText, saveText, save, fill }) {
  const form = $(`#${prefix}-form`);
  let editing = null;
  const reset = () => {
    editing = null;
    form.reset();
    clearErrors(form);
    $(`#${prefix}-save`).textContent = addText;
    $(`#${prefix}-cancel`).hidden = true;
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    const raw = Object.fromEntries(Object.entries(fields).map(([key, id]) => [key, $(id).value]));
    const wasEditing = editing;
    let saved;
    if (!submit(form, (s) => { saved = save(s, raw, newId, wasEditing); })) return;
    reset();
    render();
    say(`${wasEditing ? 'Saved' : 'Added'} ${saved.name}.`);
    $(fields.name).focus();
  };
  $(`#${prefix}-cancel`).onclick = () => {
    const id = editing;
    reset();
    say('Cancelled. Nothing was changed.');
    document.querySelector(`[data-focus="edit:${CSS.escape(id)}"]`)?.focus();
  };
  return {
    reset,
    start(id) {
      reset();
      editing = id;
      fill(state[kind].find((x) => x.id === id));
      $(`#${prefix}-save`).textContent = saveText;
      $(`#${prefix}-cancel`).hidden = false;
      say('');
      $(fields.name).focus();
    },
  };
}
const sellerEditor = editor({
  kind: 'sellers', prefix: 'seller', fields: { name: '#seller-name' }, addText: 'Add seller', saveText: 'Save name', save: fr.saveSeller,
  fill: (s) => { $('#seller-name').value = s.name; },
});
const itemEditor = editor({
  kind: 'items', prefix: 'item', fields: { name: '#item-name', price: '#item-price' }, addText: 'Add item', saveText: 'Save item', save: fr.saveItem,
  fill: (i) => { $('#item-name').value = i.name; $('#item-price').value = fr.plainMoney(i.priceCents); },
});

$('#load-sample').onclick = () => {
  try {
    commit((s) => {
      if (JSON.stringify(s) !== JSON.stringify(fr.emptyState())) throw new Error('There is already data here, so sample data was not added.');
      Object.assign(s, fr.sampleData(today(), newId));
    });
  } catch (error) {
    return fail(error);
  }
  render();
  say('Sample data added. It is all made up.');
  $('#view-sales h2').focus();
};

// ---- summary ----
// The roles keep table meaning when small screens lay the rows out as blocks.
function table(caption, headers, rows) {
  const row = (cells) => attrs(el('tr', {}, ...cells), { role: 'row' });
  const cell = (text, i) => {
    const td = attrs(el('td', { textContent: text }), { role: 'cell' });
    td.dataset.label = headers[i];
    return td;
  };
  return attrs(el('table', {},
    el('caption', { textContent: caption }),
    attrs(el('thead', {}, row(headers.map((h) => attrs(el('th', { textContent: h, scope: 'col' }), { role: 'columnheader' })))), { role: 'rowgroup' }),
    attrs(el('tbody', {}, ...rows.map((cells) => row(cells.map(cell)))), { role: 'rowgroup' }),
  ), { role: 'table' });
}

function renderSummary(sum, sellers) {
  const line = (textContent) => el('p', { className: 'subtotal', textContent });
  const parts = [
    el('h3', { textContent: state.title || 'Fundraiser summary' }),
    el('p', { textContent: `Printed: ${niceDate(today())}` }),
    el('p', { textContent: goalText(sum) }),
    line(`Sold: ${money(sum.sold)}`),
    line(`Collected: ${money(sum.collected)}`),
    line(`Still owed: ${money(sum.owed)}`),
  ];
  if (sum.extra) parts.push(line(`Paid over: ${money(sum.extra)}`));
  if (sellers.length) {
    parts.push(table('By seller', ['Seller', 'Items', 'Sold', 'Collected', 'Still owed'], sellers.map((s) => [
      s.name, s.qty, money(s.sold), money(s.collected), s.extra ? `${money(s.extra)} paid over` : money(s.owed),
    ])));
  }
  if (state.items.length) {
    parts.push(table('By item', ['Item', 'Price now', 'Number sold', 'Sold'], fr.byItem(state).map((i) => [i.name, money(i.priceCents), i.qty, money(i.sold)])));
  }
  $('#record').replaceChildren(...parts);
}
$('#print').onclick = () => print();
addEventListener('beforeprint', () => render());

// ---- files ----
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
const downloadCsv = (name, make) => () => {
  load();
  render();
  if (damaged !== null) return say('No file made. The saved data could not be read.', null, true);
  download(`fundraiser-${name}-${today()}.csv`, make(state), 'text/csv;charset=utf-8');
  say('CSV file made. Look in your downloads.');
};
$('#csv-sellers').onclick = downloadCsv('sellers', fr.sellersCsv);
$('#csv-records').onclick = downloadCsv('records', fr.recordsCsv);

$('#save-backup').onclick = () => {
  if (damaged !== null) return say('No backup made. The saved data could not be read. Press “Download the saved data” at the top instead.', null, true);
  download(`fundraiser-backup-${today()}.json`, JSON.stringify(state, null, 2), 'application/json');
  say('Backup file made. Look in your downloads, and keep a copy somewhere safe.');
};
$('#save-backup-damaged').onclick = () => download(`fundraiser-damaged-data-${today()}.txt`, damaged, 'text/plain');

let pending = null;
const count = (data) => `${data.sellers.length} sellers, ${data.sales.length} sales and ${data.payments.length} payments`;
function closeRestore() {
  pending = null;
  $('#confirm').hidden = true;
  $('#restore').value = '';
}

$('#restore').onchange = async () => {
  const [file] = $('#restore').files;
  if (!file) return;
  pending = null;
  $('#confirm').hidden = true;
  try {
    if (file.size > fr.MAX_BYTES) throw new Error('The file is too big.');
    pending = fr.parseData(await file.text());
  } catch (error) {
    closeRestore();
    say(`That file was not restored. ${error.message} Nothing was changed.`, null, true);
    return;
  }
  say('');
  $('#confirm-text').textContent = `This will replace ${damaged === null ? `what is on this device now (${count(state)})` : 'the saved data that could not be read'} with ${count(pending)} from the file.`;
  $('#confirm').hidden = false;
  $('#confirm-yes').focus();
};
$('#confirm-no').onclick = () => {
  closeRestore();
  say('Restore cancelled. Nothing was changed.');
  $('#restore').focus();
};
function replaced() {
  load();
  sellerEditor.reset();
  itemEditor.reset();
  goalDirty = false;
  render();
}
$('#confirm-yes').onclick = () => {
  if (!pending) return;
  let previous;
  try {
    previous = localStorage.getItem(KEY);
    write(pending);
  } catch (error) {
    say(error.message, null, true);
    return;
  }
  const restored = localStorage.getItem(KEY);
  const wasDamaged = damaged !== null;
  closeRestore();
  replaced();
  say('Backup restored.', wasDamaged ? null : () => {
    if (localStorage.getItem(KEY) !== restored) throw new Error('Cannot undo: there have been changes since the restore.');
    if (previous === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, previous);
    replaced();
  });
  $('#view-backup h2').focus();
};

addEventListener('storage', (event) => {
  if (event.key !== KEY && event.key !== null) return;
  load();
  render();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && renderedOn !== today()) render(); // redraw only for a new day, so typing is not lost
});

load();
render();
navigator.serviceWorker?.register('./sw.js').catch(() => {});
