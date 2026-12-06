// Ships tab: overview of the saved ships and fittings. They are set up and
// changed in the fitter; here they can be opened, taken over into the
// calculator, copied or deleted.
//   ship    asStorage = true: a real ship, its cargo hold counts as storage
//   fitting asStorage = false: a plan, its cargo hold does not count
import { h, toast } from '../dom.js';
import { db } from '../data.js';
import { t, tName } from '../i18n.js';
import { state, app, fmt, icon, newId, shipSlots } from './shared.js';
import { itemCount, stockOf } from './stock.js';
import { fitStats } from './fit-stats.js';
import { publicationOf } from './public.js';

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
    off: {},
    asStorage: true,
  };
  state.ships.push(ship);
  app.changed();
  return ship;
}

export function openInFitter(ship) {
  state.fitterId = ship.id;
  app.show('fitter');
}

// a copy is a fitting to try things out (it can be turned into a ship in the fitter)
export function duplicateShip(ship) {
  const copy = { ...structuredClone(ship), id: newId(), name: `${ship.name} ${t('fit.copySuffix')}`.slice(0, 80), asStorage: false };
  state.ships.splice(state.ships.indexOf(ship) + 1, 0, copy);
  // a fitting's cargo is part of the plan and is copied; a real ship's cargo is not
  if (!ship.asStorage && state.stock[`ship:${ship.id}`]) state.stock[`ship:${copy.id}`] = { ...state.stock[`ship:${ship.id}`] };
  state.fitterId = copy.id;
  app.changed();
  app.renderAll();
  toast(t('fit.duplicated', { name: copy.name }));
  return copy;
}

export function deleteShip(ship) {
  const cargo = itemCount(`ship:${ship.id}`);
  const extra = cargo ? ` ${t('ships.deleteStock', { n: cargo })}` : '';
  const stays = publicationOf(ship) ? `\n\n${t('pub.deleteStaysPublic')}` : '';
  if (!confirm(t('ships.deleteConfirm', { name: ship.name }) + extra + stays)) return false;
  state.ships = state.ships.filter((x) => x !== ship);
  delete state.stock[`ship:${ship.id}`];
  delete state.stockOff[`ship:${ship.id}`];
  if (state.fitterId === ship.id) state.fitterId = state.ships[0]?.id ?? null;
  app.changed();
  app.renderAll();
  return true;
}

export function renderShipsTab(el) {
  const ships = state.ships.filter((s) => s.asStorage);
  const fittings = state.ships.filter((s) => !s.asStorage);
  const group = (title, help, list) => (list.length
    ? h('section', { class: 'storage-group' },
      h('div', { class: 'group-head' }, h('h2', {}, title), h('span', { class: 'muted small' }, help)),
      h('div', { class: 'ship-cards' }, ...list.map(shipCard)))
    : null);

  el.replaceChildren(
    h('section', { class: 'panel ships-head' },
      h('div', { class: 'group-head' },
        h('h2', {}, t('ships.title')),
        h('span', { class: 'spacer' }),
        h('button', { class: 'small primary', onclick: () => app.show('fitter') }, t('ships.toFitter'))),
      h('p', { class: 'muted small' }, t('ships.help'))),
    ...(state.ships.length
      ? [group(t('ships.groupShips'), t('ships.groupShipsHelp'), ships), group(t('ships.groupFittings'), t('ships.groupFittingsHelp'), fittings)].filter(Boolean)
      : [h('div', { class: 'empty card-plain' },
        h('div', { class: 'empty-mark' }, '⬢'),
        h('p', { class: 'muted' }, t('ships.none')),
        h('button', { class: 'primary', onclick: () => app.show('fitter') }, t('ships.toFitter')))]),
  );
}

