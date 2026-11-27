// Skyline Run — the valley: a seeded heightfield, the flat runway strip,
// and the courses (rings and canyon gates) each mission flies.
// One call builds it all from a seed; the same seed always builds the same
// valley, so a screenshot scene replays exactly.

import { FLIGHT, RUNWAY, WORLD } from './config.js';
import { createRandom, makeFractalNoise } from './random.js';

/** How far a course waypoint sits from the valley floor, in metres. */
const RING_CLEARANCE = 55;
const GATE_CLEARANCE = 26;

/** A course waypoint: where it is and which way the ring faces. */
function makeWaypoint(x, y, z, heading) {
  return { x, y, z, heading };
}

/** Blend factor 0..1 across the runway's blend zone. */
function runwayBlend(x, z) {
  const dx = Math.abs(x - RUNWAY.x) - RUNWAY.halfWidth;
  const dz = Math.max(RUNWAY.zStart - z, z - RUNWAY.zEnd, 0);
  const outside = Math.max(dx, dz);
  if (outside <= 0) return 1;
  if (outside >= RUNWAY.blend) return 0;
  const t = outside / RUNWAY.blend;
  return 1 - t * t * (3 - 2 * t);
}

/** The airfield: a flat clearing around the runway for a safe approach. */
const AIRFIELD = { xMin: -220, xMax: 220, zMin: -180, zMax: 1150, blend: 160 };

/** Blend factor 0..1 across the airfield's blend zone. */
function airfieldBlend(x, z) {
  const dx = Math.max(AIRFIELD.xMin - x, x - AIRFIELD.xMax, 0);
  const dz = Math.max(AIRFIELD.zMin - z, z - AIRFIELD.zMax, 0);
  const outside = Math.hypot(dx, dz);
  if (outside <= 0) return 1;
  if (outside >= AIRFIELD.blend) return 0;
  const t = outside / AIRFIELD.blend;
  return 1 - t * t * (3 - 2 * t);
}

/**
 * Build the valley from `seed`. Returns the heightfield and the courses:
 * - heightAt(x, z): ground height in metres (0 on the runway).
 * - rings: the Ring Run course, 8 rings in a loop over the valley.
 * - gates: the Canyon Dash course, 10 low gates down the carved canyon.
 * - start: where a sortie begins (over the runway, climbing out).
 */
