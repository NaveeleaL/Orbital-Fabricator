// Stock: what the player already has, per storage. Storages are the game's
// fixed places (storage_locations, entered by the editors), the player's own
// storages and their saved ships (if shown as storage).
import { h, toast } from '../dom.js';
import { db } from '../data.js';
import { t, tName } from '../i18n.js';
import {
  state, ctx, app, fmt, byName, icon, findItem, parseAmount, newId, dialog,
} from './shared.js';

// ---------------------------------------------------------------------------
// model
// ---------------------------------------------------------------------------
// every storage that can hold items, in display order:
//   { key, group: 'loc'|'own'|'ship', kind: 'station'|'ship', name, sub, ref }
export function storages() {
  const locs = [...db.storage_locations].map((l) => ({
    key: `loc:${l.id}`, group: 'loc', kind: 'station', name: tName(l), sub: [l.system, l.note].filter(Boolean).join(' · '), ref: l,
  }));
  const own = state.storages.map((s) => ({
    key: `own:${s.id}`, group: 'own', kind: s.kind, name: s.name, sub: s.note ?? '', ref: s,
  }));
  const ships = state.ships.filter((s) => s.asStorage).map((s) => {
    const type = db.ships.find((x) => x.id === s.shipId);
    return {
      key: `ship:${s.id}`, group: 'ship', kind: 'ship', name: s.name, sub: [type ? tName(type) : null, s.note].filter(Boolean).join(' · '), ref: s,
    };
  });
  return [...locs, ...own, ...ships];
}

// keys whose stock is kept (a ship hidden as storage keeps its stock)
export function knownKeys() {
  return new Set([
    ...db.storage_locations.map((l) => `loc:${l.id}`),
    ...state.storages.map((s) => `own:${s.id}`),
    ...state.ships.map((s) => `ship:${s.id}`),
  ]);
}

export const storageName = (key) => storages().find((s) => s.key === key)?.name ?? '?';
export const stockOf = (key) => state.stock[key] ?? {};
export const included = (key) => !state.stockOff[key];
export const itemCount = (key) => Object.keys(stockOf(key)).length;

export function setQty(key, itemId, qty) {
  const box = (state.stock[key] ??= {});
  if (qty > 0) box[itemId] = Number(Number(qty).toFixed(4));
  else delete box[itemId];
  if (!Object.keys(box).length) delete state.stock[key];
}

const addQty = (key, itemId, qty) => setQty(key, itemId, (stockOf(key)[itemId] ?? 0) + qty);

// storages the calculator takes from (visible and switched on)
export const usedStorages = () => (state.useStock ? storages().filter((s) => included(s.key)) : []);

// all usable stock added up: { itemId: qty }
export function combinedStock() {
  const sum = {};
  for (const s of usedStorages()) {
    for (const [id, q] of Object.entries(stockOf(s.key))) sum[id] = (sum[id] ?? 0) + q;
  }
  return sum;
}

// which storage the used stock comes from: [{ key, itemId, qty }], in storage order
export function allocate(fromStock) {
  const out = [];
  const used = usedStorages();
  for (const { itemId, qty } of fromStock) {
    let rest = qty;
    for (const s of used) {
      if (rest <= 1e-9) break;
      const have = stockOf(s.key)[itemId] ?? 0;
      const take = Math.min(have, rest);
      if (take > 0) {
        out.push({ key: s.key, itemId, qty: take });
        rest -= take;
      }
    }
  }
  return out;
}

export function takeFromStock(allocation) {
  for (const a of allocation) addQty(a.key, a.itemId, -a.qty);
}

export const putIntoStock = (key, itemId, qty) => addQty(key, itemId, qty);

// one item per line: "120 Iron-Nickel Ore", "120x Iron", "Iron;120", "Iron: 120", "Iron<tab>120"
export function parseStockList(text) {
  const found = [];
  const unknown = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let m = line.match(/^([\d.,\s]+?)\s*[x×]?\s+(.+)$/i);
    let name;
    let qty;
    if (m && /\d/.test(m[1])) {
      [, qty, name] = m;
    } else if ((m = line.match(/^(.+?)\s*[;:\t=]\s*([\d.,\s]+)$/) ?? line.match(/^(.+?)\s+[x×]?\s*([\d.,]+)$/i))) {
      [, name, qty] = m;
    } else {
      unknown.push(line);
      continue;
    }
    const item = findItem(name);
    const n = parseAmount(qty);
    if (item && n >= 0) found.push([item.id, n]);
    else unknown.push(line);
  }
  return { found, unknown };
}

