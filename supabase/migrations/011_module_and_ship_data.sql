-- Module and ship values from the fan wiki (spacegame-wiki.lomengrace.de,
-- module comparison and ship pages, read 2026-12-04). Needs 010 first.
--
-- Safe to run again: existing stats and effects are not touched or
-- duplicated; module columns, module values, ship values and slots are
-- updated to the values below. Modules and ships are matched by name.
--
-- Rule of thumb used here:
--   effects       change the ship as a whole when fitted (speed, shield,
--                 cargo, drive and harness values ...)
--   module_stats  describe the module itself (weapon damage, range, cycle,
--                 pulse duration ...)
--
-- The hull speed of a ship ("+15 m/s") stays what it already is: the ship's
-- base value of max_speed; the drive adds its speed on top.

begin;

-- ---------------------------------------------------------------------
-- Stats
-- ---------------------------------------------------------------------
insert into public.stats (key, name, name_de, unit, description, sort) values
  -- ship
  ('packaged_volume',      'Packaged volume',             'Verpackt',                     'm³',    'Volume of the packaged ship', 13),
  ('hull',                 'Structure (hull)',            'Struktur (Rumpf)',             null,    'Hull hit points ("Structure" on the ship, "Hull" on modules)', 14),
  ('armor',                'Ablator (armor)',             'Ablator (Panzerung)',          null,    'Armor hit points ("Ablator" on the ship, "Armor" on modules)', 15),
  ('shield',               'Shield',                      'Schild',                       null,    'Shield hit points', 16),
  ('shield_recharge_time', 'Shield recharge time',        'Schild-Nachladezeit',          's',     null, 17),
  ('acceleration',         'Acceleration',                'Beschleunigung',               'm/s²',  null, 19),
  ('turn_rate',            'Turn rate',                   'Drehrate',                     '°/s',   null, 20),
  ('agility',              'Agility',                     'Wendigkeit',                   null,    null, 21),
  ('align',                'Align',                       'Ausrichten',                   null,    null, 22),
  ('signature',            'Signature',                   'Signatur',                     null,    'How easy the ship is to find and hit', 23),
  ('sensor_range',         'Sensor range',                'Sensorreichweite',             'km',    null, 24),
  ('idle_draw',            'Idle draw',                   'Grundverbrauch',               'kW',    'Power the ship draws without modules', 25),
  ('dynamo',               'Dynamo',                      'Dynamo',                       'kW',    'Power the drive generates', 26),
  ('warp_speed',           'Warp speed',                  'Warp',                         'AU/s',  null, 27),
  ('warp_calc_time',       'Warp calculation',            'Warpberechnung',               's',     null, 28),
  ('fuel_use',             'Fuel at full thrust',         'Treibstoff bei Vollschub',     'E/s',   null, 29),
  ('harness_loss',         'Wiring harness loss',         'Kabelbaum-Verlust',            '%',     null, 30),
  ('lock_time',            'Lock time',                   'Zielerfassungszeit',           's',     null, 31),
  ('lock_range',           'Lock range',                  'Zielerfassungsreichweite',     'm',     null, 32),
  ('tracking',             'Tracking',                    'Nachführung',                  null,    'Weapon tracking of the ship', 33),
  ('weapon_damage',        'Weapon damage',               'Waffenschaden',                null,    'All weapons', 34),
  ('weapon_range',         'Weapon range',                'Waffenreichweite',             null,    'All weapons', 35),
  ('ion_damage',           'Ion damage',                  'Ionenschaden',                 null,    null, 36),
  ('ballistic_damage',     'Ballistic damage',            'Ballistikschaden',             null,    null, 37),
  ('antimatter_damage',    'Antimatter damage',           'Antimaterieschaden',           null,    null, 38),
  ('ion_cycle',            'Ion cycle',                   'Ionen-Zyklus',                 null,    null, 39),
  ('ballistic_cycle',      'Ballistic cycle',             'Ballistik-Zyklus',             null,    null, 40),
  ('antimatter_cycle',     'Antimatter cycle',            'Antimaterie-Zyklus',           null,    null, 41),
  ('shield_resist_ion',        'Shield vs. Ion',          'Schild gegen Ionen',           '%',     null, 42),
  ('shield_resist_ballistic',  'Shield vs. Ballistic',    'Schild gegen Ballistik',       '%',     null, 43),
  ('shield_resist_antimatter', 'Shield vs. Antimatter',   'Schild gegen Antimaterie',     '%',     null, 44),
  ('armor_resist_ion',         'Armor vs. Ion',           'Panzerung gegen Ionen',        '%',     null, 45),
  ('armor_resist_ballistic',   'Armor vs. Ballistic',     'Panzerung gegen Ballistik',    '%',     null, 46),
  ('armor_resist_antimatter',  'Armor vs. Antimatter',    'Panzerung gegen Antimaterie',  '%',     null, 47),
  ('collector_range',      'Collector range',             'Sammler-Reichweite',           null,    null, 48),
  ('warp_stability',       'Warp stability',              'Warp-Stabilität',              null,    null, 49),
  ('warp_disruption',      'Warp disruption (strength)',  'Warp-Störung (Stärke)',        null,    null, 50),
  -- module's own values
  ('dps',                  'Damage per second',           'Schaden pro Sekunde',          null,    null, 60),
  ('damage_per_hit',       'Damage per hit',              'Schaden pro Treffer',          null,    null, 61),
  ('cycle_time',           'Cycle',                       'Zyklus',                       's',     null, 62),
  ('optimal_range',        'Optimal range',               'Optimale Reichweite',          'm',     null, 63),
  ('max_range',            'Maximum range',               'Maximale Reichweite',          'm',     null, 64),
  ('tracking_speed',       'Tracking speed',              'Nachführgeschwindigkeit',      'rad/s', null, 65),
  ('range',                'Range',                       'Reichweite',                   'm',     'Range of mining lasers, scrap cutters, webs, painters, disruptors', 66),
  ('laser_tier',           'Laser tier',                  'Laserstufe',                   null,    null, 67),
  ('lens_cycles',          'Cycles per focus lens',       'Zyklen pro Fokuslinse',        null,    null, 68),
  ('cutting_extra_draw',   'Extra draw while cutting',    'Mehrverbrauch beim Schneiden', '%',     null, 69),
  ('pulse_duration',       'Pulse duration',              'Pulsdauer',                    's',     null, 70),
  ('cooldown',             'Cooldown',                    'Abklingzeit',                  's',     null, 71),
  ('restore_shield',       'Restores shield',             'Stellt Schild wieder her',     '%',     null, 72),
  ('restore_armor',        'Restores armor',              'Stellt Panzerung wieder her',  '%',     null, 73)
