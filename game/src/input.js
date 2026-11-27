// Skyline Run — keyboard input: the stick and the buttons.
// The game loop reads the stick every step (held keys are axes) and drains
// the action queue for one-shot presses (start, pause, mission select).

import { KEYS } from './config.js';

export const ACTION_CONFIRM = 1 << 0;
export const ACTION_PAUSE = 1 << 1;
export const ACTION_MISSION_1 = 1 << 2;
export const ACTION_MISSION_2 = 1 << 3;
export const ACTION_MISSION_3 = 1 << 4;

const ACTION_BY_CODE = new Map();
for (const code of KEYS.confirm) ACTION_BY_CODE.set(code, ACTION_CONFIRM);
for (const code of KEYS.pause) ACTION_BY_CODE.set(code, ACTION_PAUSE);
ACTION_BY_CODE.set('Digit1', ACTION_MISSION_1);
ACTION_BY_CODE.set('Digit2', ACTION_MISSION_2);
ACTION_BY_CODE.set('Digit3', ACTION_MISSION_3);

/** True when any of the codes in `list` is currently held. */
function anyHeld(held, list) {
  for (const code of list) if (held.has(code)) return true;
  return false;
}

/**
 * Attach keyboard listeners to the page and return the input handle:
 * - stick(): the current stick position { pitch, roll, throttleUp, throttleDown }
 *   with pitch/roll in [-1, 1] (pitch +1 is nose up).
 * - takeActions(): the actions pressed since the last call, as a bitmask.
 * - blur(): forget held keys (used when the page loses focus).
 */
export function createInput() {
  const held = new Set();
  let queued = 0;

  function onKeyDown(event) {
    if (event.repeat) return;
    if (ACTION_BY_CODE.has(event.code)) queued |= ACTION_BY_CODE.get(event.code);
    held.add(event.code);
    // The game owns the arrow keys and space: keep the page from scrolling.
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
      event.preventDefault();
    }
  }

  function onKeyUp(event) {
    held.delete(event.code);
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  return {
    stick() {
      const pitch = (anyHeld(held, KEYS.pitchUp) ? 1 : 0) - (anyHeld(held, KEYS.pitchDown) ? 1 : 0);
      const roll = (anyHeld(held, KEYS.rollRight) ? 1 : 0) - (anyHeld(held, KEYS.rollLeft) ? 1 : 0);
      return {
        pitch,
        roll,
        throttleUp: anyHeld(held, KEYS.throttleUp),
        throttleDown: anyHeld(held, KEYS.throttleDown),
      };
    },
    takeActions() {
      const actions = queued;
      queued = 0;
      return actions;
    },
    blur() {
      held.clear();
      queued = 0;
    },
  };
}
