/* STARDRIFT 2.0 — five local world themes and progression milestones. */
(function (global) {
  'use strict';

  const WORLDS = Object.freeze([
    Object.freeze({
      id: 'earth-orbit', title: 'مدارات الأرض', english: 'EARTH ORBIT', subtitle: 'بداية الرحلة بين الكواكب',
      startDistance: 0, bossDistance: 2200, bossName: 'حارس المدار', bossTitle: 'SENTINEL ALPHA', bossColor: 0x62CFFF,
      background: 0x0D1A2B, fog: 0x172C46, fogNear: 36, fogFar: 250, star: 0xD8EEFF,
      rocks: [0x657A90, 0x596A7C, 0x8395A6, 0x64717E], ambient: 0x9FC9F0, key: 0xA8D8FF, keyIntensity: 0.72,
      hazard: 1.0, asteroidScale: 1.0, attackRate: 1.0
    }),
    Object.freeze({
      id: 'asteroid-belt', title: 'حزام الكويكبات', english: 'ASTEROID BELT', subtitle: 'ممر صخري عالي الخطورة',
      startDistance: 3000, bossDistance: 5200, bossName: 'عملاق الحطام', bossTitle: 'CRAG TITAN', bossColor: 0xFFC36B,
      background: 0x171715, fog: 0x30291F, fogNear: 32, fogFar: 220, star: 0xFFE7C9,
      rocks: [0x82715C, 0x6D6254, 0x99836A, 0x71685F], ambient: 0xD6B98D, key: 0xFFE0B0, keyIntensity: 0.68,
      hazard: 1.16, asteroidScale: 1.12, attackRate: 1.05
    }),
    Object.freeze({
      id: 'mars-frontier', title: 'جبهة المريخ', english: 'MARS FRONTIER', subtitle: 'مدارات حمراء وعواصف غبارية',
      startDistance: 6000, bossDistance: 8200, bossName: 'حارس المريخ', bossTitle: 'RED WARDEN', bossColor: 0xFF8068,
      background: 0x24130F, fog: 0x4B241B, fogNear: 30, fogFar: 205, star: 0xFFE0D4,
      rocks: [0x96604A, 0x754A3D, 0xA87557, 0x815044], ambient: 0xD49B83, key: 0xFFB28A, keyIntensity: 0.76,
      hazard: 1.12, asteroidScale: 1.08, attackRate: 1.12
    }),
    Object.freeze({
      id: 'saturn-system', title: 'نظام زحل', english: 'SATURN SYSTEM', subtitle: 'حلقات عملاقة وحقول جاذبية',
      startDistance: 9000, bossDistance: 11200, bossName: 'عملاق الحلقات', bossTitle: 'RING COLOSSUS', bossColor: 0xD7B8FF,
      background: 0x171727, fog: 0x343149, fogNear: 34, fogFar: 230, star: 0xF1E7FF,
      rocks: [0x827B91, 0x6B687C, 0xA095A8, 0x76718A], ambient: 0xBDB2DF, key: 0xE2D1FF, keyIntensity: 0.72,
      hazard: 1.2, asteroidScale: 1.04, attackRate: 1.18
    }),
    Object.freeze({
      id: 'nebula-core', title: 'قلب السديم', english: 'NEBULA CORE', subtitle: 'أبعد منطقة في الرحلة',
      startDistance: 12000, bossDistance: 14200, bossName: 'سيّد الفراغ', bossTitle: 'VOID SOVEREIGN', bossColor: 0xB58BFF,
      background: 0x170D2A, fog: 0x38204F, fogNear: 28, fogFar: 195, star: 0xE9D9FF,
      rocks: [0x765A91, 0x58466F, 0x9473AF, 0x65527E], ambient: 0xAC8DD2, key: 0xD2ADFF, keyIntensity: 0.82,
      hazard: 1.26, asteroidScale: 1.1, attackRate: 1.25
    })
  ]);

  function create(environment) {
    const env = environment || {};
    let currentIndex = -1;

    function apply(index) {
      const world = WORLDS[Math.max(0, Math.min(WORLDS.length - 1, index))];
      if (env.config) env.config.bg = world.background;
      if (env.renderer && typeof env.renderer.setClearColor === 'function') env.renderer.setClearColor(world.background);
      if (env.scene && env.scene.fog) {
        if (env.scene.fog.color && typeof env.scene.fog.color.setHex === 'function') env.scene.fog.color.setHex(world.fog);
        env.scene.fog.near = world.fogNear;
        env.scene.fog.far = world.fogFar;
      }
      if (env.stars) {
        if (env.stars.points && env.stars.points.material && env.stars.points.material.color) env.stars.points.material.color.setHex(world.star);
        if (env.stars.lines && env.stars.lines.material && env.stars.lines.material.color) env.stars.lines.material.color.setHex(world.star);
      }
      if (Array.isArray(env.rockMaterials)) env.rockMaterials.forEach((material, i) => {
        if (material && material.color && typeof material.color.setHex === 'function') material.color.setHex(world.rocks[i % world.rocks.length]);
      });
      if (env.ambientLight && env.ambientLight.color) env.ambientLight.color.setHex(world.ambient);
      if (env.keyLight) {
        if (env.keyLight.color) env.keyLight.color.setHex(world.key);
        env.keyLight.intensity = world.keyIntensity;
      }
      currentIndex = Math.max(0, Math.min(WORLDS.length - 1, index));
      return world;
    }

    function indexForDistance(distance) {
      const value = Number.isFinite(Number(distance)) ? Math.max(0, Number(distance)) : 0;
      let index = 0;
      for (let i = 1; i < WORLDS.length; i++) if (value >= WORLDS[i].startDistance) index = i;
      return index;
    }

    function update(distance) {
      const next = indexForDistance(distance);
      if (next === currentIndex) return null;
      const previous = currentIndex >= 0 ? WORLDS[currentIndex] : null;
      const world = apply(next);
      return { from: previous, to: world, index: next };
    }

    function reset() { return apply(0); }
    function getCurrent() { return WORLDS[Math.max(0, currentIndex)]; }
    function getWorld(index) { return WORLDS[Math.max(0, Math.min(WORLDS.length - 1, Math.floor(Number(index) || 0)))]; }
    function getWorldCount() { return WORLDS.length; }
    function getWorldsVisited(distance) { return indexForDistance(distance) + 1; }

    apply(0);
    return Object.freeze({ update, reset, getCurrent, getWorld, getWorldCount, getWorldsVisited, definitions: WORLDS });
  }

  global.STARDRIFT = global.STARDRIFT || {};
  global.STARDRIFT.Worlds = Object.freeze({ create, definitions: WORLDS });
})(window);