on conflict (key) do nothing;

-- German names and units for the stats that already existed
update public.stats s set name_de = coalesce(s.name_de, v.name_de), unit = coalesce(s.unit, v.unit)
from (values
  ('cargo_capacity', 'Laderaum', null),
  ('mining_yield', 'Abbaumenge', null),
  ('mining_cycle_time', 'Abbauzyklus', null),
  ('processing_yield', 'Verarbeitungsausbeute', null),
  ('processing_time', 'Verarbeitungszeit', null),
  ('max_speed', 'Höchstgeschwindigkeit', null),
  ('fuel_tank', 'Treibstofftank', null),
  ('cpu', 'CPU', null),
  ('power_grid', 'Powergrid', null),
  ('battery_charge', 'Ladeleistung', null),
  ('battery_capacity', 'Batteriekapazität', null),
  ('wiring_harness_throughput', 'Kabelbaum-Durchsatz', 'kW')
) as v(key, name_de, unit)
where s.key = v.key;

-- ---------------------------------------------------------------------
-- Modules: size, CPU, grid, power, damage type, base price
-- ---------------------------------------------------------------------
update public.modules m set
  size = v.size, cpu = v.cpu, power_grid = v.grid, power_kw = v.kw, power_mode = v.mode,
  damage_type = v.dmg, base_price = v.price
