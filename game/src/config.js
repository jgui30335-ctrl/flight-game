// Skyline Run — configuration: field, physics, missions, palette.
// Every tunable number for the game lives here so the other modules can
// stay small and single-purpose.

export const FIELD = { width: 1280, height: 720 };
export const STEP = 1 / 60;
export const BEST_KEY = 'skyline-run-best';

// ---- World ---------------------------------------------------------------
export const WORLD = {
  size: 4000, // metres, x and z run from -size/2 to +size/2
  cell: 50, // metres per heightfield cell
  grid: 81, // height samples per side (80 cells)
  maxHeight: 260, // metres, tallest peak
  seaLevel: 0, // runway sits at height 0
};

// The runway: a flat strip along the +z axis at x = 0.
export const RUNWAY = {
  x: 0,
  zStart: 0,
  zEnd: 620,
  halfWidth: 22,
  blend: 70, // metres over which terrain blends into the flat strip
};

// ---- Flight model --------------------------------------------------------
export const FLIGHT = {
  maxThrottle: 1,
  throttleRate: 0.55, // throttle units per second while held
  thrustAccel: 30, // m/s^2 at full throttle
  dragK: 0.0021, // quadratic drag, 1/m
  stallSpeed: 26, // m/s; below this the wing stops answering
  pitchRate: 0.85, // rad/s at full stick and full authority
  rollRate: 2.3, // rad/s
  turnRate: 1.3, // heading change per radian of bank, scaled by g/speed
  autoLevel: 0.35, // rad/s the wings drift back toward level
  gravity: 9.81,
  fuelCapacity: 100,
  fuelBurnIdle: 0.09, // units per second at idle
  fuelBurnFull: 0.5, // units per second at full throttle
  maxDescentForLanding: 4.5, // m/s; harder than this on the strip is a crash
  maxSpeedForLanding: 48, // m/s; faster than this on the strip is a crash
  startFuel: 100,
  startSpeed: 55, // m/s at the start of a sortie
  startAltitude: 180, // metres above the runway
};

// ---- Missions ------------------------------------------------------------
// Three sorties over the same valley, each with a different goal.
export const MISSIONS = [
  {
    id: 'rings',
    name: 'Ring Run',
    key: '1',
    blurb: 'Fly the course: thread all 8 rings, then land on the strip.',
    ringCount: 8,
    timeLimit: 300, // seconds; running out of fuel ends the run first
  },
  {
    id: 'landing',
    name: 'Strip Landing',
    key: '2',
    blurb: 'Take the circuit and put her down soft on the runway.',
    ringCount: 0,
    timeLimit: 240,
  },
  {
    id: 'canyon',
    name: 'Canyon Dash',
    key: '3',
    blurb: 'Low and fast through the canyon gates. Beat the clock.',
    ringCount: 10,
    timeLimit: 180,
  },
];

// ---- Palette (one consistent style: dawn sky, green valley, warm sun) ----
export const PALETTE = {
  skyTop: '#2b63b8',
  skyMid: '#7fb0e0',
  horizon: '#d8e8f5',
  fog: '#c6d9ec',
  sun: '#ffd97a',
  sunGlow: '#ffedb0',
  cloud: '#ffffff',
  terrainLow: '#4d8a3f',
  terrainMid: '#5d7a35',
  terrainHigh: '#7a6a4d',
  terrainRock: '#8a8578',
  terrainSnow: '#eef2f5',
  water: '#3f7fb8',
  runway: '#3a3f45',
  runwayMark: '#f2f2e8',
  ringNext: '#ff9d2e',
  ringDone: '#37d67a',
  ringFar: '#e8e8e8',
  planeBody: '#e8ecf2',
  planeTrim: '#d84a2f',
  planeCanopy: '#2f6fb8',
  hud: '#eaf6ff',
  hudDim: '#9fc4e8',
  hudWarn: '#ff5a3c',
  hudGood: '#4be08a',
  overlay: 'rgba(8, 18, 34, 0.72)',
};

// ---- Input ---------------------------------------------------------------
export const KEYS = {
  pitchUp: ['ArrowUp', 'KeyW'],
  pitchDown: ['ArrowDown', 'KeyS'],
  rollLeft: ['ArrowLeft', 'KeyA'],
  rollRight: ['ArrowRight', 'KeyD'],
  throttleUp: ['ShiftLeft', 'ShiftRight', 'Equal'],
  throttleDown: ['ControlLeft', 'ControlRight', 'Minus'],
  confirm: ['Space', 'Enter'],
  pause: ['KeyP', 'Escape'],
  mission: ['Digit1', 'Digit2', 'Digit3'],
};
