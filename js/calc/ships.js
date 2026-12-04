// Ships tab: the player's ships with their fitting. Each ship can show up as
// a storage in the stock tab and be taken over into the calculator.
import { h, toast } from '../dom.js';
import { db } from '../data.js';
import { t, tName } from '../i18n.js';
import { activeEffects, applyStat } from './engine.js';
import {
  state, ctx, app, fmt, byName, icon, newId, slotSelects, shipSlots,
} from './shared.js';
import { itemCount } from './stock.js';

const sameFit = (a, b) => JSON.stringify(cleanFit(a)) === JSON.stringify(cleanFit(b));
function cleanFit(modules) {
  return Object.fromEntries(Object.entries(modules ?? {})
    .map(([k, v]) => [k, (v ?? []).map((x) => x ?? null)])
    .filter(([, v]) => v.some((x) => x != null))
    .sort(([a], [b]) => a.localeCompare(b)));
}

// the saved ship that matches the calculator's ship right now
export const activeShip = () => state.ships.find((s) => s.shipId === state.shipId && state.shipId != null && sameFit(s.modules, state.modules)) ?? null;

export function useShip(ship) {
  state.shipId = ship.shipId;
  state.modules = structuredClone(ship.modules ?? {});
  app.changed();
}

// save the calculator's ship as a new saved ship
export function saveCalcShip() {
  const type = db.ships.find((s) => s.id === state.shipId);
  if (!type) return null;
  const ship = {
    id: newId(),
    shipId: type.id,
    name: tName(type).slice(0, 80),
    note: '',
    modules: structuredClone(cleanFit(state.modules)),
    asStorage: true,
  };
  state.ships.push(ship);
  app.changed();
  return ship;
}

function newShip() {
  const first = [...db.ships].sort(byName)[0];
  state.ships.push({ id: newId(), shipId: first?.id ?? null, name: t('ships.newName', { n: state.ships.length + 1 }), note: '', modules: {}, asStorage: true });
  app.changed();
  app.renderAll();
  requestAnimationFrame(() => document.querySelector('.ship-card:last-child input.ship-name')?.select());
}

export function renderShipsTab(el) {
  el.replaceChildren(
    h('section', { class: 'panel ships-head' },
      h('div', { class: 'group-head' }, h('h2', {}, t('ships.title')), h('span', { class: 'spacer' }), state.ships.length ? h('button', { class: 'primary small', onclick: newShip }, t('ships.add')) : null),
      h('p', { class: 'muted small' }, t('ships.help'))),
    state.ships.length
      ? h('div', { class: 'ship-cards' }, ...state.ships.map(shipCard))
      : h('div', { class: 'empty card-plain' },
        h('div', { class: 'empty-mark' }, '🚀'),
        h('p', { class: 'muted' }, t('ships.none')),
        h('button', { class: 'primary', onclick: newShip }, t('ships.add'))),
  );
}

// the ship's values with the fitted modules: its own base values plus
// everything the modules add (e.g. speed from the drive, shield from a
// deflector module). Only effects that always apply count.
function shipStats(ship) {
  const effects = activeEffects(ctx.idx, { shipId: ship.shipId, modules: ship.modules, skills: state.skills });
  const base = new Map(db.ship_stats.filter((s) => s.ship_id === ship.shipId && s.value != null).map((s) => [s.stat_key, Number(s.value)]));
  const keys = new Set(base.keys());
  // effects aimed at certain items (e.g. mining yield on ore) are not ship values
  for (const { e } of effects) {
    if (e.operation === 'add' && !e.target_category && !e.target_item_id && !e.target_facility_id && !e.target_facility_type) keys.add(e.stat_key);
  }
  return [...keys]
    .map((key) => {
      const stat = db.stats.find((x) => x.key === key);
      const b = base.get(key) ?? 0;
      return { stat, base: b, value: applyStat(effects, key, b) };
    })
    .sort((a, b) => (a.stat?.sort ?? 99) - (b.stat?.sort ?? 99));
}

// CPU and power grid the fitted modules use, against what the ship has
function fittingUse(ship) {
  const fitted = Object.values(ship.modules ?? {}).flat().filter((id) => id != null)
    .map((id) => db.modules.find((m) => m.id === id)).filter(Boolean);
  const own = (key) => db.ship_stats.find((s) => s.ship_id === ship.shipId && s.stat_key === key)?.value;
  const sum = (f) => fitted.reduce((a, m) => a + (Number(m[f]) || 0), 0);
  return [
    { label: t('ships.cpuUse'), used: sum('cpu'), max: own('cpu') },
    { label: t('ships.gridUse'), used: sum('power_grid'), max: own('power_grid') },
  ].filter((x) => x.max != null);
}

