/* STARDRIFT 2.0 — explicit game-state transitions. */
(function (global) {
  'use strict';

  const TRANSITIONS = Object.freeze({
    menu: Object.freeze(['playing']),
    playing: Object.freeze(['paused', 'over', 'menu']),
    paused: Object.freeze(['playing', 'menu']),
    over: Object.freeze(['playing', 'menu'])
  });

  function create(initialState) {
    let current = Object.prototype.hasOwnProperty.call(TRANSITIONS, initialState) ? initialState : 'menu';

    return Object.freeze({
      get current() { return current; },
      canTransition(nextState) {
        return nextState === current || Boolean(TRANSITIONS[current] && TRANSITIONS[current].includes(nextState));
      },
      transition(nextState) {
        if (nextState === current) return true;
        if (!TRANSITIONS[current] || !TRANSITIONS[current].includes(nextState)) return false;
        current = nextState;
        return true;
      },
      availableTransitions() {
        return (TRANSITIONS[current] || []).slice();
      }
    });
  }

  global.STARDRIFT = global.STARDRIFT || {};
  global.STARDRIFT.StateMachine = Object.freeze({ create, states: Object.freeze(Object.keys(TRANSITIONS)) });
})(window);
