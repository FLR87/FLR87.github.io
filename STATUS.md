# SpaceDream — status

Build: **0.1.3** · Stage 1 (core loop) · 2026-12-01
Design doc (ТЗ): https://claude.ai/artifact/8SB5FYrRnRatPqtueBh1MB

## Stage 1 — DONE
- Procedural sectors from a seed (asteroids, ore types, hazard zones); deeper sectors are richer and more dangerous.
- Real flight with travel time; fuel burns gradually; "Stop engines" leaves you drifting in open space.
- Drilling with asteroid depletion and cargo cap; hazardous rocks can damage the hull.
- Station: sell cargo (market saturates and recovers with game time), refuel, repair.
- FTL jumps between sectors (from a station, costs fuel and time).
- Time model like Space Rangers: game time moves only while flying / drilling / jumping.
- Oxygen = expedition budget; out of oxygen / hull / stranded → tow to station (cargo lost, fee), no death.
- Autosave after every action; tamper-evident save; re-roll protection.
- Save export / import as `.sdsave` file (+ text backup option).
- English UI, phone-first, works offline as one HTML file.
- Companion "Kira" speaks canned test lines (no AI yet).
- Tests: 20 logic tests (`node tests/logic.test.js`) + browser smoke test (`node tests/ui.smoke.js`, needs Playwright).

## Stage 1 — NOT DONE / known gaps
- No upgrades, no skills/progression yet (stage 6).
- No random events, enemies, NPC miners (stage 6).
- Economy balance is a first guess; needs playtesting.
- Ore distribution at depth 0 sometimes gives many cobalt rocks (balance to review).

## Next: Stage 2 (0.2.0)
- AI settings screen: provider (OpenRouter / KoboldCpp / test stub), API key field, model, daily spend limit, 18+ toggle with safeguards.
- Kira replies through the model, sees game state; game logic stays authoritative.

## How to build
```
node tests/logic.test.js     # logic tests
node build.js                # -> dist/spacedream-v<BUILD>.html
node tests/ui.smoke.js       # optional browser test
```
Version lives in one place: `BUILD` in `src/logic.js`.

## Files
- `src/logic.js` — game rules (no UI, no AI)
- `src/index.html` — interface; `/*LOGIC*/` is replaced by logic.js at build
- `build.js` — makes the single playable HTML file
- `tests/` — automated tests
- `dist/` — playable builds
