<div align="center">

<img src="img/icon-1024.png" alt="Orbital Fabricator logo" width="150">

# Orbital Fabricator

**Crafting calculator and ship fitter for [SpaceGame](https://space-game.gg)**

Pick what you want to build. Orbital Fabricator tells you what to mine, what to smelt and craft,<br>
in which order and where - with your own ship and storage taken into account.

[![Open Orbital Fabricator](https://img.shields.io/badge/Open_Orbital_Fabricator-f2a541?style=for-the-badge)](https://naveeleal.github.io/Orbital-Fabricator/)

![English and Deutsch](https://img.shields.io/badge/English_%C2%B7_Deutsch-111a2d?style=flat-square)
![No login needed](https://img.shields.io/badge/No_login_needed-111a2d?style=flat-square)
![Works on phones](https://img.shields.io/badge/Works_on_phones-111a2d?style=flat-square)

<br>

<img src=".github/assets/screenshot-calculator.png" alt="The calculator: a plan for two Wiring Harness M II with what to mine, the materials needed and every production step" width="900">

</div>

## Features

### Calculator

- **From ore to the finished item:** what to mine, loot, salvage or buy, and every production step in the right order.
- **Fewer flights:** steps are grouped by facility, so you fly to each station as rarely as possible.
- **Materials needed:** how much of each material you need from your ore, and what is left over to process right away.
- **Your ship counts:** cargo hold and number of trips, the modules you have fitted, smelting on board (free) or at a station (more yield).
- **Share your plan:** copy a link that opens exactly this plan, or copy it as text for Discord. Tick off steps as you go.

### Storage

- Enter what you already have, in stations, your own hangars and the cargo holds of your ships.
- The calculator uses it first, and **Plan done** updates your storage afterwards.
- Paste a whole list at once instead of typing every item.

### Ships and fitter

<img src=".github/assets/screenshot-fitter.png" alt="The fitter: a Weasel with mining lasers, a railgun and an onboard smelter, with its values on the right" width="100%">

- A fitting window laid out like in the game: high slots on top, mid slots left, low slots at the bottom, wiring harness and drive on the right.
- Click a slot to fit a module. Switch modules on and off to see what can run at the same time.
- Values by category: CPU, power grid and wiring harness load, energy, firepower, defense, mining, navigation and targeting.
- Save a **ship** (its cargo counts as storage) or a **fitting** to try things out (its cargo does not).

### Public fittings

- Browse the fittings other players have published, search by fitting, ship type or author, and see all of a fitting's values.
- Copy any public fitting into your own fittings with one click and change it as you like - no login needed.
- Publish your own fittings under your display name (needs the Discord login), so players can find all your builds.

### For everyone

- **English and Deutsch**, including the names of all items.
- **No login needed.** Everything you enter stays in your browser.
- **Optional Discord login** to keep storage, ships and settings in sync on all your devices. See the [privacy page](https://naveeleal.github.io/Orbital-Fabricator/privacy.html).

## Game data

SpaceGame is in early alpha, so things change quickly. The data (items, recipes, modules, ships and their values) is collected in game by a small team and kept in a shared database. Team members change it in a web editor, and every change is logged.

**Found something wrong or missing?** [Open an issue](https://github.com/NaveeleaL/Orbital-Fabricator/issues/new/choose) - a screenshot from the game helps a lot. English or German is fine.

## How it works

| | |
|---|---|
| **Frontend** | Plain HTML, CSS and JavaScript modules, no build step, hosted on GitHub Pages |
| **Data** | [Supabase](https://supabase.com) (PostgreSQL). Everyone can read the game data, only team members listed as editors can change it, and every change is logged |
| **Player data** | Only with the optional Discord login: storage, ships and settings, visible only to the player. Fittings a player publishes and their display name are public |

<details>
<summary><b>Project structure</b></summary>

<br>

| Path | Content |
|---|---|
| `index.html`, `js/calc/` | The app with five tabs: Calculator (`app.js`; the calculation itself is in `engine.js`), Storage (`stock.js`), Ships (`ships.js`, overview of saved ships and fittings), Fitter (`fitter.js`; the ship values with switched-on modules are computed in `fit-stats.js`) and Public fittings (`public.js`, also publishing from the fitter). `shared.js` holds the state and small helpers, `sync.js` the account sync |
| `editor.html`, `js/editor/` | Data editor for the team (login required) |
| `js/account.js`, `js/account-ui.js` | Optional player login with Discord: login button, account menu, delete account. Players' own data lives in `player_settings`, `player_storages`, `player_ships` and `player_inventory`, visible only to themselves. Published fittings (`public_fittings`) and display names (`player_profiles`) can be read by everyone. The game's fixed storage places are game data in `storage_locations` |
| `privacy.html`, `js/privacy.js` | Privacy page (English and German) |
| `js/data.js`, `js/dom.js`, `css/common.css` | Shared by the app and the editor |
| `js/i18n.js`, `js/lang/` | Interface languages (English, German). Add a language by copying `js/lang/en.js` and registering it in `js/i18n.js`. German names of game data are stored in the database (`name_de`, editable in the editor) |
| `tools/import_spreadsheet.py` | Turns the team spreadsheet into a SQL import (`supabase/import/`) |
| `js/config.js` | Public Supabase URL and publishable key |
| `supabase/schema.sql` | Database schema, permissions and change log (run once) |
| `supabase/migrations/` | Later database changes, run in numeric order |
| `DATA_FORMAT.md` ([Deutsch](DATENFORMAT.md)) | Spreadsheet format used for collecting data in game |
| `OrbitalFabricator_Data.xlsx` | Empty spreadsheet template |

</details>

## Disclaimer and license

Orbital Fabricator is a free fan project and is not affiliated with SpaceGame or its developers MonkeyCab. Names and pictures from the game belong to their owners.

© 2026 Naveelea. All rights reserved. The source code is public so you can see how it works; please ask before reusing it.
