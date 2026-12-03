// Deutsche Oberflächentexte. Fehlt ein Schlüssel, wird der englische Text gezeigt.
export default {
  // Seite
  'page.title': 'Orbital Fabricator – Crafting-Rechner für SpaceGame',
  'page.description': 'Crafting-Rechner für SpaceGame: was du abbauen musst, alle Herstellungsschritte und wo du sie erledigst.',
  'page.subtitle': 'Crafting-Rechner für SpaceGame · Fanprojekt',
  'page.editorLogin': 'Editor-Login',
  'page.loading': 'Daten werden geladen …',
  'page.loadError': 'Daten konnten nicht geladen werden: {error}',

  // Ziele
  'targets.title': 'Was willst du herstellen?',
  'targets.placeholder': 'Item, z. B. Silicon',
  'targets.add': 'Hinzufügen',
  'targets.unknownItem': '„{name}“ ist kein bekanntes Item.',
  'targets.chooseItem': 'Wähle ein Item.',
  'targets.badAmount': 'Gib eine Menge größer als 0 ein.',
  'targets.none': 'Noch nichts ausgewählt.',
  'targets.remove': 'Entfernen',

  // Schiff
  'ship.title': 'Dein Schiff',
  'ship.none': '— kein Schiff gewählt —',
  'ship.baseCargo': 'Laderaum (Basis): {value} m³',
  'ship.slots': '{slot}-Slots ({n})',
  'ship.emptySlot': '— leer —',
  'ship.effectsNote': 'Nur Module mit eingetragenen Effekten verändern das Ergebnis.',
  'skills.title': 'Deine Skills',

  // Startansicht
  'intro.text': 'Wähle links, was du herstellen willst. Du bekommst die Materialien zum Abbauen oder Kaufen, alle Herstellungsschritte in der richtigen Reihenfolge und wo du sie erledigst.',
  'intro.stats': '{items} Items · {recipes} Rezepte in der Datenbank',

  // 1. Beschaffen
  'gather.title': '1. Beschaffen',
  'col.item': 'Item',
  'col.amount': 'Menge',
  'col.how': 'Wie',
  'col.where': 'Wo',
  'col.volume': 'Volumen',
  'source.none': 'Noch kein Rezept',
  'gather.toMine': 'Abzubauen: {volume} m³',
  'gather.someUnknown': '(manche Volumen unbekannt)',
  'gather.selectShip': 'wähle dein Schiff, um die Anzahl der Flüge zu sehen',
  'gather.trips': 'Laderaum: {cargo} m³ → {n} Flüge',
  'gather.trips_one': 'Laderaum: {cargo} m³ → {n} Flug',

  // 2. Herstellen
  'craft.title': '2. Herstellen',
  'craft.nothing': 'Nichts herzustellen – alles wird direkt beschafft.',
  'craft.total': 'gesamt',
  'craft.credits': '{value} Credits',
  'craft.in': 'Rein',
  'craft.out': 'Raus',
  'craft.needsModule': 'Dafür muss das Modul {module} auf deinem Schiff eingebaut sein.',

  // Routen
  'routes.title': 'Routen',
  'routes.help': 'Wähle, wie jedes Item hergestellt wird. Deine Auswahl wird gespeichert.',
  'routes.perRun': '{amount} pro Durchlauf',
  'routes.obtain': 'Nicht herstellen – beschaffen ({source})',
  'routes.obtainPlain': 'Nicht herstellen – beschaffen',

  // Reste
  'surplus.title': 'Übrig',
  'surplus.help': 'Nebenprodukte und Rundung (Rezepte laufen nur in ganzen Durchläufen).',

  // Warnungen der Berechnung
  'warn.unknownAmount': '{recipe}: Die Menge von {item} ist noch unbekannt (?).',
  'warn.dropChance': '{recipe}: {item} droppt nur mit {chance} % Wahrscheinlichkeit – es wird mit dem Durchschnitt gerechnet.',
  'warn.loop': 'Rezept-Schleife bei {item}: Es wird als beschafft statt hergestellt behandelt.',
  'warn.noAmount': '{recipe} liefert keine bekannte Menge {item} – es wird stattdessen als zu beschaffen aufgeführt.',
};