// fitted modules in the order of the slot types; switched-off ones dimmed
function moduleStrip(ship) {
  const parts = [];
  for (const slot of shipSlots(ship.shipId)) {
    (ship.modules?.[slot.slot_type] ?? []).slice(0, slot.count).forEach((id, i) => {
      const m = id != null ? db.modules.find((x) => x.id === id) : null;
      if (!m) return;
      const off = !!ship.off?.[slot.slot_type]?.[i];
      const pic = icon(m, 's');
      if (off) pic.classList.add('is-off');
      parts.push(pic);
    });
  }
  return parts.length ? h('div', { class: 'module-strip' }, ...parts) : h('p', { class: 'muted small' }, t('ships.noModules'));
}

function figure(label, value, over = false) {
  return h('div', { class: `ship-stat${over ? ' over' : ''}` }, h('span', { class: 'muted small' }, label), h('b', {}, value));
}

function keyFigures(ship) {
  const s = fitStats(ship, stockOf(`ship:${ship.id}`));
  const { cpu, grid, power, cargo } = s.res;
  const pair = (used, max, unit = '') => `${fmt(used)} / ${max != null ? fmt(max) : '?'}${unit ? ` ${unit}` : ''}`;
  const speed = s.base('max_speed') != null ? Math.max(0, s.stat('max_speed')) : null;
  return h('div', { class: 'ship-stats' },
    figure('CPU', pair(cpu.used, cpu.max), cpu.max != null && cpu.used > cpu.max),
    figure(t('fit.grid'), pair(grid.used, grid.max), grid.max != null && grid.used > grid.max),
    figure(t('fit.harness'), pair(power.load, power.max, 'kW'), power.max != null && power.load > power.max),
    s.fire.dps > 0 ? figure('DPS', fmt(s.fire.dps)) : null,
    s.mining?.perMinute ? figure(t('fit.perMinute'), `${fmt(s.mining.perMinute)} m³`) : null,
    s.defense.ehp > 0 ? figure('EHP', fmt(Math.round(s.defense.ehp))) : null,
    speed != null ? figure(tName(db.stats.find((x) => x.key === 'max_speed') ?? { name: 'Max speed' }), `${fmt(speed)} m/s`) : null,
    cargo.max > 0 ? figure(t('fit.cargo'), pair(cargo.used, cargo.max, 'm³'), cargo.used > cargo.max) : null);
}

function shipCard(ship) {
  const type = db.ships.find((s) => s.id === ship.shipId);
  const inCalc = activeShip() === ship;
  const cargo = itemCount(`ship:${ship.id}`);
  return h('section', { class: 'panel ship-card' },
    h('div', { class: 'ship-top' },
      type ? icon(type, 'l') : h('span', { class: 'icon icon-l icon-empty' }, '?'),
      h('div', { class: 'grow' },
        h('div', { class: 'ship-title' },
          h('b', { class: 'ship-name' }, ship.name),
          h('span', { class: `kind-badge ${ship.asStorage ? 'kind-ship' : 'kind-fitting'}` }, t(ship.asStorage ? 'fit.kind.ship' : 'fit.kind.fitting'))),
        h('div', { class: 'muted small' }, [type ? tName(type) : t('ship.none'), type?.ship_class].filter(Boolean).join(' · ')),
        ship.note ? h('div', { class: 'small ship-note' }, ship.note) : null)),
    ship.shipId != null ? moduleStrip(ship) : null,
    ship.shipId != null ? keyFigures(ship) : null,
    cargo
      ? h('p', { class: 'muted small' }, t(ship.asStorage ? 'ships.cargoCounted' : 'ships.cargoNotCounted', { n: cargo }))
      : null,
    h('div', { class: 'ship-actions' },
      h('button', { class: 'small primary', onclick: () => openInFitter(ship) }, t('ships.openFitter')),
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
      h('span', { class: 'spacer' }),
      h('button', { class: 'small ghost', onclick: () => duplicateShip(ship) }, t('fit.duplicate')),
      h('button', { class: 'ghost small danger', onclick: () => deleteShip(ship) }, t('ships.delete'))));
}
