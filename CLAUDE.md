# CLAUDE.md — SpaceDream

Context for future Claude sessions. Read this first, then `STATUS.md` ("The game today", "Next", "Known issues" at the top; history below) and `docs/TZ.md` (design doc, in Ukrainian). `docs/TZ.md` is the source of truth and is updated with every version; the Claude Docs copy linked from STATUS.md may lag behind.

## What the game is
SpaceDream is a single-player "space miner" simulator with an AI companion (default character: Lyra). The player flies a small ship through procedural sectors, drills asteroids, sells ore at stations, jumps between sectors. The core mechanic is the relationship with the companion, which reacts to game events, not just chat. It is played from a phone in the browser, works offline as one self-contained HTML file; the AI runs through OpenRouter (or KoboldCpp, or a free test stub).

## Core principles (check every change against them)
- **No "god mode".** Only what exists in game state exists (credits, cargo, locker items, events). Words never create items or loot. Her condition (energy, stress) is computed by the game from events; neither the player nor the model can change it by talking. Relationship has mechanical effects (help with hazards, bonus ore).
- **Game state is changed only by code, never by the model.** The companion returns text + meta (mood, relationship delta −2..+2, hint); the game clamps it to limits and daily caps. Extra keys from the model are dropped.
- **No visual novel.** No scripted dialogue branches, "correct answers" or hidden flags. Story emerges from systems: ship state, her state, relationship, memory, events, dice. A new mechanic must allow several ways to reach a goal, and it must be clear why the outcome happened.
- **Dice decide attempts.** Persuade / request / intimacy / risk / comfort: d20 + her stats vs difficulty, rolled by the game, fixed in the save (no re-roll by reload). The model only plays out the result in character.
- **Anti-abuse:** asteroid depletion, market saturation, capped relationship gain per game day, diminishing returns on gifts, tamper-evident save, game time (not phone clock). Time moves only while flying / drilling / jumping (Space Rangers style).
- **Safety filter is code, not just prompt:** all characters 18+, hard bans (minors, bestiality, incest, non-consent, real people) in every mode. Do not weaken it.
- API key is never stored in the save.

## Files
- `src/logic.js` — game rules, no UI, no AI. Exports via `module.exports` for tests. **Version lives here: `const BUILD = 'x.y.z'`.** Since 0.6.0 everything material is an item (`state.items` over the `ITEM_DEFS` catalog; owners `ship` / `captain` / `her`; use `addItem` / `takeItem` / `countItem` / `holdOre`, never a plain cargo map); save format `VERSION` 3, older saves go through `migrate`. The workbench (0.7.0): `CRAFT` categories with tag needs, `craftPlanView` / `startCraft` (roll at start, act `craft`) / `finishCraft` / `nameCrafted`; crafted things are unique items with their own name, tags, rarity, value (`itemName`, `itemPrice`). Gifts of any thing: `giveThing` (0.7.1); decor: `placeDecor`, `cosiness`. Equipment (0.8.0): `state.wardrobe`, `wearItem` / `takeOff` / `askToWear` / `wearDecision` / `outfitView`; 0.8.1: `GEAR` effects, `dressFor`, her `likes` / `limits` (a limit is always a no, no roll). Interior (0.9.0): `ACTIVITIES`, `herRoom`, `activitiesView`, `startActivity` (a light request roll, act `together`) / `finishActivity`; the UI mode `interior` (left by Back or any tab). 0.9.1: `RITUAL` / `isRitual`, `ROOM_UPGRADES` / `buyRoom`, `herSkills`, the Speed engine (`newSpeed`, `speedPlay`, `speedFlip`, `speedHerTurn`, `finishSpeed`; the UI runs it in real time). 0.9.2: ship watches (`watchView`), the drinks machine and tipsy stages (`TIPSY`, `tipsy`, `tipsyStage`, `hungover`, `tipsyEvent`; the consent line is a `check.consent` refusal in `resolveAttempt`), toasts (`celebrate`), joint projects (`PROJECTS`, activities `project_<k>`), moments (`moment`, `together.moments`; an event's `fact` goes to her memory). 0.9.3: closeness — `CABIN`, `cabin`, `cabinOpen` (her "invite" wish, a yes to `askCabin`, or a shared cabin), activities with `check` / `invite` / `intimate` / `adult` / `adultTag`, `askShare` / `answerShare` / `cabinTick` (a shared cabin; lost below "close"); intimate scenes are off-screen without 18+. 0.10.0: contracts — `CONTRACT`, `contracts(state)` (`boards` / `active` / `rep`), `board` + `genOffer` (from the seed and the board period), `takeContract` / `handOver` / `dropContract`, `contractsOnScan`, `contractsTick` (deadlines, lost crates), `contractsView`; the crate is the unique item `cargo.crate` with `contract` set. 0.10.1: people — `NPC`, `npcs`, `npcOf` (id `sector:jobType`), `meetNpc` / `npcAfter` (attitude, facts; forgetting past `NPC.keep`), `npcTemplate` (`NPC_SAY` / `HER_SAY`), `npcHerView`, `npcTalkMemory`, `contactsView`; contract events carry `npc` + `talk`, and an event with `talked` is recorded quietly (no second reaction). 0.10.2: workbench orders — contract type `order` (`cat`, `minQ`, `tag`; `CONTRACT.order`), `orderFits` (only the code judges: category, quality, tag, handmade, the captain's, not explicit), `orderBonus`, `handOver(state, id, itemId)`; talk `praise`. NPC attitude words on screen carry `data-ctx="att"` (dictionary `att|warm`). Dice checks and pressure (`CHECK`, `resolveAttempt`), her wants / promises / refusal, encounters and the combat engine (`ENC`, `combatStep`, `autoFight`, `fightOdds`) live here too.
- `src/companion.js` — companion: memory (Kindroid-style layers), prompts, attempt classifier (`[TASK:CLASSIFY]`), LLM providers, safety filter. No DOM.
- `src/ui-companion.js` — Comms, character editor, memory screen, AI settings (inlined into the page script). Since 0.9.4 also the journal: the log line `#jbar` above the tabs (unread split 💬 her / 🔔 other) and the full-screen sheet `#journal` with the feed `#chatlog` and the reply box `#chatin` / `#chatsend` (`openJournal`, `closeJournal`, `journalSync`, `jpush`; stored in localStorage `spacedream.journal`). `say()` / `sys()` in index.html push into it; there is no map chat card any more. 0.10.1: `npcTalk` / `npcExchangeNow` (the exchange with a person: `comp.npcExchange` or templates, per `settings.npcLines`), journal kind `npc` (with `who`), Comms → Contacts (`renderContacts`).
- `src/i18n.js` + `src/lang-<xx>.js` — interface languages. **English is the base and stays in the code as is**; other languages are dictionaries keyed by the exact English line (patterns with `{value}`, plurals `{n|one|few|many}`, `ctx|word` for words with several meanings). A MutationObserver translates what reaches the screen; text written by the player or the model is skipped (`SKIP`, `data-notr`). When you add or change player-facing English text, add/update its line in every `lang-*.js` (a missing line just shows English; `node tests/i18n.coverage.js` plays the real logic and lists every player-facing line still in English, `tests/ui.i18n.js` does the same for the screens). Text for the model stays English. Key syntax: `{x}` any text (translated too), `{#n}` a number only, `{s@stage}` with a context, `{*desc}` a value that may hold several sentences, `@@(label)` a piece replaced inside a line.
- `src/index.html` — UI with a screen manager (`mode()`: the map with tabs, or a full-screen special mode such as combat; tabs locked meanwhile); contains placeholders `/*I18N*/`, `/*LOGIC*/`, `/*COMPANION*/`, `/*UI_COMPANION*/` that `build.js` fills. The Ship tab holds the inventory (Hold / Mine / Hers).
- `build.js` — builds `dist/spacedream-v<x.y.z>.html` + `dist/spacedream.html` (one file) and `site/` (split files for Pages).
- `build-number.txt` — auto build counter `b` in version `x.y.z.b`; `build.js` increments it on every run.
- `tests/logic.test.js`, `tests/companion.test.js`, `tests/i18n.test.js` — Node tests, no dependencies.
- `tests/ui.*.js` — optional Playwright browser tests (`ui.smoke`, `ui.companion` with mocked OpenRouter, `ui.meaning`, `ui.combat` for the full-screen combat mode, `ui.i18n` for languages, `ui.inventory` for the inventory and a 0.5-format save, `ui.craft` for the workbench, `ui.wardrobe` for equipment, `ui.interior` for the ship interior, `ui.contracts` for the contract board); they use `dist/spacedream.html` or `SD_PAGE`, screenshots go to `shots/` (git-ignored).
- `dist/`, `site/` — build output (tracked in git; CI rebuilds `site/` anyway).
- `docs/TZ.md` — design doc (Ukrainian). `STATUS.md` — project status (English).
- `.github/workflows/pages.yml` — CI: tests → build → deploy to Pages.