from (values
  -- high: weapons
  ('AM Missile Launcher I',           'S', 18, 20, null::numeric, null, 'Antimatter', 30500),
  ('AM Missile Launcher II',          'S', 18, 20, null,  null,       'Antimatter', 78500),
  ('Ion Cannon I',                    'S', 15, 35, 60,    'active',   'Ion',        30000),
  ('Ion Cannon II',                   'S', 15, 35, 75,    'active',   'Ion',        82000),
  ('Long-Barrel Ion Cannon',          'S', 18, 45, 110,   'active',   'Ion',        159500),
  ('Railgun I',                       'S', 12, 25, null,  null,       'Ballistic',  30500),
  ('Railgun II',                      'S', 12, 25, null,  null,       'Ballistic',  83000),
  -- high: mining and salvage
  ('Mining Laser I',                  'S', 10, 20, 90,    'active',   null, 13500),
  ('Mining Laser II',                 'S', 14, 28, 140,   'active',   null, 80000),
  ('Scrap Cutter',                    'S', 12, 24, 100,   'active',   null, 18000),
  -- mid
  ('Afterburner',                     'S', 8,  10, 80,    'active',   null, 14000),
  ('Alignment Aid',                   'S', 8,  4,  5,     'constant', null, 11000),
  ('Deflector Amplifier I',           'S', 10, 6,  6,     'constant', null, 25500),
  ('Deflector Amplifier II',          'S', 14, 9,  9,     'constant', null, 191000),
  ('Deflector Hardener',              'S', 14, 3,  60,    'active',   null, 31000),
  ('Deflector Module I',              'S', 15, 30, null,  null,       null, 52000),
  ('Deflector Module II',             'S', 15, 30, null,  null,       null, 221500),
  ('Deflector Recharger',             'S', 18, 20, 250,   'active',   null, 220500),
  ('Large Collector',                 'S', 6,  8,  4,     'constant', null, 10500),
  ('Nanite Repair',                   'S', 12, 15, 150,   'active',   null, 11500),
  ('Onboard Smelter I',               'S', 8,  12, 60,    'active',   null, 13500),
  ('Solar Cell I',                    'S', 5,  2,  null,  null,       null, 15500),
  ('Stasis Web',                      'S', 12, 6,  50,    'active',   null, 9850),
  ('Target Painter',                  'S', 10, 4,  30,    'active',   null, 7700),
  ('Targeting Computer',              'S', 12, 3,  null,  null,       null, 11000),
  ('Tracking Computer',               'S', 12, 3,  null,  null,       null, 11000),
  ('Warp Disruptor I',                'S', 15, 10, 60,    'active',   null, 11500),
  ('Warp Disruptor II',               'S', 18, 14, 140,   'active',   null, 156500),
  -- low
  ('Antimatter Resistance Coating I', 'S', 2,  3,  null,  null,       null, 12500),
  ('Antimatter Resistance Coating II','S', 3,  5,  null,  null,       null, 73000),
  ('Armor Plate I',                   'S', 2,  6,  null,  null,       null, 18000),
  ('Armor Plate II',                  'S', 3,  9,  null,  null,       null, 85500),
  ('Ballistic Resistance Coating I',  'S', 2,  3,  null,  null,       null, 14000),
  ('Ballistic Resistance Coating II', 'S', 3,  5,  null,  null,       null, 77000),
  ('Battery I',                       'S', 3,  4,  null,  null,       null, 13500),
  ('Battery II',                      'S', 5,  6,  null,  null,       null, 80000),
  ('Cargo Hold Expander I',           'S', 4,  2,  null,  null,       null, 13500),
  ('Cargo Hold Expander II',          'S', 6,  3,  null,  null,       null, 80000),
  ('Deflector Cycler',                'S', 6,  4,  null,  null,       null, 20500),
  ('Dynamo Regulator',                'S', 5,  2,  null,  null,       null, 9450),
  ('Heat Sink I',                     'S', 4,  3,  null,  null,       null, 12500),
  ('Heat Sink II',                    'S', 5,  4,  null,  null,       null, 142500),
  ('Ion Focuser',                     'S', 6,  2,  null,  null,       null, 7800),
  ('Ion Resistance Coating I',        'S', 2,  3,  null,  null,       null, 34500),
  ('Ion Resistance Coating II',       'S', 3,  5,  null,  null,       null, 228500),
  ('Lightweight Struts',              'S', 3,  2,  null,  null,       null, 15500),
  ('Mining Amplifier',                'S', 10, 4,  null,  null,       null, 9300),
  ('Missile Guidance',                'S', 6,  2,  null,  null,       null, 10500),
  ('Power Amplifier',                 'S', 8,  3,  null,  null,       null, 6550),
  ('Railgun Stabilizer',              'S', 6,  2,  null,  null,       null, 13000),
  ('Range Amplifier',                 'S', 8,  2,  null,  null,       null, 8800),
  ('Structural Reinforcement',        'S', 3,  5,  null,  null,       null, 14500),
  ('Thrust Amplifier',                'S', 4,  5,  null,  null,       null, 14000),
  ('Warp Stabilizer',                 'S', 10, 2,  null,  null,       null, 13000),
  ('Weapon Amplifier',                'S', 12, 4,  8,     'constant', null, 8650),
  -- wiring harness
  ('Wiring Harness S I',              'S', 2,  2,  null,  null,       null, 1100),
  ('Wiring Harness S II',             'S', 3,  3,  null,  null,       null, 80000),
  ('Wiring Harness M I',              'M', 4,  5,  null,  null,       null, 19000),
  ('Wiring Harness M II',             'M', 6,  7,  null,  null,       null, 84000),
  ('Wiring Harness L I',              'L', 6,  8,  null,  null,       null, 36500),
  ('Wiring Harness L II',             'L', 9,  11, null,  null,       null, 123000),
  -- drive
  ('Drive I',                         'S', 5,  10, null,  null,       null, 1750),
  ('Drive II',                        'S', 8,  18, null,  null,       null, 80000),
  ('Jump Drive I',                    'S', 45, 90, null,  null,       null, 173913)
) as v(name, size, cpu, grid, kw, mode, dmg, price)
where m.name = v.name;