function volumeOf(key) {
  let v = 0;
  for (const [id, q] of Object.entries(stockOf(key))) v += (ctx.idx.items.get(Number(id))?.volume ?? 0) * q;
  return v;
}

const kindMark = (kind) => (kind === 'ship' ? '🚀' : '🏠');

// ---------------------------------------------------------------------------
// sidebar in the calculator: short overview, details in the stock tab
// ---------------------------------------------------------------------------
export function renderStockSummary(el) {
  const filled = storages().filter((s) => itemCount(s.key) > 0);
  const total = Object.keys(combinedStock()).length;
  el.replaceChildren(...[
    h('h2', {}, t('stock.title'), total ? h('span', { class: 'count' }, String(total)) : null),
    h('label', { class: 'check-row' },
      h('input', {
        type: 'checkbox',
        checked: state.useStock,
        onchange: (e) => {
          state.useStock = e.target.checked;
          app.changed();
        },
      }),
      t('stock.use')),
    filled.length
      ? h('div', { class: 'stock-mini' }, ...filled.map((s) => h('label', { class: 'check-row small' },
        h('input', {
          type: 'checkbox',
          checked: included(s.key),
          disabled: !state.useStock,
          onchange: (e) => {
            if (e.target.checked) delete state.stockOff[s.key];
            else state.stockOff[s.key] = true;
            app.changed();
          },
        }),
        h('span', { class: 'grow' }, kindMark(s.kind), ' ', s.name),
        h('span', { class: 'muted' }, t('stock.items', { n: itemCount(s.key) })))))
      : h('p', { class: 'muted small' }, t('stock.emptyAll')),
    h('a', { class: 'button small stock-open', href: '#stock' }, t('stock.open')),
  ]);
}

// ---------------------------------------------------------------------------
// stock tab
// ---------------------------------------------------------------------------
const open = new Set(); // storages that are unfolded
let query = '';

export function renderStockTab(el) {
  const list = h('div', { class: 'storage-list' });
  const found = h('div', { class: 'stock-found' });
  const all = storages();

  const search = h('input', {
    type: 'search',
    value: query,
    placeholder: t('stock.search'),
    class: 'stock-search',
    oninput: (e) => {
      query = e.target.value;
      drawFound(found);
    },
  });

  const groups = [
    ['loc', t('stock.group.loc'), t('stock.group.locEmpty')],
    ['own', t('stock.group.own'), t('stock.group.ownEmpty')],
    ['ship', t('stock.group.ship'), t('stock.group.shipEmpty')],
  ];
  for (const [group, title, empty] of groups) {
    const inGroup = all.filter((s) => s.group === group);
    const shown = state.hideEmpty ? inGroup.filter((s) => itemCount(s.key) > 0) : inGroup;
    list.append(h('div', { class: 'storage-group' },
      h('div', { class: 'group-head' },
        h('h2', {}, title, h('span', { class: 'muted small' }, ` ${inGroup.length}`)),
        h('span', { class: 'spacer' }),
        group === 'own' ? h('button', { class: 'small', onclick: () => editStorage(null, 'station') }, t('stock.addStation')) : null,
        group === 'own' ? h('button', { class: 'small', onclick: () => editStorage(null, 'ship') }, t('stock.addShipInv')) : null,
        group === 'ship' ? h('a', { class: 'button small', href: '#ships' }, t('stock.toShips')) : null),
      shown.length
        ? h('div', { class: 'storages' }, ...shown.map(storageCard))
        : h('p', { class: 'muted small' }, inGroup.length ? t('stock.allEmpty') : empty)));
  }

  el.replaceChildren(
    h('section', { class: 'panel stock-head' },
      h('h2', {}, t('stock.title')),
      h('p', { class: 'muted small' }, t('stock.help')),
      h('div', { class: 'stock-tools' },
        search,
        h('label', { class: 'check-row' },
          h('input', {
            type: 'checkbox',
            checked: state.useStock,
            onchange: (e) => {
              state.useStock = e.target.checked;
              app.changed();
            },
          }),
          t('stock.use')),
        h('label', { class: 'check-row' },
          h('input', {
            type: 'checkbox',
            checked: state.hideEmpty,
            onchange: (e) => {
              state.hideEmpty = e.target.checked;
              app.changed();
              renderStockTab(el);
            },
          }),
          t('stock.hideEmpty'))),
      found),
    list,
  );
  drawFound(found);
}

