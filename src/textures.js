// Procedural texture generation: everything is painted on canvases at startup,
// so the game ships with zero image assets.
import * as THREE from 'three';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Smooth value noise that tiles over the canvas size.
function makeNoise(w, h, cell, rand) {
  const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
  const g = new Float32Array(gw * gh).map(() => rand());
  const at = (x, y) => g[((y % gh) + gh) % gh * gw + ((x % gw) + gw) % gw];
  return (x, y) => {
    const fx = x / cell, fy = y / cell;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    let tx = fx - ix, ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    const a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1);
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
}

function heightToNormal(height, w, h, strength) {
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const H = (x, y) => height[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      img.data[i] = (-dx / len * 0.5 + 0.5) * 255;
      img.data[i + 1] = (dy / len * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / len * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function tex(c, srgb, aniso) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

// Road: irregular sandstone paving with gold-inlaid lane runes.
// Texture spans the full road width (12 m) and 12 m of length.
export function makeRoadTextures(aniso, laneLines) {
  const S = 512;
  const rand = rng(1337);
  const n1 = makeNoise(S, S, 64, rand), n2 = makeNoise(S, S, 16, rand), n3 = makeNoise(S, S, 4, rand);
  const height = new Float32Array(S * S);
  const stoneId = new Float32Array(S * S);
  const grout = new Float32Array(S * S);

  // Rows of stones with random widths, offset each row.
  const rows = 8, rowH = S / rows;
  const rowCuts = [];
  for (let r = 0; r < rows; r++) {
    const cuts = [0];
    let x = rand() * 60;
    while (x < S) { cuts.push(x); x += 48 + rand() * 70; }
    rowCuts.push(cuts.map((c) => c));
  }
  for (let y = 0; y < S; y++) {
    const r = Math.floor(y / rowH);
    const ry = y - r * rowH;
    const cuts = rowCuts[r];
    for (let x = 0; x < S; x++) {
      let ci = 0, d = 1e9;
      for (let k = 0; k < cuts.length; k++) {
        if (cuts[k] <= x) ci = k;
        d = Math.min(d, Math.abs(x - cuts[k]), Math.abs(x - cuts[k] - S), Math.abs(x - cuts[k] + S));
      }
      d = Math.min(d, ry, rowH - ry);
      const edge = Math.min(1, d / 5);
      const i = y * S + x;
      grout[i] = 1 - edge;
      stoneId[i] = ((r * 31 + ci * 17) % 13) / 13;
      const bevel = Math.sqrt(edge);
      height[i] = bevel * (0.75 + 0.25 * n1(x, y)) + n2(x, y) * 0.12 + n3(x, y) * 0.07;
    }
  }

  // Lane lines at 4.2/12 and 7.8/12 of the width (3 lanes of 3.6 m + margins).
  const laneX = laneLines.map((u) => u * S);
  const isLane = (x) => laneX.some((lx) => Math.abs(x - lx) < 3.2);

  const color = canvas(S, S), cctx = color.getContext('2d');
  const ci = cctx.createImageData(S, S);
  const orm = canvas(S, S), octx = orm.getContext('2d');
  const oi = octx.createImageData(S, S);
  const emi = canvas(S, S), ectx = emi.getContext('2d');
  const ei = ectx.createImageData(S, S);

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x, p = i * 4;
      const tint = stoneId[i];
      const n = n1(x, y) * 0.5 + n2(x, y) * 0.35 + n3(x, y) * 0.15;
      let r = 168 + tint * 40 + n * 50, g = 128 + tint * 28 + n * 40, b = 92 + tint * 14 + n * 28;
      const gr = grout[i];
      r = r * (1 - gr * 0.65); g = g * (1 - gr * 0.65); b = b * (1 - gr * 0.6);
      let rough = 0.72 + gr * 0.25 - n * 0.15, metal = 0;
      let e = 0;
      const lane = isLane(x) && (Math.floor(y / 32) % 2 === 0);
      if (lane) {
        r = 255; g = 196; b = 90; rough = 0.25; metal = 1;
        height[i] = 0.6;
        e = 1;
      }
      ci.data[p] = r; ci.data[p + 1] = g; ci.data[p + 2] = b; ci.data[p + 3] = 255;
      oi.data[p] = 255; oi.data[p + 1] = Math.max(0, Math.min(1, rough)) * 255; oi.data[p + 2] = metal * 255; oi.data[p + 3] = 255;
      ei.data[p] = e * 255; ei.data[p + 1] = e * 190; ei.data[p + 2] = e * 90; ei.data[p + 3] = 255;
    }
  }
  cctx.putImageData(ci, 0, 0);
  octx.putImageData(oi, 0, 0);
  ectx.putImageData(ei, 0, 0);
  const normal = heightToNormal(height, S, S, 6);
  return {
    map: tex(color, true, aniso),
    normalMap: tex(normal, false, aniso),
    ormMap: tex(orm, false, aniso),
    emissiveMap: tex(emi, true, aniso),
  };
}

// Generic carved stone (pillars, walls, blocks).
export function makeStoneTextures(aniso, seed = 7, tintRGB = [190, 150, 110]) {
  const S = 256;
  const rand = rng(seed);
  const n1 = makeNoise(S, S, 64, rand), n2 = makeNoise(S, S, 16, rand), n3 = makeNoise(S, S, 4, rand);
  const height = new Float32Array(S * S);
  const color = canvas(S, S), ctx = color.getContext('2d');
  const img = ctx.createImageData(S, S);
  const blockH = S / 4;
  for (let y = 0; y < S; y++) {
    const row = Math.floor(y / blockH);
    const off = (row % 2) * S / 4;
    for (let x = 0; x < S; x++) {
      const bx = (x + off) % (S / 2);
      const by = y % blockH;
      const d = Math.min(bx, S / 2 - bx, by, blockH - by);
      const edge = Math.min(1, d / 3);
      const n = n1(x, y) * 0.5 + n2(x, y) * 0.35 + n3(x, y) * 0.15;
      const i = y * S + x;
      height[i] = Math.sqrt(edge) * 0.8 + n * 0.25;
      const k = (0.75 + n * 0.45) * (0.45 + 0.55 * edge);
      img.data[i * 4] = tintRGB[0] * k;
      img.data[i * 4 + 1] = tintRGB[1] * k;
      img.data[i * 4 + 2] = tintRGB[2] * k;
      img.data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return {
    map: tex(color, true, aniso),
    normalMap: tex(heightToNormal(height, S, S, 4), false, aniso),
  };
}

// Radial glow sprite used for particles, underglow and flares.
export function makeGlowTexture() {
  const S = 128;
  const c = canvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Energy-field gradient for jump barriers.
export function makeFieldTexture() {
  const W = 64, H = 128;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, H, 0, 0);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.25)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  for (let y = 0; y < H; y += 8) ctx.fillRect(0, y, W, 2);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