-- ---------------------------------------------------------------------
-- Module values (the module itself)
-- ---------------------------------------------------------------------
insert into public.module_stats (module_id, stat_key, value)
select m.id, v.stat, v.value
from (values
  ('AM Missile Launcher I',  'dps', 95),    ('AM Missile Launcher I',  'damage_per_hit', 1140), ('AM Missile Launcher I',  'cycle_time', 12),
  ('AM Missile Launcher I',  'optimal_range', 10000), ('AM Missile Launcher I', 'max_range', 13000), ('AM Missile Launcher I', 'tracking_speed', 0),
  ('AM Missile Launcher II', 'dps', 142.5), ('AM Missile Launcher II', 'damage_per_hit', 1140), ('AM Missile Launcher II', 'cycle_time', 8),
  ('AM Missile Launcher II', 'optimal_range', 10000), ('AM Missile Launcher II', 'max_range', 13000), ('AM Missile Launcher II', 'tracking_speed', 0),
  ('Ion Cannon I',           'dps', 95),    ('Ion Cannon I',           'damage_per_hit', 285),  ('Ion Cannon I',           'cycle_time', 3),
  ('Ion Cannon I',           'optimal_range', 5000),  ('Ion Cannon I',          'max_range', 9000),  ('Ion Cannon I',          'tracking_speed', 0.45),
  ('Ion Cannon II',          'dps', 142.3), ('Ion Cannon II',          'damage_per_hit', 427),  ('Ion Cannon II',          'cycle_time', 3),
  ('Ion Cannon II',          'optimal_range', 5000),  ('Ion Cannon II',         'max_range', 9000),  ('Ion Cannon II',         'tracking_speed', 0.45),
  ('Long-Barrel Ion Cannon', 'dps', 95),    ('Long-Barrel Ion Cannon', 'damage_per_hit', 285),  ('Long-Barrel Ion Cannon', 'cycle_time', 3),
  ('Long-Barrel Ion Cannon', 'optimal_range', 9000),  ('Long-Barrel Ion Cannon', 'max_range', 14000), ('Long-Barrel Ion Cannon', 'tracking_speed', 0.3),
  ('Railgun I',              'dps', 95),    ('Railgun I',              'damage_per_hit', 380),  ('Railgun I',              'cycle_time', 4),
  ('Railgun I',              'optimal_range', 3000),  ('Railgun I',             'max_range', 6000),  ('Railgun I',             'tracking_speed', 0.35),
  ('Railgun II',             'dps', 142.5), ('Railgun II',             'damage_per_hit', 570),  ('Railgun II',             'cycle_time', 4),
  ('Railgun II',             'optimal_range', 3000),  ('Railgun II',            'max_range', 6000),  ('Railgun II',            'tracking_speed', 0.35),
  ('Mining Laser I',  'range', 10000), ('Mining Laser I',  'mining_cycle_time', 30), ('Mining Laser I',  'laser_tier', 1), ('Mining Laser I',  'lens_cycles', 10),
  ('Mining Laser II', 'range', 12000), ('Mining Laser II', 'mining_cycle_time', 30), ('Mining Laser II', 'laser_tier', 2), ('Mining Laser II', 'lens_cycles', 10),
  ('Scrap Cutter', 'range', 2000), ('Scrap Cutter', 'cutting_extra_draw', 25),
  ('Deflector Recharger', 'pulse_duration', 5), ('Deflector Recharger', 'cooldown', 30), ('Deflector Recharger', 'restore_shield', 40),
  ('Nanite Repair', 'pulse_duration', 5), ('Nanite Repair', 'cooldown', 20), ('Nanite Repair', 'restore_armor', 25),
  ('Stasis Web', 'range', 15000),
  ('Target Painter', 'range', 30000),
  ('Warp Disruptor I', 'range', 10000),
  ('Warp Disruptor II', 'range', 15000)
) as v(module, stat, value)
join public.modules m on m.name = v.module
on conflict (module_id, stat_key) do update set value = excluded.value;

