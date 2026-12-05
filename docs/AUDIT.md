# SpaceDream — systems audit (0.14.10)

Step 1 of the owner's "big shake-up" (2026-12-05): an inventory of every skill, stat, tag, item kind, category, slot,
ship module, room, activity, resource, dice modifier and state parameter. For each one it lists where it comes from,
where it is used, and whether it makes the player choose. Step 2, the proposal, is at the end. Nothing in the game was
changed for this document.

**Feature freeze while the audit and the rework run.** No new mechanics, categories or slots. Bug fixes from the owner's
queue are fine.

**How it was made:**
- **Code walk.** Every table in `src/logic.js`, with every place that reads it located by enclosing function (a scratch
  tool, `where.js`).
- **Pace simulation.** `tools/sim.js` plays 6 seeds × 2.5 h of game time with the real game functions as an attentive
  captain:
  - flies, scans and drills, sells;
  - buys upgrades, rooms, kits and a gift a day;
  - takes contracts, crafts a thing at every visit, wears gear or gives it to her;
  - does one activity a visit, searches wrecks, goes on sorties, fights.

  Model off, 18+ on. It runs on an instrumented copy of `logic.js` that counts the dice checks per skill and the calls of
  each function. It counts only real fights, not the odds simulations.

**Legend:**
- **Use columns:** ⚓ ship fight · 🚶 fight on foot · 🛰 sortie / wreck · 🌌 outside fights (travel, drilling, trade,
  workbench, contracts, POIs) · ❤ relationship / her · 🤖 model prompt.
- **Flags:**
  - **DEAD:** has a source, no use.
  - **ONCE:** 1–2 uses.
  - **DUP:** does the same as another element.
  - **END:** a resource with nowhere to spend it.
  - **PASSIVE:** never makes the player choose.
  - **BLOAT:** many variants with no difference in play.
  - **OK:** none of these.

---

## 1. The captain's skills (`SKILL`, 1–100, `state.prog`)

Skills grow by practice under risk: a check with ≥ 95 % odds teaches nothing. There is a daily cap of 3 levels per skill.
Gear adds points (`skillEff`).

| Skill | Grows from | ⚓ | 🚶 | 🛰 | 🌌 | Places | Sim: checks / level after 2.5 h | Flags |
|---|---|---|---|---|---|---|---|---|
| Mining | drill cycles (`finishDrill`) | — | — | — | drill yield, bursts | **1** | **174 checks → 5→6** | **ONCE** (drilling only); also **barely grows**: careful drilling is a "sure thing", so 174 rolls taught one level |
| Piloting | travel, nebula steer / skim, lair sneak, ship fight moves | moves, flee, evade | — | breach hazard | fuel per flight, nebula, debris detour, lair sneak | 8 | 13 / 5→8 | OK outside, nothing on foot |
| Trade | selling, contracts | — | — | — | sell / buy prices, contract pay | 5 (one system) | 0 rolls (practice on sale) / →18 | **PASSIVE**: never rolled, never chosen; no fight use |
| Craftsmanship | workbench | — | — | — | workbench only | **1 system** | 37 / →14 | **ONCE** (one system) |
| Tech | salvage, debris, consoles, grenades, sortie hazards | — (her Tech does ship repairs) | consoles, grenades | panel / fire hazards, salvage | debris picking | 6 | 21 / →10 | OK, but nothing in the ship fight |
| Perception | sensors, POI spotting, probe, foot "read the room", deck hazard | — | read the room | buckled-deck hazard | sense radius, POIs, probe, scan | 6 | **4.5 / →10** | **PASSIVE in practice**: mostly radius numbers, rarely rolled |
| Shooting | ship guns, guns on foot | every shot | guns | — | — | 3 | 161 / →22 | OK in fights, nothing outside |
| Melee | foot strikes, forcing doors, gym | — | blades, fists | jammed door | gym (`train`) | 4 | 74 / →20 | OK on foot, nothing in the ship fight |

**Knacks (`PERK`, 15; pools by skill):**
- The generic four (focus, keen, steady, second) work everywhere the skill rolls.
- Each of the other 11 is a single effect in one system: rich / thrifty / haggler / bargain / broker / ledger / quick /
  careful / farsight / marksman / brawler.