// "where do I have X?": every match with its amount per storage
function drawFound(el) {
  const q = query.trim().toLowerCase();
  if (!q) {
    el.replaceChildren();
    return;
  }
  const hits = new Map();
  for (const s of storages()) {
    for (const [id, qty] of Object.entries(stockOf(s.key))) {
      const item = ctx.idx.items.get(Number(id));
      if (!item || !(tName(item).toLowerCase().includes(q) || item.name.toLowerCase().includes(q))) continue;
      if (!hits.has(item)) hits.set(item, []);
      hits.get(item).push([s, qty]);
    }
  }
  if (!hits.size) {
    el.replaceChildren(h('p', { class: 'muted small' }, t('stock.notFound')));
    return;
  }
  const rows = [...hits].sort(([a], [b]) => byName(a, b)).slice(0, 60);
  el.replaceChildren(h('div', { class: 'found-list' }, ...rows.map(([item, places]) => h('div', { class: 'target-row found-row' },
    icon(item, 's'),
    h('b', { class: 'found-name' }, tName(item)),
    h('span', { class: 'found-total' }, fmt(places.reduce((a, [, x]) => a + x, 0))),
    h('span', { class: 'grow muted small' }, places.map(([s, x]) => `${s.name}: ${fmt(x)}`).join(' · '))))));
}

function storageCard(s) {
  const card = h('details', {
    class: `storage${included(s.key) ? '' : ' off'}`,
    open: open.has(s.key),
    ontoggle: (e) => {
      if (e.target.open) open.add(s.key);
      else open.delete(s.key);
    },
  });
  fillCard(card, s);
  return card;
}

function fillCard(card, s) {
  const count = itemCount(s.key);
  const vol = volumeOf(s.key);
  const redraw = (focus) => {
    app.changed();
    card.classList.toggle('off', !included(s.key));
    fillCard(card, s);
    if (focus) card.querySelector(focus)?.focus();
  };

  const input = h('input', { type: 'text', list: 'dl-items', placeholder: t('targets.placeholder'), class: 'ref' });
  const qty = h('input', { type: 'text', inputmode: 'numeric', placeholder: t('stock.amount'), class: 'num qty' });
  const msg = h('p', { class: 'error small' });
  const add = (e) => {
    e.preventDefault();
    const item = findItem(input.value);
    const n = parseAmount(qty.value);
    if (!item) {
      msg.textContent = input.value.trim() ? t('targets.unknownItem', { name: input.value.trim() }) : t('targets.chooseItem');
      return;
    }
    if (!(n > 0)) {
      msg.textContent = t('targets.badAmount');
      return;
    }
    addQty(s.key, item.id, n);
    redraw('input.ref');
  };

  const filter = h('input', { type: 'search', placeholder: t('stock.filter'), class: 'stock-filter' });
  const list = h('div', { class: 'stock-list' });
  const drawList = () => {
    const f = filter.value.trim().toLowerCase();
    const rows = Object.entries(stockOf(s.key))
      .map(([id, q]) => [ctx.idx.items.get(Number(id)), q])
      .filter(([item]) => item && (!f || tName(item).toLowerCase().includes(f) || item.name.toLowerCase().includes(f)))
      .sort(([a], [b]) => byName(a, b));
    list.replaceChildren(...rows.map(([item, q]) => h('div', { class: 'target-row' },
      icon(item, 's'),
      h('span', { class: 'grow' }, tName(item)),
      item.volume != null ? h('span', { class: 'muted small' }, `${fmt(item.volume * q)} m³`) : null,
      h('input', {
        type: 'text',
        inputmode: 'numeric',
        class: 'num qty',
        value: String(q),
        title: t('stock.amount'),
        onchange: (e) => {
          const n = parseAmount(e.target.value);
          if (n >= 0) setQty(s.key, item.id, n);
          redraw();
        },
      }),
      h('button', {
        class: 'ghost small',
        title: t('targets.remove'),
        onclick: () => {
          setQty(s.key, item.id, 0);
          redraw();
        },
      }, '✕'))));
  };
  filter.addEventListener('input', drawList);
  drawList();

  const paste = h('textarea', { rows: 5, placeholder: t('stock.pastePlaceholder') });
  const pasteMsg = h('p', { class: 'small muted paste-result' });
  const pasteBox = h('details', { class: 'stock-paste' },
    h('summary', {}, t('stock.paste')),
    h('p', { class: 'muted small' }, t('stock.pasteHelp')),
    paste,
    h('div', { class: 'add-row' },
      h('button', {
        type: 'button',
        onclick: () => {
          const { found, unknown } = parseStockList(paste.value);
          for (const [id, n] of found) setQty(s.key, id, n);
          redraw();
          const box = card.querySelector('.stock-paste');
          box.open = true;
          box.querySelector('textarea').value = unknown.join('\n');
          box.querySelector('.paste-result').textContent = [
            t('stock.pasteDone', { n: found.length }),
            unknown.length ? t('stock.pasteUnknown', { n: unknown.length }) : null,
          ].filter(Boolean).join(' ');
        },
      }, t('stock.pasteApply'))),
    pasteMsg);

  const actions = [
    h('label', { class: 'check-row' },
      h('input', {
        type: 'checkbox',
        checked: included(s.key),
        onchange: (e) => {
          if (e.target.checked) delete state.stockOff[s.key];
          else state.stockOff[s.key] = true;
          redraw();
        },
      }),
      t('stock.useThis')),
    h('span', { class: 'spacer' }),
    s.group === 'own' ? h('button', { class: 'ghost small', onclick: () => editStorage(s.ref) }, t('stock.edit')) : null,
    s.group === 'ship'
      ? h('button', {
        class: 'ghost small',
        onclick: () => {
          state.fitterId = s.ref.id;
          app.show('fitter');
        },
      }, t('stock.editShip'))
      : null,
    count
      ? h('button', {
        type: 'button',
        class: 'ghost small danger',
        onclick: () => {
          if (!confirm(t('stock.clearConfirm', { name: s.name }))) return;
          delete state.stock[s.key];
          redraw();
        },
      }, t('stock.clear'))
      : null,
  ];

  card.replaceChildren(...[
    h('summary', {},
      h('span', { class: 'storage-mark' }, kindMark(s.kind)),
      h('span', { class: 'grow storage-title' },
        h('b', {}, s.name),
        s.sub ? h('span', { class: 'muted small' }, s.sub) : null),
      h('span', { class: 'muted small storage-meta' },
        count ? [t('stock.items', { n: count }), vol > 0 ? ` · ${fmt(vol)} m³` : ''] : t('stock.isEmpty'),
        included(s.key) ? '' : ` · ${t('stock.notUsed')}`)),
    h('div', { class: 'storage-body' },
      h('div', { class: 'storage-actions' }, ...actions.filter(Boolean)),
      h('form', { class: 'add-row', onsubmit: add }, input, qty, h('button', { type: 'submit', class: 'primary' }, t('targets.add'))),
      msg,
      count > 8 ? filter : null,
      count ? list : h('p', { class: 'muted small' }, t('stock.empty')),
      pasteBox),
  ].filter(Boolean));
}

