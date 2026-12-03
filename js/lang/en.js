// English interface texts – the reference for all other languages.
// {name} is replaced with a value. A key ending in "_one" is the singular
// form used when n is 1.
export default {
  // page
  'page.title': 'Orbital Fabricator – SpaceGame crafting calculator',
  'page.description': 'Crafting calculator for SpaceGame: materials to mine, crafting steps and where to craft them.',
  'page.subtitle': 'Crafting calculator for SpaceGame · fan project',
  'page.editorLogin': 'Editor login',
  'page.loading': 'Loading data …',
  'page.loadError': 'Could not load data: {error}',

  // targets
  'targets.title': 'What do you want to make?',
  'targets.placeholder': 'Item, e.g. Silicon',
  'targets.add': 'Add',
  'targets.unknownItem': '"{name}" is not a known item.',
  'targets.chooseItem': 'Choose an item.',
  'targets.badAmount': 'Enter an amount greater than 0.',
  'targets.none': 'Nothing selected yet.',
  'targets.remove': 'Remove',

  // ship
  'ship.title': 'Your ship',
  'ship.none': '— no ship selected —',
  'ship.baseCargo': 'Base cargo hold: {value} m³',
  'ship.slots': '{slot} slots ({n})',
  'ship.emptySlot': '— empty —',
  'ship.effectsNote': 'Only modules with entered effects change the result.',
  'skills.title': 'Your skills',

  // empty state
  'intro.text': 'Choose on the left what you want to make. You get the materials to mine or buy, every crafting step in order, and where to do it.',
  'intro.stats': '{items} items · {recipes} recipes in the database',

  // 1. gather
  'gather.title': '1. Gather',
  'col.item': 'Item',
  'col.amount': 'Amount',
  'col.how': 'How',
  'col.where': 'Where',
  'col.volume': 'Volume',
  'source.none': 'No recipe yet',
  'gather.toMine': 'To mine: {volume} m³',
  'gather.someUnknown': '(some volumes unknown)',
  'gather.selectShip': 'select your ship to see the number of trips',
  'gather.trips': 'Cargo hold: {cargo} m³ → {n} trips',
  'gather.trips_one': 'Cargo hold: {cargo} m³ → {n} trip',

  // 2. craft
  'craft.title': '2. Craft',
  'craft.nothing': 'Nothing to craft – everything is obtained directly.',
  'craft.total': 'total',
  'craft.credits': '{value} credits',
  'craft.in': 'In',
  'craft.out': 'Out',
  'craft.needsModule': 'Needs the module {module} fitted on your ship.',

  // routes
  'routes.title': 'Routes',
  'routes.help': 'Choose how each item is made. Your choice is remembered.',
  'routes.perRun': '{amount} per run',
  'routes.obtain': 'Don\'t craft – obtain it ({source})',
  'routes.obtainPlain': 'Don\'t craft – obtain it',

  // left over
  'surplus.title': 'Left over',
  'surplus.help': 'By-products and rounding (recipes only run in whole runs).',

  // warnings from the calculation
  'warn.unknownAmount': '{recipe}: the amount of {item} is still unknown (?).',
  'warn.dropChance': '{recipe}: {item} only drops with {chance} % chance – calculated with the average.',
  'warn.loop': 'Recipe loop around {item}: it is treated as obtained instead of crafted.',
  'warn.noAmount': '{recipe} gives no known amount of {item} – it is listed as obtained instead.',
};