- Sim: 0–1 knack per run in 2.5 h, because the first tier is level 25.
- Flags: **PASSIVE** (flat bonuses), but fine as rewards. They shrink with the skill merge below.

## 2. Her skills — two parallel systems

| Element | Where | Grows from | Used by | Places | Flags |
|---|---|---|---|---|---|
| `companion.prog` Drones 1–100 | ship fight, foot, sortie | her practice in fights and sorties | jam / drones in the ship fight, foot `shield` / `mark`, sortie drone / hazards | ~8 | OK |
| `companion.prog` Tech 1–100 | ship fight, foot, sortie | same | scan / repair in the ship fight, foot `patch`, sortie hazards | ~8 | OK |
| `together.skills.drones` 0–5 (`HER_SKILL`) | activities | "Fix her drones" activity, probe uses | `crewHelp` +0.01 / level, probe, nebula steer; **the start value** of Drones 1–100 | 5 | **DUP** of Drones 1–100 |
| `together.skills.speed` 0–5 | Speed card game | Speed games | her card pace only | **1** | **ONCE** (fine as a minigame setting, not a "skill") |

## 3. Her help (`crewHelp`) — the hub

Trust 70 % + energy 30 % − stress + drone parts + the drone project + Drones 0–5 + work clothes. It is read in about 17
places: drilling risk, scans, wreck search, probe, nebula, craft bonus, fight odds, pirate talk, encounter preferences,
ship-fight mods, sortie her rolls.

Flag: **OK, the strongest cross-system value in the game.** Its drone sources overlap (parts + project + Drones 0–5 +
Drones 1–100), see §2.

## 4. Stats of things (`STAT`, `itemStats`, `gearStats`)

