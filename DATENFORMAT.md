# Orbital Fabricator · Datenformat

Ein Google Spreadsheet mit **4 Tabs** (Tabellenblättern). Die erste Zeile jedes Tabs enthält die Spaltennamen genau wie hier angegeben.

Grundidee: Ein **Rezept** ist ein einzelner Verarbeitungsschritt (ein Craft-, Schmelz- oder Raffinier-Vorgang). Ein Rezept kann **beliebig viele Inputs und Outputs** haben. Wenn es für ein Item mehrere Wege gibt, sind das einfach mehrere Rezepte, die dasselbe Item ausgeben.

---

## Tab 1: `Items`

Jedes Item, das im Spiel vorkommt: Erze, Zwischenprodukte, Endprodukte und Nebenprodukte. Jedes Item genau einmal.

| Spalte | Pflicht | Beschreibung | Beispiel |
|---|---|---|---|
| `Name` | ✅ | Exakter Name wie im Spiel (Groß-/Kleinschreibung beachten!) | `Silicate Rock` |
| `Kategorie` | ✅ | Grobe Einordnung, siehe Liste unten | `Erz` |
| `Herkunft` | ✅ | Wie bekommt man es *ohne* Crafting? `Mining`, `Loot`, `Kauf`, `Salvage` oder leer (= nur craftbar) | `Mining` |
| `Fundort` | - | Wo man es abbaut/findet (Asteroidentyp, Region, Gegner …) | `Silikat-Asteroiden` |
| `Volumen` | - | Laderaum pro Stück (falls im Spiel angezeigt) | `0.1` |
| `Notiz` | - | Alles, was sonst noch wichtig ist | |

**Kategorien** (erweiterbar): `Erz`, `Salvage`, `Raffiniert`, `Komponente`, `Modul`, `Munition`, `Schiff`, `Sonstiges`

> Ein Item mit `Herkunft = Mining` gilt im Rechner als **Base-Material**. Dort hört die Auflösung des Rezeptbaums auf.

---

## Tab 2: `Anlagen`

Alle Orte bzw. Geräte, an denen etwas hergestellt wird.

| Spalte | Pflicht | Beschreibung | Beispiel |
|---|---|---|---|
| `Name` | ✅ | Name der Anlage wie im Spiel | `On Board Smelter` |
| `Typ` | ✅ | `Schmelze`, `Raffinerie`, `Fertigung`, `Recycling`, … | `Schmelze` |
| `Ort` | ✅ | `Schiff`, `Station` oder `Planet` | `Schiff` |
| `Standorte` | - | Konkrete Stationen/Systeme, wo es die Anlage gibt (mehrere mit `;` trennen) | `Alpha Station; Kepler Hub` |
| `Notiz` | - | z. B. benötigtes Schiffsmodul, Kosten pro Nutzung | |

---

## Tab 3: `Rezepte`

Ein Eintrag pro Verfahren (Kopfdaten).

| Spalte | Pflicht | Beschreibung | Beispiel |
|---|---|---|---|
| `Rezept-ID` | ✅ | Eindeutige Nummer, einfach hochzählen | `R001` |
| `Anlage` | ✅ | Name aus Tab `Anlagen` | `On Board Smelter` |
| `Dauer` | - | Dauer eines Durchlaufs in Sekunden | `60` |
| `Voraussetzung` | - | Blueprint, Skill, Ruf o. Ä., falls nötig | |
| `Notiz` | - | | |

---

## Tab 4: `Rezept-Zeilen`

Die Inputs und Outputs der Rezepte, **eine Zeile pro Item**.

| Spalte | Pflicht | Beschreibung | Beispiel |
|---|---|---|---|
| `Rezept-ID` | ✅ | Verweis auf Tab `Rezepte` | `R001` |
| `Richtung` | ✅ | `IN` (wird verbraucht) oder `OUT` (wird hergestellt) | `IN` |
| `Item` | ✅ | Name aus Tab `Items` | `Silicate Rock` |
| `Menge` | ✅ | Menge pro **einem** Durchlauf | `100` |
| `Chance` | - | Nur bei zufälligen Outputs: Wahrscheinlichkeit in %. Leer = immer (100 %) | `25` |

---

## Beispiel (Zahlen ausgedacht!)

**Rezepte**

| Rezept-ID | Anlage | Dauer | Voraussetzung | Notiz |
|---|---|---|---|---|
| R001 | On Board Smelter | 60 | | |
| R002 | Refinery | 120 | | |
| R003 | Refinery | 90 | | Large Scrap Parts, Weg 1 |
| R004 | Scrap Processor | 60 | | Large Scrap Parts, Weg 2 |

**Rezept-Zeilen**

| Rezept-ID | Richtung | Item | Menge | Chance |
|---|---|---|---|---|
| R001 | IN | Silicate Rock | 100 | |
| R001 | OUT | Silicone | 40 | |
| R001 | OUT | Oxygen | 25 | |
| R001 | OUT | ??? | 10 | |
| R001 | OUT | ??? | 5 | |
| R002 | IN | Iron-Nickel Ore | 100 | |
| R002 | OUT | Iron | 60 | |
| R002 | OUT | Nickel | 30 | |
| R003 | IN | Large Scrap Parts | 1 | |
| R003 | OUT | Iron | 20 | |
| R003 | OUT | Copper | 5 | |
| R004 | IN | Large Scrap Parts | 1 | |
| R004 | OUT | Iron | 15 | |
| R004 | OUT | Electronic Scrap | 2 | 50 |

Hier gibt es also drei Wege zu `Iron`: R002, R003 und R004. Der Rechner zeigt die Alternativen an und lässt dich wählen.

---

## Regeln & Tipps

1. **Namen müssen überall exakt gleich geschrieben sein.** Am besten richtest du in Google Sheets in den Spalten `Anlage` und `Item` ein **Dropdown** ein (Daten → Datenvalidierung → „Drop-down aus einem Bereich“ → `Items!A2:A` bzw. `Anlagen!A2:A`). Dann sind Tippfehler ausgeschlossen.
2. **Immer genau einen Durchlauf** aufschreiben, so wie das Spiel ihn anzeigt (z. B. „100 Ore → 60 Iron + 30 Nickel“). Hochrechnen macht der Rechner.
3. **Gleiches Verfahren an verschiedenen Anlagen mit unterschiedlichen Mengen** = getrennte Rezepte.
4. **Basiswerte notieren** (ohne Skill-/Modul-Boni). Falls Boni existieren, in `Notiz` vermerken.
5. Unbekanntes mit `?` eintragen, nicht weglassen. Dann sieht man später, was noch fehlt.
6. Komma oder Punkt bei Dezimalzahlen ist egal, das wird beim Import vereinheitlicht.

## Export

In Google Sheets: **Datei → Herunterladen → Microsoft Excel (.xlsx)** und die Datei in diesen Ordner legen. Daraus wird dann die `data/items.json` für die Website erzeugt.
