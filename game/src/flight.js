// Skyline Run — the flight model: one plane, stepped in fixed time.
// Throttle makes speed, speed makes lift, bank makes the turn; fly it badly
// and it stalls, runs dry, or meets the mountain. The module knows nothing
// about drawing or keys: it takes stick positions and the terrain and
// returns events the game loop can announce and score.

import { FLIGHT } from './config.js';

export const EVENT_NONE = 0;
export const EVENT_RING = 1 << 0; // threaded the next ring or gate
export const EVENT_LAND = 1 << 1; // touched down soft on the runway
export const EVENT_CRASH = 1 << 2; // hit the ground (not a landing)
export const EVENT_FUEL_EMPTY = 1 << 3; // tank ran dry this step
export const EVENT_MISSION_DONE = 1 << 4; // last ring, then a landing

const RING_RADIUS = 34; // metres; the ring's open circle, plus a little for the wingspan
const GATE_RADIUS = 28;

/** Clamp a value into [low, high]. */
function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

/** Wrap an angle into (-PI, PI]. */
function wrapAngle(angle) {
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle <= -Math.PI) angle += Math.PI * 2;
  return angle;
}

/**
 * Create the plane for a mission. `terrain` is the valley from terrain.js,
 * `mission` one of MISSIONS. The plane starts over the runway, climbing
 * out, with a full tank.
 */
export function createPlane(terrain, mission) {
  const course = mission.id === 'canyon' ? terrain.gates : mission.id === 'landing' ? [] : terrain.rings;
  return {
    terrain,
    mission,
    course,
    x: terrain.start.x,
    y: terrain.start.y,
    z: terrain.start.z,
    heading: terrain.start.heading,
    pitch: 0,
    roll: 0,
    speed: terrain.start.speed,
    throttle: 0.62,
    fuel: FLIGHT.startFuel,
    verticalSpeed: 0,
    nextRing: 0,
    ringsDone: 0,
    score: 0,
    time: 0,
    stalled: false,
    engineOut: false,
    landed: false,
    crashed: false,
    crashReason: '',
    missionDone: false,
    ringFlash: 0, // seconds the "ring!" flash stays up
  };
}

/** Reset the plane to the start of its mission (a fresh sortie). */
export function resetPlane(plane) {
  const fresh = createPlane(plane.terrain, plane.mission);
  Object.assign(plane, fresh);
}

/**
 * Step the plane one fixed step. `stick` is { pitch, roll, throttleUp,
 * throttleDown } with pitch/roll in [-1, 1]. Returns an event bitmask.
 */
