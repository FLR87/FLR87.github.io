# The 30-hour progress map (step 0 of the power plan, 06.12.2026)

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

| Hours | Hull class | Upgrade levels (of 10 each) | Sectors (threat) | Income per hour | What is new |
|---|---|---|---|---|---|
| 0-2 | I Scout | 0-3 | 0-2 | ×1 (~3-5k) | first upgrades, first rooms |
| 2-6 | II Prospector | 3-5 | 2-4 | ×1.6 | rooms, knacks, first modules |
| 6-12 | III Hauler | 5-7 | 4-7 | ×2.5 | rare modules, named hunters |
| 12-20 | IV Frigate | 7-9 | 7-10 | ×4 | lairs and leaders deep, epic gear |
| 20-30 | V Cruiser | 9-10 | 10-14 | ×6 | the best rolls, retirement in sight |

Rules behind the numbers:
- **Upgrade prices** grow about ×1.6 a level, and a hull class raises the cap; what a band costs ≈ what that band earns, so money never just lies.
- **Sector threat** grows with depth without a cap and is measured against the ship rating (levels + class + gear). One's own level: fights lost easy ~5 %, normal ~10-15 %, hard up to ~50 % depending on the player's own choices (auto-fight loses about half there).
- **Fights:** about one every 10-15 minutes of live play (ambush while drilling, noise from long work in one place and a full hold of rich ore).
- **Something new at least once an hour** (the longest gap ≤ 60-90 min); today it is 4-5 h.
- **The quota** follows the hull class (or the threat where you work), not the week number.
- **Retirement:** a separate account the company does not touch; the sum is set so that a normal player reaches it around hour 30 (about a quarter of all earnings; the exact number comes from the sim after 0.17.0-0.17.1).
- **Old sectors stay as they were:** coming back strong is the power feeling.

## How each step is checked
After each step the four bot styles run 30 h on three difficulties; the table above is filled with the new numbers and compared to the targets (lost %, the longest gap, hours to each class, hours to retirement, seeds in a debt spiral).
