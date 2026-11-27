// Skyline Run — the renderer: sky, terrain, runway, rings, the aircraft and
// the HUD, all on one canvas. The view is a chase camera behind the plane,
// so the aircraft is always in frame and the horizon tilts with the bank.
// Everything is drawn from the plane and terrain state; there are no
// images and no network.

import { FIELD, PALETTE } from './config.js';

export const SCREEN_TITLE = 0;
export const SCREEN_PLAY = 1;
export const SCREEN_PAUSED = 2;
export const SCREEN_OVER = 3;
export const SCREEN_DONE = 4;

const FOV = 68; // degrees, vertical
const CAMERA_BACK = 16; // metres behind the plane
const CAMERA_UP = 5; // metres above the plane
const CAMERA_ROLL = 0.55; // how much of the bank the camera follows
const TERRAIN_HALF = 800; // metres of terrain drawn around the plane
const DRAW_DISTANCE = 2400; // metres; beyond this is fog
const FOG_START = 550;
const RING_SEGMENTS = 20;

/** Hex colour string to [r, g, b]. */
function hexToRgb(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

/** Mix two [r, g, b] colours by t (0 = a, 1 = b). */
function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function css(rgb, alpha = 1) {
  return `rgba(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0},${alpha})`;
}

/** Ground colour by height and slope, before fog. */
function groundColour(height, slope) {
  const low = hexToRgb(PALETTE.terrainLow);
  const mid = hexToRgb(PALETTE.terrainMid);
  const high = hexToRgb(PALETTE.terrainHigh);
  const rock = hexToRgb(PALETTE.terrainRock);
  const snow = hexToRgb(PALETTE.terrainSnow);
  let colour;
  if (height < 40) colour = mix(low, mid, height / 40);
  else if (height < 120) colour = mix(mid, high, (height - 40) / 80);
  else if (height < 190) colour = mix(high, rock, (height - 120) / 70);
  else colour = mix(rock, snow, Math.min(1, (height - 190) / 50));
  const shade = 1 - Math.min(0.28, slope * 0.35);
  return [colour[0] * shade, colour[1] * shade, colour[2] * shade];
}

const FOG_RGB = hexToRgb(PALETTE.fog);

/**
 * Build the renderer for `canvas` (fixed 1280x720). Returns { draw(view) }.
 * view: { plane, terrain, mission, screen, best, message }.
 */
export function createRenderer(canvas) {
  canvas.width = FIELD.width;
  canvas.height = FIELD.height;
  const ctx = canvas.getContext('2d');
  const W = FIELD.width;
  const H = FIELD.height;
  const focal = (H / 2) / Math.tan(((FOV / 2) * Math.PI) / 180);

  // --- Camera ---------------------------------------------------------------
  function cameraFor(plane) {
    const heading = plane.heading;
    const pitch = plane.pitch;
    const fx = Math.sin(heading) * Math.cos(pitch);
    const fy = Math.sin(pitch);
    const fz = Math.cos(heading) * Math.cos(pitch);
    const camX = plane.x - fx * CAMERA_BACK;
    const camY = plane.y - fy * CAMERA_BACK + CAMERA_UP;
    const camZ = plane.z - fz * CAMERA_BACK;
    const lookX = plane.x + fx * 40;
    const lookY = plane.y + fy * 40;
    const lookZ = plane.z + fz * 40;
    let fwdX = lookX - camX;
    let fwdY = lookY - camY;
    let fwdZ = lookZ - camZ;
    const fwdLen = Math.hypot(fwdX, fwdY, fwdZ);
    fwdX /= fwdLen;
    fwdY /= fwdLen;
    fwdZ /= fwdLen;
    // Right = forward x world-up; up = right x forward.
    let rightX = fwdZ;
    let rightY = 0;
    let rightZ = -fwdX;
    const rightLen = Math.hypot(rightX, rightY, rightZ) || 1;
    rightX /= rightLen;
    rightY /= rightLen;
    rightZ /= rightLen;
    let upX = rightY * fwdZ - rightZ * fwdY;
    let upY = rightZ * fwdX - rightX * fwdZ;
    let upZ = rightX * fwdY - rightY * fwdX;
    // Roll the camera with the bank so the horizon tilts with the turn.
    const roll = plane.roll * CAMERA_ROLL;
    const cos = Math.cos(roll);
    const sin = Math.sin(roll);
    const rX = rightX * cos + upX * sin;
    const rY = rightY * cos + upY * sin;
    const rZ = rightZ * cos + upZ * sin;
    const uX = upX * cos - rightX * sin;
    const uY = upY * cos - rightY * sin;
    const uZ = upZ * cos - rightZ * sin;
    return { x: camX, y: camY, z: camZ, fwd: [fwdX, fwdY, fwdZ], right: [rX, rY, rZ], up: [uX, uY, uZ] };
  }

  function project(camera, x, y, z) {
    const dx = x - camera.x;
    const dy = y - camera.y;
    const dz = z - camera.z;
    const zc = dx * camera.fwd[0] + dy * camera.fwd[1] + dz * camera.fwd[2];
    if (zc < 2) return null;
    const xc = dx * camera.right[0] + dy * camera.right[1] + dz * camera.right[2];
    const yc = dx * camera.up[0] + dy * camera.up[1] + dz * camera.up[2];
    return { x: W / 2 + (xc / zc) * focal, y: H / 2 - (yc / zc) * focal, z: zc };
  }

  // --- Sky --------------------------------------------------------------------
  function drawSky(camera, plane) {
    // Where the level horizon sits on screen for this camera.
    const horizonDir = [Math.sin(plane.heading), 0, Math.cos(plane.heading)];
    const hz = horizonDir[0] * camera.fwd[0] + horizonDir[1] * camera.fwd[1] + horizonDir[2] * camera.fwd[2];
    const hy = horizonDir[0] * camera.up[0] + horizonDir[1] * camera.up[1] + horizonDir[2] * camera.up[2];
    const horizonY = H / 2 - (hy / Math.max(hz, 0.05)) * focal;
    const gradient = ctx.createLinearGradient(0, 0, 0, Math.max(horizonY, 1));
    gradient.addColorStop(0, PALETTE.skyTop);
    gradient.addColorStop(0.6, PALETTE.skyMid);
    gradient.addColorStop(1, PALETTE.horizon);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, Math.max(horizonY, 0));
    ctx.fillStyle = PALETTE.horizon;
    ctx.fillRect(0, Math.max(horizonY, 0), W, H - Math.max(horizonY, 0));

    // Sun: a fixed dawn sun, drawn where its direction projects.
    const sunDir = [Math.sin(0.6) * Math.cos(0.5), Math.sin(0.5), Math.cos(0.6) * Math.cos(0.5)];
    const sun = project(camera, camera.x + sunDir[0] * 3000, camera.y + sunDir[1] * 3000, camera.z + sunDir[2] * 3000);
    if (sun) {
      const glow = ctx.createRadialGradient(sun.x, sun.y, 4, sun.x, sun.y, 120);
      glow.addColorStop(0, PALETTE.sunGlow);
      glow.addColorStop(0.35, 'rgba(255, 217, 122, 0.45)');
      glow.addColorStop(1, 'rgba(255, 217, 122, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(sun.x - 120, sun.y - 120, 240, 240);
      ctx.fillStyle = PALETTE.sun;
      ctx.beginPath();
      ctx.arc(sun.x, sun.y, 26, 0, Math.PI * 2);
      ctx.fill();
    }
    return horizonY;
  }

  // --- Terrain ------------------------------------------------------------------
  function drawTerrain(camera, plane, terrain) {
    const cell = 50;
    const half = TERRAIN_HALF;
    const x0 = Math.max(-2000, Math.floor((plane.x - half) / cell) * cell);
    const x1 = Math.min(2000 - cell, Math.floor((plane.x + half) / cell) * cell);
    const z0 = Math.max(-2000, Math.floor((plane.z - half) / cell) * cell);
    const z1 = Math.min(2000 - cell, Math.floor((plane.z + half) / cell) * cell);
    const quads = [];
    for (let z = z0; z <= z1; z += cell) {
      for (let x = x0; x <= x1; x += cell) {
        const h00 = terrain.heightAt(x, z);
        const h10 = terrain.heightAt(x + cell, z);
        const h01 = terrain.heightAt(x, z + cell);
        const h11 = terrain.heightAt(x + cell, z + cell);
        const midX = x + cell / 2;
        const midZ = z + cell / 2;
        const dx = midX - camera.x;
        const dz = midZ - camera.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (dist > DRAW_DISTANCE) continue;
        const p00 = project(camera, x, h00, z);
        const p10 = project(camera, x + cell, h10, z);
        const p01 = project(camera, x, h01, z + cell);
        const p11 = project(camera, x + cell, h11, z + cell);
        if (!p00 || !p10 || !p01 || !p11) continue;
        const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / cell;
        quads.push({ p00, p10, p01, p11, dist, h: (h00 + h10 + h01 + h11) / 4, slope });
      }
    }
    quads.sort((a, b) => b.dist - a.dist);
    for (const quad of quads) {
      const fog = Math.min(0.85, Math.max(0, (quad.dist - FOG_START) / (DRAW_DISTANCE - FOG_START)));
      const colour = mix(groundColour(quad.h, quad.slope), FOG_RGB, fog);
      ctx.fillStyle = css(colour);
      ctx.beginPath();
      ctx.moveTo(quad.p00.x, quad.p00.y);
      ctx.lineTo(quad.p10.x, quad.p10.y);
      ctx.lineTo(quad.p11.x, quad.p11.y);
      ctx.lineTo(quad.p01.x, quad.p01.y);
      ctx.closePath();
      ctx.fill();
    }
  }

  // --- Runway ---------------------------------------------------------------------
  function drawRunway(camera, terrain) {
    const step = 62;
    for (let z = 0; z < 620; z += step) {
      const zA = z;
      const zB = Math.min(z + step, 620);
      const a = project(camera, -22, 0.4, zA);
      const b = project(camera, 22, 0.4, zA);
      const c = project(camera, 22, 0.4, zB);
      const d = project(camera, -22, 0.4, zB);
      if (!a || !b || !c || !d) continue;
      ctx.fillStyle = PALETTE.runway;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
      ctx.lineTo(d.x, d.y);
      ctx.closePath();
      ctx.fill();
      // Centreline dash on every other segment.
      if (Math.floor(z / step) % 2 === 0) {
        const m1 = project(camera, -1.2, 0.6, zA + 8);
        const m2 = project(camera, 1.2, 0.6, zA + 8);
        const m3 = project(camera, 1.2, 0.6, zB - 8);
        const m4 = project(camera, -1.2, 0.6, zB - 8);
        if (m1 && m2 && m3 && m4) {
          ctx.fillStyle = PALETTE.runwayMark;
          ctx.beginPath();
          ctx.moveTo(m1.x, m1.y);
          ctx.lineTo(m2.x, m2.y);
          ctx.lineTo(m3.x, m3.y);
          ctx.lineTo(m4.x, m4.y);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
    // Threshold bars at both ends.
    for (const z of [8, 612]) {
      for (let x = -18; x <= 18; x += 9) {
        const p1 = project(camera, x - 3, 0.6, z);
        const p2 = project(camera, x + 3, 0.6, z);
        const p3 = project(camera, x + 3, 0.6, z + 14);
        const p4 = project(camera, x - 3, 0.6, z + 14);
        if (!p1 || !p2 || !p3 || !p4) continue;
        ctx.fillStyle = PALETTE.runwayMark;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.lineTo(p4.x, p4.y);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  // --- Rings ------------------------------------------------------------------------
  function drawRings(camera, plane) {
    const course = plane.course;
    for (let index = 0; index < course.length; index += 1) {
      const ring = course[index];
      const done = index < plane.nextRing;
      const next = index === plane.nextRing;
      const radius = plane.mission.id === 'canyon' ? 20 : 26;
      const rightX = Math.cos(ring.heading);
      const rightZ = -Math.sin(ring.heading);
      const points = [];
      let visible = false;
      for (let seg = 0; seg <= RING_SEGMENTS; seg += 1) {
        const angle = (seg / RING_SEGMENTS) * Math.PI * 2;
        const px = ring.x + rightX * Math.cos(angle) * radius;
        const py = ring.y + Math.sin(angle) * radius;
        const pz = ring.z + rightZ * Math.cos(angle) * radius;
        const projected = project(camera, px, py, pz);
        if (projected) {
          points.push(projected);
          visible = true;
        }
      }
      if (!visible || points.length < 3) continue;
      const mid = project(camera, ring.x, ring.y, ring.z);
      const width = mid ? Math.max(1.5, Math.min(11, 2600 / mid.z)) : 3;
      const colour = done ? PALETTE.ringDone : next ? PALETTE.ringNext : PALETTE.ringFar;
      if (next) {
        ctx.strokeStyle = colour;
        ctx.globalAlpha = 0.25;
        ctx.lineWidth = width * 2.6;
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (const point of points) ctx.lineTo(point.x, point.y);
        ctx.closePath();
        ctx.stroke();
        ctx.globalAlpha = 1;
        // A faint beacon above the next ring so it can be found from far.
        const beamTop = project(camera, ring.x, ring.y + 90, ring.z);
        if (mid && beamTop) {
          ctx.strokeStyle = colour;
          ctx.globalAlpha = 0.35;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(mid.x, mid.y);
          ctx.lineTo(beamTop.x, beamTop.y);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (const point of points) ctx.lineTo(point.x, point.y);
      ctx.closePath();
      ctx.stroke();
    }
  }

  // --- Clouds -------------------------------------------------------------------------
  function drawClouds(camera, clouds) {
    const items = [];
    for (const cloud of clouds) {
      const projected = project(camera, cloud.x, cloud.y, cloud.z);
      if (!projected || projected.z > 2600) continue;
      items.push({ ...projected, scale: cloud.size / projected.z });
    }
    items.sort((a, b) => b.z - a.z);
    for (const item of items) {
      const s = item.scale * focal * 0.0016;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
      for (const [ox, oy, r] of [[0, 0, 1], [-0.9, 0.25, 0.7], [0.9, 0.3, 0.75], [0.2, -0.4, 0.65]]) {
        ctx.beginPath();
        ctx.ellipse(item.x + ox * s, item.y + oy * s, r * s, r * s * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // --- Aircraft ---------------------------------------------------------------------------
  function drawPlane(plane, time) {
    const cx = W / 2;
    const cy = H * 0.56 + Math.sin(time * 2.1) * 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(plane.roll);
    const scale = 1;
    // Engine glow first, behind the airframe.
    if (plane.throttle > 0.05 && !plane.engineOut) {
      const glow = 10 + plane.throttle * 26;
      const gradient = ctx.createRadialGradient(0, 34, 2, 0, 34, glow);
      gradient.addColorStop(0, 'rgba(255, 190, 90, 0.95)');
      gradient.addColorStop(1, 'rgba(255, 120, 40, 0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(0, 34, glow, 0, Math.PI * 2);
      ctx.fill();
    }
    // Main wings: swept, with red tips.
    ctx.fillStyle = PALETTE.planeBody;
    ctx.beginPath();
    ctx.moveTo(-14, -6);
    ctx.lineTo(-118, 26);
    ctx.lineTo(-118, 38);
    ctx.lineTo(-16, 14);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(14, -6);
    ctx.lineTo(118, 26);
    ctx.lineTo(118, 38);
    ctx.lineTo(16, 14);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.planeTrim;
    ctx.fillRect(-118, 26, 14, 12);
    ctx.fillRect(104, 26, 14, 12);
    // Tailplane and fin.
    ctx.fillStyle = PALETTE.planeBody;
    ctx.beginPath();
    ctx.moveTo(-10, 26);
    ctx.lineTo(-46, 52);
    ctx.lineTo(-46, 60);
    ctx.lineTo(-8, 36);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(10, 26);
    ctx.lineTo(46, 52);
    ctx.lineTo(46, 60);
    ctx.lineTo(8, 36);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.planeTrim;
    ctx.beginPath();
    ctx.moveTo(-4, 18);
    ctx.lineTo(-4, 52);
    ctx.lineTo(4, 52);
    ctx.lineTo(4, 18);
    ctx.closePath();
    ctx.fill();
    // Fuselage, nose up and away.
    ctx.fillStyle = PALETTE.planeBody;
    ctx.beginPath();
    ctx.moveTo(0, -72);
    ctx.quadraticCurveTo(13, -30, 12, 20);
    ctx.lineTo(9, 44);
    ctx.lineTo(-9, 44);
    ctx.lineTo(-12, 20);
    ctx.quadraticCurveTo(-13, -30, 0, -72);
    ctx.closePath();
    ctx.fill();
    // Canopy.
    ctx.fillStyle = PALETTE.planeCanopy;
    ctx.beginPath();
    ctx.ellipse(0, -34, 6.5, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    // Trim stripe down the spine.
    ctx.fillStyle = PALETTE.planeTrim;
    ctx.fillRect(-2, -8, 4, 44);
    ctx.restore();
  }

  // --- HUD ----------------------------------------------------------------------------------
  function text(str, x, y, size, colour, align = 'left', bold = false) {
    ctx.fillStyle = colour;
    ctx.font = `${bold ? '700' : '400'} ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }

  function drawCompass(plane) {
    const cx = W / 2;
    const top = 26;
    ctx.fillStyle = 'rgba(6, 16, 30, 0.45)';
    ctx.fillRect(cx - 230, top - 16, 460, 34);
    const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    for (let offset = -60; offset <= 60; offset += 15) {
      const heading = ((Math.round((plane.heading * 180) / Math.PI) + offset) % 360 + 360) % 360;
      const x = cx + offset * 3.6;
      const isCardinal = heading % 45 === 0;
      ctx.strokeStyle = PALETTE.hud;
      ctx.lineWidth = isCardinal ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x, top + 8);
      ctx.lineTo(x, top + (isCardinal ? -2 : 2));
      ctx.stroke();
      if (isCardinal) text(names[heading / 45], x, top - 6, 12, PALETTE.hud, 'center', true);
    }
    const current = Math.round((plane.heading * 180) / Math.PI) % 360;
    const shown = ((current % 360) + 360) % 360;
    text(String(shown).padStart(3, '0'), cx, top + 26, 13, PALETTE.hud, 'center', true);
  }

  function drawTape(x, value, unit, step, label, format) {
    ctx.fillStyle = 'rgba(6, 16, 30, 0.45)';
    ctx.fillRect(x - 46, 120, 92, 300);
    ctx.strokeStyle = 'rgba(234, 246, 255, 0.35)';
    ctx.beginPath();
    ctx.moveTo(x + 40, 120);
    ctx.lineTo(x + 40, 420);
    ctx.stroke();
    const centre = 270;
    for (let offset = -100; offset <= 100; offset += step) {
      const v = Math.round((value + offset) / step) * step;
      if (v < 0) continue;
      const y = centre - offset * 1.4;
      if (y < 130 || y > 410) continue;
      ctx.strokeStyle = PALETTE.hud;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 32, y);
      ctx.lineTo(x + 40, y);
      ctx.stroke();
      text(format(v), x + 28, y, 12, PALETTE.hudDim, 'right');
    }
    ctx.fillStyle = PALETTE.hud;
    ctx.beginPath();
    ctx.moveTo(x + 40, centre - 8);
    ctx.lineTo(x + 52, centre);
    ctx.lineTo(x + 40, centre + 8);
    ctx.closePath();
    ctx.fill();
    text(label, x, 452, 12, PALETTE.hudDim, 'center', true);
    text(unit, x, 100, 12, PALETTE.hudDim, 'center', true);
  }

  function drawAttitude(plane) {
    const cx = W / 2;
    const cy = H - 78;
    const r = 52;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(-plane.roll);
    const pitchOffset = plane.pitch * 90;
    ctx.fillStyle = '#3f7fc4';
    ctx.fillRect(-r, -r - pitchOffset, r * 2, r + pitchOffset);
    ctx.fillStyle = '#7a5a34';
    ctx.fillRect(-r, -pitchOffset, r * 2, r + pitchOffset);
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-r, -pitchOffset);
    ctx.lineTo(r, -pitchOffset);
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = PALETTE.hud;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    // Fixed aircraft symbol.
    ctx.strokeStyle = '#ffd97a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx - 26, cy);
    ctx.lineTo(cx - 6, cy);
    ctx.moveTo(cx + 6, cy);
    ctx.lineTo(cx + 26, cy);
    ctx.moveTo(cx, cy - 4);
    ctx.lineTo(cx, cy + 4);
    ctx.stroke();
    text('ATT', cx, cy + r + 14, 11, PALETTE.hudDim, 'center', true);
  }

  function drawBars(plane) {
    // Throttle, bottom left.
    const bx = 64;
    const by = H - 150;
    ctx.fillStyle = 'rgba(6, 16, 30, 0.45)';
    ctx.fillRect(bx - 14, by, 28, 110);
    ctx.fillStyle = plane.engineOut ? PALETTE.hudWarn : PALETTE.hudGood;
    const th = plane.throttle * 100;
    ctx.fillRect(bx - 10, by + 106 - th, 20, th);
    text('THR', bx, by + 126, 12, PALETTE.hudDim, 'center', true);
    text(`${Math.round(plane.throttle * 100)}%`, bx, by - 14, 13, PALETTE.hud, 'center', true);
    // Fuel, bottom right.
    const fx = W - 64;
    const low = plane.fuel < 20;
    ctx.fillStyle = 'rgba(6, 16, 30, 0.45)';
    ctx.fillRect(fx - 14, by, 28, 110);
    ctx.fillStyle = low ? PALETTE.hudWarn : '#ffb02e';
    ctx.fillRect(fx - 10, by + 106 - plane.fuel, 20, plane.fuel);
    text('FUEL', fx, by + 126, 12, low ? PALETTE.hudWarn : PALETTE.hudDim, 'center', true);
    text(`${Math.round(plane.fuel)}`, fx, by - 14, 13, low ? PALETTE.hudWarn : PALETTE.hud, 'center', true);
  }

  function drawWarnings(plane) {
    const ground = plane.terrain.heightAt(plane.x, plane.z);
    const clearance = plane.y - ground;
    const warnings = [];
    if (plane.stalled) warnings.push('STALL');
    if (plane.engineOut) warnings.push('ENGINE OUT');
    if (plane.fuel < 20 && !plane.engineOut) warnings.push('LOW FUEL');
    if (clearance < 45 && plane.verticalSpeed < -2 && !plane.landed) warnings.push('TERRAIN');
    if (warnings.length === 0) return;
    const blink = Math.floor(performance.now() / 350) % 2 === 0;
    if (!blink) return;
    text(warnings.join('  ·  '), W / 2, 190, 26, PALETTE.hudWarn, 'center', true);
  }

  function drawHud(plane, mission, timeLeft, best) {
    const knots = Math.round(plane.speed * 1.94384);
    const feet = Math.round(plane.y * 3.28084);
    drawCompass(plane);
    drawTape(64, knots, 'KNOTS', 10, 'SPEED', (v) => String(v));
    drawTape(W - 64, feet, 'FEET', 100, 'ALT', (v) => String(v));
    drawAttitude(plane);
    drawBars(plane);
    // Mission panel, top left.
    text(mission.name.toUpperCase(), 24, 30, 17, PALETTE.hud, 'left', true);
    const minutes = Math.max(0, Math.floor(timeLeft / 60));
    const seconds = Math.max(0, Math.floor(timeLeft % 60));
    text(`${minutes}:${String(seconds).padStart(2, '0')}`, 24, 56, 15, PALETTE.hudDim, 'left', true);
    if (mission.id === 'landing') {
      text('Land on the strip — slow, level, gentle.', 24, 80, 13, PALETTE.hudDim, 'left');
    } else {
      const total = plane.course.length;
      text(`Rings ${plane.ringsDone} / ${total}`, 24, 80, 13, PALETTE.hudDim, 'left');
    }
    // Score, top right.
    text(`SCORE ${plane.score}`, W - 24, 30, 17, PALETTE.hud, 'right', true);
    text(`BEST ${best}`, W - 24, 56, 13, PALETTE.hudDim, 'right');
    // Vertical speed, under the altitude tape.
    const vs = Math.round(plane.verticalSpeed * 196.85);
    text(`VS ${vs > 0 ? '+' : ''}${vs} fpm`, W - 64, 480, 12, PALETTE.hudDim, 'center');
    // Ring flash.
    if (plane.ringFlash > 0) {
      text('RING  +100', W / 2, 250, 34, PALETTE.hudGood, 'center', true);
    }
    drawWarnings(plane);
  }

  // --- Screens ------------------------------------------------------------------------
  function drawTitle(plane, mission, best, time) {
    ctx.fillStyle = PALETTE.overlay;
    ctx.fillRect(0, 0, W, H);
    text('SKYLINE RUN', W / 2, 120, 72, PALETTE.hud, 'center', true);
    text('Three sorties over one valley. Fly the course, mind the fuel, land it soft.', W / 2, 172, 18, PALETTE.hudDim, 'center');
    const cards = [
      { key: '1', name: 'Ring Run', blurb: 'Thread all 8 rings, then land on the strip.' },
      { key: '2', name: 'Strip Landing', blurb: 'Take the circuit and put her down soft.' },
      { key: '3', name: 'Canyon Dash', blurb: 'Low and fast through the canyon gates.' },
    ];
    cards.forEach((card, index) => {
      const x = 240 + index * 280;
      const y = 240;
      const selected = mission.id === ['rings', 'landing', 'canyon'][index];
      ctx.fillStyle = selected ? 'rgba(47, 111, 184, 0.55)' : 'rgba(10, 24, 44, 0.6)';
      ctx.strokeStyle = selected ? '#ffd97a' : 'rgba(234, 246, 255, 0.35)';
      ctx.lineWidth = selected ? 3 : 1;
      ctx.beginPath();
      ctx.roundRect(x, y, 240, 150, 12);
      ctx.fill();
      ctx.stroke();
      text(`[${card.key}]  ${card.name}`, x + 120, y + 36, 20, PALETTE.hud, 'center', true);
      text(card.blurb, x + 120, y + 76, 13, PALETTE.hudDim, 'center');
      text('Press ' + card.key, x + 120, y + 118, 13, PALETTE.hud, 'center');
    });
    text('SPACE — fly     P — pause     Arrows / WASD — pitch and roll', W / 2, 450, 16, PALETTE.hud, 'center');
    text('SHIFT — throttle up     CTRL — throttle down     Bank to turn, watch the stall', W / 2, 482, 16, PALETTE.hudDim, 'center');
    if (best > 0) text(`Best score: ${best}`, W / 2, 540, 16, '#ffd97a', 'center', true);
    void time;
  }

  function drawOverlay(title, lines, accent) {
    ctx.fillStyle = PALETTE.overlay;
    ctx.fillRect(0, 0, W, H);
    text(title, W / 2, 260, 56, accent, 'center', true);
    lines.forEach((line, index) => {
      text(line, W / 2, 330 + index * 34, 18, PALETTE.hud, 'center');
    });
    text('SPACE — fly again     1 / 2 / 3 — change mission', W / 2, 330 + lines.length * 34 + 30, 15, PALETTE.hudDim, 'center');
  }

  /** Paint one frame. `view` carries the plane, terrain, mission and screen. */
  function draw(view) {
    const { plane, terrain, mission, screen, best, time } = view;
    const camera = cameraFor(plane);
    drawSky(camera, plane);
    drawTerrain(camera, plane, terrain);
    drawRunway(camera, terrain);
    drawClouds(camera, view.clouds);
    // Ground shadow: a dark ellipse where the plane would land.
    const ground = terrain.heightAt(plane.x, plane.z);
    const shadow = project(camera, plane.x, ground + 1, plane.z);
    if (shadow && plane.y - ground < 400) {
      const size = Math.max(4, 2600 / shadow.z) * (1 - (plane.y - ground) / 500);
      ctx.fillStyle = `rgba(10, 20, 10, ${0.3 * (1 - (plane.y - ground) / 400)})`;
      ctx.beginPath();
      ctx.ellipse(shadow.x, shadow.y, size, size * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    drawRings(camera, plane);
    drawPlane(plane, time);
    if (screen === SCREEN_TITLE) {
      drawTitle(plane, mission, best, time);
    } else if (screen === SCREEN_PLAY) {
      const timeLeft = Math.max(0, mission.timeLimit - plane.time);
      drawHud(plane, mission, timeLeft, best);
    } else if (screen === SCREEN_PAUSED) {
      const timeLeft = Math.max(0, mission.timeLimit - plane.time);
      drawHud(plane, mission, timeLeft, best);
      drawOverlay('PAUSED', ['The valley waits. Press P to keep flying.'], PALETTE.hud);
    } else if (screen === SCREEN_OVER) {
      drawOverlay('CRASHED', [plane.crashReason, `Score ${plane.score}  ·  Rings ${plane.ringsDone} / ${plane.course.length}`], PALETTE.hudWarn);
    } else if (screen === SCREEN_DONE) {
      const timeLeft = Math.max(0, mission.timeLimit - plane.time);
      const used = Math.floor(mission.timeLimit - timeLeft);
      drawOverlay('MISSION COMPLETE', [
        `${mission.name} — flown in ${Math.floor(used / 60)}:${String(used % 60).padStart(2, '0')}`,
        `Score ${plane.score}  ·  Fuel left ${Math.round(plane.fuel)}`,
      ], PALETTE.hudGood);
    }
  }

  return { draw };
}