## Build and test
```
node tests/logic.test.js      # logic tests
node tests/companion.test.js  # companion + contract tests
node tests/i18n.test.js       # translation engine + dictionaries
node tests/i18n.coverage.js   # report (not a gate): player-facing lines still in English; add "ru" for Russian
node build.js                 # -> dist/ and site/, bumps build-number.txt
node tests/ui.smoke.js        # optional, needs Playwright (also ui.companion, ui.meaning, ui.combat, ui.i18n, ui.inventory)
```
Browser tests on `file://` pages: avoid `page.reload()` right after writing localStorage — Chromium sometimes reloads with the old storage; open a fresh page with `addInitScript` instead (see `tests/ui.inventory.js`).
Note: `node build.js` modifies tracked files (`build-number.txt`, `dist/`, `site/`). Don't run it just to check something unless those changes are meant to be committed.

## Versioning
Format `x.y.z.b`: `y` = new big layer (0.3 = meaning layer), `z` = fixes within a layer, `b` = build number (auto from `build-number.txt`). The only place to change the version is `BUILD` in `src/logic.js`. File name keeps `x.y.z`; the full number shows in Settings. CI does not commit `build-number.txt` back, so the live build number is repo value + 1.

## Publishing
Push to `main` → GitHub Actions runs the three Node test suites (logic, companion, i18n), `node build.js`, and deploys `site/` to GitHub Pages: https://flr87.github.io/ (live in 1–2 min; browsers may cache the old page ~10 min more). If a test fails, nothing is published. `site/index.html` loads its JS as `logic.js?v=<build>` so a new page never runs with old cached JS.

## Working with the owner
- Reply to the owner in **Ukrainian**. Code, comments, commit messages and repo docs stay in **English**.
- Explain step by step: what you're going to do, what you did, what came out.
- **Before every push, run `node tests/logic.test.js`, `node tests/companion.test.js` and `node tests/i18n.test.js`** and make sure all pass (a push to main publishes the game).
- **After every finished change, update `STATUS.md`** (build number, what's done, next steps, test counts) and the matching part of `docs/TZ.md` (a «Як зроблено x.y.z» note, status marks).
- New player-facing English text needs a line in every `src/lang-*.js`; append to those files safely (read first, then write — never open a file for writing before reading it).
- Move in small steps; each step should end in a playable version.
- New gameplay changes: add/adjust tests in `tests/`, keep logic out of the UI and the model.
