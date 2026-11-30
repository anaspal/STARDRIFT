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
const context = vm.createContext({ window, console, JSON, Number, Math, Object, Array, Set, Boolean, String, Date });
for (const file of ['js/core/storage.js', 'js/systems/progression.js']) {
  vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
}

const Storage = window.STARDRIFT.Storage;
const Progression = window.STARDRIFT.Progression;
const legacy = Storage.normalizeProfile({
  version: 5,
  stats: { bestScore: 8200, totalRuns: 7, totalDistance: 12000, totalKills: 40 },
  progress: { currency: 340, experience: 0, unlockedShips: ['starter', 'comet'], selectedShip: 'comet' }
});
assert.equal(legacy.version, 6, 'v5 profiles must migrate to v6');
assert.equal(legacy.stats.bestScore, 8200, 'legacy best score must be retained');
assert.equal(legacy.stats.totalRuns, 7, 'legacy run totals must be retained');
assert.equal(legacy.stats.totalDistance, 12000, 'legacy total distance must be retained');
assert.equal(legacy.progress.currency, 340, 'legacy currency must be retained');
assert.equal(legacy.progress.selectedShip, 'comet', 'legacy selected ship must be retained');
assert.deepEqual(Array.from(legacy.stats.runHistory), [], 'historical run details must not be fabricated');

let now = new Date(2026, 10, 30, 12, 0, 0);
const game = Progression.create(legacy, { dateProvider: () => now });
const first = game.finishRun({
  distance: 6500, energy: 12, kills: 23, playTime: 120, score: 9000,
  mode: 'classic', shipId: 'comet', shipName: 'مركبة المذنّب',
  bossesDefeated: 2, worldsVisited: 3,
  bossesAttemptedByWorld: [1, 1, 1, 0, 0],
  bossesDefeatedByWorld: [1, 0, 1, 0, 0]
});
assert.equal(first.record.mode, 'classic');
assert.equal(first.record.shipId, 'comet');
assert.equal(first.record.xpEarned, 245);
assert.equal(first.levelBefore, 1);
assert.equal(first.levelAfter, 2, 'XP should raise the pilot from level one');
assert.equal(legacy.stats.modeStats.classic.runs, 1);
assert.equal(legacy.stats.shipStats.comet.runs, 1);
assert.equal(legacy.stats.worldStats['earth-orbit'].totalTravelDistance, 3000);
assert.equal(legacy.stats.worldStats['asteroid-belt'].totalTravelDistance, 3000);
assert.equal(legacy.stats.worldStats['mars-frontier'].totalTravelDistance, 500);
assert.equal(legacy.stats.worldStats['earth-orbit'].bossesDefeated, 1);
assert.equal(legacy.stats.worldStats['asteroid-belt'].bossesAttempted, 1);
assert.equal(legacy.stats.bossStats['mars-frontier'].victories, 1);

const second = game.finishRun({
  distance: 1400, energy: 2, kills: 3, playTime: 40, score: 1800,
  mode: 'adventure', shipId: 'titan', shipName: 'مركبة العملاق',
  bossesDefeated: 0, worldsVisited: 1,
  bossesAttemptedByWorld: [1, 0, 0, 0, 0], bossesDefeatedByWorld: [0, 0, 0, 0, 0]
});
assert.equal(legacy.stats.modeStats.adventure.runs, 1);
assert.equal(legacy.stats.shipStats.titan.bestScore, 1800);
assert.equal(legacy.stats.bossStats['earth-orbit'].attempts, 2);
assert.equal(second.record.mode, 'adventure');

// Per-mode leaderboards stay score-sorted and separate from the recent-run timeline.
for (let i = 0; i < 24; i++) {
  game.finishRun({ distance: 100 + i, energy: 0, kills: i, playTime: 5, score: 500 + i * 100,
    mode: i % 2 ? 'adventure' : 'classic', shipId: 'starter', bossesDefeated: 0, worldsVisited: 1 });
  now = new Date(2026, 10, 30, 12, 0, i + 1);
}
const snapshot = game.getSnapshot();
assert.equal(snapshot.analytics.recentRuns.length, 20, 'run history must cap at the newest 20 records');
assert.ok(snapshot.analytics.leaderboards.classic.length <= 10);
assert.ok(snapshot.analytics.leaderboards.adventure.length <= 10);
for (const mode of ['classic', 'adventure']) {
  const records = snapshot.analytics.leaderboards[mode];
  for (let i = 1; i < records.length; i++) {
    assert.ok(records[i - 1].score >= records[i].score, mode + ' leaderboard must sort by score');
  }
  assert.ok(records.every(record => record.mode === mode), 'leaderboards must never mix modes');
}
assert.equal(snapshot.analytics.shipStats.length, 5);
assert.equal(snapshot.analytics.worldStats.length, 5);
assert.equal(snapshot.analytics.worldStats[0].boss, 'حارس المدار');
assert.equal(snapshot.analytics.level.totalXp, legacy.progress.experience);

const restored = Storage.load();
assert.equal(restored.version, 6);
assert.equal(restored.stats.runHistory.length, 20);
assert.equal(restored.stats.modeLeaders.classic.length, snapshot.analytics.leaderboards.classic.length);
assert.equal(restored.stats.shipStats.comet.runs, 1);
assert.equal(restored.stats.worldStats['mars-frontier'].bossesDefeated, 1);
assert.equal(restored.progress.experience, legacy.progress.experience);

const level = Progression.calculateLevel(300);
assert.equal(level.level, 3);
assert.equal(level.xpIntoLevel, 0);
assert.equal(level.xpForNextLevel, 300);

const corrupt = Storage.normalizeProfile({
  version: 6,
  progress: { experience: -500 },
  stats: {
    runHistory: [{ id: 'x', mode: 'hacked', score: -10, distance: -1, shipId: 'unknown' }],
    worldStats: { 'earth-orbit': { reachedRuns: -3, bossesDefeated: -5 } },
    bossStats: { 'earth-orbit': { attempts: -2, victories: 999 } }
  }
});
assert.equal(corrupt.progress.experience, 0);
assert.equal(corrupt.stats.runHistory[0].mode, 'classic');
assert.equal(corrupt.stats.runHistory[0].shipId, 'starter');
assert.equal(corrupt.stats.runHistory[0].score, 0);
assert.equal(corrupt.stats.worldStats['earth-orbit'].reachedRuns, 0);
assert.equal(corrupt.stats.bossStats['earth-orbit'].attempts, 0);

console.log('PASS: profile v5 migrates to v6 without losing legacy aggregate stats or ship progress');
console.log('PASS: each run records mode, ship, score, distance, resources, bosses, and XP');
console.log('PASS: per-mode, per-ship, per-world, and per-boss statistics are aggregated accurately');
console.log('PASS: Classic and Adventure leaderboards are separate, ranked, and bounded');
console.log('PASS: recent run history and XP level persist locally');
console.log('PASS: malformed analytics data is normalized safely');