update public.modules set note = coalesce(nullif(note, '') || E'\n', '') || 'Per use consumes 1× Nanite Paste.'
where name = 'Nanite Repair' and coalesce(note, '') not like '%Nanite Paste%';

-- ---------------------------------------------------------------------
-- Module effects on the ship
--   op: add / percent    cond: always / active (while on) / target
-- ---------------------------------------------------------------------
insert into public.effects (module_id, stat_key, operation, value, condition, target_category)
select m.id, v.stat, v.op, v.value, v.cond, v.cat
from (values
  -- mining
  ('Mining Laser I',  'mining_yield', 'add', 15, 'always', 'Ore'),
  ('Mining Laser II', 'mining_yield', 'add', 25, 'always', 'Ore'),
  ('Mining Amplifier', 'mining_yield', 'percent', 10, 'always', 'Ore'),
  -- mid
  ('Afterburner', 'max_speed', 'percent', 50, 'active', null),
  ('Afterburner', 'signature', 'percent', 50, 'active', null),
  ('Alignment Aid', 'agility', 'percent', 20, 'always', null),
  ('Alignment Aid', 'align', 'percent', 20, 'always', null),
  ('Deflector Amplifier I',  'shield', 'percent', 37, 'always', null),
  ('Deflector Amplifier II', 'shield', 'percent', 55, 'always', null),
  ('Deflector Hardener', 'shield_resist_ion', 'add', 30, 'active', null),
  ('Deflector Hardener', 'shield_resist_ballistic', 'add', 30, 'active', null),
  ('Deflector Hardener', 'shield_resist_antimatter', 'add', 30, 'active', null),
  ('Deflector Module I',  'shield', 'add', 6000, 'always', null),
  ('Deflector Module I',  'shield_recharge_time', 'add', 240, 'always', null),
  ('Deflector Module II', 'shield', 'add', 9000, 'always', null),
  ('Deflector Module II', 'shield_recharge_time', 'add', 240, 'always', null),
  ('Large Collector', 'collector_range', 'percent', 150, 'always', null),
  ('Solar Cell I', 'battery_charge', 'add', 120, 'always', null),
  ('Stasis Web', 'max_speed', 'percent', -60, 'target', null),
  ('Target Painter', 'signature', 'percent', 30, 'target', null),
  ('Targeting Computer', 'lock_time', 'percent', -25, 'always', null),
  ('Targeting Computer', 'lock_range', 'percent', 20, 'always', null),
  ('Tracking Computer', 'tracking', 'percent', 15, 'always', null),
  ('Warp Disruptor I',  'signature', 'percent', 25, 'active', null),
  ('Warp Disruptor I',  'warp_disruption', 'add', 1, 'target', null),
  ('Warp Disruptor II', 'signature', 'percent', 25, 'active', null),
  ('Warp Disruptor II', 'warp_disruption', 'add', 2, 'target', null),
  -- low
  ('Antimatter Resistance Coating I',  'shield_resist_antimatter', 'add', 15, 'always', null),
  ('Antimatter Resistance Coating I',  'armor_resist_antimatter', 'add', 15, 'always', null),
  ('Antimatter Resistance Coating II', 'shield_resist_antimatter', 'add', 25, 'always', null),
  ('Antimatter Resistance Coating II', 'armor_resist_antimatter', 'add', 25, 'always', null),
  ('Ballistic Resistance Coating I',   'shield_resist_ballistic', 'add', 15, 'always', null),
  ('Ballistic Resistance Coating I',   'armor_resist_ballistic', 'add', 15, 'always', null),
  ('Ballistic Resistance Coating II',  'shield_resist_ballistic', 'add', 25, 'always', null),
  ('Ballistic Resistance Coating II',  'armor_resist_ballistic', 'add', 25, 'always', null),
  ('Ion Resistance Coating I',         'shield_resist_ion', 'add', 15, 'always', null),
  ('Ion Resistance Coating I',         'armor_resist_ion', 'add', 15, 'always', null),
  ('Ion Resistance Coating II',        'shield_resist_ion', 'add', 25, 'always', null),
  ('Ion Resistance Coating II',        'armor_resist_ion', 'add', 25, 'always', null),
  ('Armor Plate I',  'armor', 'percent', 37, 'always', null),
  ('Armor Plate I',  'acceleration', 'percent', -5, 'always', null),
  ('Armor Plate I',  'align', 'percent', -5, 'always', null),
  ('Armor Plate II', 'armor', 'percent', 55, 'always', null),
  ('Armor Plate II', 'acceleration', 'percent', -7.5, 'always', null),
  ('Armor Plate II', 'align', 'percent', -7.5, 'always', null),
  ('Battery I',  'battery_capacity', 'add', 3, 'always', null),
  ('Battery II', 'battery_capacity', 'add', 8, 'always', null),
  ('Cargo Hold Expander I',  'cargo_capacity', 'percent', 33, 'always', null),
  ('Cargo Hold Expander I',  'max_speed', 'percent', -5, 'always', null),
  ('Cargo Hold Expander II', 'cargo_capacity', 'percent', 50, 'always', null),
  ('Cargo Hold Expander II', 'max_speed', 'percent', -10, 'always', null),
  ('Deflector Cycler', 'shield_recharge_time', 'percent', -15, 'always', null),
  ('Deflector Cycler', 'shield', 'percent', -10, 'always', null),
  ('Dynamo Regulator', 'dynamo', 'percent', 15, 'always', null),
  ('Heat Sink I',  'signature', 'percent', -20, 'always', null),
  ('Heat Sink II', 'signature', 'percent', -30, 'always', null),
  ('Ion Focuser', 'ion_damage', 'percent', 10, 'always', null),
  ('Ion Focuser', 'ion_cycle', 'percent', -8, 'always', null),
  ('Lightweight Struts', 'acceleration', 'percent', 15, 'always', null),
  ('Lightweight Struts', 'agility', 'percent', 15, 'always', null),
  ('Lightweight Struts', 'align', 'percent', 15, 'always', null),
  ('Lightweight Struts', 'armor', 'percent', -10, 'always', null),
  ('Missile Guidance', 'antimatter_damage', 'percent', 10, 'always', null),
  ('Missile Guidance', 'antimatter_cycle', 'percent', -8, 'always', null),
  ('Power Amplifier', 'wiring_harness_throughput', 'percent', 25, 'always', null),
  ('Railgun Stabilizer', 'ballistic_damage', 'percent', 10, 'always', null),
  ('Railgun Stabilizer', 'ballistic_cycle', 'percent', -8, 'always', null),
  ('Range Amplifier', 'weapon_range', 'percent', 15, 'always', null),
  ('Structural Reinforcement', 'hull', 'percent', 20, 'always', null),
  ('Structural Reinforcement', 'max_speed', 'percent', -5, 'always', null),
  ('Thrust Amplifier', 'max_speed', 'percent', 10, 'always', null),
  ('Thrust Amplifier', 'cargo_capacity', 'percent', -10, 'always', null),
  ('Warp Stabilizer', 'warp_stability', 'add', 1, 'always', null),
  ('Weapon Amplifier', 'weapon_damage', 'percent', 10, 'always', null),
  -- wiring harness
  ('Wiring Harness S I',  'wiring_harness_throughput', 'add', 175, 'always', null),
  ('Wiring Harness S I',  'harness_loss', 'add', 8, 'always', null),
  ('Wiring Harness S II', 'wiring_harness_throughput', 'add', 220, 'always', null),
  ('Wiring Harness S II', 'harness_loss', 'add', 5, 'always', null),
  ('Wiring Harness M I',  'wiring_harness_throughput', 'add', 260, 'always', null),
  ('Wiring Harness M I',  'harness_loss', 'add', 8, 'always', null),
  ('Wiring Harness M II', 'wiring_harness_throughput', 'add', 325, 'always', null),
  ('Wiring Harness M II', 'harness_loss', 'add', 5, 'always', null),
  ('Wiring Harness L I',  'wiring_harness_throughput', 'add', 375, 'always', null),
  ('Wiring Harness L I',  'harness_loss', 'add', 8, 'always', null),
  ('Wiring Harness L II', 'wiring_harness_throughput', 'add', 470, 'always', null),
  ('Wiring Harness L II', 'harness_loss', 'add', 5, 'always', null),
  -- drive
  ('Drive I', 'max_speed', 'add', 110, 'always', null),
  ('Drive I', 'acceleration', 'add', 10, 'always', null),
  ('Drive I', 'warp_speed', 'add', 2, 'always', null),
  ('Drive I', 'warp_calc_time', 'add', 6, 'always', null),
  ('Drive I', 'dynamo', 'add', 120, 'always', null),
  ('Drive I', 'fuel_use', 'add', 0.02, 'always', null),
  ('Drive II', 'max_speed', 'add', 150, 'always', null),
  ('Drive II', 'acceleration', 'add', 14, 'always', null),
  ('Drive II', 'warp_speed', 'add', 3, 'always', null),
  ('Drive II', 'warp_calc_time', 'add', 5, 'always', null),
  ('Drive II', 'dynamo', 'add', 180, 'always', null),
  ('Drive II', 'fuel_use', 'add', 0.022, 'always', null),
  ('Jump Drive I', 'max_speed', 'add', 120, 'always', null),
  ('Jump Drive I', 'acceleration', 'add', 10, 'always', null),
  ('Jump Drive I', 'warp_speed', 'add', 3, 'always', null),
  ('Jump Drive I', 'warp_calc_time', 'add', 6, 'always', null),
  ('Jump Drive I', 'dynamo', 'add', 200, 'always', null),
  ('Jump Drive I', 'fuel_use', 'add', 0.03, 'always', null)
) as v(module, stat, op, value, cond, cat)
join public.modules m on m.name = v.module
where not exists (
  select 1 from public.effects e
  where e.module_id = m.id and e.stat_key = v.stat and e.operation = v.op
    and e.condition = v.cond and e.target_category is not distinct from v.cat
);

