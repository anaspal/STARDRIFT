/* STARDRIFT 2.0 — local, versioned profile storage.
 * No network access. Every schema upgrade preserves prior profile fields that remain supported.
 */
(function (global) {
  'use strict';

  const PROFILE_KEY = 'stardrift-profile';
  const LEGACY_BEST_KEY = 'stardrift-best-score';
  const PROFILE_VERSION = 6;
  const MODES = ['classic', 'adventure'];
  const SHIPS = ['starter', 'comet', 'guardian', 'phantom', 'titan'];
  const WORLDS = ['earth-orbit', 'asteroid-belt', 'mars-frontier', 'saturn-system', 'nebula-core'];
  const ENGINE_COLORS = ['#FF7A1A', '#42CFFF', '#A78BFA', '#65E6A8', '#FFD36A'];
  const RUN_HISTORY_LIMIT = 20;
  const LEADERBOARD_LIMIT = 10;
  let memoryProfile = null;

  function createDefaultMetricBucket() {
    return {
      runs: 0, bestScore: 0, bestDistance: 0, totalScore: 0,
      totalDistance: 0, totalEnergy: 0, totalKills: 0,
      totalPlayTime: 0, totalBossesDefeated: 0
    };
  }

  function createDefaultProfile() {
    const modeStats = {};
    const shipStats = {};
    const worldStats = {};
    const bossStats = {};
    for (const mode of MODES) modeStats[mode] = createDefaultMetricBucket();
    for (const ship of SHIPS) shipStats[ship] = createDefaultMetricBucket();
    for (const world of WORLDS) {
      worldStats[world] = {
        reachedRuns: 0, totalTravelDistance: 0, deepestDistance: 0,
        bossesAttempted: 0, bossesDefeated: 0
      };
      bossStats[world] = { attempts: 0, victories: 0 };
    }

    return {
      version: PROFILE_VERSION,
      settings: {
        quality: 'balanced', volume: 0.8, muted: false,
        sensitivity: 1, gameMode: 'classic'
      },
      stats: {
        bestScore: 0, totalRuns: 0, totalDistance: 0, totalEnergy: 0,
        totalKills: 0, totalPlayTime: 0, longestRun: 0,
        totalBossesDefeated: 0, highestWorld: 1,
        modeStats, shipStats, worldStats, bossStats,
        runHistory: [], modeLeaders: { classic: [], adventure: [] }
      },
      progress: {
        currency: 0, experience: 0,
        unlockedShips: ['starter'], selectedShip: 'starter',
        selectedEngineColor: '#FF7A1A', unlockedEngineColors: ['#FF7A1A'],
        achievements: [], completedMissions: [],
        dailyMissions: {
          date: '', totals: { distance: 0, energy: 0, kills: 0, runs: 0 }, completed: []
        }
      }
    };
  }

  function safeNumber(value, fallback, min, max) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, number));
  }

  function normalizeMetricBucket(value) {
    const source = value && typeof value === 'object' ? value : {};
    return {
      runs: Math.floor(safeNumber(source.runs, 0, 0, Number.MAX_SAFE_INTEGER)),
      bestScore: Math.floor(safeNumber(source.bestScore, 0, 0, Number.MAX_SAFE_INTEGER)),
      bestDistance: safeNumber(source.bestDistance, 0, 0, Number.MAX_SAFE_INTEGER),
      totalScore: Math.floor(safeNumber(source.totalScore, 0, 0, Number.MAX_SAFE_INTEGER)),
      totalDistance: safeNumber(source.totalDistance, 0, 0, Number.MAX_SAFE_INTEGER),
      totalEnergy: Math.floor(safeNumber(source.totalEnergy, 0, 0, Number.MAX_SAFE_INTEGER)),
      totalKills: Math.floor(safeNumber(source.totalKills, 0, 0, Number.MAX_SAFE_INTEGER)),
      totalPlayTime: safeNumber(source.totalPlayTime, 0, 0, Number.MAX_SAFE_INTEGER),
      totalBossesDefeated: Math.floor(safeNumber(source.totalBossesDefeated, 0, 0, Number.MAX_SAFE_INTEGER))
    };
  }

  function normalizeWorldBucket(value) {
    const source = value && typeof value === 'object' ? value : {};
    return {
      reachedRuns: Math.floor(safeNumber(source.reachedRuns, 0, 0, Number.MAX_SAFE_INTEGER)),
      totalTravelDistance: safeNumber(source.totalTravelDistance, 0, 0, Number.MAX_SAFE_INTEGER),
      deepestDistance: safeNumber(source.deepestDistance, 0, 0, Number.MAX_SAFE_INTEGER),
      bossesAttempted: Math.floor(safeNumber(source.bossesAttempted, 0, 0, Number.MAX_SAFE_INTEGER)),
      bossesDefeated: Math.floor(safeNumber(source.bossesDefeated, 0, 0, Number.MAX_SAFE_INTEGER))
    };
  }

  function normalizeBossBucket(value) {
    const source = value && typeof value === 'object' ? value : {};
    return {
      attempts: Math.floor(safeNumber(source.attempts, 0, 0, Number.MAX_SAFE_INTEGER)),
      victories: Math.floor(safeNumber(source.victories, 0, 0, Number.MAX_SAFE_INTEGER))
    };
  }

  function normalizeRunRecord(value) {
    if (!value || typeof value !== 'object') return null;
    const source = value;
    const mode = source.mode === 'adventure' ? 'adventure' : 'classic';
    const shipId = SHIPS.includes(source.shipId) ? source.shipId : 'starter';
    const timestamp = Math.floor(safeNumber(source.timestamp, 0, 0, Number.MAX_SAFE_INTEGER));
    const id = typeof source.id === 'string' && source.id.length <= 100
      ? source.id : 'run-' + timestamp;
    const date = typeof source.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(source.date)
      ? source.date.slice(0, 10) : (timestamp ? new Date(timestamp).toISOString().slice(0, 10) : '');
    return {
      id, timestamp, date, mode, shipId,
      shipName: typeof source.shipName === 'string' ? source.shipName.slice(0, 60) : shipId,
      score: Math.floor(safeNumber(source.score, 0, 0, Number.MAX_SAFE_INTEGER)),
      distance: safeNumber(source.distance, 0, 0, Number.MAX_SAFE_INTEGER),
      energy: Math.floor(safeNumber(source.energy, 0, 0, Number.MAX_SAFE_INTEGER)),
      kills: Math.floor(safeNumber(source.kills, 0, 0, Number.MAX_SAFE_INTEGER)),
      playTime: safeNumber(source.playTime, 0, 0, Number.MAX_SAFE_INTEGER),
      bossesDefeated: Math.floor(safeNumber(source.bossesDefeated, 0, 0, 5)),
      worldsVisited: Math.floor(safeNumber(source.worldsVisited, 1, 1, 5)),
      xpEarned: Math.floor(safeNumber(source.xpEarned, 0, 0, Number.MAX_SAFE_INTEGER))
    };
  }

  function compareRuns(a, b) {
    return b.score - a.score || b.distance - a.distance || a.timestamp - b.timestamp;
  }

  function normalizeRunList(value, limit, mode) {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    return value.map(normalizeRunRecord).filter(Boolean)
      .filter(run => !mode || run.mode === mode)
      .filter(run => {
        if (seen.has(run.id)) return false;
        seen.add(run.id);
        return true;
      })
      .sort(compareRuns).slice(0, limit);
  }

  function normalizeHistory(value) {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    return value.map(normalizeRunRecord).filter(Boolean)
      .filter(run => {
        if (seen.has(run.id)) return false;
        seen.add(run.id);
        return true;
      })
      .sort((a, b) => b.timestamp - a.timestamp || b.id.localeCompare(a.id))
      .slice(0, RUN_HISTORY_LIMIT);
  }

  function normalizeDailyMissions(value) {
    const source = value && typeof value === 'object' ? value : {};
    const totals = source.totals && typeof source.totals === 'object' ? source.totals : {};
    const date = typeof source.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(source.date) ? source.date : '';
    return {
      date,
      totals: {
        distance: safeNumber(totals.distance, 0, 0, Number.MAX_SAFE_INTEGER),
        energy: Math.floor(safeNumber(totals.energy, 0, 0, Number.MAX_SAFE_INTEGER)),
        kills: Math.floor(safeNumber(totals.kills, 0, 0, Number.MAX_SAFE_INTEGER)),
        runs: Math.floor(safeNumber(totals.runs, 0, 0, Number.MAX_SAFE_INTEGER))
      },
      completed: Array.isArray(source.completed)
        ? Array.from(new Set(source.completed.filter(item => typeof item === 'string' && item.length <= 80)))
        : []
    };
  }

  function normalizeProfile(input) {
    const defaults = createDefaultProfile();
    const source = input && typeof input === 'object' ? input : {};
    const sourceSettings = source.settings && typeof source.settings === 'object' ? source.settings : {};
    const sourceStats = source.stats && typeof source.stats === 'object' ? source.stats : {};
    const sourceProgress = source.progress && typeof source.progress === 'object' ? source.progress : {};

    const qualityOptions = ['auto', 'low', 'balanced', 'high'];
    const quality = qualityOptions.includes(sourceSettings.quality) ? sourceSettings.quality : defaults.settings.quality;
    const modeStatsSource = sourceStats.modeStats && typeof sourceStats.modeStats === 'object' ? sourceStats.modeStats : {};
    const shipStatsSource = sourceStats.shipStats && typeof sourceStats.shipStats === 'object' ? sourceStats.shipStats : {};
    const worldStatsSource = sourceStats.worldStats && typeof sourceStats.worldStats === 'object' ? sourceStats.worldStats : {};
    const bossStatsSource = sourceStats.bossStats && typeof sourceStats.bossStats === 'object' ? sourceStats.bossStats : {};
    const leaderSource = sourceStats.modeLeaders && typeof sourceStats.modeLeaders === 'object' ? sourceStats.modeLeaders : {};

    const modeStats = {};
    const shipStats = {};
    const worldStats = {};
    const bossStats = {};
    for (const mode of MODES) modeStats[mode] = normalizeMetricBucket(modeStatsSource[mode]);
    for (const ship of SHIPS) shipStats[ship] = normalizeMetricBucket(shipStatsSource[ship]);
    for (const world of WORLDS) {
      worldStats[world] = normalizeWorldBucket(worldStatsSource[world]);
      bossStats[world] = normalizeBossBucket(bossStatsSource[world]);
    }

    const unlockedShips = (() => {
      const values = Array.isArray(sourceProgress.unlockedShips)
        ? Array.from(new Set(sourceProgress.unlockedShips.filter(value => typeof value === 'string' && value.length <= 64)))
        : defaults.progress.unlockedShips.slice();
      if (!values.includes('starter')) values.unshift('starter');
      return values;
    })();
    const unlockedEngineColors = (() => {
      const values = Array.isArray(sourceProgress.unlockedEngineColors)
        ? Array.from(new Set(sourceProgress.unlockedEngineColors.filter(value => ENGINE_COLORS.includes(value))))
        : defaults.progress.unlockedEngineColors.slice();
      if (!values.includes('#FF7A1A')) values.unshift('#FF7A1A');
      return values;
    })();

    return {
      version: PROFILE_VERSION,
      settings: {
        quality,
        volume: safeNumber(sourceSettings.volume, defaults.settings.volume, 0, 1),
        muted: sourceSettings.muted === true,
        sensitivity: safeNumber(sourceSettings.sensitivity, defaults.settings.sensitivity, 0.5, 1.5),
        gameMode: sourceSettings.gameMode === 'adventure' ? 'adventure' : 'classic'
      },
      stats: {
        bestScore: Math.floor(safeNumber(sourceStats.bestScore, 0, 0, Number.MAX_SAFE_INTEGER)),
        totalRuns: Math.floor(safeNumber(sourceStats.totalRuns, 0, 0, Number.MAX_SAFE_INTEGER)),
        totalDistance: safeNumber(sourceStats.totalDistance, 0, 0, Number.MAX_SAFE_INTEGER),
        totalEnergy: Math.floor(safeNumber(sourceStats.totalEnergy, 0, 0, Number.MAX_SAFE_INTEGER)),
        totalKills: Math.floor(safeNumber(sourceStats.totalKills, 0, 0, Number.MAX_SAFE_INTEGER)),
        totalPlayTime: safeNumber(sourceStats.totalPlayTime, 0, 0, Number.MAX_SAFE_INTEGER),
        longestRun: safeNumber(sourceStats.longestRun, 0, 0, Number.MAX_SAFE_INTEGER),
        totalBossesDefeated: Math.floor(safeNumber(sourceStats.totalBossesDefeated, 0, 0, Number.MAX_SAFE_INTEGER)),
        highestWorld: Math.floor(safeNumber(sourceStats.highestWorld, 1, 1, 5)),
        modeStats, shipStats, worldStats, bossStats,
        runHistory: normalizeHistory(sourceStats.runHistory),
        modeLeaders: {
          classic: normalizeRunList(leaderSource.classic, LEADERBOARD_LIMIT, 'classic'),
          adventure: normalizeRunList(leaderSource.adventure, LEADERBOARD_LIMIT, 'adventure')
        }
      },
      progress: {
        currency: Math.floor(safeNumber(sourceProgress.currency, 0, 0, Number.MAX_SAFE_INTEGER)),
        experience: Math.floor(safeNumber(sourceProgress.experience, 0, 0, Number.MAX_SAFE_INTEGER)),
        unlockedShips,
        selectedShip: SHIPS.includes(sourceProgress.selectedShip) && unlockedShips.includes(sourceProgress.selectedShip)
          ? sourceProgress.selectedShip : 'starter',
        selectedEngineColor: ENGINE_COLORS.includes(sourceProgress.selectedEngineColor) && unlockedEngineColors.includes(sourceProgress.selectedEngineColor)
          ? sourceProgress.selectedEngineColor : '#FF7A1A',
        unlockedEngineColors,
        achievements: Array.isArray(sourceProgress.achievements)
          ? Array.from(new Set(sourceProgress.achievements.filter(value => typeof value === 'string' && value.length <= 80)))
          : [],
        completedMissions: Array.isArray(sourceProgress.completedMissions)
          ? Array.from(new Set(sourceProgress.completedMissions.filter(value => typeof value === 'string' && value.length <= 80)))
          : [],
        dailyMissions: normalizeDailyMissions(sourceProgress.dailyMissions)
      }
    };
  }

  function readLocal(key) {
    try { return global.localStorage ? global.localStorage.getItem(key) : null; }
    catch (error) { return null; }
  }

  function clone(value) { return JSON.parse(JSON.stringify(value)); }

  function load() {
    let parsed = null;
    const raw = readLocal(PROFILE_KEY);
    if (raw) {
      try { parsed = JSON.parse(raw); }
      catch (error) { parsed = null; }
    } else if (memoryProfile) parsed = memoryProfile;

    const profile = normalizeProfile(parsed);
    const legacyBest = safeNumber(readLocal(LEGACY_BEST_KEY), 0, 0, Number.MAX_SAFE_INTEGER);
    profile.stats.bestScore = Math.max(profile.stats.bestScore, Math.floor(legacyBest));
    save(profile);
    return clone(profile);
  }

  function save(profile) {
    const normalized = normalizeProfile(profile);
    memoryProfile = clone(normalized);
    try {
      if (global.localStorage) global.localStorage.setItem(PROFILE_KEY, JSON.stringify(normalized));
    } catch (error) {
      // Storage can be unavailable in private browsing or under browser restrictions.
      // The in-memory profile remains usable for the current page session.
    }
    return clone(normalized);
  }

  function getKeys() {
    return {
      profile: PROFILE_KEY, legacyBest: LEGACY_BEST_KEY, version: PROFILE_VERSION,
      runHistoryLimit: RUN_HISTORY_LIMIT, leaderboardLimit: LEADERBOARD_LIMIT
    };
  }

  global.STARDRIFT = global.STARDRIFT || {};
  global.STARDRIFT.Storage = Object.freeze({ load, save, normalizeProfile, getKeys });
})(window);