function shipCard(ship) {
  const card = h('section', { class: 'panel ship-card' });
  fillShip(card, ship);
  return card;
}

function fillShip(card, ship) {
  const type = db.ships.find((s) => s.id === ship.shipId);
  const changed = (redraw) => {
    app.changed();
    if (redraw) fillShip(card, ship);
  };
  const inCalc = activeShip() === ship;
  const stock = itemCount(`ship:${ship.id}`);

  card.replaceChildren(...[
    h('div', { class: 'ship-top' },
      type ? icon(type, 'l') : h('span', { class: 'icon icon-l icon-empty' }, '?'),
      h('div', { class: 'grow ship-fields' },
        h('input', {
          type: 'text',
          class: 'ship-name',
          maxlength: 80,
          value: ship.name,
          'aria-label': t('ships.name'),
          onchange: (e) => {
            ship.name = e.target.value.trim().slice(0, 80) || (type ? tName(type) : t('ships.newName', { n: 1 }));
            e.target.value = ship.name;
            changed();
          },
        }),
        h('select', {
          value: ship.shipId != null ? String(ship.shipId) : '',
          'aria-label': t('ships.type'),
          onchange: (e) => {
            ship.shipId = e.target.value ? Number(e.target.value) : null;
            ship.modules = {};
            changed(true);
          },
        }, h('option', { value: '' }, t('ship.none')), ...[...db.ships].sort(byName).map((s) => h('option', { value: String(s.id) }, tName(s)))))),
    h('label', { class: 'field' },
      h('span', { class: 'muted small' }, t('ships.note')),
      h('input', {
        type: 'text',
        maxlength: 500,
        value: ship.note ?? '',
        placeholder: t('ships.notePlaceholder'),
        onchange: (e) => {
          ship.note = e.target.value.trim().slice(0, 500);
          changed();
        },
      })),
    ship.shipId != null && shipSlots(ship.shipId).length
      ? h('div', { class: 'ship-slots' }, ...slotSelects(ship.shipId, ship.modules, () => changed(true)))
      : null,
    ship.shipId != null ? statList(ship) : null,
    h('div', { class: 'ship-actions' },
      h('label', { class: 'check-row' },
        h('input', {
          type: 'checkbox',
          checked: ship.asStorage,
          onchange: (e) => {
            ship.asStorage = e.target.checked;
            changed(true);
          },
        }),
        t('ships.asStorage'),
        ship.asStorage && stock ? h('span', { class: 'muted small' }, ` (${t('stock.items', { n: stock })})`) : null),
      h('span', { class: 'spacer' }),
      inCalc
        ? h('span', { class: 'badge' }, t('ships.inCalc'))
        : h('button', {
          class: 'small',
          disabled: ship.shipId == null,
          onclick: () => {
            useShip(ship);
            toast(t('ships.usedInCalc', { name: ship.name }));
            app.show('calc');
          },
        }, t('ships.useInCalc')),
      h('button', {
        class: 'ghost small danger',
        onclick: () => {
          const extra = stock ? ` ${t('ships.deleteStock', { n: stock })}` : '';
          if (!confirm(t('ships.deleteConfirm', { name: ship.name }) + extra)) return;
          state.ships = state.ships.filter((x) => x !== ship);
          delete state.stock[`ship:${ship.id}`];
          delete state.stockOff[`ship:${ship.id}`];
          app.changed();
          app.renderAll();
        },
      }, t('ships.delete'))),
  ].filter(Boolean));
}

function statList(ship) {
  const stats = shipStats(ship);
  if (!stats.length) return null;
  const use = fittingUse(ship);
  return h('div', { class: 'ship-stats' }, ...use.map(({ label, used, max }) => h('div', { class: `ship-stat${used > max ? ' over' : ''}` },
    h('span', { class: 'muted small' }, label),
    h('b', {}, `${fmt(used)} / ${fmt(max)}`))),
  ...stats.map(({ stat, base, value }) => h('div', { class: 'ship-stat' },
    h('span', { class: 'muted small' }, stat ? tName(stat) : '?'),
    h('b', {}, `${fmt(value)}${stat?.unit ? ` ${stat.unit}` : ''}`),
    base !== 0 && Math.abs(value - base) > 1e-9 ? h('span', { class: `small ${value > base ? 'up' : 'down'}` }, `${value > base ? '+' : ''}${fmt(value - base)}`) : null)));
}