// add / rename a storage of the player's own
function editStorage(storage, kind = storage?.kind ?? 'station') {
  const name = h('input', { type: 'text', maxlength: 80, value: storage?.name ?? '', required: true });
  const note = h('textarea', { rows: 2, maxlength: 500, placeholder: t('stock.notePlaceholder') }, storage?.note ?? '');
  const kindSel = h('select', { value: kind },
    h('option', { value: 'station' }, t('stock.kind.station')),
    h('option', { value: 'ship' }, t('stock.kind.ship')));
  const dlg = dialog(h('form', {
    method: 'dialog',
    class: 'dialog-form',
    onsubmit: (e) => {
      if (e.submitter?.value !== 'save') return;
      const n = name.value.trim().slice(0, 80);
      if (!n) {
        e.preventDefault();
        name.focus();
        return;
      }
      if (storage) {
        Object.assign(storage, { name: n, note: note.value.trim().slice(0, 500), kind: kindSel.value });
      } else {
        const id = newId();
        state.storages.push({ id, kind: kindSel.value, name: n, note: note.value.trim().slice(0, 500) });
        open.add(`own:${id}`);
      }
      app.changed();
      app.renderAll();
    },
  },
  h('h2', {}, storage ? t('stock.editTitle') : t(kind === 'ship' ? 'stock.addShipInv' : 'stock.addStation').replace(/^\+\s*/, '')),
  h('label', { class: 'field' }, h('span', {}, t('stock.name')), name),
  h('label', { class: 'field' }, h('span', {}, t('stock.kind')), kindSel),
  h('label', { class: 'field' }, h('span', {}, t('stock.note')), note),
  h('div', { class: 'dialog-actions' },
    storage
      ? h('button', {
        type: 'button',
        class: 'ghost danger',
        onclick: () => {
          if (!confirm(t('stock.deleteConfirm', { name: storage.name }))) return;
          state.storages = state.storages.filter((x) => x !== storage);
          delete state.stock[`own:${storage.id}`];
          delete state.stockOff[`own:${storage.id}`];
          dlg.close();
          app.changed();
          app.renderAll();
          toast(t('stock.deleted'));
        },
      }, t('stock.delete'))
      : null,
    h('span', { class: 'spacer' }),
    h('button', { type: 'submit', value: 'cancel', formnovalidate: true }, t('account.cancel')),
    h('button', { type: 'submit', value: 'save', class: 'primary' }, t('stock.save')))));
  name.focus();
}
