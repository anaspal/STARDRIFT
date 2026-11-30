'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync('index.html', 'utf8');
const game = fs.readFileSync('game.js', 'utf8');
const storage = fs.readFileSync('js/core/storage.js', 'utf8');
const progression = fs.readFileSync('js/systems/progression.js', 'utf8');
const ids = Array.from(html.matchAll(/\bid="([^"]+)"/g), match => match[1]);
assert.equal(ids.length, new Set(ids).size, 'all HTML IDs must be unique');
const requiredIds = [
  'pilotLevel', 'pilotXp', 'pilotXpFill', 'pilotXpLabel',
  'leaderClassic', 'leaderAdventure', 'leaderboardList',
  'shipStatsList', 'worldStatsList', 'bossStatsList', 'runHistoryList'
];
for (const id of requiredIds) {
  assert.ok(ids.includes(id), 'missing analytics UI id: ' + id);
  assert.ok(game.includes("$('" + id + "')"), 'game does not bind analytics UI id: ' + id);
}
const scriptsBlock = html.match(/const localScripts = \[([\s\S]*?)\];/);
assert.ok(scriptsBlock, 'local script list must exist');
const scripts = Array.from(scriptsBlock[1].matchAll(/'([^']+\.js)'/g), m => m[1]);
for (const src of scripts) assert.ok(fs.existsSync(path.join('.', src)), 'missing local runtime script: ' + src);
assert.doesNotMatch(html, /<script[^>]+src=["']https?:\/\//i);
assert.doesNotMatch(html, /<link[^>]+href=["']https?:\/\//i);
assert.doesNotMatch(game + storage + progression, /\bfetch\s*\(|XMLHttpRequest|WebSocket/);
assert.match(storage, /const PROFILE_VERSION = 6/);
assert.match(game, /shipId: currentShipSpec\.id/);
assert.match(game, /bossesAttemptedByWorld: bossesAttemptedByWorld\.slice\(\)/);
assert.match(game, /bossesDefeatedByWorld: bossesDefeatedByWorld\.slice\(\)/);
assert.match(game, /renderModeLeaderboard\(analytics\)/);
assert.match(progression, /runHistory/);
assert.match(progression, /modeLeaders/);
assert.match(progression, /calculateLevel/);
console.log('PASS: every Phase 6 analytics UI element exists, is unique, and is bound');
console.log('PASS: all scripts and dependencies load from local project paths');
console.log('PASS: run summaries capture ship, mode, boss attempts, and defeats');
console.log('PASS: profile v6 and the analytics dashboard are wired into the game');
console.log('PASS: no external runtime network dependency was introduced');
