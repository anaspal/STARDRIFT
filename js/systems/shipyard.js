/* STARDRIFT 2.0 — local ship catalog, unlocks, selection, and cosmetic engine colors. */
(function (global) {
  'use strict';

  const SHIPS = Object.freeze([
    Object.freeze({
      id: 'starter', name: 'مركبة الاستكشاف', english: 'PATHFINDER', role: 'متوازنة', price: 0,
      description: 'السفينة الأساسية. متوازنة وسهلة التحكم ومناسبة لكل الرحلات.',
      stats: Object.freeze({ handling: 1, fireRate: 1, weaponPower: 1, hullBonus: 0 }),
      visual: Object.freeze({ profile: 'balanced', hullColor: 0xF5F0E8, wingColor: 0xE6DFD0, accentColor: 0xE0640F, cockpitColor: 0x07090D, wingSpan: 1 })
    }),
    Object.freeze({
      id: 'comet', name: 'مركبة المذنّب', english: 'COMET RUNNER', role: 'سريعة', price: 250,
      description: 'خفيفة وسريعة الاستجابة، لكنها أقل قوة في كل ضربة.',
      stats: Object.freeze({ handling: 1.2, fireRate: 1.08, weaponPower: 0.92, hullBonus: 0 }),
      visual: Object.freeze({ profile: 'comet', hullColor: 0xE7F8FF, wingColor: 0xA8DDEE, accentColor: 0x37D6FF, cockpitColor: 0x06121B, wingSpan: 1.12 })
    }),
    Object.freeze({
      id: 'guardian', name: 'مركبة الحارس', english: 'AEGIS GUARDIAN', role: 'مدرّعة', price: 500,
      description: 'هيكل مدرّع ونقطة سلامة إضافية في Adventure، مقابل حركة أبطأ قليلًا.',
      stats: Object.freeze({ handling: 0.92, fireRate: 0.96, weaponPower: 1, hullBonus: 1 }),
      visual: Object.freeze({ profile: 'guardian', hullColor: 0xDDE8E8, wingColor: 0x789A9A, accentColor: 0x65E6C4, cockpitColor: 0x061515, wingSpan: 1.24 })
    }),
    Object.freeze({
      id: 'phantom', name: 'مركبة الشبح', english: 'PHANTOM VEIL', role: 'هجومية', price: 750,
      description: 'نظام إطلاق أسرع وقدرة مناورة جيدة، مع ضرر أقل قليلًا لكل مقذوف.',
      stats: Object.freeze({ handling: 1.1, fireRate: 1.17, weaponPower: 0.9, hullBonus: 0 }),
      visual: Object.freeze({ profile: 'phantom', hullColor: 0xB9B9D0, wingColor: 0x45465F, accentColor: 0xB58BFF, cockpitColor: 0x090713, wingSpan: 1.08 })
    }),
    Object.freeze({
      id: 'titan', name: 'مركبة العملاق', english: 'TITAN HEAVY', role: 'ثقيلة', price: 1000,
      description: 'مدافع قوية وهيكل متين، لكنها أبطأ وأقل سرعة في إطلاق النار.',
      stats: Object.freeze({ handling: 0.82, fireRate: 0.88, weaponPower: 1.16, hullBonus: 1 }),
      visual: Object.freeze({ profile: 'titan', hullColor: 0xE4D3B2, wingColor: 0x9B7950, accentColor: 0xFFD36A, cockpitColor: 0x17100A, wingSpan: 1.3 })
    })
  ]);

  const ENGINE_COLORS = Object.freeze([
    Object.freeze({ id: 'orange', label: 'برتقالي', hex: '#FF7A1A', price: 0 }),
    Object.freeze({ id: 'cyan', label: 'سماوي', hex: '#42CFFF', price: 40 }),
    Object.freeze({ id: 'violet', label: 'بنفسجي', hex: '#A78BFA', price: 40 }),
    Object.freeze({ id: 'mint', label: 'نعناعي', hex: '#65E6A8', price: 40 }),
    Object.freeze({ id: 'gold', label: 'ذهبي', hex: '#FFD36A', price: 40 })
  ]);

  function clone(value) { return JSON.parse(JSON.stringify(value)); }

  function create(profile) {
    const storage = global.STARDRIFT && global.STARDRIFT.Storage;
    if (!storage) throw new Error('STARDRIFT.Storage must load before Shipyard');
    const sharedProfile = profile && typeof profile === 'object' ? profile : storage.load();
    Object.assign(sharedProfile, storage.normalizeProfile(sharedProfile));

    function persist() {
      Object.assign(sharedProfile, storage.save(sharedProfile));
      return snapshot();
    }

    function shipById(id) { return SHIPS.find(ship => ship.id === id) || SHIPS[0]; }
    function colorByHex(hex) { return ENGINE_COLORS.find(color => color.hex.toLowerCase() === String(hex).toLowerCase()) || ENGINE_COLORS[0]; }
    function selectedShip() {
      const id = sharedProfile.progress.selectedShip;
      return shipById(sharedProfile.progress.unlockedShips.includes(id) ? id : 'starter');
    }

    function snapshot() {
      const progress = sharedProfile.progress;
      return {
        currency: progress.currency,
        selectedShip: selectedShip().id,
        ships: SHIPS.map(ship => ({ ...clone(ship), unlocked: progress.unlockedShips.includes(ship.id), selected: progress.selectedShip === ship.id })),
        selectedEngineColor: progress.selectedEngineColor,
        engineColors: ENGINE_COLORS.map(color => ({ ...color, unlocked: progress.unlockedEngineColors.includes(color.hex), selected: progress.selectedEngineColor === color.hex }))
      };
    }

    function purchase(id) {
      const ship = shipById(id);
      if (ship.id !== id) return { ok: false, reason: 'unknown-ship', snapshot: snapshot() };
      if (sharedProfile.progress.unlockedShips.includes(id)) return { ok: false, reason: 'already-unlocked', snapshot: snapshot() };
      if (sharedProfile.progress.currency < ship.price) return { ok: false, reason: 'insufficient-funds', snapshot: snapshot() };
      sharedProfile.progress.currency -= ship.price;
      sharedProfile.progress.unlockedShips.push(id);
      persist();
      return { ok: true, reason: 'purchased', ship: clone(ship), snapshot: snapshot() };
    }

    function select(id) {
      const ship = shipById(id);
      if (ship.id !== id) return { ok: false, reason: 'unknown-ship', snapshot: snapshot() };
      if (!sharedProfile.progress.unlockedShips.includes(id)) return { ok: false, reason: 'locked', snapshot: snapshot() };
      sharedProfile.progress.selectedShip = id;
      persist();
      return { ok: true, reason: 'selected', ship: clone(ship), snapshot: snapshot() };
    }

    function unlockEngineColor(hex) {
      const color = colorByHex(hex);
      if (color.hex.toLowerCase() !== String(hex).toLowerCase()) return { ok: false, reason: 'unknown-color', snapshot: snapshot() };
      if (sharedProfile.progress.unlockedEngineColors.includes(color.hex)) return { ok: false, reason: 'already-unlocked', snapshot: snapshot() };
      if (sharedProfile.progress.currency < color.price) return { ok: false, reason: 'insufficient-funds', snapshot: snapshot() };
      sharedProfile.progress.currency -= color.price;
      sharedProfile.progress.unlockedEngineColors.push(color.hex);
      sharedProfile.progress.selectedEngineColor = color.hex;
      persist();
      return { ok: true, reason: 'purchased', color: clone(color), snapshot: snapshot() };
    }

    function selectEngineColor(hex) {
      const color = colorByHex(hex);
      if (color.hex.toLowerCase() !== String(hex).toLowerCase()) return { ok: false, reason: 'unknown-color', snapshot: snapshot() };
      if (!sharedProfile.progress.unlockedEngineColors.includes(color.hex)) return { ok: false, reason: 'locked', snapshot: snapshot() };
      sharedProfile.progress.selectedEngineColor = color.hex;
      persist();
      return { ok: true, reason: 'selected', color: clone(color), snapshot: snapshot() };
    }

    return Object.freeze({
      getCatalog: snapshot,
      getSelectedShip: () => clone(selectedShip()),
      getSelectedEngineColor: () => sharedProfile.progress.selectedEngineColor,
      getShip: id => clone(shipById(id)),
      purchase, select, unlockEngineColor, selectEngineColor,
      ships: SHIPS.map(clone), engineColors: ENGINE_COLORS.map(clone)
    });
  }

  global.STARDRIFT = global.STARDRIFT || {};
  global.STARDRIFT.Shipyard = Object.freeze({ create, ships: SHIPS, engineColors: ENGINE_COLORS });
})(window);
