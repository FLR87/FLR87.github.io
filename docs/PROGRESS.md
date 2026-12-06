# The progress map: 20 hours of live play (step 0 of the power plan, 06.12.2026)

Research only: nothing in the game changed. Raw numbers: `docs/sim-step0-15h.txt` (game 0.16.3, 15 h × 6 seeds per bot style).

## What the game does today (four bot styles, 15 h)

| | careful | rusher (sector 6 at once) | farmer (near home) | careless (bad fights, low tanks) |
|---|---|---|---|---|
| Ship fights per hour (the bot flies all the time) | 15 | 15 | 16 | 16 |
| Fights lost | 0 % | 10 % | 0 % | 0 % |
| Upgrade levels at hour 1 / 2 / 4 | 9 / 16 / 21 | 12 / 17 / 18 | 8 / 14 / 18 | 9 / 17 / 21 |
| Rooms at hour 4 | 6 of 7 | 6 | 3 | 6 |
| Last new thing (buy, room, knack, sector, find) | 12.2 h | 11.5 h | 12.2 h | 12.0 h |
| Longest stretch with nothing new | 4.3 h | 5.0 h | 5.3 h | 4.2 h |
| Credits at 15 h | 23.2k | 36.6k | 25.3k | 23.6k |
| Seeds in a quota debt spiral by 15 h | 2 of 6 | 1 of 6 | 2 of 6 | 2 of 6 |
| Her stage at 15 h | devoted ×6 | devoted ×5 | devoted ×5 | devoted ×6 |

Findings:
1. **The ladder ends at hour 3-4.** All 21 upgrade levels (or 18-19) and most rooms are bought; after that money only piles up and the longest stretch with nothing new is 4-5 hours.
2. **Depth does not punish.** The rusher sits in sector 6 from hour 1 and loses only 10 % of fights; threat and weights stop growing after sector 3.
3. **Fights are not a threat.** Even the careless bot, taking fights at a 25 % estimate, loses almost none. The bot meets ~15 fights an hour only because it always flies: a fight can start only during a flight, so a live player who drills and sits in menus sees far fewer.
4. **The quota grows faster than income.** +500 a week is ~8k a week by week 13, about all the income; a third of the seeds fall into a debt spiral and lose levels. Linear growth does not fit a 30-hour game.
5. **The relationship ladder also ends early:** «devoted» in almost every seed by 15 h (outside this plan; noted for later).
6. Skills: Combat reaches 65-77, Piloting stays at 7-30 (it barely teaches).

## The map (proposal for the owner's approval)

Owner 06.12: at least 15, aimed at **20 hours of live play** with something to do all the time, for the ship and for her; 30 hours is not a real target. Game time runs only while flying, drilling or jumping (chat, menus and the workbench stop it), so 20 real hours ≈ **13 game hours** (if about a third of live time goes to chat and menus; to be checked with a real-time counter in the save). The bot's hours below are game hours.

| Game hours (≈ live hours) | Hull class | Upgrade levels (of 10) | Sectors (threat) | Income per hour | What is new | Her (stage) |
|---|---|---|---|---|---|---|
| 0-1.3 (0-2) | I Scout | 0-2 | 0-2 | ×1 | first upgrades and rooms | strangers → acquaintances |
| 1.3-4 (2-6) | II Prospector | 2-4 | 2-4 | ×1.6 | rooms, knacks, first modules | friends |
| 4-7 (6-11) | III Hauler | 4-6 | 4-7 | ×2.5 | rare modules, named hunters | close |
| 7-10.5 (11-16) | IV Frigate | 6-8 | 7-10 | ×4 | lairs and leaders deep, epic gear | close, deeper |
| 10.5-13 (16-20) | V Cruiser | 8-10 | 10-14 | ×6 | the best rolls, retirement in sight | devoted (near the end, not at 1/3) |
| 13+ (20+) | — | — | deeper | — | an open tail for those who stay: endless depth, rolls, her projects | — |

Rules behind the numbers:
- **Upgrade prices** grow about ×1.6 a level, and a hull class raises the cap; what a band costs ≈ what that band earns, so money never just lies.
- **Sector threat** grows with depth without a cap and is measured against the ship rating (levels + class + gear). One's own level: fights lost easy ~5 %, normal ~10-15 %, hard up to ~50 % depending on the player's own choices (auto-fight loses about half there).
- **Fights:** about one every 10-15 minutes of live play (ambush while drilling, noise from long work in one place and a full hold of rich ore).
- **Something new at least once an hour of live play** (the longest gap ≤ 60 min) — for the ship and for her alike.
- **Her:** the stages spread over the 20 hours (now «devoted» comes by ~15 game hours even without any chat, and a real chat makes it faster); the early stages stay quick; after the top there is still something to do with her (projects, her skills, new activities and moments). Step 0.17.5.
- **The quota** follows the hull class (or the threat where you work), not the week number.
- **Retirement:** a separate account the company does not touch; a normal player can retire around 18-20 live hours (the bands are built so that 15 hours already feel like a whole story); the game goes on after it for those who want.
- **Tiers T1-T5 on everything** (owner 06.12): hull class, upgrades, modules, weapons, armour, gear, kits, enemies, ore and materials, workbench output (the tier of the materials), finds (the sector's tier, a small chance of one above). Tier is power; rarity is how many random properties. Check in 0.17.0 whether the item quality `q` can become the tier, so no third look-alike value appears.
- **Prices by tier** from one multiplier table (e.g. ×1 / ×2 / ×4 / ×7 / ×12, set by the sim): buying, selling, upkeep (repair and fuel of a bigger hull), the quota. T1 base prices stay as today until the final balance.
- **Room and module slots by hull class** (owner 06.12): rooms 1 / 2 / 4 / 5 / 7 slots for classes I-V; more rooms than slots (2-3 new late rooms), so it is a real choice; a room can be taken down to free a slot (part of the price back); a new hull is a trade-in, rooms, things and levels move with you. Old saves keep their rooms (above the cap until a bigger hull).
- **Role-agnostic** (owner 06.12): rooms and everything new are universal in function or read the companion's role — no room or item bound to one companion's specialty (no «drone bay»; at most a «specialist bay» that helps whatever her role is).
- **Old sectors stay as they were:** coming back strong is the power feeling.

## How each step is checked
After each step the four bot styles run 15 game hours on three difficulties; the table above is filled with the new numbers and compared to the targets (lost %, the longest gap, hours to each class, hours to retirement, seeds in a debt spiral).
