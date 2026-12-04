# Orbital Fabricator

Crafting calculator for [SpaceGame](https://space-game.gg). Pick an item and an amount, and Orbital Fabricator tells you:

- which base materials you need to mine, and how much,
- which intermediate products (pre-crafts) to make, in which order,
- where each step is smelted, refined or crafted,

taking your ship, modules and (later) skills into account.

> Fan project, not affiliated with the developers of SpaceGame. The game is in early alpha, so data may be incomplete or out of date.

## How it works

- **Frontend:** static HTML/CSS/JavaScript, hosted on GitHub Pages.
- **Data:** [Supabase](https://supabase.com) (PostgreSQL). Everyone can read; only team members listed as editors can change data. Every change is logged.

## Project structure

| Path | Content |
|---|---|
| `index.html`, `js/calc/` | Calculator with four tabs: Calculator (`app.js`; the calculation itself is in `engine.js`), Storage (`stock.js`), Ships (`ships.js`, overview of saved ships and fittings) and Fitter (`fitter.js`; the ship values with switched-on modules are computed in `fit-stats.js`). `shared.js` holds the state and small helpers, `sync.js` the account sync |
| `editor.html`, `js/editor/` | Data editor for the team (login required) |
| `js/account.js`, `js/account-ui.js` | Optional player login with Discord: login button, account menu, delete account. Players' own data lives in `player_settings`, `player_storages`, `player_ships` and `player_inventory` (migrations 008 and 009), visible only to themselves. The game's fixed storage places are game data in `storage_locations` |
| `privacy.html`, `js/privacy.js` | Privacy page (English and German) |
| `js/data.js`, `js/dom.js`, `css/common.css` | Shared by calculator and editor |
| `js/i18n.js`, `js/lang/` | Interface languages (English, German). Add a language by copying `js/lang/en.js` and registering it in `js/i18n.js`. German names of game data are stored in the database (`name_de`, editable in the editor) |
| `tools/import_spreadsheet.py` | Turns the team spreadsheet into a SQL import (`supabase/import/`) |
| `js/config.js` | Public Supabase URL and publishable key |
| `supabase/schema.sql` | Database schema, permissions and change log (run once) |
| `supabase/migrations/` | Later database changes, run in numeric order |
| `DATA_FORMAT.md` | Spreadsheet format used for collecting data in game |
| `OrbitalFabricator_Data.xlsx` | Empty spreadsheet template |

## Security note

Only the **publishable** Supabase key belongs in this repository. Never commit the secret / `service_role` key or the database password.