-- ---------------------------------------------------------------------
-- Ships: base price, values, slot sizes
-- ---------------------------------------------------------------------
update public.ships s set base_price = v.price
from (values ('Matsushima', 43400), ('Weasel', 120000), ('Moskva', 350000), ('GX3', 350000),
             ('Armadillo', 350000), ('Märzbach', 7800000)) as v(name, price)
where s.name = v.name;

insert into public.ship_stats (ship_id, stat_key, value)
select s.id, v.stat, v.value
from (values
  ('Matsushima', 'cargo_capacity', 121), ('Matsushima', 'packaged_volume', 1500), ('Matsushima', 'cpu', 38), ('Matsushima', 'power_grid', 78),
  ('Matsushima', 'hull', 1300), ('Matsushima', 'armor', 1300), ('Matsushima', 'turn_rate', 14), ('Matsushima', 'fuel_tank', 100),
  ('Matsushima', 'sensor_range', 250), ('Matsushima', 'idle_draw', 8),
  ('Weasel', 'cargo_capacity', 250), ('Weasel', 'packaged_volume', 2500), ('Weasel', 'cpu', 114), ('Weasel', 'power_grid', 175),
  ('Weasel', 'hull', 2000), ('Weasel', 'armor', 2000), ('Weasel', 'turn_rate', 12), ('Weasel', 'fuel_tank', 150),
  ('Weasel', 'sensor_range', 250), ('Weasel', 'idle_draw', 12),
  ('Moskva', 'cargo_capacity', 80), ('Moskva', 'packaged_volume', 7200), ('Moskva', 'cpu', 141), ('Moskva', 'power_grid', 228),
  ('Moskva', 'hull', 3000), ('Moskva', 'armor', 3000), ('Moskva', 'turn_rate', 18), ('Moskva', 'fuel_tank', 200),
  ('Moskva', 'sensor_range', 300), ('Moskva', 'idle_draw', 14),
  ('GX3', 'cargo_capacity', 3000), ('GX3', 'packaged_volume', 10000), ('GX3', 'cpu', 95), ('GX3', 'power_grid', 150),
  ('GX3', 'hull', 2000), ('GX3', 'armor', 1600), ('GX3', 'turn_rate', 6), ('GX3', 'fuel_tank', 400),
  ('GX3', 'sensor_range', 250), ('GX3', 'idle_draw', 18),
  ('Armadillo', 'cargo_capacity', 800), ('Armadillo', 'packaged_volume', 3500), ('Armadillo', 'cpu', 102), ('Armadillo', 'power_grid', 162),
  ('Armadillo', 'hull', 1500), ('Armadillo', 'armor', 1500), ('Armadillo', 'turn_rate', 10), ('Armadillo', 'fuel_tank', 180),
  ('Armadillo', 'sensor_range', 250), ('Armadillo', 'idle_draw', 12),
  ('Märzbach', 'cargo_capacity', 60), ('Märzbach', 'packaged_volume', 1500), ('Märzbach', 'cpu', 104), ('Märzbach', 'power_grid', 156),
  ('Märzbach', 'hull', 1600), ('Märzbach', 'armor', 1600), ('Märzbach', 'turn_rate', 22), ('Märzbach', 'fuel_tank', 120),
  ('Märzbach', 'sensor_range', 250), ('Märzbach', 'idle_draw', 12)
) as v(ship, stat, value)
join public.ships s on s.name = v.ship
on conflict (ship_id, stat_key) do update set value = excluded.value;

