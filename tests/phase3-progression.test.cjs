'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const values = new Map();
const localStorage = {
  getItem(key) { return values.has(key) ? values.get(key) : null; },
  setItem(key, value) { values.set(key, String(value)); },
  removeItem(key) { values.delete(key); }
};
const window = { localStorage };
const context = vm.createContext({ window, console, JSON, Number, Math, Object, Array, Set, Boolean, String, Date });
for (const file of ['js/core/storage.js', 'js/systems/progression.js']) {
  vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
}

const Storage = window.STARDRIFT.Storage;
const Progression = window.STARDRIFT.Progression;
assert.ok(Progression, 'progression module must expose its API');

// Migrate an existing Phase 2 player profile without losing prior progress.
const legacyV2 = Storage.normalizeProfile({
  version: 2,
  stats: { bestScore: 3450 },
  progress: { currency: 15, unlockedShips: ['starter', 'wing'], achievements: ['old-achievement'] }
});
const store = new Map();
const profile = Storage.normalizeProfile(legacyV2);
let today = new Date(2026, 10, 30, 12, 0, 0);
const game = Progression.create(profile, { dateProvider: () => today });
assert.equal(profile.version, 6, 'profile must migrate to schema v6');
assert.equal(profile.stats.bestScore, 3450, 'best score must survive migration');
assert.equal(profile.stats.totalBossesDefeated, 0, 'new boss statistic defaults safely');
assert.equal(profile.stats.highestWorld, 1, 'highest world defaults to the first world');
assert.equal(profile.progress.currency, 15, 'existing currency must survive migration');
assert.deepEqual(Array.from(profile.progress.unlockedShips), ['starter', 'wing']);
assert.equal(game.getSnapshot().dailyMissions.length, 3, 'three daily missions are offered');

// The same date must produce the same daily challenge set.
const secondProfile = Storage.normalizeProfile(profile);
const secondGame = Progression.create(secondProfile, { dateProvider: () => today });
assert.deepEqual(
  game.getSnapshot().dailyMissions.map(m => m.id),
  secondGame.getSnapshot().dailyMissions.map(m => m.id),
  'daily mission rotation must be deterministic for the local date'
);

const firstRun = game.finishRun({
  distance: 6000,
  energy: 30,
  kills: 55,
  playTime: 90,
  score: 9000,
  mode: 'adventure'
});
assert.equal(profile.stats.totalRuns, 1, 'run statistics must sync back to the live game profile');
assert.equal(profile.stats.totalDistance, 6000);
assert.equal(profile.stats.totalEnergy, 30);
assert.equal(profile.stats.totalKills, 55);
assert.equal(profile.stats.bestScore, 9000);
assert.ok(firstRun.missions.length >= 1, 'qualifying run should complete at least one daily mission');
assert.ok(firstRun.achievements.some(a => a.id === 'first-flight'));
assert.ok(firstRun.achievements.some(a => a.id === 'energy-collector'));
assert.ok(firstRun.achievements.some(a => a.id === 'asteroid-hunter'));
assert.ok(firstRun.achievements.some(a => a.id === 'deep-space'));
assert.ok(firstRun.achievements.some(a => a.id === 'ace-run'));
assert.ok(firstRun.currencyEarned > 0, 'missions and achievements must award currency');
assert.equal(firstRun.snapshot.currency, profile.progress.currency, 'reward balance must persist and stay synchronized');

// Completed missions and achievements must not pay out again on later runs.
const alreadyCompleted = game.getSnapshot().dailyMissions.filter(m => m.completed).map(m => m.id);
const secondRun = game.finishRun({ distance: 0, energy: 0, kills: 0, playTime: 1, score: 0, mode: 'classic' });
assert.ok(secondRun.missions.every(m => !alreadyCompleted.includes(m.id)), 'a completed daily mission cannot reward twice');
assert.equal(new Set(secondRun.missions.map(m => m.id)).size, secondRun.missions.length, 'a mission can only be paid once per day');
assert.equal(secondRun.achievements.length, 0, 'unlocked achievements cannot reward twice');
assert.ok(alreadyCompleted.every(id => secondRun.snapshot.dailyMissions.some(m => m.id === id && m.completed)));

// Continue to 10 runs to unlock the veteran achievement.
for (let i = 0; i < 8; i++) game.finishRun({ distance: 1, energy: 0, kills: 0, playTime: 1, score: 0, mode: 'classic' });
assert.ok(profile.progress.achievements.includes('veteran-pilot'), '10 completed runs unlock veteran pilot');

// Re-loading from localStorage must restore achievements, currency, and run statistics.
const persisted = Storage.load();
assert.equal(persisted.stats.totalRuns, 10);
assert.equal(persisted.progress.currency, profile.progress.currency);
assert.ok(persisted.progress.achievements.includes('veteran-pilot'));
const persistedGame = Progression.create(persisted, { dateProvider: () => today });
assert.equal(persistedGame.getSnapshot().dailyMissions.filter(m => m.completed).length, game.getSnapshot().dailyMissions.filter(m => m.completed).length);

// Daily progress resets when the local calendar day changes, while lifetime stats remain.
today = new Date(2026, 11, 1, 8, 0, 0);
const nextDay = persistedGame.getSnapshot();
assert.notEqual(nextDay.date, '2026-11-30');
assert.equal(nextDay.dailyMissions.every(m => m.progress === 0 && !m.completed), true, 'daily progress must reset for a new date');
assert.equal(nextDay.stats.totalRuns, 10, 'lifetime stats must survive daily reset');

// Corrupt or unreasonable profile fields are clamped by storage normalization.
const safe = Storage.normalizeProfile({ stats: { totalKills: -50 }, progress: { currency: -1, dailyMissions: { date: 'broken', totals: { energy: -5 } } } });
assert.equal(safe.stats.totalKills, 0);
assert.equal(safe.progress.currency, 0);
assert.equal(safe.progress.dailyMissions.date, '');
assert.equal(safe.progress.dailyMissions.totals.energy, 0);

console.log('PASS: Phase 2 profile migrates to schema v6 without loss');
console.log('PASS: local daily missions rotate deterministically and reset on date change');
console.log('PASS: mission completion and achievement rewards are granted once');
console.log('PASS: lifetime statistics and currency persist locally');
console.log('PASS: malformed progression values are normalized safely');
