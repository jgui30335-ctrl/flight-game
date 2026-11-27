// Skyline Run — boot and the one loop: input is read every frame, the
// plane advances in fixed 1/60 s steps (several in a slow frame, none in
// a fast one), and the renderer paints what is there. The game moves
// between five screens: title, play, paused, crashed and mission complete.
// ?seed=N fixes the valley and the courses. ?shot=start|play|end (with
// &seed=N) stages that scene instead of running the loop, paints it twice
// and sets window.__shotReady for a screenshot.

import { BEST_KEY, MISSIONS, STEP } from './config.js';
import { createRandom } from './random.js';
import { createTerrain } from './terrain.js';
import { createPlane, EVENT_CRASH, EVENT_LAND, EVENT_MISSION_DONE, EVENT_RING, resetPlane, stepPlane } from './flight.js';
import { ACTION_CONFIRM, ACTION_MISSION_1, ACTION_MISSION_2, ACTION_MISSION_3, ACTION_PAUSE, createInput } from './input.js';
import { createRenderer, SCREEN_DONE, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { autopilotStick, stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall is dropped. */
const MAX_FRAME = 0.25;
/** Clouds drift slowly; this many, scattered high over the valley. */
const CLOUD_COUNT = 14;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const terrain = createTerrain(seed);
const renderer = createRenderer(canvas);

/** Fixed cloud positions for this seed, high over the valley. */
function makeClouds(seedValue) {
  const random = createRandom(seedValue ^ 0x9e3779b9);
  const clouds = [];
  for (let index = 0; index < CLOUD_COUNT; index += 1) {
    clouds.push({
      x: (random() * 2 - 1) * 1800,
      y: 380 + random() * 140,
      z: (random() * 2 - 1) * 1800,
      size: 60 + random() * 90,
    });
  }
  return clouds;
}

const clouds = makeClouds(seed);

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

// The game object the shot stager works on: the plane, the valley, and a
// way to switch missions (which rebuilds the plane for that sortie).
const game = {
  terrain,
  plane: null,
  mission: MISSIONS[0],
  setMission(id) {
    const mission = MISSIONS.find((candidate) => candidate.id === id) ?? MISSIONS[0];
    this.mission = mission;
    this.plane = createPlane(terrain, mission);
  },
};
game.setMission('rings');

function runShot(name) {
  const scene = stageShot(name, game);
  let painted = 0;
  function paint() {
    renderer.draw({
      plane: game.plane,
      terrain,
      clouds,
      mission: game.mission,
      screen: scene.screen,
      best: scene.best,
      time: game.plane.time,
    });
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput();
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();

  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    resetPlane(game.plane);
    accumulator = 0;
    screen = SCREEN_PLAY;
    announce(`Flying ${game.mission.name}. ${game.mission.blurb}`);
  }

  function endGame() {
    if (game.plane.score > best) {
      best = game.plane.score;
      saveBest(best);
    }
    screen = game.plane.missionDone ? SCREEN_DONE : SCREEN_OVER;
    announce(
      game.plane.missionDone
        ? `Mission complete. Score ${game.plane.score}. Best ${best}.`
        : `Crashed. ${game.plane.crashReason} Score ${game.plane.score}.`,
    );
  }

  function switchMission(index) {
    game.setMission(MISSIONS[index].id);
    announce(`${MISSIONS[index].name}. ${MISSIONS[index].blurb}`);
  }

  function handleActions() {
    const actions = input.takeActions();
    // Mission keys only count off the runway: pressing 1/2/3 mid-flight
    // would throw away the sortie in progress.
    if (screen !== SCREEN_PLAY) {
      if (actions & ACTION_MISSION_1) switchMission(0);
      if (actions & ACTION_MISSION_2) switchMission(1);
      if (actions & ACTION_MISSION_3) switchMission(2);
    }
    if (actions & ACTION_CONFIRM && (screen === SCREEN_TITLE || screen === SCREEN_OVER || screen === SCREEN_DONE)) {
      startGame();
    } else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Flying.');
    }
  }

  function step() {
    if (screen === SCREEN_TITLE) {
      // Attract mode: the autopilot cruises the valley behind the title.
      const target = game.plane.course[game.plane.nextRing] ?? {
        x: game.plane.x,
        y: game.plane.y,
        z: game.plane.z - 1000,
      };
      stepPlane(game.plane, autopilotStick(game.plane, target, 60), STEP);
      if (game.plane.crashed || game.plane.landed) resetPlane(game.plane);
      return;
    }
    const events = stepPlane(game.plane, input.stick(), STEP);
    if (events & EVENT_RING) announce(`Ring ${game.plane.ringsDone} of ${game.plane.course.length}. Score ${game.plane.score}.`);
    if (events & (EVENT_CRASH | EVENT_LAND | EVENT_MISSION_DONE)) endGame();
    else if (game.plane.time >= game.mission.timeLimit) {
      game.plane.crashReason = 'Out of time — the clock ran out before the sortie was done.';
      endGame();
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw({
      plane: game.plane,
      terrain,
      clouds,
      mission: game.mission,
      screen,
      best,
      time: game.plane.time,
    });
  }

  // Leaving the tab pauses a running game rather than letting it fly unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Skyline Run. Press 1, 2 or 3 to pick a mission, Space to fly.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
