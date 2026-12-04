// Values of a fitted ship for the fitter: resources, power, firepower,
// defense, navigation ... No DOM here, only numbers.
//
// A fitted module is either passive (always works) or can be switched on
// and off (weapons, mining lasers, afterburner ...). A switched-off module
// still takes CPU and power grid but has no effect and draws no power.
import { db } from '../data.js';
import { applyStat } from './engine.js';

export const DAMAGE_TYPES = ['Ion', 'Ballistic', 'Antimatter'];
export const LAYERS = ['shield', 'armor', 'hull'];

const num = (x) => (x == null || x === '' ? null : Number(x));
const moduleById = (id) => db.modules.find((m) => m.id === id) ?? null;
export const moduleValues = (moduleId) => Object.fromEntries(db.module_stats
  .filter((s) => s.module_id === moduleId).map((s) => [s.stat_key, Number(s.value)]));
const effectsOf = (moduleId) => db.effects.filter((e) => e.module_id === moduleId);

// can the module be switched on and off?
export function isActivatable(m) {
  if (!m) return false;
  if (m.power_mode === 'active' || m.damage_type) return true;
  if (effectsOf(m.id).some((e) => (e.condition ?? 'always') !== 'always')) return true;
  const v = moduleValues(m.id);
  return 'mining_cycle_time' in v || 'pulse_duration' in v || 'range' in v;
}

// every fitted module with its slot and whether it is switched on
export function fittedModules(ship) {
  const out = [];
  for (const [slotType, ids] of Object.entries(ship.modules ?? {})) {
    (ids ?? []).forEach((id, index) => {
      const module = id != null ? moduleById(id) : null;
      if (!module) return;
      const activatable = isActivatable(module);
      out.push({ slotType, index, module, activatable, on: !activatable || !ship.off?.[slotType]?.[index] });
    });
  }
  return out;
}

// stats no effect can change are shown smaller
let changeable = null;
export const isChangeable = (key) => {
  changeable ??= new Set(db.effects.map((e) => e.stat_key));
  return changeable.has(key);
};
export const resetChangeable = () => { changeable = null; };