| Stat | Sources (via `TAG_STAT` × quality × rarity) | ⚓ | 🚶 | 🛰 | 🌌 | Places | Sim (captain's gear at 2.5 h) | Flags |
|---|---|---|---|---|---|---|---|---|
| Armour | metal, leather, sturdy; kinds armor / shield / helmet / gloves / pack / outerwear | — | foot defence | hazard damage (`hurtCap`) | drilling burst | 3 | 5.3 | OK (no ship fight) |
| Power | metal, conductive, energy; weapons, tool | — | weapon damage | — | — | **1** | 6.2 | **ONCE** |
| Aim | crystal, tech; gun, ring, bracelet | — | hit bonus | — | — | **1** | 1.2 | **ONCE**, **DUP** of Shooting points |
| Crit | crystal, gem; jewellery, weapons | — | crit range | — | — | **1** | 0.2 | **ONCE**, practically DEAD (0.2 on average) |
| Dodge | leather, fabric, flexible, silk; shoes, armor, gloves, belt | — | foe hit chance | — | — | **1** | 2.0 | **ONCE** |
| Air | water (ice), helmet, pack | — | — | suit air | — | **1** | 2.3 | **ONCE** |
| Pockets | belt (3) | — | kits per fight | — | — | **1** | 1.0 | **ONCE** |
| Skill points (mining, tech, craft, perception, piloting, trade) | tool, gloves, ring, amulet, headwear, jewellery | via skills | via skills | via skills | via skills | as the skill | tech 11.5, mining 2.8 | OK (they ride on skills) |
| Damage type (blade / blunt / kinetic / energy) | weapon materials | — | text only | — | — | 0 effects | — | **DEAD** (shown, no effect) |

**Also:**
- `GEAR` (0.8.1 tag effects) is a second, older gear system working by tags, not stats:
  - her `armour` → shorter injury, less fight stress;
  - her `work` → +3 % help;
  - captain `armour` → softer burst;
  - captain `work` → faster drilling.

  It overlaps the Armour stat. Flag: **DUP**.
- Item **quality** (q 1–3) feeds stats, craft, her taste, orders, price. OK.
- Item **condition** (cond 10–100) feeds only the price and the craft value, and wear knocks it. It is never a choice.
  Flags: **PASSIVE**, **DUP** of quality.
- **Rarity** (5 steps) feeds price, stats +10 % / step, taste, cosiness, craft. Epic / legendary come only from luminite
  / fog pearl. OK.

## 5. Material tags (21)

Columns: what gives the tag · workbench categories that ask for it · stat (`TAG_STAT`) · other uses (stations, activities,
wishes, outpost).

| Tag | Materials | Workbench needs | Stat | Other | Flags |
|---|---|---|---|---|---|
| metal | ferrite, cobalt, scrap, servo, iridium | 17 cats | armour, power | agri / tech stations buy; drones activity; 2 projects | OK |
| fabric | synthcloth, silk, lace | 17 | dodge | — | OK |
| leather | leather | 13 | armour, dodge | — | OK |
| crystal | crystal ore, luminite | 9 | crit, aim | tech station buys | OK (but its stats are the weak ones) |
| gem | fog pearl | 8 | crit, trade | — | OK (one material, very rare) |
| soft | polymer, synthcloth, silk, lace | 7 (underwear, dress, nightwear, toy) | — | — | OK |
| flexible | polymer | 7 | dodge, mining | — | OK |
| tech | electronics, servo, datalog, powercell | 4 | tech, aim | mining / agri stations buy; drones activity; wish `tag:tech` | OK |
| conductive | electronics, iridium, powercell | 1 (lamp) | power, tech | tech station buys | ONCE at the bench |
| glowing | luminite, fog pearl | 1 (lamp) | perception | cosiness | ONCE |
| plant | seeds | 1 (planter) | — | garden, project, mining station | OK (small) |
| food | spices | 1 (treat) | — | cook, outpost need, wish, mining station | OK |
| data | datalog | 0 | perception, piloting | `read` activity | ONCE |
| energy | powercell | 0 | power | — | **ONCE** (stat only) |
| water | ice | 0 | air | — | **ONCE** |
| silk | silk | 0 | dodge | — | **DUP** of fabric (silk also carries fabric) |
| romantic | silk | 0 | — | her taste / `DRESS` date | ONCE (style word) |
| explicit | lace | 0 | — | 18+ marker | marker (OK as a layer marker) |
| organic | spices, seeds | 0 | — | — | **DEAD** |
| ice | ice | 0 | — | — | **DEAD** as a tag (the ore key is what is used) |
| ore | all ores | 0 | — | — | marker (kind already says it) |

## 6. Materials (goods) and their flow — sim, per 2.5 h run

| Material | Comes from | Goes to | Flags |
|---|---|---|---|
| Ore ×4 (ice, ferrite, cobalt, crystal) | drilling (~1100 units / run) | **sold: 99.8 %**; the workbench only if kept (`keep`); ice also greenhouse / shower / outpost | Ferrite / cobalt **END** in practice: ore = credits. Ice OK |
| Scrap | ship fights 53, foot 17, wrecks 20 | **sold 75**, craft 11 | **END** (cheapest, most common, mostly sold) |
| Electronics | fights 20, wrecks 7 | sold 16, craft 9 | OK |
| Servo | fights 17 | craft 8, sold 7 | DUP-ish with electronics (both tech) |
| Leather | fights 20 | craft 10, sold 8 | OK |
| Polymer | wrecks 6 | craft 4 | OK |
| Synthcloth | wrecks / distress 4.5 | craft 4 | OK |
| Silk / lace | distress / stations ~1 | craft ~1 | rare in play |
| Spices | distress / wrecks 9 | cook 6, craft 1 | OK |
| Seeds | distress 4.5 | craft 2, sold 1 | ONCE (planter + garden, which needs a room) |
| Iridium | unstable rock 12.5, fights 5 | craft 8.5, sold 5.7 | OK |
| Luminite | drill 1.8 | craft 0.5 | OK (rare) |
| Datalog | salvage / sortie 5 | craft 3.5, read | OK |
| Power cell | fights / salvage 5 | craft 3.7 | OK |
| Fog pearl | 0.2 | — | rare by design |

**Money:**
- **In:** ore 9 240 · ship-fight loot 2 150 · materials sold 1 600 · foot 550 · distress 360 · contracts 340 · wrecks 200
  · outpost 30.
- **Out:** upgrades 6 130 · repair 2 180 · fuel 1 960 · gifts 1 120 · rooms 700 · rest 420 · kits 94 · craft 80.
- **Credits are spent across many systems (OK).** Contracts pay little next to ore. The outpost is almost unused.

## 7. Item kinds, workbench categories, slots

**Kinds (10):**
- **Main kinds:**
  - ore, material, gift, consumable, kit, decor, gadget, clothing, accessory, armor, weapon, toy, cargo.
  - Each has its own behaviour (store, gifts, wear, decor). OK.
- **Shop gifts (`ITEMS`, 6):** snacks, coffee (energy), sci-fi novel, film (both "books": **DUP**, same tags and effect,
  slightly different numbers), drone mod kit, vinyl.
- **Belt kits (3):** medkit, stim, grenade.
  - Used on foot only. Sim: bought ~2 per run, used ~0 (the medkit only fires when hurt).
  - Flag: **ONCE**. A medkit outside a fight does nothing.

**Workbench categories (38, 6 of them 18+):**

| Group | Categories | Game effect | Flags |
|---|---|---|---|
| Fight gear | melee, gun, shield, armor, helmet, gloves, pack, belt, tool | stats on foot / sortie / drilling | OK, but their stats work only on foot (§4) |
| Jewellery | jewelry, ring, amulet, earrings, bracelet, piercing | skill / crit / aim points; gifts, taste | **BLOAT**: `jewelry` (generic accessory slot) duplicates the five specific ones; stats are the weak ones |
| Clothes for her | top, bottom, dress, shoes, outerwear, headwear, legwear, bra, panties | gifts, taste, `DRESS`, pictures, strip | conscious cosmetic layer, OK |
| 18+ | lingerie, nightwear, nipplepierce, intimatepierce, toy | 18+ layer | `lingerie` **DUP** of bra + panties since 0.14.1 |
| Decor | decor, lamp, planter, sculpture | cosiness (stress drain), orders | **BLOAT**: four categories, one number (cosiness ±1 by tag). The stress drain is **PASSIVE** |
| Gadgets | musicbox, droneparts | musicbox: music activities without a record; droneparts: her help +2 % / quality | OK (each does one thing) |
| Food | treat | gift: energy | OK |

**Slots (26):**

| Slots | Effect | Flags |
|---|---|---|
| suit, helmet, hands, back, belt, weapon, offhand, tool, ring, ring2 | stats (foot / sortie / drilling) | OK; `offhand` is shield only |
| head, ears, neck, wrist, outer, top, bottom, legs, feet | her look, taste, strip order, pictures; some carry stats for the captain | cosmetic layer OK |
| bra, panties, nipples, intimate, piercing | 18+ / intimate layer | conscious layer OK |
| face | **no source**: no category makes a face thing (only words like "glasses" in a found thing's text) | **DEAD** |
| accessory | the old generic jewellery slot (`jewelry`) | **DUP** of the specific jewellery slots |

## 8. Ship modules and abilities

| Upgrade | ⚓ | 🌌 | Places | Flags |
|---|---|---|---|---|
| Engine | +engine, flee odds, afterburner | speed, fuel | 4 | OK |
| Shields | shield, overcharge | — | 2 (ship fight only) | ONCE system, but fights are frequent; OK |
| Weapon | damage, aimed, overload | — | 3 (ship fight only) | same |
| Hull armor | max hull, patch | max hull everywhere | 3 | OK |
| Hold | — | cargo | 1 | PASSIVE (an always-buy) |
| Drill | ram | drill time, yield | 3 | OK |
| Scanner | analyze | scan time / fuel, sense radius | 4 | OK |

**Abilities in the ship fight (sim, auto play, per run):**
- **Used:** aimed 52, pincer 19, shields 17, overload 14.
- **Almost never:** brace 0.7, patch 0.2.
- **Never:** afterburner, overcharge, ram, analyze.

Auto play is not the player, but these four are never the best pick for the auto rule. Check with the owner's own play.
Flag: possibly **PASSIVE**.

**Power distribution (4 units):** a real choice. OK.

## 9. Rooms (`ROOM_UPGRADES`, 8)

| Room | Opens / changes | Places | Flags |
|---|---|---|---|
| Med bay | her injury ×0.5, body regen ×2, `tend` | 9 | OK |
| Music corner | `dance`, music stronger | 3 | OK (small) |
| Greenhouse | `garden` (+spices), garden project | 4 | OK (small) |
| Bar | `drink`, tipsy system | 2 + the tipsy layer | OK (relationship layer) |
| Gym | `train`: rest ×1.5, melee practice | 2 | OK |
| Dome | `stars` while docked, a bit more | 2 | **ONCE**, weak |
| Shower (18+) | one activity | 1 | ONCE (18+ layer) |
| Zero-g bay (18+) | one activity | 1 | ONCE (18+ layer) |

Sim: rooms are bought late (100–130 min) or never. Upgrades come first, and rooms cost 200–450.

## 10. Activities (18 + 9 "make love here" copies + 3 projects = 30 entries)

| Group | Activities | Distinct effect | Flags |
|---|---|---|---|
| Calm / affinity | coffee, music, read, stars, nebula, drink, dance, cards | each: stress −6..−12, affinity +1; differences are needs (room, item), best watch, stars / nebula / dance give intimacy +1; read writes a fact; drink → tipsy | **BLOAT** in numbers, but flavour of the relationship layer. `stars` and `nebula` are the same act in two places (**DUP**) |
| Work-ish | cook (food → energy), drones (metal / tech → trust, her Drones 0–5), garden (seeds + ice → spices), tend (heals), train (melee, rest) | each does something unique | OK |
| Close / 18+ | cuddle, massage, night, love, tryon, strip, shower, zerog | the intimacy ladder by check size | OK as a layer |
| `love_<room>` ×9 | the same act in nine rooms | none | **BLOAT** (one activity with a room choice would do) |
| Projects ×3 | drone, record player, garden | one-time results | OK |

Sim (bot, per run): coffee 16, drones 10, read 7, cook 6, music 6, drink 1, dance 0.7, stars 0.5, tend 0.2. The bot picks
the likeliest yes. Coffee wins because it is the easiest roll and the cheapest.

## 11. Resources and currencies

| Resource | In | Out | Flags |
|---|---|---|---|
| Credits | ore, loot sales, contracts, fights, distress | upgrades, repair, fuel, gifts, rooms, rest, kits, outpost | OK (the main loop) |
| Fuel | stations, outpost (×3 price) | flights, jumps, drill, scans, flee | OK |
| Ship oxygen | refills docked | time away | OK (a timer) |
| Suit air | per sortie (60 + gear) | sortie moves | OK, sortie-only by design |
| Hull | repair | everything | OK |
| Captain's health / wound | regen | foot, sortie, hazards | OK |
| Cargo space / locker (20) | upgrades | everything | OK (constraints) |
| Contract standing | contracts | board quality, pay | ONCE (one system) |
| NPC attitude | contracts | pay, talk | ONCE |
| Cosiness | decor | stress drain over time | **PASSIVE** |
| Market saturation | selling | prices | OK |

## 12. Dice modifiers (`resolveAttempt`: her rolls; `check`: the captain's)

- **Her rolls (15):**
  - relationship (stat-weighted), stage (intimacy), energy < 30 (−2), stress > 60 / 80 (−2 / −4), mood (±);
  - gift warmth (+1), trouble (−2), tipsy / merry (+1 / +2), hangover (−1), in the moment (+6);
  - light (ease), loves it (+2), repeat pressure (−3 per step), pushing elsewhere (−1).

  All are computed by the game from events and shown on the roll line. OK. Several of them (mood, gift, trouble,
  hangover) are small ±1–2: real but quiet.
- **The captain's:** skill / 10, focus (+2), gear skill points, her help (craft +1 / +2), circumstances per action (cover,
  scan, stim, room effects, her mark). OK.

## 13. State parameters

| Parameter | Moved by | Read by | Places | Flags |
|---|---|---|---|---|
| Her energy | time, activities, food, rest, fights | checks, `crewHelp`, wants, Speed pace, activities | ~20 | OK |
| Her stress | events, fights, decor, activities, refusal | checks, `crewHelp`, wants, fight orders, refusal | ~20 | OK |
| Tipsy (her / captain) | bar drinks | checks, consent line, activities, photos, events, wardrobe keys | ~15 | OK (relationship layer) |
| Her injury | lost fights | energy cap, activities, foot fight presence, sortie | ~10 | OK |
| Captain's health / wound | foot, sortie, hazards | foot, sortie | ~8 | OK |
| Pressure (per goal) | pushing asks | her checks only | 1 system | by design (anti-siege) |
| Cosiness | decor | stress drain | 1 | PASSIVE |
| Fit (gym) | train | rest ×1.5 | 1 | ONCE |
| Rituals | repeated activities | a small bonus | 1 system | PASSIVE |

## 14. Relationship (trust / affinity / intimacy, stages)

- **Trust:** `crewHelp`, orders, pincer, risk checks, stages, cabin offer.
- **Affinity:** requests, comfort, stages.
- **Intimacy:** intimacy checks, stages.

**Sim:** after 2.5 h all 6 runs are at **friends**, with trust 72–100 and affinity 75–100 but **intimacy 14–22**.
- Intimacy grows only from close activities and words, and the bot does no words.
- A real player who talks moves it faster. Still, it is the slow stat: everything else saturates long before it.

## 15. Bugs found by the audit

1. **The "Fix her drones together" activity eats any metal / tech thing (`findFor`).**
   - It is not limited to materials: it takes the captain's worn amulet, ring, gloves, helmet, gun, tools, decor,
     sculptures.
   - Sim: crafted rings, tools, decor and sculptures were consumed by it.
   - It should take only `material` items, never worn, unique or crate things.
   - Fix: allowed (a bug), part of the rework's first step.
2. **Mining barely grows.** Careful drilling is a ≥ 95 % "sure thing", so it teaches nothing: 174 rolls, +1 level in
   2.5 h. Not a crash, but the skill is effectively frozen.

## 16. Rules only in logic: is the UI clean?

**CLAUDE.md says:**
- `logic.js` is "game rules, no UI, no AI";
- `companion.js` has "No DOM";
- "keep logic out of the UI and the model".

**Not written in so many words:** "UI files only show and call". Proposed wording for the rework (one line under Core
principles):
> Game rules live only in `src/logic.js` and `src/companion.js` (no DOM). `src/index.html` and `src/ui-companion.js`
> only show state and call those functions: no rule, number or decision of the game in the UI.

**What the scan found** (state writes, randomness, game numbers in the UI files):
- **No direct writes to game state from the UI.** All changes go through `SD.*` calls.
- **Small leaks:**
  - the refuel / repair cost preview is computed in `index.html` from `SD.CFG` (`fuelNeed`, `hullNeed`), where it
    should be a logic view;
  - foe "nerve" pips (`index.html` `nerve`, UI rounding of morale);
  - the order of the chat flow in `ui-companion.js`: classifier result → which logic call (`onWear`, `onActivity`,
    `onCourse`, attempt → `resolveAttempt` / `commitAttempt`). That is game orchestration and would have to be
    rewritten for Unity. It should move to `companion.js` as one function, `chatTurn`, that returns the logic calls to
    make.
- **The Speed card game runs its real-time loop in the UI**, but every rule (delay, her turn, flip) is a logic call.
  Fine.
- **Picture, photo and journal code** is UI and companion by design (no game rules).

---

# Step 2 — the proposal (approved by the owner 2026-12-05, with these decisions)

- **Combat:** Shooting and Melee merge into one skill, Combat. Yes.
- **Air:** stays a sortie-only stat (the sortie's clock). Yes.
- **The calm activities** stay as the relationship's flavour; each gets one clear distinct effect. Yes.
- **Speechcraft:** the new name of Trade / Talk (uk «Красномовство», ru «Красноречие»).
- **Never merge two kinds of clothing into one slot.** Jewellery, top, bottom, underwear, legs, feet, head, face and so on
  are all worn at the same time. Only duplicate categories go.
- **New item type «Other» (kind `other`).**
  - It takes everything that fits no category: a workbench idea that fits nothing is made as Other instead of being
    refused, and small finds of that kind come from loot.
  - It is never worn. It can be kept, given, sold, thrown away or placed as decor.
  - It has no stats. What it is made of gives its tags, and her taste reads them as with any gift.
  - The model only names it.

**Goal:** fewer entities, each working in several places. Every skill and stat counts in the ship fight, on foot and
outside fights. Every material has several ways to be spent. Slots and categories stay only where they make a
difference in play or in the relationship. Her cosmetics and 18+ are a conscious layer, but without duplicates.

## A. The captain's skills: 8 → 5

| New skill | From | ⚓ ship fight | 🚶 on foot | 🛰 sortie | 🌌 outside |
|---|---|---|---|---|---|
| **Piloting** | piloting | maneuvers, flee, evade (as now) | **footwork:** dodge bonus, taking cover, changing rows | breach hazard | fuel, nebula, debris, lair sneak |
| **Combat** | shooting + melee | ship guns (as now) | guns and blades (the weapon decides) | forcing doors, storming rooms | gym, intimidation in a toll / talk |
| **Engineering** | craft + tech | **damage control:** captain's patch / power surge (new action on the existing repair rule, not a new system) | consoles, grenades, medkits | panel / fire hazards, salvage | the workbench, repair price, debris picking |
| **Survey** | mining + perception | **reading the foe:** intent and weak spots (crit chance, today only her scan) | reading the room, weak spots | deck hazard, finding loot | sensors, scans, drilling yield / bursts / veins, probe |
| **Speechcraft** | trade | **hail:** the existing "talk" option rolls Speechcraft, not only her help; foes break off earlier | **demand surrender:** a morale hit on a check | bluffing scavengers / alarm | prices, contracts, NPCs, toll, outpost |

**Notes:**
- **Mining fix inside Survey:** every drill cycle on unstable rock, and every rich-vein read, is a real roll. Careful
  drilling stays safe but reads the rock: a small check for an extra unit, so it teaches.
- **Knacks:**
  - pools merge: 15 → 12 knacks over 5 skills (thrifty, haggler + bargain → one "Haggler", broker + ledger → "Broker",
    rich, quick, careful, farsight, marksman + brawler → "Killer instinct");
  - the generic four stay.
- **Save migration:**
  - each merged skill takes the higher of the two levels plus a quarter of the lower, capped by its tier;
  - knacks map to their new ones; a knack with no equivalent becomes a free knack offer.

## B. Her skills: one system

- **Drones and Tech (1–100) stay.** `together.skills.drones` (0–5) is folded in: the "Fix her drones" activity gives
  Drones practice instead.
- **Speed (cards)** stops being shown as a skill. It stays as the card game's hidden pace.
- **Migration:** Drones += 4 per old level, as at 0.12.3.

## C. Stats of things: 7 → 4 stats + skill points

| Keep | ⚓ | 🚶 | 🛰 | 🌌 |
|---|---|---|---|---|
| **Armour** | **boarding / hull breach damage to the crew** (the boarded loss) | defence | hazard damage | drilling burst; replaces the `GEAR` `armour` tag effects |
| **Power** | the drill-ram hits harder (a tool or weapon with Power) | weapon damage | forcing doors, breaking crates | drilling speed (a tool with Power) |
| **Dodge** | a small mod to evade, with Piloting | foe hit chance | a dodge before a hazard hurts | — |
| **Air** | — | — | suit air | less oxygen lost in a nebula skim |

Air stays the one stat with no fight use: it is the sortie's clock by design. The owner decides whether that is fine.

- **Drop Aim and Crit as stats.** Crystal, gem, tech and rings now give **skill points** instead (Combat, Survey). Weak
  spots and crits come from Survey, so the meaning stays.
- **Pockets stay** (belt): with kits usable in sorties too (D).
- **Drop the damage type text**, or give it one effect (blade vs armoured brute). Proposal: drop it.
- **Drop item condition (cond)** as a separate number. It folds into quality for materials. Migration: price kept by
  adjusting value.
- **`GEAR` tag effects** become stat-based: Armour and the `work` style. The two lines (her armour, his armour) go.

## D. Kits

- **Medkit:** also heals the captain and her outside a fight (wound / injury time −50 %). Also usable in sorties.
- **Stim:** also in sorties: +2 to the next 3 rolls.
- **Grenade:** also in sorties, on a hazard (blast the jammed door / fire) and against scavengers.

**Result:** three uses each (foot, sortie, outside).

## E. Materials and tags

- **Tags 21 → 14.** Drop: organic (dead), ice (the ore key is used), silk-as-tag (fabric covers it, silk keeps
  `romantic`), energy → conductive, water → a material property for Air only via ice, data → tech.
- **Scrap gets two sinks:**
  - **hull repair:** 1 scrap = 3 hull at a station, or in space with Engineering;
  - **ammo / patch** for the ship fight's emergency patch.

  It stops being a sell-only dead end.
- **Ore at the workbench:**
  - ferrite / cobalt count as metal and crystal ore as crystal (they already carry the tags);
  - the bench shows ore from the hold directly, so drilling feeds crafting without the `keep` detour.
- **Servo + electronics:** keep both, but servo becomes the drone / gadget part (drone parts, gun, tool), electronics the
  conductive part (lamp, ammo).
- **Seeds / spices:** spices also go to the outpost and treats (as now). Seeds also count as a gift for her (plant
  wish). No new system.

## F. Workbench categories and slots

- **Jewellery:**
  - drop the generic `jewelry` category and the `accessory` slot;
  - old jewelry things migrate to the nearest slot by their words (`SLOT_WORDS`: ring / necklace / bracelet /
    earrings), else to `neck`.
- **`lingerie`:**
  - drop as a category; it becomes a two-slot bra + panties set (like the dress);
  - migration: already two-slot through words in most saves; the rest get `slots: ['bra', 'panties']`.
- **Decor:**
  - `decor` + `sculpture` + `lamp` + `planter` → **one "decoration" category**; the material decides (glowing → light,
    plant → green);
  - cosiness then gets one more use: a cosy ship (≥ 5) gives +1 to her comfort / request rolls aboard, not only a slow
    stress drain;
  - migration: the things keep their names, the category becomes `decor`.
- **`face` slot:** stays its own slot (owner 05.12: never merge two kinds of clothing into one slot, so a hat and glasses are worn together). It gets things through the words in a thing's text (glasses, mask: `SLOT_WORDS`), as now.
- **Rule (owner 05.12):** merging removes only duplicate categories. Every kind of thing keeps its own slot, so jewellery, top, bottom, underwear, legs, feet, head, face and so on are all worn at the same time.
- **`offhand` (shield only):** keep. A shield is a real choice against a gun.

## G. Activities and rooms

- **`love_<room>` ×9** → one "Make love" activity with the room chosen from the open rooms. Same rules; the scene
  says where.
- **`stars` + `nebula`** → one "Watch the sky" activity: a better effect near a nebula, docked only with the dome.
- **The calm group** keeps its variety (relationship flavour, owner's choice), but each gets one clear distinct effect,
  shown on the card:
  - coffee: energy in the morning;
  - music: stress −;
  - read: a memory fact;
  - drink: tipsy;
  - dance: intimacy;
  - sky: intimacy + calm;
  - cards: her card pace.

  These already mostly exist; it is a text and number pass, no new mechanic.
- **The dome** also lifts the sense radius aboard a little (charts), not only stars. Its second use.

## H. Logic out of the UI

- Move the refuel / repair preview into a logic `serviceView`.
- Move the chat orchestration into `companion.js` `chatTurn`.
- Add the rule line to CLAUDE.md (§16).

## I. Order of the rework (each step a playable version, with migration and tests)

1. **0.15.0 bug fix:** the drones activity takes only materials. Add the rule line to CLAUDE.md, `tools/sim.js` in the
   repo.
2. **0.15.1:** skills 8 → 5 + knacks + migration + mining that teaches.
3. **0.15.2:** her skills, one system.
4. **0.15.3:** stats 7 → 4 + skill points + `GEAR` folded + cond folded + kits in three places.
5. **0.15.4:** tags, scrap and ore sinks.
6. **0.15.5:** categories and slots (jewellery, lingerie, decor; face stays) with migration, plus the Other type.
7. **0.15.6:** activities (love, sky) and the dome. Logic out of the UI.

After each step: the pace simulation before / after, `STATUS.md` and `docs/TZ.md`.

## J. Simulation: before (measured) and the target after (to be measured in step 3)

| Measure (per 2.5 h, 6 seeds) | Before (0.14.10) | Target after |
|---|---|---|
| Captain skills that were rolled ≥ 10 times | 5 of 8 (mining, shooting, melee, craft, tech) | 5 of 5 |
| Skills with a use in the ship fight | 2 of 8 | 5 of 5 |
| Skills with a use on foot | 4 of 8 | 5 of 5 |
| Mining / Survey level after 2.5 h | 6 (174 rolls, +1) | ≈ 15–20, like the others |
| Gear stats that work in ≥ 2 systems | 1 of 7 (Armour) | 4 of 4 |
| Scrap sold vs used | 75 sold / 11 used | under half sold |
| Ore that ever reaches the workbench | ~0 | some (bench shows hold ore) |
| Things eaten by the drones activity | crafted rings / tools / decor | 0 |
| Kits used per run | ~0 | ≥ 2 |
| Workbench categories | 38 | 33 (Other included) |
| Slots | 26 | 25 (only `accessory` goes) |
| Activities (entries) | 30 | 21 |
| Tags | 21 | 14 |

Measured "before" comes from `tools/sim.js`. The same script runs after every step.