export function createTerrain(seed) {
  const random = createRandom(seed);
  const fractal = makeFractalNoise(random, [
    { frequency: 3, amplitude: 0.55 },
    { frequency: 7, amplitude: 0.3 },
    { frequency: 15, amplitude: 0.15 },
  ]);

  const half = WORLD.size / 2;
  const heights = new Float32Array(WORLD.grid * WORLD.grid);

  // Raw fractal heights, rising toward the edges so the valley is ringed
  // by mountains, then flattened across the runway strip.
  for (let iz = 0; iz < WORLD.grid; iz += 1) {
    for (let ix = 0; ix < WORLD.grid; ix += 1) {
      const x = -half + (ix / (WORLD.grid - 1)) * WORLD.size;
      const z = -half + (iz / (WORLD.grid - 1)) * WORLD.size;
      const edge = Math.max(Math.abs(x), Math.abs(z)) / half; // 0 centre, 1 edge
      const ridge = edge * edge * 0.55;
      let h = (fractal(ix / (WORLD.grid - 1), iz / (WORLD.grid - 1)) + ridge) * WORLD.maxHeight * 0.62;
      h = Math.max(0, h - 6);
      const blend = Math.max(runwayBlend(x, z), airfieldBlend(x, z));
      heights[iz * WORLD.grid + ix] = h * (1 - blend);
    }
  }

  // Carve the canyon: a low winding channel down the west side for the dash.
  // It runs east at its north end (near the airfield, so the entry is a
  // gentle turn) and winds west as it runs south.
  const canyon = [];
  for (let step = 0; step <= 24; step += 1) {
    const t = step / 24;
    canyon.push({
      x: -500 - (1 - t) * 400 + Math.sin(t * 6.5) * 130,
      z: -1750 + t * 3200,
    });
  }
  for (let iz = 0; iz < WORLD.grid; iz += 1) {
    for (let ix = 0; ix < WORLD.grid; ix += 1) {
      const x = -half + (ix / (WORLD.grid - 1)) * WORLD.size;
      const z = -half + (iz / (WORLD.grid - 1)) * WORLD.size;
      let nearest = Infinity;
      for (const point of canyon) {
        const dx = x - point.x;
        const dz = z - point.z;
        nearest = Math.min(nearest, dx * dx + dz * dz);
      }
      const distance = Math.sqrt(nearest);
      if (distance < 280) {
        const carve = 1 - (distance / 280) * (distance / 280);
        const index = iz * WORLD.grid + ix;
        heights[index] = Math.max(0, heights[index] - carve * 46);
      }
    }
  }

  /** Ground height at world (x, z), bilinear between samples. */
  function heightAt(x, z) {
    const gx = ((x + half) / WORLD.size) * (WORLD.grid - 1);
    const gz = ((z + half) / WORLD.size) * (WORLD.grid - 1);
    const ix = Math.max(0, Math.min(WORLD.grid - 2, Math.floor(gx)));
    const iz = Math.max(0, Math.min(WORLD.grid - 2, Math.floor(gz)));
    const fx = Math.max(0, Math.min(1, gx - ix));
    const fz = Math.max(0, Math.min(1, gz - iz));
    const a = heights[iz * WORLD.grid + ix];
    const b = heights[iz * WORLD.grid + ix + 1];
    const c = heights[(iz + 1) * WORLD.grid + ix];
    const d = heights[(iz + 1) * WORLD.grid + ix + 1];
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  }

  /** True on the runway strip itself (not just the blended apron). */
  function onRunway(x, z) {
    return (
      Math.abs(x - RUNWAY.x) <= RUNWAY.halfWidth &&
      z >= RUNWAY.zStart &&
      z <= RUNWAY.zEnd
    );
  }

  // Ring Run course: a wide loop over the valley, rings facing the course.
  // The first ring is ahead of the start (the plane climbs out toward -z),
  // and the loop winds around the valley back toward the runway.
  const rings = [];
  const ringAngles = [2.8, 3.45, 4.1, 4.75, 5.4, 6.05, 0.4, 1.05];
  for (let index = 0; index < ringAngles.length; index += 1) {
    const angle = ringAngles[index];
    const radius = 950 + (index % 3) * 170;
    const x = Math.sin(angle) * radius;
    const z = 300 + Math.cos(angle) * radius * 0.9;
    const heading = Math.atan2(
      Math.sin(ringAngles[(index + 1) % ringAngles.length]) * radius - x,
      Math.cos(ringAngles[(index + 1) % ringAngles.length]) * radius * 0.9 - z,
    );
    rings.push(makeWaypoint(x, heightAt(x, z) + RING_CLEARANCE + (index % 2) * 35, z, heading));
  }

  // Canyon Dash gates: every second canyon point, low over the carved floor.
  // Ten gates, run north to south: the plane climbs out heading south and
  // enters the canyon at its north mouth, so the course flows the way the
  // plane is already flying. The first gate sits well south of the start,
  // so the entry turn is gradual instead of a U-turn at the gate.
  const gateOrder = [];
  for (let index = 18; index >= 0; index -= 2) gateOrder.push(index);
  const gates = gateOrder.map((index, order) => {
    const point = canyon[index];
    const next = canyon[gateOrder[Math.min(order + 1, gateOrder.length - 1)]];
    return makeWaypoint(
      point.x,
      heightAt(point.x, point.z) + GATE_CLEARANCE,
      point.z,
      Math.atan2(next.x - point.x, next.z - point.z),
    );
  });

  const start = {
    x: RUNWAY.x,
    y: FLIGHT.startAltitude,
    z: RUNWAY.zEnd + 350,
    heading: Math.PI, // flying back down the strip, toward the runway
    speed: FLIGHT.startSpeed,
  };

  return { heightAt, onRunway, rings, gates, start, heights, canyon };
}
