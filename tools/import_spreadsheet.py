"""Turn the team's data spreadsheet into a SQL import script for Supabase.

Usage:
    python tools/import_spreadsheet.py SpaceGame_Crafting.xlsx supabase/import/001_spreadsheet.sql

The generated script is run once in the Supabase SQL Editor. It only ADDS
entries: anything that already exists (same name) is left untouched, so it is
safe to run again. Recipes are imported too, if the Recipes / Recipe Lines
tabs contain data.

Ships and module slots are parsed from the item notes, e.g.
    "Cargo hold: 250 m³; Max speed: 125 m/s; Tank: 150 E; Slots: High - 3; ..."
    "Mid - S; CPU: 8; Grid: 12"
"""

import re
import sys
from collections import Counter
from pathlib import Path

from openpyxl import load_workbook

# --------------------------------------------------------------------------
# reading
# --------------------------------------------------------------------------


def clean(v):
    """Trim text, collapse inner whitespace; empty -> None."""
    if v is None:
        return None
    if isinstance(v, str):
        v = re.sub(r"\s+", " ", v).strip()
        return v or None
    return v


def sheet_rows(wb, name):
    ws = wb[name]
    rows = list(ws.iter_rows(values_only=True))
    header = [clean(h) for h in rows[0]]
    out = []
    for i, r in enumerate(rows[1:], start=2):
        rec = {h: clean(v) for h, v in zip(header, r) if h}
        rec["_row"] = i
        out.append(rec)
    return out


def number(v, where, problems):
    """'1 m³' / '0,5' / 2 -> float; '?' / empty -> None."""
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    m = re.match(r"^\s*(\d+(?:[.,]\d+)?)", str(v))
    if not m:
        if str(v).strip() not in ("?", "m³", "m²"):
            problems.append(f"{where}: '{v}' is not a number, left empty")
        return None
    return float(m.group(1).replace(",", "."))


# --------------------------------------------------------------------------
# SQL helpers
# --------------------------------------------------------------------------


def q(v):
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return repr(int(v)) if float(v).is_integer() else repr(v)
    return "'" + str(v).replace("'", "''") + "'"


def values_block(rows):
    return ",\n".join("  (" + ", ".join(q(v) for v in r) + ")" for r in rows)


# --------------------------------------------------------------------------
# parsing of notes
# --------------------------------------------------------------------------

SHIP_STATS = {
    "cargo_capacity": r"Cargo hold:\s*([\d.,]+)",
    "max_speed": r"Max speed:\s*([\d.,]+)",
    "fuel_tank": r"Tank:\s*([\d.,]+)",
    "cpu": r"CPU:\s*([\d.,]+)",
    "power_grid": r"Grid:?\s*([\d.,]+)",
}
SLOT_RE = re.compile(r"\b(High|Mid|Low)\s*-\s*(\d+)")
MODULE_SLOT_RE = re.compile(r"^([A-Za-z ]+?)\s*-\s*([SML])\b")

NEW_STATS = [
    # key, name, unit, description, sort
    ("max_speed", "Max speed", "m/s", "Maximum ship speed", 6),
    ("fuel_tank", "Fuel tank", "E", "Fuel tank capacity", 7),
    ("cpu", "CPU", None, "CPU capacity of a ship", 8),
    ("power_grid", "Power grid", None, "Power grid capacity of a ship", 9),
]


def to_float(s):
    return float(s.replace(",", "."))


# --------------------------------------------------------------------------
# main
# --------------------------------------------------------------------------


