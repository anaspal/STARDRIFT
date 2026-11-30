/* STARDRIFT 2.0 — validated settings shared by the game and its UI. */
(function (global) {
  'use strict';

  const QUALITY_MODES = Object.freeze(['auto', 'low', 'balanced', 'high']);

  function normalize(input) {
    const source = input && typeof input === 'object' ? input : {};
    return {
      quality: QUALITY_MODES.includes(source.quality) ? source.quality : 'balanced',
      volume: clamp(source.volume, 0.8, 0, 1),
      muted: source.muted === true,
      sensitivity: clamp(source.sensitivity, 1, 0.5, 1.5),
      gameMode: source.gameMode === 'adventure' ? 'adventure' : 'classic'
    };
  }

  function clamp(value, fallback, min, max) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, number));
  }

  global.STARDRIFT = global.STARDRIFT || {};
  global.STARDRIFT.Settings = Object.freeze({ normalize, qualityModes: QUALITY_MODES });
})(window);
