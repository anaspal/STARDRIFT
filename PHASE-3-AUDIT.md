# STARDRIFT 2.0 — Phase 3 Audit

## Scope

Phase 3 adds local daily missions, permanent achievements, reward currency, player statistics, and a progression screen on top of the Phase 2 package. Classic and Adventure combat rules remain unchanged. No vendor library was modified and no external runtime dependency was added.

## Daily missions

- Three daily missions are selected deterministically from four rotating mission groups using the device's local calendar date.
- Mission progress accumulates across completed runs during that local day.
- Supported metrics are distance travelled, energy orbs collected, asteroids destroyed, and runs completed.
- The mission panel shows title, description, progress, target, reward, and completion state.
- Mission rewards are added to the local currency balance automatically when the target is reached.
- A completed mission is recorded for that date and cannot award currency twice.
- A new local date resets only that day's mission totals and completion markers; lifetime statistics and achievements remain.
- A run is committed at Game Over. Choosing Back to Menu from a paused/active run also commits the partial run once. A `runCommitted` guard prevents duplicate run accounting.

## Achievements

Six one-time achievements are implemented:

| Achievement | Requirement | Reward |
|---|---|---:|
| First Flight | Complete one run | 20 |
| Energy Collector | Collect 25 energy orbs lifetime | 30 |
| Asteroid Hunter | Destroy 50 asteroids lifetime | 40 |
| Deep Space | Travel 5,000 metres lifetime | 50 |
| Veteran Pilot | Complete 10 runs | 60 |
| Ace Run | Destroy 20 asteroids in a single run | 35 |

Achievement rewards are granted once and the unlock IDs persist locally.

## Player statistics and currency

- Lifetime runs, distance, energy, asteroid kills, play time, and longest run are stored.
- Best score is preserved and updated through the existing score flow.
- Currency is local progression data and is not connected to purchases, payments, or a server.
- The Progress screen displays currency, daily missions, achievements, and lifetime statistics.
- Game Over displays the rewards unlocked in the most recent run.

## Profile migration

- Profile schema upgraded from version 2 to version 3.
- Existing best score, settings, currency, unlocked ships, and achievement IDs are normalized and retained.
- New statistic fields default safely to zero.
- Daily mission progress is validated and reset when the local date changes.
- The legacy `stardrift-best-score` key is retained for compatibility.

## Files changed

- `index.html`: progress menu button, progress screen, mission/achievement/stat containers, run reward panel, local progression script loader, and responsive styles.
- `game.js`: run accounting, reward summary, progress screen renderer, menu/paused exit accounting, and UI wiring.
- `js/core/storage.js`: version 3 profile schema and safe normalization for statistics and daily mission state.
- `js/systems/progression.js`: deterministic daily mission rotation, mission completion, rewards, achievements, and lifetime statistics.
- `tests/phase1-core.test.cjs`: updated expected profile schema version.
- `tests/phase2-integration.test.cjs`: verifies local progression module loading and UI/game wiring.
- `tests/phase3-progression.test.cjs`: progression, migration, rewards, date rotation, and normalization tests.
- `README.md` and `DEPENDENCIES-REPORT.txt`: updated project documentation.

## Validation results

Passed:

- `node --check game.js`.
- `node --check` for all core modules, system modules, and test files.
- `node tests/phase1-core.test.cjs`.
- `node tests/phase2-combat.test.cjs`.
- `node tests/phase2-integration.test.cjs`.
- `node tests/phase3-progression.test.cjs`.
- All game UI IDs referenced by `game.js` exist and remain unique.
- All local runtime scripts in the boot list exist.
- Progression module is loaded locally before `game.js`.
- No remote script/style URLs or runtime fetch/XHR/WebSocket calls are introduced.
- Vendor files remain byte-for-byte identical to the Phase 2 package.
- ZIP integrity is checked after packaging.

## Not verified in this environment

A full visual gameplay run was not completed because the available headless Chromium environment could not initialize WebGL. Therefore no visual approval, real-device FPS claim, or end-to-end browser gameplay claim is made. Test the menu, daily progress view, Game Over reward summary, and an abandoned paused run in a WebGL-capable desktop and mobile browser.

## Behavioral note

Daily mission progress is committed when a run ends or when the player explicitly returns to the menu from a paused/active run. A browser tab closed mid-run without either action does not commit that in-progress run. All progress is device-local and does not synchronize between devices.
