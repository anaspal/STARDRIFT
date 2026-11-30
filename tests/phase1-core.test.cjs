'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function loadModule(file, context) {
  vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
}

const store = new Map([['stardrift-best-score', '1250']]);
const localStorage = {
  getItem(key) { return store.has(key) ? store.get(key) : null; },
  setItem(key, value) { store.set(key, String(value)); },
  removeItem(key) { store.delete(key); }
};
const window = { localStorage };
const context = vm.createContext({ window, console, JSON, Number, Math, Object, Array, Set, Boolean, String });

loadModule('js/core/storage.js', context);
loadModule('js/core/state-machine.js', context);
loadModule('js/core/settings.js', context);

const api = window.STARDRIFT;
assert.ok(api && api.Storage && api.StateMachine && api.Settings, 'core modules must expose STARDRIFT APIs');

const migrated = api.Storage.load();
assert.equal(migrated.stats.bestScore, 1250, 'legacy best score must migrate');
assert.ok(store.has('stardrift-profile'), 'versioned profile must be persisted');
assert.equal(JSON.parse(store.get('stardrift-profile')).version, 6, 'profile version must migrate to 6');
assert.equal(migrated.settings.gameMode, 'classic', 'existing profiles default to Classic mode');

const updated = api.Storage.save({
  settings: { quality: 'high', volume: 0.4, muted: true, sensitivity: 1.25, gameMode: 'adventure' },
  stats: { bestScore: 2400 },
  progress: { currency: 75, unlockedShips: ['starter', 'wing'], achievements: ['first-run'], completedMissions: ['m1'] }
});
const restored = api.Storage.load();
assert.equal(restored.settings.quality, 'high');
assert.equal(restored.settings.volume, 0.4);
assert.equal(restored.settings.muted, true);
assert.equal(restored.settings.sensitivity, 1.25);
assert.equal(restored.settings.gameMode, 'adventure');
assert.equal(restored.stats.bestScore, 2400);
assert.equal(restored.progress.currency, 75);
assert.equal(restored.stats.totalBossesDefeated, 0);
assert.equal(restored.stats.highestWorld, 1);
assert.deepEqual(Array.from(restored.progress.unlockedShips), ['starter', 'wing']);

const normalized = api.Settings.normalize({ quality: 'unknown', volume: 4, muted: 'false', sensitivity: 0.1 });
assert.equal(normalized.quality, 'balanced');
assert.equal(normalized.volume, 1);
assert.equal(normalized.muted, false, 'only a true boolean should enable mute');
assert.equal(normalized.sensitivity, 0.5);

const machine = api.StateMachine.create('menu');
assert.equal(machine.transition('paused'), false, 'menu cannot jump directly to paused');
assert.equal(machine.current, 'menu');
assert.equal(machine.transition('playing'), true);
assert.equal(machine.transition('paused'), true);
assert.equal(machine.transition('playing'), true);
assert.equal(machine.transition('over'), true);
assert.equal(machine.transition('menu'), true);
assert.deepEqual(Array.from(machine.availableTransitions()), ['playing']);

console.log('PASS: legacy best score migrated without loss');
console.log('PASS: version 6 profile and game progress persisted');
console.log('PASS: settings are validated and clamped');
console.log('PASS: invalid state transitions are rejected');