def main(src, dst):
    wb = load_workbook(src, data_only=True)
    problems = []

    # ---- lists
    lists = sheet_rows(wb, "Lists")
    col = lambda name: [r[name] for r in lists if r.get(name)]
    categories, sources = col("Category"), col("Source")
    facility_types, places = col("Facility Type"), col("Place")

    # ---- items
    items = []
    for r in sheet_rows(wb, "Items"):
        if not r.get("Name"):
            if any(r.get(k) for k in ("Category", "Source", "Location", "Note")):
                problems.append(f"Items row {r['_row']}: has data but no name, skipped")
            continue
        where = f"Items row {r['_row']} ({r['Name']})"
        if r.get("Category") not in categories:
            problems.append(f"{where}: unknown category '{r.get('Category')}'")
        if r.get("Source") and r["Source"] not in sources:
            problems.append(f"{where}: unknown source '{r['Source']}'")
        items.append({
            "name": r["Name"],
            "category": r.get("Category"),
            "source": r.get("Source"),
            "location": r.get("Location"),
            "volume": number(r.get("Volume"), where, problems),
            "note": r.get("Note"),
        })

    dupes = [n for n, c in Counter(i["name"].lower() for i in items).items() if c > 1]
    for d in dupes:
        problems.append(f"Items: '{d}' appears more than once (only the first is imported)")

    # ---- facilities
    facilities = []
    for r in sheet_rows(wb, "Facilities"):
        if not r.get("Name"):
            continue
        where = f"Facilities row {r['_row']} ({r['Name']})"
        if r.get("Type") not in facility_types:
            problems.append(f"{where}: unknown type '{r.get('Type')}'")
        if r.get("Place") not in places:
            problems.append(f"{where}: unknown place '{r.get('Place')}'")
        facilities.append({k: r.get(c) for k, c in [
            ("name", "Name"), ("type", "Type"), ("place", "Place"), ("locations", "Locations"), ("note", "Note")]})
    facility_names = {f["name"].lower() for f in facilities}

    # ---- ships (items of category Ship)
    ships, ship_stats, ship_slots = [], [], []
    for it in items:
        if it["category"] != "Ship":
            continue
        note = it["note"] or ""
        ships.append({"name": it["name"], "note": note or None})
        for key, rx in SHIP_STATS.items():
            m = re.search(rx, note)
            if m:
                ship_stats.append((it["name"], key, to_float(m.group(1))))
            else:
                problems.append(f"Ship {it['name']}: no value for {key} found in note")
        for slot, count in SLOT_RE.findall(note):
            ship_slots.append((it["name"], slot, int(count)))

    # ---- modules (items of category Module)
    modules, slot_types = [], []
    for it in items:
        if it["category"] != "Module":
            continue
        m = MODULE_SLOT_RE.match(it["note"] or "")
        slot = m.group(1).strip().capitalize() if m else None
        if not m:
            problems.append(f"Module {it['name']}: slot type not found in note")
        modules.append({"name": it["name"], "slot_type": slot, "note": it["note"]})
    for s in ["High", "Mid", "Low"] + [m["slot_type"] for m in modules if m["slot_type"]]:
        if s not in slot_types:
            slot_types.append(s)

    # ---- recipes (optional)
    recipes = [r for r in sheet_rows(wb, "Recipes") if r.get("Recipe ID")]
    lines = [r for r in sheet_rows(wb, "Recipe Lines") if r.get("Recipe ID")]
    item_names = {i["name"].lower() for i in items}
    recipe_ids = {r["Recipe ID"] for r in recipes}
    for r in recipes:
        if r.get("Facility", "").lower() not in facility_names:
            problems.append(f"Recipes row {r['_row']}: unknown facility '{r.get('Facility')}'")
    for l in lines:
        if l["Recipe ID"] not in recipe_ids:
            problems.append(f"Recipe Lines row {l['_row']}: unknown recipe '{l['Recipe ID']}'")
        if (l.get("Item") or "").lower() not in item_names:
            problems.append(f"Recipe Lines row {l['_row']}: unknown item '{l.get('Item')}'")

    # ----------------------------------------------------------------------
    # SQL
    # ----------------------------------------------------------------------
    seen, unique_items = set(), []
    for it in items:
        if it["name"].lower() not in seen:
            seen.add(it["name"].lower())
            unique_items.append(it)

    out = [
        "-- Orbital Fabricator · spreadsheet import",
        f"-- Generated by tools/import_spreadsheet.py from {Path(src).name}",
        "-- Run once in Supabase: SQL Editor → New query → paste → Run.",
        "-- Only adds entries; existing names are left untouched (safe to re-run).",
        "",
        "begin;",
        "",
        "-- Lists",
        "insert into public.item_categories (name, sort) values",
        values_block([(c, i + 1) for i, c in enumerate(categories)]),
        "on conflict (name) do nothing;",
        "",
        "insert into public.item_sources (name, sort) values",
        values_block([(s, i + 1) for i, s in enumerate(sources)]),
        "on conflict (name) do nothing;",
        "",
        "insert into public.facility_types (name, sort) values",
        values_block([(t, i + 1) for i, t in enumerate(facility_types)]),
        "on conflict (name) do nothing;",
        "",
        "insert into public.facility_places (name, sort) values",
        values_block([(p, i + 1) for i, p in enumerate(places)]),
        "on conflict (name) do nothing;",
        "",
        "insert into public.slot_types (name, sort) values",
        values_block([(s, i + 1) for i, s in enumerate(slot_types)]),
        "on conflict (name) do nothing;",
        "",
        "insert into public.stats (key, name, unit, description, sort) values",
        values_block(NEW_STATS),
        "on conflict (key) do nothing;",
        "",
        f"-- Items ({len(unique_items)})",
        "insert into public.items (name, category, source, location, volume, note) values",
        values_block([(i["name"], i["category"], i["source"], i["location"], i["volume"], i["note"]) for i in unique_items]),
        "on conflict (name) do nothing;",
        "",
        f"-- Facilities ({len(facilities)})",
        "insert into public.facilities (name, type, place, locations, note) values",
        values_block([(f["name"], f["type"], f["place"], f["locations"], f["note"]) for f in facilities]),
        "on conflict (name) do nothing;",
        "",
        f"-- Ships ({len(ships)})",
        "insert into public.ships (name, note) values",
        values_block([(s["name"], s["note"]) for s in ships]),
        "on conflict (name) do nothing;",
        "",
        "insert into public.ship_stats (ship_id, stat_key, value)",
        "select s.id, v.stat_key, v.value from (values",
        values_block(ship_stats),
        ") as v(ship_name, stat_key, value)",
        "join public.ships s on s.name = v.ship_name",
        "on conflict (ship_id, stat_key) do nothing;",
        "",
        "insert into public.ship_slots (ship_id, slot_type, count)",
        "select s.id, v.slot_type, v.count from (values",
        values_block(ship_slots),
        ") as v(ship_name, slot_type, count)",
        "join public.ships s on s.name = v.ship_name",
        "on conflict (ship_id, slot_type) do nothing;",
        "",
        f"-- Modules ({len(modules)})",
        "insert into public.modules (name, slot_type, note) values",
        values_block([(m["name"], m["slot_type"], m["note"]) for m in modules]),
        "on conflict (name) do nothing;",
    ]

    if recipes:
        out += [
            "",
            f"-- Recipes ({len(recipes)})",
            "insert into public.recipes (code, facility_id, cost_credits, duration_s, requirement, note)",
            "select v.code, f.id, v.cost, v.duration, v.requirement, v.note from (values",
            values_block([(r["Recipe ID"], r.get("Facility"), number(r.get("Cost"), "cost", problems),
                           number(r.get("Duration"), "duration", problems), r.get("Requirement"), r.get("Note"))
                          for r in recipes]),
            ") as v(code, facility, cost, duration, requirement, note)",
            "join public.facilities f on lower(f.name) = lower(v.facility)",
            "on conflict (code) do nothing;",
            "",
            "insert into public.recipe_lines (recipe_id, direction, item_id, amount, chance)",
            "select r.id, v.direction, i.id, v.amount, v.chance from (values",
            values_block([(l["Recipe ID"], l.get("Direction"), l.get("Item"),
                           number(l.get("Amount"), "amount", problems), number(l.get("Chance"), "chance", problems))
                          for l in lines]),
            ") as v(code, direction, item, amount, chance)",
            "join public.recipes r on r.code = v.code",
            "join public.items i on lower(i.name) = lower(v.item)",
            "on conflict (recipe_id, direction, item_id) do nothing;",
        ]

    out += ["", "commit;", ""]
    Path(dst).parent.mkdir(parents=True, exist_ok=True)
    Path(dst).write_text("\n".join(out), encoding="utf-8")

    print(f"items {len(unique_items)}, facilities {len(facilities)}, ships {len(ships)} "
          f"({len(ship_stats)} stats, {len(ship_slots)} slots), modules {len(modules)}, "
          f"slot types {slot_types}, recipes {len(recipes)}, recipe lines {len(lines)}")
    print(f"written: {dst}")
    print(f"\n{len(problems)} problem(s):" if problems else "\nno problems found")
    for p in problems:
        print(" -", p)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