export function fitStats(ship, cargo = {}) {
  const fitted = fittedModules(ship);
  const base = (key) => num(db.ship_stats.find((s) => s.ship_id === ship.shipId && s.stat_key === key)?.value);

  // effects that count right now
  const effects = db.effects.filter((e) => e.ship_id != null && e.ship_id === ship.shipId).map((e) => ({ e, times: 1 }));
  const onTarget = [];
  for (const f of fitted) {
    if (!f.on) continue;
    for (const e of effectsOf(f.module.id)) {
      const cond = e.condition ?? 'always';
      if (cond === 'target') onTarget.push({ module: f.module, e });
      else if (cond === 'always' || (cond === 'active' && f.activatable)) effects.push({ e, times: 1 });
    }
  }
  const untargeted = (e) => !e.target_category && !e.target_item_id && !e.target_facility_id && !e.target_facility_type;
  const pct = (key) => effects.reduce((a, { e }) => a + (e.stat_key === key && e.operation === 'percent' && untargeted(e) ? Number(e.value) : 0), 0);
  const touched = (key) => effects.some(({ e }) => e.stat_key === key && untargeted(e));
  const stat = (key) => applyStat(effects, key, base(key) ?? 0);

  // ---- resources
  const sum = (list, f) => list.reduce((a, x) => a + (num(x.module[f]) ?? 0), 0);
  const res = {
    cpu: { used: sum(fitted, 'cpu'), max: base('cpu') != null ? stat('cpu') : null },
    grid: { used: sum(fitted, 'power_grid'), max: base('power_grid') != null ? stat('power_grid') : null },
  };

  // ---- power: base load + modules that run, plus the loss in the harness
  const idle = base('idle_draw') ?? 0;
  const constant = sum(fitted.filter((f) => f.module.power_mode === 'constant'), 'power_kw');
  const running = sum(fitted.filter((f) => f.module.power_mode === 'active' && f.on), 'power_kw');
  const loss = stat('harness_loss');
  const load = (idle + constant + running) * (1 + loss / 100);
  const throughput = stat('wiring_harness_throughput');
  res.power = { idle, constant, running, loss, load, max: throughput };

  const capacity = stat('cargo_capacity');
  let cargoUsed = 0;
  let cargoKnown = true;
  for (const [id, qty] of Object.entries(cargo)) {
    const item = db.items.find((i) => i.id === Number(id));
    if (item?.volume == null) cargoKnown = false;
    else cargoUsed += item.volume * qty;
  }
  res.cargo = { used: cargoUsed, max: capacity, known: cargoKnown };

  // ---- energy: dynamo (only with thrust) and solar in, load out
  const dynamo = stat('dynamo');
  const solar = stat('battery_charge');
  const battery = stat('battery_capacity');
  const lasts = (net) => (net >= 0 ? Infinity : battery > 0 ? battery / -net : 0); // hours
  const energy = {
    dynamo, solar, battery, load,
    netThrust: dynamo + solar - load,
    netIdle: solar - load,
  };
  energy.lastsThrust = lasts(energy.netThrust);
  energy.lastsIdle = lasts(energy.netIdle);

  // ---- firepower
  const weapons = [];
  for (const f of fitted) {
    const m = f.module;
    if (!m.damage_type) continue;
    const v = moduleValues(m.id);
    const type = m.damage_type.toLowerCase();
    const dmgFactor = 1 + (pct('weapon_damage') + pct(`${type}_damage`)) / 100;
    const cycle = v.cycle_time != null ? v.cycle_time * (1 + pct(`${type}_cycle`) / 100) : null;
    const hit = v.damage_per_hit != null ? v.damage_per_hit * dmgFactor : null;
    const dps = hit != null && cycle ? hit / cycle : v.dps != null ? v.dps * dmgFactor : 0;
    const range = 1 + pct('weapon_range') / 100;
    weapons.push({
      ...f,
      type: m.damage_type,
      dps,
      hit: hit ?? 0,
      cycle,
      optimal: v.optimal_range != null ? v.optimal_range * range : null,
      max: v.max_range != null ? v.max_range * range : null,
      tracking: v.tracking_speed != null ? v.tracking_speed * (1 + pct('tracking') / 100) : null,
    });
  }
  const active = weapons.filter((w) => w.on);
  const fire = {
    weapons,
    dps: active.reduce((a, w) => a + w.dps, 0),
    volley: active.reduce((a, w) => a + w.hit, 0),
    byType: Object.fromEntries(DAMAGE_TYPES.map((d) => [d, active.filter((w) => w.type === d).reduce((a, w) => a + w.dps, 0)])),
  };

  // ---- defense: hit points and resistances per layer
  const layers = LAYERS.map((key) => {
    const hp = stat(key);
    const resist = Object.fromEntries(DAMAGE_TYPES.map((d) => {
      const k = `${key}_resist_${d.toLowerCase()}`;
      return [d, Math.min(95, Math.max(0, applyStat(effects, k, base(k) ?? 0)))];
    }));
    const avgLeft = DAMAGE_TYPES.reduce((a, d) => a + (1 - resist[d] / 100), 0) / DAMAGE_TYPES.length;
    return { key, hp, resist, ehp: avgLeft > 0 ? hp / avgLeft : hp };
  });
  const defense = {
    layers,
    ehp: layers.reduce((a, l) => a + l.ehp, 0),
    shieldRecharge: stat('shield_recharge_time'),
  };

  // ---- repairs (switched-on modules that restore shield or armor)
  const repairs = [];
  for (const f of fitted) {
    if (!f.on) continue;
    const v = moduleValues(f.module.id);
    for (const [key, layer] of [['restore_shield', 'shield'], ['restore_armor', 'armor']]) {
      if (v[key] == null) continue;
      const hp = layers.find((l) => l.key === layer).hp;
      repairs.push({ module: f.module, layer, percent: v[key], amount: hp * v[key] / 100, pulse: v.pulse_duration ?? null, cooldown: v.cooldown ?? null });
    }
  }

  // ---- mining (switched-on mining lasers)
  const lasers = fitted.filter((f) => f.on && moduleValues(f.module.id).mining_cycle_time != null);
  let mining = null;
  if (lasers.length) {
    const perCycle = applyStat(effects, 'mining_yield', 0, { item: { category: 'Ore' } });
    const cycle = Math.max(...lasers.map((f) => moduleValues(f.module.id).mining_cycle_time)) * (1 + pct('mining_cycle_time') / 100);
    const ranges = lasers.map((f) => moduleValues(f.module.id).range).filter((x) => x != null);
    mining = { lasers: lasers.length, perCycle, cycle, perMinute: cycle ? perCycle / cycle * 60 : null, range: ranges.length ? Math.min(...ranges) : null };
  }

  // ---- what switched-on modules do to the target
  const target = onTarget.map(({ module, e }) => ({ module, e, range: moduleValues(module.id).range ?? null }));

  // the ship has these slots but nothing is fitted in them (power and speed come from them)
  const shipSlotTypes = db.ship_slots.filter((s) => s.ship_id === ship.shipId && s.count > 0).map((s) => s.slot_type);
  const missing = ['Wiring harness', 'Drive'].filter((type) => shipSlotTypes.includes(type) && !fitted.some((f) => f.slotType === type));

  return { fitted, effects, stat, base, pct, touched, res, energy, fire, defense, repairs, mining, target, missing };
}
