// Skyline Run — deterministic randomness: a small seeded PRNG and the
// value-noise helpers the terrain and the courses are built from.
// Nothing here reads the clock: the same seed always builds the same valley.

/** Mulberry32: a tiny seeded generator with a long period. */
export function createRandom(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smoothstep used to blend lattice values in the noise. */
function smooth(t) {
  return t * t * (3 - 2 * t);
}

/**
 * Make a 2D value-noise field over a square lattice of `size` cells.
 * `random` supplies the lattice values; `frequency` sets how many noise
 * cells fit across the field. Returns a function noise(x, y) in [0, 1]
 * for x, y in [0, 1], tileable across the edges.
 */
export function makeValueNoise(random, size, frequency) {
  const lattice = new Float32Array(size * size);
  for (let index = 0; index < lattice.length; index += 1) lattice[index] = random();
  const at = (ix, iy) => lattice[((iy % size) + size) % size * size + ((ix % size) + size) % size];
  return function noise(x, y) {
    const gx = x * frequency;
    const gy = y * frequency;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = smooth(gx - x0);
    const fy = smooth(gy - y0);
    const a = at(x0, y0);
    const b = at(x0 + 1, y0);
    const c = at(x0, y0 + 1);
    const d = at(x0 + 1, y0 + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

/**
 * Layer several noise octaves into one fractal field. `octaves` is a list of
 * { frequency, amplitude } pairs; the result is normalised to [0, 1].
 */
export function makeFractalNoise(random, octaves) {
  const layers = octaves.map(({ frequency, amplitude }) => ({
    noise: makeValueNoise(random, 64, frequency),
    amplitude,
  }));
  const total = layers.reduce((sum, layer) => sum + layer.amplitude, 0);
  return function fractal(x, y) {
    let value = 0;
    for (const layer of layers) value += layer.noise(x, y) * layer.amplitude;
    return value / total;
  };
}
