'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const values = new Map();
const localStorage = {
  getItem(key) { return values.has(key) ? values.get(key) : null; },
  setItem(key, value) { values.set(key, String(value)); }
};
const window = { localStorage };
const context = vm.createContext({ window, console, JSON, Number, Math, Object, Array, Set, Boolean, String });
for (const file of ['js/core/storage.js', 'js/systems/shipyard.js']) {
  vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
}

const oldProfile = {
  version: 4,
  settings: { gameMode: 'adventure' },
  stats: { bestScore: 9876, totalRuns: 4, totalDistance: 3200 },
  progress: {
    currency: 600,
    unlockedShips: ['starter', 'legacy-wing'],
    achievements: ['first-flight'],
    completedMissions: ['distance-1200']
  }
};
const migrated = window.STARDRIFT.Storage.normalizeProfile(oldProfile);
assert.equal(migrated.version, 6);
assert.equal(migrated.stats.bestScore, 9876);
assert.equal(migrated.progress.currency, 600);
assert.ok(migrated.progress.unlockedShips.includes('legacy-wing'));
assert.equal(migrated.progress.selectedShip, 'starter');
assert.deepEqual(Array.from(migrated.progress.unlockedEngineColors), ['#FF7A1A']);

const profile = window.STARDRIFT.Storage.save(migrated);
const yard = window.STARDRIFT.Shipyard.create(profile);
assert.equal(yard.getCatalog().ships.length, 5);
assert.equal(yard.getSelectedShip().id, 'starter');

const bought = yard.purchase('comet');
assert.equal(bought.ok, true);
assert.equal(bought.snapshot.currency, 350);
assert.equal(yard.select('comet').ok, true);
assert.equal(yard.getSelectedShip().id, 'comet');
assert.equal(yard.purchase('comet').reason, 'already-unlocked');
assert.equal(yard.purchase('titan').reason, 'insufficient-funds');
assert.equal(yard.getCatalog().currency, 350);

const colorPurchase = yard.unlockEngineColor('#42CFFF');
assert.equal(colorPurchase.ok, true);
assert.equal(colorPurchase.snapshot.currency, 310);
assert.equal(yard.getSelectedEngineColor(), '#42CFFF');
assert.equal(yard.selectEngineColor('#FF7A1A').ok, true);
assert.equal(yard.getSelectedEngineColor(), '#FF7A1A');
assert.equal(yard.unlockEngineColor('#FFFFFF').reason, 'unknown-color');

const restored = window.STARDRIFT.Storage.load();
const restoredYard = window.STARDRIFT.Shipyard.create(restored);
assert.equal(restoredYard.getSelectedShip().id, 'comet');
assert.ok(restoredYard.getCatalog().ships.find(ship => ship.id === 'comet').unlocked);
assert.ok(restoredYard.getCatalog().engineColors.find(color => color.hex === '#42CFFF').unlocked);
assert.equal(restoredYard.getSelectedEngineColor(), '#FF7A1A');
console.log('PASS: profile v4 to v6 migration preserves progress and legacy unlocks');
console.log('PASS: ship purchase, selection, balances, and duplicate/insufficient-funds guards');
console.log('PASS: local engine-color unlocks, selection, and persistence after reload');
