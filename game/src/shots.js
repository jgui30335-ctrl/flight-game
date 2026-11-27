// Skyline Run — the screenshot scenes behind ?shot=start|play|end.
// Each scene plays the real flight model forward from a fresh sortie,
// steered by a simple autopilot (bank toward the target, hold altitude
// above the terrain ahead, hold speed), so the frame is what a short game
// really looks like and the same seed always gives the same frame.

import { STEP } from './config.js';
import { EVENT_CRASH, EVENT_LAND, stepPlane } from './flight.js';
import { SCREEN_DONE, SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const START_SECONDS = 5;
const PLAY_SECONDS = 26;
const END_LIMIT_SECONDS = 120;

/** Clamp a value into [low, high]. */
function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

/**
 * One autopilot decision: bank toward the target's bearing, pitch toward
 * the target's altitude (never below the terrain ahead by `clearance`),
 * throttle toward the target speed. Returns a stick the flight model
 * accepts. A banked wing turns the nose toward the bank, so the wanted
 * roll is the opposite sign of the heading error: a target to the right
 * (heading error negative) needs a right bank (roll positive).
 */
export function autopilotStick(plane, target, targetSpeed, clearance = 40) {
  const desiredHeading = Math.atan2(target.x - plane.x, target.z - plane.z);
  let headingError = desiredHeading - plane.heading;
  while (headingError > Math.PI) headingError -= Math.PI * 2;
  while (headingError < -Math.PI) headingError += Math.PI * 2;
  const desiredRoll = clamp(-headingError * 0.9, -1.25, 1.25);
  const roll = clamp((desiredRoll - plane.roll) * 2.5, -1, 1);
  // Slow down for a big turn and when close in: a tight turn at cruise
  // speed circles wide around the ring instead of through it.
  const dx0 = target.x - plane.x;
  const dy0 = target.y - plane.y;
  const dz0 = target.z - plane.z;
  const distance0 = Math.sqrt(dx0 * dx0 + dy0 * dy0 + dz0 * dz0);
  let speedTarget = targetSpeed;
  if (Math.abs(headingError) > 0.7) speedTarget = Math.min(speedTarget, 48);
  if (distance0 < 400) speedTarget = Math.min(speedTarget, 42);
  if (distance0 < 200) speedTarget = Math.min(speedTarget, 36);

  // Stay above the terrain ahead, but let the clearance shrink as the
  // target gets close: a gate in the canyon floor cannot be threaded
  // from forty metres above it. The floor is set by the highest ground
  // anywhere on the way to the target, and the ground right under the
  // plane and around it: a local bump the path does not cross can still
  // catch a low wing in a turn.
  const dx = target.x - plane.x;
  const dy = target.y - plane.y;
  const dz = target.z - plane.z;
  const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
  let pathGround = plane.terrain.heightAt(plane.x, plane.z);
  for (const [ox, oz] of [[60, 0], [-60, 0], [0, 60], [0, -60]]) {
    pathGround = Math.max(pathGround, plane.terrain.heightAt(plane.x + ox, plane.z + oz));
  }
  for (let t = 0.2; t <= 1; t += 0.2) {
    const px = plane.x + dx * t;
    const pz = plane.z + dz * t;
    pathGround = Math.max(pathGround, plane.terrain.heightAt(px, pz));
  }
  const clearanceNow = clearance * Math.max(0.25, Math.min(1, distance / 600));
  const desiredAltitude = Math.max(target.y, pathGround + clearanceNow);
  const desiredPitch = clamp((desiredAltitude - plane.y) * 0.03, -0.5, 0.35);
  const pitch = clamp((desiredPitch - plane.pitch) * 2.5, -1, 1);

  return {
    pitch,
    roll,
    throttleUp: plane.speed < speedTarget,
    throttleDown: plane.speed > speedTarget + 6,
  };
}

/**
 * Stage the named scene on `game` ({ plane, terrain, setMission }) and
 * return the screen to draw over it. Any other name stages the title.
 * - start: 5 s of cruise over the valley, title screen.
 * - play: 26 s chasing rings, mid-course, a ring ahead.
 * - end: the landing mission flown to the strip — a completed landing
 *   on the runway, or the crash screen if the approach goes wrong.
 */
export function stageShot(name, game) {
  if (name === 'end') {
    game.setMission('landing');
  } else {
    game.setMission('rings');
  }
  const plane = game.plane;
  const terrain = game.terrain;

  if (name !== 'play' && name !== 'end') {
    const cruise = { x: plane.x, y: plane.y, z: plane.z - 1500 };
    for (let index = 0; index < START_SECONDS / STEP; index += 1) {
      stepPlane(plane, autopilotStick(plane, cruise, 60), STEP);
      if (plane.crashed) break;
    }
    return { screen: SCREEN_TITLE, best: 0 };
  }

  if (name === 'end') {
    // Final approach: aim for a touchdown point on the strip, descending
    // on a gentle glide, slowing to landing speed. No terrain clearance
    // here — the approach is over the flat runway, and the glide runs
    // down to the ground so the wheels actually touch. The target stays
    // ahead of the plane (never a fixed point it can fly past and then
    // try to turn back to), so the approach stays straight and level.
    for (let index = 0; index < END_LIMIT_SECONDS / STEP; index += 1) {
      const glide = Math.max(1.2, (plane.z - 150) * 0.08);
      const target = { x: 0, y: glide, z: plane.z - 300 };
      const events = stepPlane(plane, autopilotStick(plane, target, 42, 0), STEP);
      if (events & EVENT_LAND) return { screen: SCREEN_DONE, best: plane.score };
      if (events & EVENT_CRASH) return { screen: SCREEN_OVER, best: plane.score };
    }
    return { screen: plane.crashed ? SCREEN_OVER : SCREEN_PLAY, best: plane.score };
  }

  // Play: chase the rings for 26 s.
  for (let index = 0; index < PLAY_SECONDS / STEP; index += 1) {
    const target = plane.course[plane.nextRing] ?? { x: plane.x, y: plane.y, z: plane.z - 1000 };
    const events = stepPlane(plane, autopilotStick(plane, target, 65), STEP);
    if (events & EVENT_CRASH) break;
  }
  return { screen: plane.crashed ? SCREEN_OVER : SCREEN_PLAY, best: plane.score };
}
