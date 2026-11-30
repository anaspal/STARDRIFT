'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync('index.html', 'utf8');
const game = fs.readFileSync('game.js', 'utf8');
const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]);
assert.equal(new Set(ids).size, ids.length, 'HTML element IDs must be unique');

const uiRefs = [...game.matchAll(/\$\('([^']+)'\)/g)].map(match => match[1]);
for (const id of uiRefs) assert.ok(ids.includes(id), `game.js references missing HTML id: ${id}`);

const localBoot = html.match(/const localScripts = \[([\s\S]*?)\];/);
assert.ok(localBoot, 'local boot script list must exist');
const localScripts = [...localBoot[1].matchAll(/["'](\.\/[^"']+\.js)["']/g)].map(match => match[1]);
assert.ok(localScripts.includes('./js/systems/combat.js'), 'combat module must load before game.js');
assert.ok(localScripts.includes('./js/systems/progression.js'), 'progression module must load before game.js');
assert.ok(localScripts.includes('./game.js'), 'game.js must remain the final local boot script');
for (const relative of localScripts) {
  const file = path.join(process.cwd(), relative.replace(/^\.\//, ''));
  assert.ok(fs.existsSync(file), `local runtime script is missing: ${relative}`);
}

assert.ok(html.includes('./vendor/three-r128/three.min.js'), 'Three.js must stay local');
assert.ok(!/<script\b[^>]*\bsrc=["']https?:\/\//i.test(html), 'HTML must not load remote scripts');
assert.ok(!/<link\b[^>]*\bhref=["']https?:\/\//i.test(html), 'HTML must not load remote styles or assets');
assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket)\s*\(/.test(game), 'game.js must not call runtime network APIs');

assert.ok(game.includes("if (gameMode === 'classic') endGame(t);"), 'Classic collision rule must remain one-hit fatal');
assert.ok(game.includes('handleAdventureCollision(collision, t)'), 'Adventure collision handling must be wired');
assert.ok(game.includes('combat.isTripleShot()'), 'Triple Shot must affect firing');
assert.ok(game.includes('combat.isRapidFire()'), 'Rapid Fire must affect firing cadence');
assert.ok(game.includes('collectPowerups();'), 'Power-up collection must run in gameplay loop');
assert.ok(game.includes('progression.finishRun('), 'run results must feed local progression');
assert.ok(game.includes('commitRunProgress()'), 'progress must commit at run end or deliberate exit');
assert.ok(game.includes('renderProgressScreen()'), 'progress and achievement screen must render');
assert.ok(html.includes('id="dailyMissions"') && html.includes('id="achievementList"'), 'daily missions and achievements UI containers must exist');
assert.ok(!/https?:\/\//i.test(fs.readFileSync('js/systems/progression.js', 'utf8')), 'progression module must not contain remote URLs');

console.log('PASS: all game UI IDs exist and are unique');
console.log('PASS: all required runtime scripts are local and present');
console.log('PASS: no remote script/style or runtime network API');
console.log('PASS: Classic/Adventure combat and local progression wiring');

const worldsModule = fs.readFileSync('js/systems/worlds.js', 'utf8');
const bossModule = fs.readFileSync('js/systems/boss.js', 'utf8');
assert.ok(html.includes("'./js/systems/worlds.js'"), 'world manager must be loaded locally');
assert.ok(html.includes("'./js/systems/boss.js'"), 'boss system must be loaded locally');
assert.ok(game.includes('window.STARDRIFT.Worlds.create'), 'world manager must connect to the game');
assert.ok(game.includes('window.STARDRIFT.BossSystem.create'), 'boss system must connect to the game');
for (const id of ['worldIndicator','worldTitle','worldEnglish','worldTransition','bossHud','bossName','bossStage','bossHealthFill']) {
  assert.ok(html.includes('id="' + id + '"'), 'missing Phase 4 UI ID: ' + id);
}
assert.ok(!/https?:\/\//i.test(worldsModule + bossModule), 'Phase 4 systems must not use remote resources');
console.log('PASS: local world and boss modules are wired to the game and their UI exists');
