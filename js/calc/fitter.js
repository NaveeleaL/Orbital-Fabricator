// Fitter tab: the ship's fitting window in the look of the game (high slots
// on top, mid slots left, low slots at the bottom, wiring harness and drive
// on the right), a module picker per slot, the ship's values by category and
// the cargo hold.
import { h, toast } from '../dom.js';
import { db, imageUrl, picturePath } from '../data.js';
import { t, tName } from '../i18n.js';
import {
  state, app, fmt, byName, icon, newId, dialog, findItem, parseAmount, lookupName, shipSlots, moduleOptions,
} from './shared.js';
import { stockOf, setQty } from './stock.js';
import {
  fitStats, isActivatable, isChangeable, moduleValues, DAMAGE_TYPES,
} from './fit-stats.js';
import { useShip, duplicateShip, deleteShip } from './ships.js';
import { publishBar } from './public.js';

const statRow = (key) => db.stats.find((s) => s.key === key);
const statName = (key) => tName(statRow(key) ?? { name: key });
const unitOf = (key) => statRow(key)?.unit ?? '';
const withUnit = (v, unit) => (unit ? `${v} ${unit}` : String(v));
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${fmt(Math.abs(v))}`;

const currentFit = () => state.ships.find((s) => s.id === state.fitterId) ?? state.ships[0] ?? null;

// ---------------------------------------------------------------------------
// new fitting: pick the ship type first
// ---------------------------------------------------------------------------
function createFit(type) {
  const ship = {
    id: newId(),
    shipId: type.id,
    name: t('fit.newName', { ship: tName(type) }).slice(0, 80),
    note: '',
    modules: {},
    off: {},
    asStorage: false,
  };
  state.ships.push(ship);
  state.fitterId = ship.id;
  app.changed();
  app.renderAll();
}

function chooseShipType() {
  const dlg = dialog(h('div', { class: 'dialog-form' },
    h('h2', {}, t('fit.newTitle')),
    h('p', { class: 'muted small' }, t('fit.newHelp')),
    h('div', { class: 'type-grid' }, ...[...db.ships].sort(byName).map((type) => {
      const all = shipSlots(type.id);
      const slots = all.length ? ['High', 'Mid', 'Low'].map((k) => all.find((s) => s.slot_type === k)?.count ?? 0).join(' / ') : '';
      return h('button', {
        type: 'button',
        class: 'type-pick',
        onclick: () => {
          dlg.close();
          createFit(type);
        },
      }, icon(type, 'l'), h('b', {}, tName(type)), h('span', { class: 'muted small' }, [type.ship_class, slots && `H/M/L ${slots}`].filter(Boolean).join(' · ')));
    })),
    h('div', { class: 'dialog-actions' }, h('span', { class: 'spacer' }),
      h('button', { type: 'button', onclick: () => dlg.close() }, t('account.cancel')))));
}

// ---------------------------------------------------------------------------
// tab
// ---------------------------------------------------------------------------
export function renderFitterTab(el) {
  const ship = currentFit();
  if (!ship) {
    el.replaceChildren(h('div', { class: 'empty card-plain' },
      h('div', { class: 'empty-mark' }, '⬢'),
      h('h2', {}, t('fit.title')),
      h('p', { class: 'muted' }, t('fit.none')),
      h('button', { class: 'primary', onclick: chooseShipType }, t('fit.new'))));
    return;
  }
  state.fitterId = ship.id;
  const stats = ship.shipId != null ? fitStats(ship, stockOf(`ship:${ship.id}`)) : null;
  el.replaceChildren(
    head(ship),
    h('div', { class: 'fit-layout' },
      h('div', { class: 'fit-main' },
        ship.shipId != null ? fitWindow(ship, stats) : h('p', { class: 'muted' }, t('fit.chooseType')),
        cargoPanel(ship, stats)),
      stats ? statsPanel(stats) : null),
  );
}

function head(ship) {
  const redraw = () => app.renderAll();
  const kind = (asStorage) => h('button', {
    type: 'button',
    role: 'radio',
    'aria-checked': String(ship.asStorage === asStorage),
    class: ship.asStorage === asStorage ? 'on' : null,
    onclick: () => {
      ship.asStorage = asStorage;
      app.changed();
      redraw();
    },
  }, t(asStorage ? 'fit.kind.ship' : 'fit.kind.fitting'));

  return h('section', { class: 'panel fit-head' },
    h('div', { class: 'fit-head-row' },
      h('select', {
        class: 'fit-select',
        value: ship.id,
        'aria-label': t('fit.select'),
        onchange: (e) => {
          state.fitterId = e.target.value;
          redraw();
        },
      }, ...state.ships.map((s) => h('option', { value: s.id }, `${s.name} · ${t(s.asStorage ? 'fit.kind.ship' : 'fit.kind.fitting')}`))),
      h('span', { class: 'spacer' }),
      h('button', { class: 'small primary', onclick: chooseShipType }, t('fit.new')),
      h('button', { class: 'small', onclick: () => duplicateShip(ship) }, t('fit.duplicate')),
      h('button', {
        class: 'small',
        disabled: ship.shipId == null,
        onclick: () => {
          useShip(ship);
          toast(t('ships.usedInCalc', { name: ship.name }));
        },
      }, t('ships.useInCalc')),
      h('button', { class: 'small ghost danger', onclick: () => deleteShip(ship) }, t('ships.delete'))),
    h('div', { class: 'fit-fields' },
      h('label', { class: 'field' }, h('span', { class: 'muted small' }, t('ships.name')),
        h('input', {
          type: 'text',
          maxlength: 80,
          value: ship.name,
          onchange: (e) => {
            ship.name = e.target.value.trim().slice(0, 80) || ship.name;
            app.changed();
            redraw();
          },
        })),
      h('label', { class: 'field' }, h('span', { class: 'muted small' }, t('ships.type')),
        h('select', {
          value: ship.shipId != null ? String(ship.shipId) : '',
          onchange: (e) => {
            const empty = !Object.values(ship.modules ?? {}).flat().some((x) => x != null);
            if (!empty && !confirm(t('fit.typeChangeConfirm'))) {
              e.target.value = ship.shipId != null ? String(ship.shipId) : '';
              return;
            }
            ship.shipId = e.target.value ? Number(e.target.value) : null;
            ship.modules = {};
            ship.off = {};
            app.changed();
            redraw();
          },
        }, h('option', { value: '' }, t('ship.none')), ...[...db.ships].sort(byName).map((s) => h('option', { value: String(s.id) }, tName(s))))),
      h('label', { class: 'field fit-note' }, h('span', { class: 'muted small' }, t('ships.note')),
        h('input', {
          type: 'text',
          maxlength: 500,
          value: ship.note ?? '',
          placeholder: t('ships.notePlaceholder'),
          onchange: (e) => {
            ship.note = e.target.value.trim().slice(0, 500);
            app.changed();
          },
        })),
      h('div', { class: 'field' }, h('span', { class: 'muted small' }, t('fit.kind')),
        h('div', { class: 'segmented', role: 'radiogroup' }, kind(false), kind(true)))),
    h('p', { class: 'muted small' }, t(ship.asStorage ? 'fit.kind.shipHelp' : 'fit.kind.fittingHelp')),
    publishBar(ship));
}

// a fitting that can only be looked at (public fittings): same window and
// values, no module picker, no switching, the cargo hold as a list
export function fitView(ship, cargo) {
  const stats = fitStats(ship, cargo);
  return h('div', { class: 'fit-layout' },
    h('div', { class: 'fit-main' }, fitWindow(ship, stats, true), cargoList(cargo, stats)),
    statsPanel(stats));
}

// ---------------------------------------------------------------------------
// the fitting window
// ---------------------------------------------------------------------------
const AREA = { High: 'high', Mid: 'mid', Low: 'low', 'Wiring harness': 'right', Drive: 'right' };
const RIGHT_ORDER = ['Wiring harness', 'Drive'];

function slotSize(slots) {
  const count = (area) => slots.filter((s) => (AREA[s.slot_type] ?? 'right') === area).reduce((a, s) => a + s.count, 0);
  const n = Math.max(count('high'), count('low'), count('mid'), count('right'), 3);
  return n <= 4 ? 84 : n <= 6 ? 72 : n <= 8 ? 62 : n <= 12 ? 54 : 48;
}

function fitWindow(ship, stats, readOnly = false) {
  const type = db.ships.find((s) => s.id === ship.shipId);
  const slots = shipSlots(ship.shipId);
  const areas = { high: [], mid: [], low: [], right: [] };
  const rightSlots = [...slots.filter((s) => !['High', 'Mid', 'Low'].includes(s.slot_type))]
    .sort((a, b) => (RIGHT_ORDER.indexOf(a.slot_type) + 1 || 99) - (RIGHT_ORDER.indexOf(b.slot_type) + 1 || 99));
  for (const slot of [...slots.filter((s) => ['High', 'Mid', 'Low'].includes(s.slot_type)), ...rightSlots]) {
    const list = (ship.modules[slot.slot_type] ??= []);
    list.length = slot.count;
    const fits = new Set(moduleOptions(slot.slot_type, slot.size).map((m) => m.id));
    for (let i = 0; i < slot.count; i++) {
      // a module that no longer fits the slot (e.g. size changed in the editor) is taken out
      if (list[i] === undefined || (list[i] != null && !fits.has(list[i]))) list[i] = null;
      areas[AREA[slot.slot_type] ?? 'right'].push(slotBox(ship, slot, i, readOnly));
    }
  }

  const path = type ? picturePath(type) : null;
  const center = h('div', { class: 'sg-center' },
    path
      ? h('img', { class: 'sg-ship', src: imageUrl(path), alt: '' })
      : h('div', { class: 'sg-ship-mark', 'aria-hidden': 'true' }, '⬢'),
    h('div', { class: 'sg-ship-name' }, type ? tName(type).toUpperCase() : ''),
    gauges(stats));

  return h('section', { class: `sg-window${readOnly ? ' read-only' : ''}`, style: `--slot:${slotSize(slots)}px` },
    h('div', { class: 'sg-title' }, t('fit.windowTitle'), h('span', {}, ship.name)),
    h('div', { class: 'sg-grid' },
      h('div', { class: 'sg-area sg-high' }, ...areas.high),
      h('div', { class: 'sg-area sg-mid' }, ...areas.mid),
      center,
      h('div', { class: 'sg-area sg-right' }, ...areas.right),
      h('div', { class: 'sg-area sg-low' }, ...areas.low)),
    readOnly ? null : h('p', { class: 'sg-hint' }, t('fit.hint')));
}

function gauge(label, used, max, unit = '') {
  const over = max != null && used > max + 1e-9;
  const share = max ? Math.min(1, used / max) : used > 0 ? 1 : 0;
  return h('div', { class: `sg-gauge${over ? ' over' : ''}` },
    h('span', { class: 'sg-gauge-label' }, label),
    h('span', { class: 'sg-gauge-bar' }, h('span', { style: `width:${share * 100}%` })),
    h('span', { class: 'sg-gauge-value' }, `${fmt(used)} / ${max != null ? fmt(max) : '?'}${unit ? ` ${unit}` : ''}`));
}

function gauges(stats) {
  if (!stats) return null;
  const { cpu, grid, power } = stats.res;
  return h('div', { class: 'sg-gauges' },
    gauge('CPU', cpu.used, cpu.max),
    gauge(t('fit.grid').toUpperCase(), grid.used, grid.max),
    gauge(t('fit.harness').toUpperCase(), power.load, power.max, 'kW'));
}

function slotBox(ship, slot, index, readOnly = false) {
  const id = ship.modules[slot.slot_type][index];
  const module = id != null ? db.modules.find((m) => m.id === id) : null;
  const label = lookupName('slot_types', slot.slot_type).toUpperCase();
  const off = !!ship.off?.[slot.slot_type]?.[index];
  const activatable = isActivatable(module);
  const onOff = module && activatable ? ` (${off ? t('fit.off') : t('fit.on')})` : '';
  const box = h('div', {
    class: `sg-slot${module ? ' filled' : ''}${module && activatable ? (off ? ' is-off' : ' is-on') : ''}`,
    role: readOnly ? null : 'button',
    tabindex: readOnly ? null : '0',
    title: module ? `${tName(module)}${readOnly ? onOff : ''}` : `${label}${slot.size ? ` ${slot.size}` : ''}`,
    'aria-label': module ? `${label}: ${tName(module)}${readOnly ? onOff : ''}` : `${label} ${slot.size ?? ''}`,
    onclick: readOnly ? null : () => openPicker(ship, slot, index),
    onkeydown: readOnly ? null : (e) => {
      if (e.target !== e.currentTarget) return; // e.g. the on/off button inside
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openPicker(ship, slot, index);
      }
    },
  });
  if (!module) {
    box.append(h('span', { class: 'sg-slot-label' }, label), h('span', { class: 'sg-slot-size' }, slot.size ?? ''));
    return box;
  }
  const path = picturePath(module);
  box.append(
    path ? h('img', { class: 'sg-mod', src: imageUrl(path), alt: '' }) : h('span', { class: 'sg-mod sg-mod-text' }, initials(tName(module))),
    h('span', { class: 'sg-slot-name' }, tName(module)),
  );
  if (activatable && readOnly) {
    // only shows whether the module is switched on
    const mark = h('span', { class: 'sg-power', 'aria-hidden': 'true' });
    mark.innerHTML = POWER_ICON;
    box.append(mark);
  } else if (activatable) {
    const button = h('button', {
      type: 'button',
      class: 'sg-power',
      title: off ? t('fit.switchOn') : t('fit.switchOff'),
      'aria-label': off ? t('fit.switchOn') : t('fit.switchOff'),
      'aria-pressed': String(!off),
      onclick: (e) => {
        e.stopPropagation();
        const list = ((ship.off ??= {})[slot.slot_type] ??= []);
        list[index] = !off;
        app.changed();
        app.renderAll();
      },
    });
    button.innerHTML = POWER_ICON;
    box.append(button);
  }
  return box;
}

// power symbol (the ⏻ character is missing in many fonts)
const POWER_ICON = '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 3v8"/><path d="M6.6 6.6a7.5 7.5 0 1 0 10.8 0"/></svg>';

const initials = (name) => name.split(/[\s-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

// ---------------------------------------------------------------------------
// module picker
// ---------------------------------------------------------------------------
function effectLine(e) {
  const unit = e.operation === 'percent' ? '%' : unitOf(e.stat_key);
  const cond = e.condition && e.condition !== 'always' ? ` ${t(`fit.cond.${e.condition}`)}` : '';
  return `${statName(e.stat_key)} ${withUnit(signed(Number(e.value)), unit)}${cond}`;
}

export function describeModule(m) {
  const parts = [];
  if (m.damage_type) parts.push(t(`fit.dmg.${m.damage_type}`));
  const v = moduleValues(m.id);
  for (const [key, value] of Object.entries(v)) parts.push(`${statName(key)} ${withUnit(fmt(value), unitOf(key))}`);
  for (const e of db.effects.filter((x) => x.module_id === m.id)) parts.push(effectLine(e));
  return parts;
}

function costLine(m) {
  return [
    m.cpu != null ? `CPU ${fmt(m.cpu)}` : null,
    m.power_grid != null ? `${t('fit.grid')} ${fmt(m.power_grid)}` : null,
    m.power_kw != null ? `${fmt(m.power_kw)} kW${m.power_mode === 'constant' ? ` ${t('fit.constant')}` : ''}` : null,
  ].filter(Boolean).join(' · ');
}

function openPicker(ship, slot, index) {
  const list = ship.modules[slot.slot_type];
  const current = list[index] != null ? db.modules.find((m) => m.id === list[index]) : null;
  const stats = fitStats(ship);
  const freeCpu = (stats.res.cpu.max ?? Infinity) - stats.res.cpu.used + (Number(current?.cpu) || 0);
  const freeGrid = (stats.res.grid.max ?? Infinity) - stats.res.grid.used + (Number(current?.power_grid) || 0);
  const options = moduleOptions(slot.slot_type, slot.size);
  const label = `${lookupName('slot_types', slot.slot_type)}${slot.size ? ` · ${slot.size}` : ''}`;
  const empties = list.filter((x) => x == null).length;

  const search = h('input', { type: 'search', placeholder: t('fit.search'), class: 'picker-search' });
  const fillAll = h('input', { type: 'checkbox' });
  const listEl = h('div', { class: 'picker-list' });

  const choose = (m) => {
    const off = ship.off?.[slot.slot_type];
    const put = (i) => {
      list[i] = m.id;
      if (off) off[i] = false; // a newly fitted module starts switched on
    };
    if (fillAll.checked) {
      for (let i = 0; i < list.length; i++) if (list[i] == null || i === index) put(i);
    } else {
      put(index);
    }
    dlg.close();
    app.changed();
    app.renderAll();
  };

  const group = (m) => {
    if (slot.slot_type !== 'High') return '';
    if (m.damage_type) return t('fit.group.weapons');
    return t('fit.group.tools');
  };

  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const shown = options.filter((m) => !q || tName(m).toLowerCase().includes(q) || m.name.toLowerCase().includes(q));
    const groups = new Map();
    for (const m of shown) {
      const g = group(m);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(m);
    }
    listEl.replaceChildren(...(shown.length ? [] : [h('p', { class: 'muted small' }, t('fit.noModules'))]),
      ...[...groups].flatMap(([g, mods]) => [
        g ? h('h3', { class: 'picker-group' }, g) : '',
        ...mods.map((m) => {
          const tooMuch = [
            Number(m.cpu) > freeCpu + 1e-9 ? t('fit.tooMuchCpu') : null,
            Number(m.power_grid) > freeGrid + 1e-9 ? t('fit.tooMuchGrid') : null,
          ].filter(Boolean);
          return h('button', {
            type: 'button',
            class: `picker-item${current?.id === m.id ? ' current' : ''}`,
            onclick: () => choose(m),
          },
          icon(m, 'm'),
          h('span', { class: 'picker-text' },
            h('b', {}, tName(m)),
            h('span', { class: 'muted small' }, costLine(m)),
            h('span', { class: 'small picker-desc' }, describeModule(m).join(' · '))),
          tooMuch.length ? h('span', { class: 'picker-warn small' }, tooMuch.join(', ')) : null);
        }),
      ]));
  };
  search.addEventListener('input', draw);
  draw();

  const dlg = dialog(h('div', { class: 'dialog-form picker' },
    h('h2', {}, label),
    search,
    empties > 1 || (empties === 1 && list[index] != null) ? h('label', { class: 'check-row small' }, fillAll, t('fit.fillAll', { slot: lookupName('slot_types', slot.slot_type) })) : null,
    listEl,
    h('div', { class: 'dialog-actions' },
      current
        ? h('button', {
          type: 'button',
          class: 'ghost danger',
          onclick: () => {
            list[index] = null;
            dlg.close();
            app.changed();
            app.renderAll();
          },
        }, t('fit.remove'))
        : null,
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', onclick: () => dlg.close() }, t('account.cancel')))));
  search.focus();
}

// ---------------------------------------------------------------------------
// cargo hold
// ---------------------------------------------------------------------------
function cargoPanel(ship, stats) {
  const key = `ship:${ship.id}`;
  const box = stockOf(key);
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
    setQty(key, item.id, (box[item.id] ?? 0) + n);
    app.changed();
    app.renderAll();
    document.querySelector('.fit-cargo input.ref')?.focus();
  };
  const rows = Object.entries(box)
    .map(([id, q]) => [db.items.find((i) => i.id === Number(id)), q])
    .filter(([item]) => item)
    .sort(([a], [b]) => byName(a, b));
  const cargo = stats?.res.cargo;
  return h('section', { class: 'panel fit-cargo' },
    h('div', { class: 'group-head' },
      h('h2', {}, t('fit.cargo')),
      h('span', { class: 'spacer' }),
      cargo ? h('span', { class: `muted small${cargo.used > cargo.max ? ' over-text' : ''}` }, `${fmt(cargo.used)} / ${fmt(cargo.max)} m³`) : null),
    h('p', { class: 'muted small' }, t(ship.asStorage ? 'fit.cargoShip' : 'fit.cargoFitting')),
    h('form', { class: 'add-row', onsubmit: add }, input, qty, h('button', { type: 'submit', class: 'primary' }, t('targets.add'))),
    msg,
    rows.length
      ? h('div', { class: 'stock-list' }, ...rows.map(([item, q]) => h('div', { class: 'target-row' },
        icon(item, 's'),
        h('span', { class: 'grow' }, tName(item)),
        item.volume != null ? h('span', { class: 'muted small' }, `${fmt(item.volume * q)} m³`) : null,
        h('input', {
          type: 'text',
          inputmode: 'numeric',
          class: 'num qty',
          value: String(q),
          onchange: (e) => {
            const n = parseAmount(e.target.value);
            if (n >= 0) setQty(key, item.id, n);
            app.changed();
            app.renderAll();
          },
        }),
        h('button', {
          class: 'ghost small',
          title: t('targets.remove'),
          onclick: () => {
            setQty(key, item.id, 0);
            app.changed();
            app.renderAll();
          },
        }, '✕'))))
      : h('p', { class: 'muted small' }, t('fit.cargoEmpty')));
}

// the cargo hold of a public fitting: only a list
function cargoList(cargo, stats) {
  const rows = Object.entries(cargo)
    .map(([id, q]) => [db.items.find((i) => i.id === Number(id)), q])
    .filter(([item]) => item)
    .sort(([a], [b]) => byName(a, b));
  const hold = stats?.res.cargo;
  return h('section', { class: 'panel fit-cargo' },
    h('div', { class: 'group-head' },
      h('h2', {}, t('fit.cargo')),
      h('span', { class: 'spacer' }),
      hold ? h('span', { class: `muted small${hold.used > hold.max ? ' over-text' : ''}` }, `${fmt(hold.used)} / ${fmt(hold.max)} m³`) : null),
    rows.length
      ? h('div', { class: 'stock-list' }, ...rows.map(([item, q]) => h('div', { class: 'target-row' },
        icon(item, 's'),
        h('span', { class: 'grow' }, tName(item)),
        item.volume != null ? h('span', { class: 'muted small' }, `${fmt(item.volume * q)} m³`) : null,
        h('b', { class: 'cargo-qty' }, fmt(q)))))
      : h('p', { class: 'muted small' }, t('pub.noCargo')));
}

// ---------------------------------------------------------------------------
// values by category
// ---------------------------------------------------------------------------
function fmtHours(hours) {
  if (!Number.isFinite(hours)) return t('fit.stable');
  if (hours <= 0) return t('fit.noBattery');
  const min = Math.round(hours * 60);
  if (min < 1) return '< 1 min';
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
}

function row(label, value, { minor = false, warn = false, sub = null } = {}) {
  return h('div', { class: `fs-row${minor ? ' minor' : ''}${warn ? ' warn-row' : ''}` },
    h('span', { class: 'fs-label' }, label, sub ? h('span', { class: 'fs-sub' }, sub) : null),
    h('span', { class: 'fs-value' }, value));
}

function bar(label, used, max, unit = '') {
  const over = max != null && used > max + 1e-9;
  const share = max ? Math.min(1, used / max) : used > 0 ? 1 : 0;
  return h('div', { class: `fs-bar${over ? ' over' : ''}` },
    h('div', { class: 'fs-bar-head' }, h('span', {}, label), h('span', {}, `${fmt(used)} / ${max != null ? fmt(max) : '?'}${unit ? ` ${unit}` : ''}`)),
    h('div', { class: 'fs-bar-track' }, h('span', { style: `width:${share * 100}%` })));
}

// A stat with a base value shows the number (and the change, if any);
// without a base only a change in % is shown, and nothing if there is none.
// Stats that no module or ship bonus can change are shown smaller.
function statLine(s, key) {
  const base = s.base(key);
  const unit = unitOf(key);
  const minor = !isChangeable(key);
  const p = s.pct(key);
  if (base != null || s.effects.some(({ e }) => e.stat_key === key && e.operation === 'add')) {
    // e.g. the hull speed is entered as a modifier (-30) and the drive adds the speed
    const value = Math.max(0, s.stat(key));
    const diff = base > 0 && Math.abs(value - base) > 1e-9 ? value - base : 0;
    return row(statName(key), h('span', {}, withUnit(fmt(value), unit),
      diff ? h('span', { class: 'fs-diff' }, ` (${signed(diff)})`) : null), { minor });
  }
  if (!p) return null;
  return row(statName(key), `${signed(p)} %`, { minor });
}

function section(title, ...children) {
  const content = children.flat().filter(Boolean);
  if (!content.length) return null;
  return h('section', { class: 'fs-section' }, h('h3', {}, title), ...content);
}

function statsPanel(s) {
  const { res, energy, fire, defense } = s;
  const noHarness = s.missing.includes('Wiring harness');
  const noDrive = s.missing.includes('Drive');
  const powerOver = !noHarness && res.power.max != null && res.power.load > res.power.max + 1e-9;

  const firepower = fire.weapons.length
    ? section(t('fit.sec.fire'),
      h('div', { class: 'fs-big' }, h('b', {}, fmt(fire.dps)), h('span', {}, ' DPS')),
      row(t('fit.volley'), fmt(fire.volley)),
      ...DAMAGE_TYPES.filter((d) => fire.byType[d] > 0).map((d) => row(t(`fit.dmg.${d}`), `${fmt(fire.byType[d])} DPS`, { minor: true })),
      ...fire.weapons.map((w) => row(tName(w.module),
        [w.on ? `${fmt(w.dps)} DPS` : t('fit.off'), w.optimal != null ? `${fmt(w.optimal)}–${fmt(w.max ?? w.optimal)} m` : null].filter(Boolean).join(' · '),
        { minor: true })))
    : null;

  const resources = section(t('fit.sec.resources'),
    bar('CPU', res.cpu.used, res.cpu.max),
    bar(t('fit.grid'), res.grid.used, res.grid.max),
    bar(t('fit.harness'), res.power.load, res.power.max, 'kW'),
    h('p', { class: 'fs-note' }, t('fit.harnessNote', {
      idle: fmt(res.power.idle), modules: fmt(res.power.constant + res.power.running), loss: fmt(res.power.loss),
    })),
    powerOver ? h('p', { class: 'fs-note warn' }, t('fit.harnessOver')) : null,
    noHarness ? h('p', { class: 'fs-note warn' }, t('fit.noHarness')) : null,
    bar(t('fit.cargo'), res.cargo.used, res.cargo.max, 'm³'));

  const power = section(t('fit.sec.energy'),
    row(t('fit.battery'), `${fmt(energy.battery)} kWh`),
    row(t('fit.income'), `${fmt(energy.dynamo + energy.solar)} kW`, { sub: t('fit.incomeSub', { dynamo: fmt(energy.dynamo), solar: fmt(energy.solar) }) }),
    row(t('fit.use'), `${fmt(energy.load)} kW`),
    row(t('fit.lastsThrust'), energy.netThrust >= 0 ? `${t('fit.stable')} (+${fmt(energy.netThrust)} kW)` : fmtHours(energy.lastsThrust), { warn: energy.netThrust < 0 }),
    row(t('fit.lastsIdle'), energy.netIdle >= 0 ? `${t('fit.stable')} (+${fmt(energy.netIdle)} kW)` : fmtHours(energy.lastsIdle), { warn: energy.netIdle < 0 }));

  const defenseSec = section(t('fit.sec.defense'),
    h('table', { class: 'fs-res' },
      h('thead', {}, h('tr', {}, h('th', {}), h('th', {}, 'HP'), ...DAMAGE_TYPES.map((d) => h('th', { title: t(`fit.dmg.${d}`) }, t(`fit.dmgShort.${d}`))), h('th', {}, 'EHP'))),
      h('tbody', {}, ...defense.layers.map((l) => h('tr', {},
        h('th', {}, statName(l.key)),
        h('td', {}, fmt(Math.round(l.hp))),
        ...DAMAGE_TYPES.map((d) => h('td', { class: l.resist[d] > 0 ? 'res-on' : null }, `${fmt(l.resist[d])} %`)),
        h('td', {}, fmt(Math.round(l.ehp))))))),
    row(t('fit.ehpTotal'), fmt(Math.round(defense.ehp))),
    defense.layers[0].hp > 0 ? row(statName('shield_recharge_time'), `${fmt(defense.shieldRecharge)} s`) : null);

  const repairs = s.repairs.length
    ? section(t('fit.sec.repair'), ...s.repairs.map((r) => row(tName(r.module),
      `+${fmt(Math.round(r.amount))} ${statName(r.layer)}`,
      { sub: [r.pulse != null ? t('fit.pulse', { s: fmt(r.pulse) }) : null, r.cooldown != null ? t('fit.cooldown', { s: fmt(r.cooldown) }) : null].filter(Boolean).join(' · ') })))
    : null;

  const mining = s.mining
    ? section(t('fit.sec.mining'),
      row(t('fit.perCycle'), `${fmt(s.mining.perCycle)} m³`),
      row(t('fit.cycle'), `${fmt(s.mining.cycle)} s`),
      row(t('fit.perMinute'), `${fmt(s.mining.perMinute)} m³`),
      s.mining.range != null ? row(statName('range'), `${fmt(s.mining.range)} m`) : null,
      res.cargo.max > 0 && s.mining.perMinute > 0 ? row(t('fit.cargoFull'), `${fmt(Math.ceil(res.cargo.max / s.mining.perMinute))} min`, { minor: true }) : null)
    : null;

  const nav = section(t('fit.sec.nav'),
    noDrive ? h('p', { class: 'fs-note warn' }, t('fit.noDrive')) : null,
    ...['max_speed', 'acceleration', 'align', 'agility', 'turn_rate', 'warp_speed', 'warp_calc_time', 'fuel_use', 'fuel_tank', 'signature'].map((k) => statLine(s, k)));

  const targeting = section(t('fit.sec.targeting'),
    ...['sensor_range', 'lock_range', 'lock_time', 'tracking', 'collector_range', 'warp_stability'].map((k) => statLine(s, k)));

  const target = s.target.length
    ? section(t('fit.sec.target'), ...s.target.map(({ module, e, range }) => row(tName(module), effectLine({ ...e, condition: 'always' }), {
      sub: range != null ? `${fmt(range)} m` : null,
    })))
    : null;

  return h('aside', { class: 'fit-stats' },
    h('p', { class: 'muted small' }, t('fit.statsHelp')),
    firepower, resources, power, defenseSec, repairs, mining, nav, targeting, target);
}
