# Orbital Fabricator – Data Format

One Google Spreadsheet with **4 tabs** (sheets). The first row of each tab holds the column names exactly as listed here.

Core idea: a **recipe** is a single processing step (one crafting, smelting or refining run). A recipe can have **any number of inputs and outputs**. If there are several ways to get an item, each way is simply a separate recipe that produces that item.

---

## Tab 1: `Items`

Every item in the game: ores, intermediate products, end products and by-products. Each item exactly once.

| Column | Required | Description | Example |
|---|---|---|---|
| `Name` | ✅ | Exact in-game name (mind upper/lower case!) | `Silicate Rock` |
| `Category` | ✅ | Rough classification, see list below | `Ore` |
| `Source` | ✅ | How do you get it *without* crafting? `Mining`, `Loot`, `Buy`, `Salvage`, or empty (= craftable only) | `Mining` |
| `Location` | – | Where it is mined/found (asteroid type, region, enemy …) | `Silicate asteroids` |
| `Volume` | – | Cargo space per unit (if shown in game) | `0.1` |
| `Note` | – | Anything else that matters | |

**Categories** (can be extended): `Ore`, `Salvage`, `Refined`, `Component`, `Module`, `Ammo`, `Ship`, `Misc`

> An item with `Source = Mining` counts as a **base material** in the calculator. That is where the recipe tree stops resolving.

---

## Tab 2: `Facilities`

Every place or device where something is produced.

| Column | Required | Description | Example |
|---|---|---|---|
| `Name` | ✅ | In-game name of the facility | `On Board Smelter` |
| `Type` | ✅ | `Smelter`, `Refinery`, `Manufacturing`, `Recycling`, … | `Smelter` |
| `Place` | ✅ | `Ship`, `Station` or `Planet` | `Ship` |
| `Locations` | – | Specific stations/systems where the facility exists (separate multiple with `;`) | `Alpha Station; Kepler Hub` |
| `Note` | – | e.g. required ship module, cost per use | |

---

## Tab 3: `Recipes`

One entry per process (header data).

| Column | Required | Description | Example |
|---|---|---|---|
| `Recipe ID` | ✅ | Unique number, just count up | `R001` |
| `Facility` | ✅ | Name from the `Facilities` tab | `On Board Smelter` |
| `Yield %` | ✅ | How much of the material this recipe recovers, as shown in game, **without** skill/upgrade bonuses. Not a chance! | `70` |
| `Cost` | – | Credits per run, if the facility charges a fee | `50` |
| `Duration` | – | Duration of one run in seconds | `60` |
| `Requirement` | – | Blueprint, skill, reputation etc., if needed | |
| `Note` | – | | |

---

## Tab 4: `Recipe Lines`

The inputs and outputs of the recipes, **one row per item**.

| Column | Required | Description | Example |
|---|---|---|---|
| `Recipe ID` | ✅ | Reference to the `Recipes` tab | `R001` |
| `Direction` | ✅ | `IN` (consumed) or `OUT` (produced) | `IN` |
| `Item` | ✅ | Name from the `Items` tab | `Silicate Rock` |
| `Amount` | ✅ | Amount per **one** run, exactly as the game shows it | `100` |
| `Chance` | – | **Drop chance**, only for outputs that drop randomly (e.g. from scrap). Empty = always. This is **not** the yield – the yield goes into the `Recipes` tab. | `25` |

---

## Example (numbers made up!)

**Recipes**

| Recipe ID | Facility | Yield % | Cost | Duration | Requirement | Note |
|---|---|---|---|---|---|---|
| R001 | On Board Smelter | 70 | | 60 | | |
| R002 | Refinery | 90 | 50 | 120 | | |
| R003 | Refinery | 90 | 50 | 90 | | Large Scrap Parts, route 1 |
| R004 | Scrap Processor | 100 | | 60 | | Large Scrap Parts, route 2 |

**Recipe Lines**

| Recipe ID | Direction | Item | Amount | Chance |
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

So there are three ways to get `Iron`: R002, R003 and R004. The calculator shows the alternatives and lets you pick one.

The same process at a different facility is a separate recipe with its own yield, e.g. smelting Silicate Rock in the On Board Smelter (70 %) and in a station refinery for a fee (90 %).

---

## Rules & Tips

1. **Names must be spelled exactly the same everywhere.** Best set up a **dropdown** in Google Sheets for the `Facility` and `Item` columns (Data → Data validation → "Dropdown (from a range)" → `Items!A2:A` or `Facilities!A2:A`). That rules out typos.
2. **Always record exactly one run**, the way the game shows it (e.g. "100 Ore → 60 Iron + 30 Nickel"). The calculator does the scaling.
3. **Same process at different facilities with different amounts** = separate recipes.
4. **Record base values** (without skill/module bonuses). If bonuses exist, mention them in `Note`.
5. Enter unknown values as `?` instead of leaving them out. That way we can see later what is still missing.
6. Comma or dot for decimals doesn't matter; it gets normalized on import.

## Export

In Google Sheets: **File → Download → Microsoft Excel (.xlsx)** and put the file into the project folder. It is then imported once into the database. After that, all data is maintained in the web editor.
