/* STARDRIFT 2.0 — offline missions, achievements, and player statistics.
 * Runs, per-mode records, ship/world/boss aggregates, XP, and leaderboards stay local.
 */
(function (global) {
  'use strict';

  const DAILY_ROTATIONS = Object.freeze([
    Object.freeze([
      { id: 'distance-1200', title: 'رحلة استكشافية', description: 'اقطع مسافة 1,200 متر', metric: 'distance', target: 1200, reward: 25 },
      { id: 'energy-8', title: 'جامع الطاقة', description: 'اجمع 8 كرات طاقة', metric: 'energy', target: 8, reward: 20 },
      { id: 'kills-12', title: 'تنظيف المدار', description: 'دمّر 12 نيزكًا', metric: 'kills', target: 12, reward: 25 }
    ]),
    Object.freeze([
      { id: 'distance-1800', title: 'إلى أعماق الفضاء', description: 'اقطع مسافة 1,800 متر', metric: 'distance', target: 1800, reward: 35 },
      { id: 'energy-12', title: 'شحنة إضافية', description: 'اجمع 12 كرة طاقة', metric: 'energy', target: 12, reward: 30 },
      { id: 'runs-3', title: 'مثابرة الطيار', description: 'أكمل 3 رحلات', metric: 'runs', target: 3, reward: 25 }
    ]),
    Object.freeze([
      { id: 'distance-1000', title: 'دورية قصيرة', description: 'اقطع مسافة 1,000 متر', metric: 'distance', target: 1000, reward: 20 },
      { id: 'kills-20', title: 'حقل النيازك', description: 'دمّر 20 نيزكًا', metric: 'kills', target: 20, reward: 35 },
      { id: 'energy-10', title: 'مستكشف الطاقة', description: 'اجمع 10 كرات طاقة', metric: 'energy', target: 10, reward: 25 }
    ]),
    Object.freeze([
      { id: 'distance-2200', title: 'مسافة قياسية', description: 'اقطع مسافة 2,200 متر', metric: 'distance', target: 2200, reward: 40 },
      { id: 'kills-15', title: 'قناص الفضاء', description: 'دمّر 15 نيزكًا', metric: 'kills', target: 15, reward: 30 },
      { id: 'runs-2', title: 'رحلتان جديدتان', description: 'أكمل رحلتين', metric: 'runs', target: 2, reward: 20 }
    ])
  ]);

  const ACHIEVEMENTS = Object.freeze([
    { id: 'first-flight', title: 'أول إقلاع', description: 'أكمل رحلتك الأولى', reward: 20, test: stats => stats.totalRuns >= 1 },
    { id: 'energy-collector', title: 'جامع الطاقة', description: 'اجمع 25 كرة طاقة طوال اللعب', reward: 30, test: stats => stats.totalEnergy >= 25 },
    { id: 'asteroid-hunter', title: 'صياد النيازك', description: 'دمّر 50 نيزكًا طوال اللعب', reward: 40, test: stats => stats.totalKills >= 50 },
    { id: 'deep-space', title: 'رحّالة الفضاء', description: 'اقطع 5,000 متر إجمالًا', reward: 50, test: stats => stats.totalDistance >= 5000 },
    { id: 'veteran-pilot', title: 'طيار مخضرم', description: 'أكمل 10 رحلات', reward: 60, test: stats => stats.totalRuns >= 10 },
    { id: 'ace-run', title: 'الطيار المحترف', description: 'دمّر 20 نيزكًا في رحلة واحدة', reward: 35, test: (stats, run) => run.kills >= 20 },
    { id: 'boss-breaker', title: 'كاسر الزعماء', description: 'اهزم أول زعيم فضائي', reward: 75, test: stats => stats.totalBossesDefeated >= 1 },
    { id: 'galaxy-guardian', title: 'حامي المجرة', description: 'اهزم خمسة زعماء فضائيين', reward: 150, test: stats => stats.totalBossesDefeated >= 5 },
    { id: 'world-explorer', title: 'مستكشف العوالم', description: 'اصل إلى العالم الفضائي الخامس', reward: 90, test: stats => stats.highestWorld >= 5 }
  ]);

  const MODES = Object.freeze([
    { id: 'classic', label: 'Classic', title: 'النمط الكلاسيكي' },
    { id: 'adventure', label: 'Adventure', title: 'نمط المغامرة' }
  ]);
  const SHIPS = Object.freeze([
    { id: 'starter', name: 'مركبة الاستكشاف', english: 'PATHFINDER' },
    { id: 'comet', name: 'مركبة المذنّب', english: 'COMET RUNNER' },
    { id: 'guardian', name: 'مركبة الحارس', english: 'AEGIS GUARDIAN' },
    { id: 'phantom', name: 'مركبة الشبح', english: 'PHANTOM VEIL' },
    { id: 'titan', name: 'مركبة العملاق', english: 'TITAN HEAVY' }
  ]);
  const WORLDS = Object.freeze([
    { id: 'earth-orbit', name: 'مدارات الأرض', english: 'EARTH ORBIT', start: 0, end: 3000, boss: 'حارس المدار' },
    { id: 'asteroid-belt', name: 'حزام الكويكبات', english: 'ASTEROID BELT', start: 3000, end: 6000, boss: 'عملاق الحطام' },
    { id: 'mars-frontier', name: 'جبهة المريخ', english: 'MARS FRONTIER', start: 6000, end: 9000, boss: 'حارس المريخ' },
    { id: 'saturn-system', name: 'نظام زحل', english: 'SATURN SYSTEM', start: 9000, end: 12000, boss: 'عملاق الحلقات' },
    { id: 'nebula-core', name: 'قلب السديم', english: 'NEBULA CORE', start: 12000, end: Infinity, boss: 'سيّد الفراغ' }
  ]);
  const HISTORY_LIMIT = 20;
  const LEADERBOARD_LIMIT = 10;

  function number(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(0, n) : fallback;
  }

  function localDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function dayIndex(date) {
    return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
  }

  function xpThresholdForLevel(level) {
    const n = Math.max(1, Math.floor(Number(level) || 1));
    return 50 * (n - 1) * n;
  }

  function calculateLevel(totalXp) {
    const xp = Math.floor(number(totalXp, 0));
    let level = 1;
    while (level < 10000 && xp >= xpThresholdForLevel(level + 1)) level++;
    const floorXp = xpThresholdForLevel(level);
    const nextFloorXp = xpThresholdForLevel(level + 1);
    const xpIntoLevel = Math.max(0, xp - floorXp);
    const xpForNextLevel = Math.max(1, nextFloorXp - floorXp);
    return {
      level, totalXp: xp, xpIntoLevel, xpForNextLevel,
      nextLevelXp: nextFloorXp,
      percent: Math.min(100, xpIntoLevel / xpForNextLevel * 100)
    };
  }

  function create(initialProfile, options) {
    const settings = options && typeof options === 'object' ? options : {};
    const dateProvider = typeof settings.dateProvider === 'function' ? settings.dateProvider : () => new Date();
    const storage = global.STARDRIFT && global.STARDRIFT.Storage;
    if (!storage) throw new Error('STARDRIFT.Storage must load before Progression');

    const sharedProfile = initialProfile && typeof initialProfile === 'object' ? initialProfile : {};
    let profile = storage.normalizeProfile(sharedProfile);

    function ensureDailyState() {
      const today = localDateKey(dateProvider());
      const current = profile.progress.dailyMissions;
      if (current.date !== today) {
        profile.progress.dailyMissions = {
          date: today,
          totals: { distance: 0, energy: 0, kills: 0, runs: 0 },
          completed: []
        };
      }
      return profile.progress.dailyMissions;
    }

    function activeMissionDefinitions() {
      const today = dateProvider();
      return DAILY_ROTATIONS[dayIndex(today) % DAILY_ROTATIONS.length];
    }

    function persist() {
      const saved = storage.save(profile);
      Object.assign(sharedProfile, saved);
      profile = sharedProfile;
      return snapshot();
    }

    function dashboard() {
      const stats = profile.stats;
      const modeStats = MODES.map(mode => ({
        ...mode,
        ...(stats.modeStats[mode.id] || {})
      }));
      const shipStats = SHIPS.map(ship => ({
        ...ship,
        ...(stats.shipStats[ship.id] || {})
      }));
      const worldStats = WORLDS.map(world => ({
        ...world,
        ...(stats.worldStats[world.id] || {}),
        ...(stats.bossStats[world.id] || {})
      }));
      return {
        level: calculateLevel(profile.progress.experience),
        modeStats,
        shipStats,
        worldStats,
        recentRuns: stats.runHistory.slice(),
        leaderboards: {
          classic: stats.modeLeaders.classic.slice(),
          adventure: stats.modeLeaders.adventure.slice()
        }
      };
    }

    function snapshot() {
      const daily = ensureDailyState();
      const missions = activeMissionDefinitions().map(definition => {
        const progress = number(daily.totals[definition.metric], 0);
        const completed = daily.completed.includes(definition.id);
        return {
          id: definition.id, title: definition.title, description: definition.description,
          metric: definition.metric, target: definition.target,
          progress: Math.min(definition.target, progress), rawProgress: progress,
          reward: definition.reward, completed
        };
      });
      return {
        currency: profile.progress.currency,
        stats: JSON.parse(JSON.stringify(profile.stats)),
        experience: profile.progress.experience,
        achievements: ACHIEVEMENTS.map(item => ({
          id: item.id, title: item.title, description: item.description,
          reward: item.reward, unlocked: profile.progress.achievements.includes(item.id)
        })),
        dailyMissions: missions,
        analytics: dashboard(),
        date: daily.date
      };
    }

    function finishRun(summary) {
      const run = summary && typeof summary === 'object' ? summary : {};
      const distance = number(run.distance, 0);
      const energy = Math.floor(number(run.energy, 0));
      const kills = Math.floor(number(run.kills, 0));
      const playTime = number(run.playTime, 0);
      const score = Math.floor(number(run.score, 0));
      const bossesDefeated = Math.floor(number(run.bossesDefeated, 0));
      const worldsVisited = Math.max(1, Math.min(5, Math.floor(number(run.worldsVisited, 1))));
      const mode = run.mode === 'adventure' ? 'adventure' : 'classic';
      const shipId = SHIPS.some(ship => ship.id === run.shipId) ? run.shipId : 'starter';
      const ship = SHIPS.find(item => item.id === shipId) || SHIPS[0];
      const now = dateProvider();
      const timestamp = Math.max(0, Math.floor(number(run.timestamp, now.getTime())));
      const attemptsByWorld = Array.isArray(run.bossesAttemptedByWorld) ? run.bossesAttemptedByWorld : [];
      const defeatsByWorld = Array.isArray(run.bossesDefeatedByWorld) ? run.bossesDefeatedByWorld : [];
      const normalizedAttempts = WORLDS.map((_, index) => Math.floor(number(attemptsByWorld[index], 0)));
      const normalizedDefeats = WORLDS.map((_, index) => Math.floor(number(defeatsByWorld[index], 0)));
      const xpEarned = 10 + Math.floor(distance / 100) + kills * 2 + energy * 2 + bossesDefeated * 50;
      const levelBefore = calculateLevel(profile.progress.experience).level;

      profile.stats.totalRuns += 1;
      profile.stats.totalDistance += distance;
      profile.stats.totalEnergy += energy;
      profile.stats.totalKills += kills;
      profile.stats.totalPlayTime += playTime;
      profile.stats.longestRun = Math.max(profile.stats.longestRun, distance);
      profile.stats.bestScore = Math.max(profile.stats.bestScore, score);
      profile.stats.totalBossesDefeated += bossesDefeated;
      profile.stats.highestWorld = Math.max(profile.stats.highestWorld, worldsVisited);
      profile.progress.experience += xpEarned;

      function updateMetric(bucket) {
        bucket.runs += 1;
        bucket.bestScore = Math.max(bucket.bestScore, score);
        bucket.bestDistance = Math.max(bucket.bestDistance, distance);
        bucket.totalScore += score;
        bucket.totalDistance += distance;
        bucket.totalEnergy += energy;
        bucket.totalKills += kills;
        bucket.totalPlayTime += playTime;
        bucket.totalBossesDefeated += bossesDefeated;
      }

      updateMetric(profile.stats.modeStats[mode]);
      updateMetric(profile.stats.shipStats[shipId]);

      const worldDistance = Math.floor(distance);
      for (let index = 0; index < WORLDS.length; index++) {
        const world = WORLDS[index];
        const bucket = profile.stats.worldStats[world.id];
        const reached = index < worldsVisited;
        if (reached) {
          bucket.reachedRuns += 1;
          const travelled = Math.max(0, Math.min(worldDistance, world.end) - world.start);
          bucket.totalTravelDistance += travelled;
          bucket.deepestDistance = Math.max(bucket.deepestDistance, Math.min(worldDistance, world.end));
        }
        bucket.bossesAttempted += normalizedAttempts[index];
        bucket.bossesDefeated += normalizedDefeats[index];
        profile.stats.bossStats[world.id].attempts += normalizedAttempts[index];
        profile.stats.bossStats[world.id].victories += normalizedDefeats[index];
      }

      const record = {
        id: 'run-' + timestamp + '-' + profile.stats.totalRuns,
        timestamp,
        date: localDateKey(now),
        mode,
        shipId,
        shipName: typeof run.shipName === 'string' && run.shipName.length <= 60 ? run.shipName : ship.name,
        score, distance, energy, kills, playTime,
        bossesDefeated, worldsVisited, xpEarned
      };
      profile.stats.runHistory.unshift(record);
      profile.stats.runHistory = profile.stats.runHistory.slice(0, HISTORY_LIMIT);
      const leaders = profile.stats.modeLeaders[mode];
      leaders.push(record);
      leaders.sort((a, b) => b.score - a.score || b.distance - a.distance || a.timestamp - b.timestamp);
      profile.stats.modeLeaders[mode] = leaders.slice(0, LEADERBOARD_LIMIT);

      const daily = ensureDailyState();
      daily.totals.distance += distance;
      daily.totals.energy += energy;
      daily.totals.kills += kills;
      daily.totals.runs += 1;

      const missionRewards = [];
      for (const mission of activeMissionDefinitions()) {
        if (daily.completed.includes(mission.id)) continue;
        if (daily.totals[mission.metric] >= mission.target) {
          daily.completed.push(mission.id);
          profile.progress.currency += mission.reward;
          missionRewards.push({ id: mission.id, title: mission.title, reward: mission.reward });
        }
      }

      const bossReward = bossesDefeated * 50;
      if (bossReward > 0) profile.progress.currency += bossReward;

      const achievementRewards = [];
      for (const achievement of ACHIEVEMENTS) {
        if (profile.progress.achievements.includes(achievement.id)) continue;
        if (achievement.test(profile.stats, { distance, energy, kills, playTime, score, mode })) {
          profile.progress.achievements.push(achievement.id);
          profile.progress.currency += achievement.reward;
          achievementRewards.push({ id: achievement.id, title: achievement.title, reward: achievement.reward });
        }
      }

      profile.progress.achievements = Array.from(new Set(profile.progress.achievements));
      const levelAfter = calculateLevel(profile.progress.experience).level;
      const result = {
        missions: missionRewards,
        achievements: achievementRewards,
        bossesDefeated,
        bossReward,
        xpEarned,
        levelBefore,
        levelAfter,
        levelUps: Math.max(0, levelAfter - levelBefore),
        record: JSON.parse(JSON.stringify(record)),
        currencyEarned: bossReward + missionRewards.reduce((sum, item) => sum + item.reward, 0) + achievementRewards.reduce((sum, item) => sum + item.reward, 0)
      };
      result.snapshot = persist();
      return result;
    }

    function getSnapshot() { return snapshot(); }
    function getProfile() { return JSON.parse(JSON.stringify(profile)); }

    ensureDailyState();
    Object.assign(sharedProfile, storage.save(profile));
    profile = sharedProfile;

    return Object.freeze({
      finishRun, getSnapshot, getProfile,
      missionRotations: DAILY_ROTATIONS.length,
      achievementCount: ACHIEVEMENTS.length,
      historyLimit: HISTORY_LIMIT,
      leaderboardLimit: LEADERBOARD_LIMIT,
      calculateLevel
    });
  }

  global.STARDRIFT = global.STARDRIFT || {};
  global.STARDRIFT.Progression = Object.freeze({
    create, localDateKey, dailyRotations: DAILY_ROTATIONS,
    achievements: ACHIEVEMENTS.map(({ id, title, description, reward }) => ({ id, title, description, reward })),
    modes: MODES, ships: SHIPS, worlds: WORLDS, calculateLevel
  });
})(window);
