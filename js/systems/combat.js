/* STARDRIFT 2.0 — self-contained combat and power-up state.
 * Pure gameplay state: no DOM, renderer, network, or third-party dependency.
 */
(function (global) {
  'use strict';

  const MAX_HULL = 3;
  const DURATIONS = Object.freeze({ shield: 8, triple: 12, rapid: 10, invulnerability: 1.15, shieldGrace: 0.65 });

  function create() {
    const combat = {
      mode: 'classic',
      hull: MAX_HULL,
      maxHull: MAX_HULL,
      shieldTimer: 0,
      invulnerableTimer: 0,
      tripleTimer: 0,
      rapidTimer: 0,

      reset(mode, hullBonus) {
        this.mode = mode === 'adventure' ? 'adventure' : 'classic';
        this.maxHull = MAX_HULL + (this.mode === 'adventure' && Number(hullBonus) > 0 ? 1 : 0);
        this.hull = this.maxHull;
        this.shieldTimer = 0;
        this.invulnerableTimer = 0;
        this.tripleTimer = 0;
        this.rapidTimer = 0;
        return this.snapshot();
      },

      update(delta) {
        const dt = Number.isFinite(delta) ? Math.max(0, delta) : 0;
        this.shieldTimer = Math.max(0, this.shieldTimer - dt);
        this.invulnerableTimer = Math.max(0, this.invulnerableTimer - dt);
        this.tripleTimer = Math.max(0, this.tripleTimer - dt);
        this.rapidTimer = Math.max(0, this.rapidTimer - dt);
      },

      takeHit() {
        if (this.mode !== 'adventure') return 'fatal';
        if (this.invulnerableTimer > 0) return 'ignored';
        if (this.shieldTimer > 0) {
          this.shieldTimer = 0;
          this.invulnerableTimer = DURATIONS.shieldGrace;
          return 'shielded';
        }
        this.hull = Math.max(0, this.hull - 1);
        this.invulnerableTimer = DURATIONS.invulnerability;
        return this.hull > 0 ? 'damaged' : 'fatal';
      },

      repair(amount) {
        const value = Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0;
        const before = this.hull;
        this.hull = Math.min(this.maxHull, this.hull + value);
        return this.hull - before;
      },

      activateShield(seconds) {
        this.shieldTimer = Math.max(this.shieldTimer, Number.isFinite(seconds) ? Math.max(0, seconds) : DURATIONS.shield);
        return this.shieldTimer;
      },

      activateWeapon(kind, seconds) {
        const duration = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
        if (kind === 'triple') this.tripleTimer = Math.max(this.tripleTimer, duration || DURATIONS.triple);
        if (kind === 'rapid') this.rapidTimer = Math.max(this.rapidTimer, duration || DURATIONS.rapid);
      },

      isShielded() { return this.mode === 'adventure' && this.shieldTimer > 0; },
      isInvulnerable() { return this.mode === 'adventure' && this.invulnerableTimer > 0; },
      isTripleShot() { return this.mode === 'adventure' && this.tripleTimer > 0; },
      isRapidFire() { return this.mode === 'adventure' && this.rapidTimer > 0; },

      effects() {
        const result = [];
        if (this.isShielded()) result.push({ id: 'shield', label: 'درع', seconds: Math.ceil(this.shieldTimer) });
        if (this.isTripleShot()) result.push({ id: 'triple', label: 'إطلاق ثلاثي', seconds: Math.ceil(this.tripleTimer) });
        if (this.isRapidFire()) result.push({ id: 'rapid', label: 'إطلاق سريع', seconds: Math.ceil(this.rapidTimer) });
        if (this.isInvulnerable() && !this.isShielded()) result.push({ id: 'grace', label: 'حماية مؤقتة', seconds: Math.ceil(this.invulnerableTimer) });
        return result;
      },

      snapshot() {
        return {
          mode: this.mode,
          hull: this.hull,
          maxHull: this.maxHull,
          shieldTimer: this.shieldTimer,
          invulnerableTimer: this.invulnerableTimer,
          tripleTimer: this.tripleTimer,
          rapidTimer: this.rapidTimer
        };
      }
    };
    combat.reset('classic');
    return combat;
  }

  global.STARDRIFT = global.STARDRIFT || {};
  global.STARDRIFT.Combat = Object.freeze({ create, maxHull: MAX_HULL, durations: DURATIONS });
})(window);
