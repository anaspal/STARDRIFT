# STARDRIFT 2.0 — Phase 2 Audit

## Scope

Phase 2 adds an optional Adventure ruleset and combat/power-up systems while preserving the original Classic rules. Work is based on `STARDRIFT-PHASE1`; the Phase 1 ZIP is preserved separately as `STARDRIFT-PHASE1-BACKUP.zip`.

## Gameplay modes

### Classic (default)

- Remains the default for existing profiles and fresh installs.
- An asteroid collision immediately ends the run, as in the original game.
- The original scoring formula remains: distance + energy × 50 + destroyed asteroids × 25.
- Existing dual alternating fire, assisted targeting, asteroid damage, energy orbs, sound, and original run flow remain available.
- Adventure-only power-ups are not spawned and Adventure HUD elements remain hidden.

### Adventure

- Three hull points per run.
- Asteroid collision removes the impacting asteroid and applies one damage point.
- A short invulnerability window avoids multiple damage events from one collision cluster.
- A shield pickup grants 8 seconds of protection; the next collision consumes the shield instead of hull and provides a short grace window.
- Repair restores one hull point up to the three-point maximum. When hull is already full, it converts to one energy point.
- Triple Shot lasts 12 seconds.
- Rapid Fire lasts 10 seconds.
- Triple Shot and Rapid Fire may overlap; the bolt pool was expanded from 24 to 48 to support their combined firing rate.
- Energy Pulse deals two points of damage to nearby active asteroids in a 38-unit radius and creates a local ring effect.
- Power-ups spawn after an initial 15-second delay, then at randomized intervals of 17–26 seconds. A five-object pool is reused.
- Power-up types use distinct colors and shapes: shield (cyan octahedron), repair (green dodecahedron), triple (violet tetrahedron), rapid fire (gold cone), and pulse (coral torus).

## Local persistence

- Profile schema was upgraded from version 1 to version 2.
- `settings.gameMode` persists `classic` or `adventure`.
- Existing version 1 profiles normalize safely; profiles without a mode default to Classic.
- Legacy `stardrift-best-score` migration and the existing score storage behavior remain intact.

## Files changed

- `index.html`: mode selector, Adventure HUD, power-up toast, Game Over return-to-menu action, local combat module loader, responsive overflow handling.
- `game.js`: Adventure mode flow, health/shield collision handling, pooled pickups, pulse effect, Triple Shot, Rapid Fire, combat audio cues, HUD updates, and expanded bolt pool.
- `js/core/storage.js`: profile schema version 2 and persisted game mode.
- `js/core/settings.js`: validated game mode setting.
- `js/systems/combat.js`: new isolated combat-state module; no DOM, network, renderer, or third-party APIs.
- `tests/phase1-core.test.cjs`: updated expectations for profile version 2 and mode persistence.
- `tests/phase2-combat.test.cjs`: combat-state tests.
- `tests/phase2-integration.test.cjs`: local boot path, DOM IDs, network independence, and gameplay wiring tests.
- `README.md`: documents the modes.

## Validation results

The following checks passed:

- `node --check` on `game.js`, all core/system modules, and all tests.
- `node tests/phase1-core.test.cjs`.
- `node tests/phase2-combat.test.cjs`.
- `node tests/phase2-integration.test.cjs`.
- All DOM IDs used by `game.js` exist and are unique.
- Every script in the local boot list exists in the project.
- Three.js and all seven post-processing/shader vendor files match the Phase 1 vendor files byte-for-byte.
- No remote script/style URL in `index.html`; no runtime `fetch`, `XMLHttpRequest`, or `WebSocket` calls in `game.js`.
- ZIP archive integrity test passed.

## Not verified in this environment

A visual gameplay run was not completed. Chromium's GPU process failed to initialize EGL/ANGLE WebGL in this environment and the headless test timed out. Therefore no FPS claim, screenshot-based layout approval, or end-to-end collision/pickup test is claimed here. The Adventure mode should be manually checked in a WebGL-capable browser on desktop and mobile before Phase 2 is considered visually signed off.

## Compatibility notes

- Existing player profiles without `gameMode` continue in Classic.
- Existing best-score migration is retained.
- All new visual objects and audio cues are procedural/local.
- No external libraries, images, fonts, APIs, or runtime downloads were introduced.