-- slot counts and sizes (High / Mid / Low as before; every ship has one
-- wiring harness and one drive)
insert into public.ship_slots (ship_id, slot_type, count, size)
select s.id, v.slot, v.n, v.size
from (values
  ('Matsushima', 'High', 2, 'S'), ('Matsushima', 'Mid', 2, 'S'), ('Matsushima', 'Low', 2, 'S'), ('Matsushima', 'Wiring harness', 1, 'S'), ('Matsushima', 'Drive', 1, 'S'),
  ('Weasel',     'High', 3, 'S'), ('Weasel',     'Mid', 3, 'S'), ('Weasel',     'Low', 3, 'S'), ('Weasel',     'Wiring harness', 1, 'M'), ('Weasel',     'Drive', 1, 'S'),
  ('Moskva',     'High', 4, 'S'), ('Moskva',     'Mid', 3, 'S'), ('Moskva',     'Low', 3, 'S'), ('Moskva',     'Wiring harness', 1, 'L'), ('Moskva',     'Drive', 1, 'S'),
  ('GX3',        'High', 0, 'S'), ('GX3',        'Mid', 3, 'S'), ('GX3',        'Low', 4, 'S'), ('GX3',        'Wiring harness', 1, 'S'), ('GX3',        'Drive', 1, 'S'),
  ('Armadillo',  'High', 3, 'S'), ('Armadillo',  'Mid', 3, 'S'), ('Armadillo',  'Low', 2, 'S'), ('Armadillo',  'Wiring harness', 1, 'L'), ('Armadillo',  'Drive', 1, 'S'),
  ('Märzbach',   'High', 2, 'S'), ('Märzbach',   'Mid', 3, 'S'), ('Märzbach',   'Low', 3, 'S'), ('Märzbach',   'Wiring harness', 1, 'M'), ('Märzbach',   'Drive', 1, 'S')
) as v(ship, slot, n, size)
join public.ships s on s.name = v.ship
on conflict (ship_id, slot_type) do update set count = excluded.count, size = excluded.size;

commit;