export function stepPlane(plane, stick, dt) {
  if (plane.crashed || plane.landed) return EVENT_NONE;
  let events = EVENT_NONE;
  plane.time += dt;
  const F = FLIGHT;

  // --- Throttle and fuel ---------------------------------------------------
  if (stick.throttleUp) plane.throttle = clamp(plane.throttle + F.throttleRate * dt, 0, 1);
  if (stick.throttleDown) plane.throttle = clamp(plane.throttle - F.throttleRate * dt, 0, 1);
  if (plane.fuel <= 0) {
    if (!plane.engineOut) {
      plane.engineOut = true;
      events |= EVENT_FUEL_EMPTY;
    }
    plane.throttle = 0;
  } else {
    const burn = F.fuelBurnIdle + plane.throttle * (F.fuelBurnFull - F.fuelBurnIdle);
    plane.fuel = Math.max(0, plane.fuel - burn * dt);
  }

  // --- Speed: thrust against drag, gravity on a climb or dive --------------
  const thrust = plane.engineOut ? 0 : plane.throttle * F.thrustAccel;
  const drag = F.dragK * plane.speed * plane.speed;
  const along = -F.gravity * Math.sin(plane.pitch) * 0.55;
  plane.speed = Math.max(0, plane.speed + (thrust - drag + along) * dt);

  // --- Stall: below stall speed the wing barely answers --------------------
  const authority = clamp(plane.speed / F.stallSpeed, 0.25, 1);
  plane.stalled = plane.speed < F.stallSpeed;
  if (plane.stalled) plane.pitch -= 0.5 * dt; // the nose drops on its own

  // --- Attitude -------------------------------------------------------------
  plane.pitch = clamp(plane.pitch + stick.pitch * F.pitchRate * authority * dt, -0.9, 0.9);
  plane.roll = clamp(plane.roll + stick.roll * F.rollRate * authority * dt, -1.35, 1.35);
  if (stick.roll === 0) {
    // Hands off the stick and the wings drift back toward level.
    const level = F.autoLevel * dt;
    plane.roll = Math.abs(plane.roll) <= level ? 0 : plane.roll - Math.sign(plane.roll) * level;
  }
  // A banked wing turns the nose: coordinated turn, tighter when slow.
  plane.heading = wrapAngle(
    plane.heading - Math.tan(plane.roll) * (F.gravity / Math.max(plane.speed, 12)) * F.turnRate * dt,
  );

  // --- Position ---------------------------------------------------------------
  const forwardX = Math.sin(plane.heading) * Math.cos(plane.pitch);
  const forwardZ = Math.cos(plane.heading) * Math.cos(plane.pitch);
  const forwardY = Math.sin(plane.pitch);
  plane.x += forwardX * plane.speed * dt;
  plane.z += forwardZ * plane.speed * dt;
  plane.verticalSpeed = forwardY * plane.speed;
  plane.y += plane.verticalSpeed * dt;
  plane.ringFlash = Math.max(0, plane.ringFlash - dt);

  // Keep the sortie inside the valley: a soft wall turns the nose home.
  const half = 1950;
  if (Math.abs(plane.x) > half || Math.abs(plane.z) > half) {
    plane.heading = wrapAngle(Math.atan2(-plane.x, -plane.z));
  }

  // --- Rings and gates --------------------------------------------------------
  const target = plane.course[plane.nextRing];
  if (target && plane.nextRing < plane.course.length) {
    const radius = plane.mission.id === 'canyon' ? GATE_RADIUS : RING_RADIUS;
    const dx = plane.x - target.x;
    const dy = plane.y - target.y;
    const dz = plane.z - target.z;
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (distance < radius) {
      plane.nextRing += 1;
      plane.ringsDone += 1;
      plane.score += 100;
      plane.ringFlash = 1.2;
      events |= EVENT_RING;
    }
  }

  // --- Ground -----------------------------------------------------------------
  const ground = plane.terrain.heightAt(plane.x, plane.z);
  if (plane.y <= ground + 1.5) {
    const onStrip = plane.terrain.onRunway(plane.x, plane.z);
    const soft = plane.verticalSpeed > -F.maxDescentForLanding;
    const slow = plane.speed < F.maxSpeedForLanding;
    const level = Math.abs(plane.roll) < 0.35 && Math.abs(plane.pitch) < 0.25;
    const courseDone = plane.mission.id === 'landing' || plane.nextRing >= plane.course.length;
    if (onStrip && soft && slow && level && courseDone) {
      plane.y = ground + 1.5;
      plane.landed = true;
      const centre = 1 - Math.abs(plane.x) / 22;
      const softness = 1 - Math.min(1, Math.abs(plane.verticalSpeed) / F.maxDescentForLanding);
      plane.score += Math.round(250 + 250 * centre + 250 * softness);
      plane.missionDone = true;
      events |= EVENT_LAND | EVENT_MISSION_DONE;
    } else {
      plane.y = ground + 1.5;
      plane.crashed = true;
      plane.crashReason = onStrip
        ? 'Hard landing — too fast, too steep, or too banked for the strip.'
        : 'Terrain impact — the mountain wins this one.';
      events |= EVENT_CRASH;
    }
  }

  return events;
}
