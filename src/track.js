// Endless sky-causeway made of straight segments joined by 90° corners.
// Each segment owns its road, ruins, scenery, obstacles and pickups and is
// disposed once the player has passed it.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeRoadTextures, makeStoneTextures, makeFieldTexture } from './textures.js';

export const LANE_W = 3.6;
export const ROAD_W = 12;
export const HALF = ROAD_W / 2;
export const laneX = (i) => (i - 1) * LANE_W;

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (n) => Math.floor(Math.random() * n);
const pick = (weights) => {
  let tot = 0;
  for (const k in weights) tot += weights[k];
  let r = Math.random() * tot;
  for (const k in weights) { r -= weights[k]; if (r <= 0) return k; }
  return Object.keys(weights)[0];
};

function scaleUV(geo, su, sv) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return geo;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();

function instanced(geo, mat, list, shadow = false) {
  if (!list.length) return null;
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((t, i) => {
    _p.set(t[0], t[1], t[2]);
    _e.set(t[6] || 0, t[7] || 0, t[8] || 0);
    _q.setFromEuler(_e);
    _s.set(t[3], t[4], t[5]);
    _m.compose(_p, _q, _s);
    im.setMatrixAt(i, _m);
  });
  im.instanceMatrix.needsUpdate = true;
  im.castShadow = shadow;
  im.receiveShadow = shadow;
  im.computeBoundingSphere();
  return im;
}

export class Track {
  constructor(scene, renderer, glowTex) {
    this.scene = scene;
    const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.assets = this.buildAssets(aniso, glowTex);
    this.segments = [];
    this.speedFn = () => 30;
  }

  buildAssets(aniso, glowTex) {
    const road = makeRoadTextures(aniso, [(HALF - LANE_W / 2) / ROAD_W, (HALF + LANE_W / 2) / ROAD_W]);
    const stone = makeStoneTextures(aniso, 7, [196, 156, 116]);
    const darkStone = makeStoneTextures(aniso, 21, [120, 92, 78]);
    const field = makeFieldTexture();
    const A = {};
    A.road = new THREE.MeshStandardMaterial({
      map: road.map, normalMap: road.normalMap, roughnessMap: road.ormMap, metalnessMap: road.ormMap,
      emissiveMap: road.emissiveMap, emissive: new THREE.Color(1, 0.75, 0.4), emissiveIntensity: 0.6,
      metalness: 1, roughness: 1, normalScale: new THREE.Vector2(1.2, 1.2),
    });
    A.stone = new THREE.MeshStandardMaterial({ map: stone.map, normalMap: stone.normalMap, roughness: 0.85, metalness: 0.02 });
    A.darkStone = new THREE.MeshStandardMaterial({ map: darkStone.map, normalMap: darkStone.normalMap, roughness: 0.9 });
    A.rock = new THREE.MeshStandardMaterial({ color: 0xb07a58, roughness: 0.95, flatShading: true });
    A.rockDark = new THREE.MeshStandardMaterial({ color: 0x6d4a44, roughness: 1, flatShading: true });
    A.templeStone = new THREE.MeshStandardMaterial({ color: 0xc89a6c, roughness: 0.9, flatShading: true });
    A.rune = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x35e0ff).multiplyScalar(2) });
    A.gold = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb040).multiplyScalar(4) });
    A.crystal = new THREE.MeshStandardMaterial({ color: 0x40e8ff, emissive: 0x20c8ff, emissiveIntensity: 3, roughness: 0.1, metalness: 0.2, flatShading: true });
    A.danger = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3a1a).multiplyScalar(5) });
    A.field = new THREE.MeshBasicMaterial({
      map: field, color: new THREE.Color(0xff5020).multiplyScalar(2), transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    A.coin = new THREE.MeshStandardMaterial({ color: 0xffc23a, metalness: 1, roughness: 0.22, emissive: 0x7a4300, emissiveIntensity: 1.2 });
    A.nitro = new THREE.MeshStandardMaterial({ color: 0x2aa8ff, metalness: 0.6, roughness: 0.2, emissive: 0x1a7cff, emissiveIntensity: 2.5 });
    A.halo = new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffb347, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55 });
    A.haloBlue = new THREE.MeshBasicMaterial({ map: glowTex, color: 0x3aa0ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 });

    // Fluted column.
    const col = new THREE.CylinderGeometry(0.72, 0.86, 14, 28, 6);
    const cp = col.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const x = cp.getX(i), z = cp.getZ(i);
      const a = Math.atan2(z, x);
      const k = 1 - 0.06 * Math.max(0, Math.cos(a * 14));
      cp.setX(i, x * k);
      cp.setZ(i, z * k);
    }
    col.computeVertexNormals();
    scaleUV(col, 2, 4);
    A.column = col;
    A.capital = scaleUV(new RoundedBoxGeometry(2.3, 0.8, 2.3, 2, 0.12), 1, 0.4);
    A.base = scaleUV(new RoundedBoxGeometry(2.2, 1.0, 2.2, 2, 0.12), 1, 0.4);
    A.ring = new THREE.CylinderGeometry(0.9, 0.9, 0.22, 28, 1, true);
    A.lintel = scaleUV(new RoundedBoxGeometry(ROAD_W + 6, 1.6, 2.4, 2, 0.2), 6, 1);
    A.lintelRune = new THREE.BoxGeometry(ROAD_W + 4, 0.14, 0.2);
    A.support = scaleUV(new THREE.BoxGeometry(5, 100, 5), 1, 20);
    A.supportCap = new THREE.BoxGeometry(ROAD_W + 1.5, 1.6, 6);

    const mesa = new THREE.CylinderGeometry(0.7, 1, 1, 8, 5);
    const mp = mesa.attributes.position;
    for (let i = 0; i < mp.count; i++) {
      const y = mp.getY(i);
      const j = 1 + (Math.sin(i * 12.9898) * 0.5) * 0.25 * (y < 0.49 ? 1 : 0.4);
      mp.setX(i, mp.getX(i) * j);
      mp.setZ(i, mp.getZ(i) * j);
    }
    mesa.computeVertexNormals();
    A.mesa = mesa;
    const isle = new THREE.ConeGeometry(1, 1.6, 9, 3);
    isle.rotateX(Math.PI);
    const ip = isle.attributes.position;
    for (let i = 0; i < ip.count; i++) {
      const y = ip.getY(i);
      if (y < 0.79) {
        const j = 1 + Math.sin(i * 78.233) * 0.18;
        ip.setX(i, ip.getX(i) * j);
        ip.setZ(i, ip.getZ(i) * j);
      }
    }
    isle.computeVertexNormals();
    A.isle = isle;
    A.box = new THREE.BoxGeometry(1, 1, 1);
    A.crystalGeo = new THREE.OctahedronGeometry(1, 0);

    A.block = new RoundedBoxGeometry(3.0, 2.4, 2.4, 3, 0.22);
    A.glyph = new THREE.TorusGeometry(0.55, 0.08, 8, 32);
    A.glyphBar = new THREE.BoxGeometry(0.14, 1.2, 0.08);
    A.post = new RoundedBoxGeometry(0.5, 1.5, 0.5, 2, 0.08);
    A.bar = new THREE.BoxGeometry(ROAD_W, 0.12, 0.12);
    A.fieldPlane = new THREE.PlaneGeometry(ROAD_W, 1.1);
    A.hazard = new THREE.BoxGeometry(ROAD_W, 0.06, 0.35);
    A.coinGeo = new THREE.TorusGeometry(0.42, 0.13, 12, 28);
    A.nitroGeo = new THREE.CapsuleGeometry(0.32, 0.8, 6, 14);
    A.nitroRing = new THREE.TorusGeometry(0.62, 0.05, 8, 32);
    A.haloGeo = new THREE.PlaneGeometry(2.2, 2.2);

    const arrow = new THREE.Shape();
    arrow.moveTo(-3, -0.8); arrow.lineTo(0.6, -0.8); arrow.lineTo(0.6, -2.2); arrow.lineTo(3.2, 0);
    arrow.lineTo(0.6, 2.2); arrow.lineTo(0.6, 0.8); arrow.lineTo(-3, 0.8); arrow.lineTo(-3, -0.8);
    A.arrow = new THREE.ShapeGeometry(arrow);
    A.wall = scaleUV(new THREE.BoxGeometry(1, 1, 1), 1, 1);
    A.fieldTex = field;
    return A;
  }

  reset() {
    for (const s of this.segments) this.disposeSegment(s);
    this.segments = [];
    this.nextStart = new THREE.Vector3();
    this.nextDir = 0;
    this.mainDir = 0;
    this.nextIndex = 0;
    this.nextDist = 0;
    this.prevTurn = 0;
    this.ensure(0);
  }

  get(index) {
    return this.segments.find((s) => s.index === index);
  }

  ensure(currentIndex) {
    while (this.segments.length === 0 || this.segments[this.segments.length - 1].index < currentIndex + 3) {
      this.segments.push(this.generate());
    }
    while (this.segments.length && this.segments[0].index < currentIndex - 1) {
      this.disposeSegment(this.segments.shift());
    }
    // Segments beyond the next corner are hidden by fog anyway: skip their draw calls.
    for (const s of this.segments) s.group.visible = s.index <= currentIndex + 2;
  }

  shift(offset) {
    for (const s of this.segments) {
      s.start.sub(offset);
      s.group.position.sub(offset);
    }
    this.nextStart.sub(offset);
  }

  disposeSegment(seg) {
    this.scene.remove(seg.group);
    seg.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      if (o.userData.ownGeo) o.geometry.dispose();
    });
  }

  generate() {
    const index = this.nextIndex++;
    const d = this.nextDir;
    const first = index === 0;
    const L = first ? 380 : Math.round(rand(210, 330));
    let turn;
    if (d === this.mainDir) turn = Math.random() < 0.5 ? -1 : 1;
    else turn = d === (this.mainDir + 1) % 4 ? -1 : 1;

    const fwd = new THREE.Vector3(DIRS[d][0], 0, DIRS[d][1]);
    const right = new THREE.Vector3(DIRS[(d + 1) % 4][0], 0, DIRS[(d + 1) % 4][1]);
    const seg = {
      index, dir: d, yaw: -d * Math.PI / 2, fwd, right, L, turn, prevTurn: this.prevTurn,
      start: this.nextStart.clone(), distStart: this.nextDist,
      obstacles: [], gaps: [], coins: [], group: new THREE.Group(),
    };
    seg.group.position.copy(seg.start);
    seg.group.rotation.y = seg.yaw;

    this.populate(seg, first);
    this.scene.add(seg.group);

    this.nextStart.addScaledVector(fwd, L);
    this.nextDir = (d + turn + 4) % 4;
    this.nextDist += L;
    this.prevTurn = turn;
    return seg;
  }

  // Local coordinates: x = lateral (right +), z = -s (forward), y = up.
  populate(seg, first) {
    const A = this.assets;
    const g = seg.group;
    const L = seg.L;
    const diff = Math.min(1, seg.distStart / 9000);
    const vEst = this.speedFn(seg.distStart);
    const roadFrom = first ? -90 : HALF;
    const roadTo = L + HALF;

    // ---------- obstacles & pickups ----------
    const sMax = L - Math.max(70, vEst * 1.1) - 10;
    let s = first ? 170 : 50;
    const addCoinLine = (lane, s0, n, step = 4) => {
      for (let i = 0; i < n; i++) this.addCoin(seg, s0 + i * step, laneX(lane), 0.9);
    };
    const addCoinArc = (lane, sc) => {
      for (let i = -3; i <= 3; i++) {
        const ds = i * 3.2;
        this.addCoin(seg, sc + ds, laneX(lane), 0.9 + 2.0 * (1 - (ds / 11) ** 2));
      }
    };
    while (s < sMax) {
      const kind = pick({
        coins: 1.0, block1: 1.8, block2: 0.8 + diff * 1.6, barrier: 1.4, gap: 0.9 + diff, slalom: 0.5 + diff * 1.2,
      });
      let used = 4;
      if (kind === 'coins') {
        const lane = randi(3);
        addCoinLine(lane, s, 8);
        if (Math.random() < 0.3) this.addNitro(seg, s + 36, laneX(lane));
        used = 40;
      } else if (kind === 'block1') {
        const lane = randi(3);
        this.addBlock(seg, s, lane);
        const free = (lane + 1 + randi(2)) % 3;
        addCoinLine(free, s - 14, 5);
      } else if (kind === 'block2') {
        const free = randi(3);
        for (let l = 0; l < 3; l++) if (l !== free) this.addBlock(seg, s, l);
        addCoinLine(free, s - 16, 6);
      } else if (kind === 'barrier') {
        this.addBarrier(seg, s);
        addCoinArc(randi(3), s);
      } else if (kind === 'gap') {
        const len = 8 + diff * 3 + rand(0, 2);
        seg.gaps.push({ s0: s, s1: s + len });
        for (const e of [s, s + len]) {
          const h = new THREE.Mesh(A.hazard, A.danger);
          h.position.set(0, 0.04, -e);
          g.add(h);
        }
        addCoinArc(randi(3), s + len / 2);
        used = len;
      } else if (kind === 'slalom') {
        const a = randi(3);
        const b = (a + 1 + randi(2)) % 3;
        const sep = Math.max(20, vEst * 0.6);
        this.addBlock(seg, s, a);
        this.addBlock(seg, s + sep, b);
        used = sep + 3;
      }
      s += used + Math.max(30, vEst * (1.3 - diff * 0.4)) + rand(0, vEst * 0.5);
    }

    const inGap = (s0, s1) => seg.gaps.some((gp) => s1 > gp.s0 - 1 && s0 < gp.s1 + 1);
    // Split [a, b] around gaps.
    const ranges = (a, b) => {
      const out = [];
      let cur = a;
      for (const gp of [...seg.gaps].sort((x, y) => x.s0 - y.s0)) {
        if (gp.s1 <= cur || gp.s0 >= b) continue;
        if (gp.s0 > cur) out.push([cur, gp.s0]);
        cur = gp.s1;
      }
      if (cur < b) out.push([cur, b]);
      return out;
    };

    // ---------- road deck ----------
    for (const [a, b] of ranges(roadFrom, roadTo)) {
      const len = b - a;
      const geo = new THREE.PlaneGeometry(ROAD_W, len);
      geo.rotateX(-Math.PI / 2);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, (a + uv.getY(i) * len) / 12);
      const m = new THREE.Mesh(geo, A.road);
      m.position.set(0, 0, -(a + len / 2));
      m.receiveShadow = true;
      m.userData.ownGeo = true;
      g.add(m);
      const slabGeo = scaleUV(new THREE.BoxGeometry(ROAD_W + 0.6, 1.6, len), 1, len / 8);
      const slab = new THREE.Mesh(slabGeo, A.darkStone);
      slab.position.set(0, -0.81, -(a + len / 2));
      slab.userData.ownGeo = true;
      slab.receiveShadow = true;
      g.add(slab);
    }

    // ---------- side walls with rune strips ----------
    for (const side of [-1, 1]) {
      const end = seg.turn === side ? L - HALF : L + HALF;
      for (const [a, b] of ranges(roadFrom, end)) {
        const len = b - a;
        const wGeo = scaleUV(new THREE.BoxGeometry(0.7, 0.9, len), len / 6, 1);
        const w = new THREE.Mesh(wGeo, A.stone);
        w.position.set(side * (HALF + 0.35), 0.45, -(a + len / 2));
        w.castShadow = true;
        w.receiveShadow = true;
        w.userData.ownGeo = true;
        g.add(w);
        const rGeo = new THREE.BoxGeometry(0.08, 0.08, len);
        const r = new THREE.Mesh(rGeo, A.rune);
        r.position.set(side * (HALF + 0.02), 0.62, -(a + len / 2));
        r.userData.ownGeo = true;
        g.add(r);
      }
    }

    // ---------- columns, arches, supports ----------
    const cols = [], caps = [], bases = [], rings = [], lintels = [], lrunes = [];
    let k = 0;
    for (let cs = (first ? -80 : HALF + 6); cs < L - HALF - 5; cs += 24, k++) {
      const have = [];
      for (const side of [-1, 1]) {
        if (inGap(cs - 2, cs + 2)) continue;
        const x = side * (HALF + 2.4);
        cols.push([x, 6, -cs, 1, 1, 1]);
        caps.push([x, 13.3, -cs, 1, 1, 1]);
        bases.push([x, 0.5, -cs, 1, 1, 1]);
        rings.push([x, 3.2, -cs, 1, 1, 1]);
        have.push(side);
      }
      if (have.length === 2 && k % 3 === 0) {
        lintels.push([0, 14.4, -cs, 1, 1, 1]);
        lrunes.push([0, 13.55, -cs + 1.21, 1, 1, 1]);
      }
    }
    const add = (m) => m && g.add(m);
    add(instanced(A.column, A.stone, cols, true));
    add(instanced(A.capital, A.stone, caps, true));
    add(instanced(A.base, A.stone, bases, true));
    add(instanced(A.ring, A.rune, rings));
    add(instanced(A.lintel, A.stone, lintels, true));
    add(instanced(A.lintelRune, A.gold, lrunes));

    const sups = [], supCaps = [];
    for (let ss = first ? -60 : 30; ss < L; ss += 45) {
      if (inGap(ss - 4, ss + 4)) continue;
      sups.push([0, -51.6, -ss, 1, 1, 1]);
      supCaps.push([0, -2.2, -ss, 1, 1, 1]);
    }
    add(instanced(A.support, A.darkStone, sups));
    add(instanced(A.supportCap, A.darkStone, supCaps));

    // ---------- distant ruins & rock formations ----------
    const mesas = [], isles = [], tiers = [], crystals = [];
    const okPlace = (sPos, side, r) => {
      if (side === seg.turn && sPos + r > L - HALF - 25) return false;
      if (side === seg.prevTurn && sPos - r < HALF + 25) return false;
      return sPos - r > (first ? -200 : 0);
    };
    const count = Math.round(L / 22);
    for (let i = 0; i < count; i++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const r = rand(5, 18);
      const sPos = rand(first ? -150 : 0, L + 40);
      if (!okPlace(sPos, side, r)) continue;
      const lat = side * (HALF + 14 + r + rand(4, 110));
      const kind = Math.random();
      if (kind < 0.55) {
        const h = rand(70, 150);
        mesas.push([lat, -100 + h / 2, -sPos, r, h, r, 0, rand(0, 6), 0]);
      } else {
        const y = rand(-6, 30);
        isles.push([lat, y - r * 0.8, -sPos, r, r, r, 0, rand(0, 6), 0]);
        if (Math.random() < 0.6) {
          const cs = rand(1.2, 2.4);
          crystals.push([lat, y + cs * 1.4, -sPos, cs * 0.6, cs * 1.4, cs * 0.6, 0, rand(0, 3), 0]);
        }
      }
    }
    // Stepped temples.
    const temples = first ? 3 : 1 + randi(2);
    for (let t = 0; t < temples; t++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const base = rand(26, 40);
      const sPos = rand(first ? -60 : 40, L - 20);
      if (!okPlace(sPos, side, base)) continue;
      const lat = side * (HALF + base + rand(30, 90));
      const steps = 6;
      const bottom = rand(-34, -18);
      for (let i = 0; i < steps; i++) {
        const w = base * (1 - i / (steps + 1));
        tiers.push([lat, bottom + i * 6 + 3, -sPos, w, 6, w]);
      }
      const top = bottom + steps * 6;
      tiers.push([lat, top + 3, -sPos, base * 0.18, 6, base * 0.18]);
      crystals.push([lat, top + 10, -sPos, 1.4, 3, 1.4]);
    }
    add(instanced(A.mesa, A.rock, mesas));
    add(instanced(A.isle, A.rockDark, isles));
    add(instanced(A.box, A.templeStone, tiers));
    add(instanced(A.crystalGeo, A.crystal, crystals));

    // ---------- corner gate with arrow ----------
    const wallS = L + HALF + 1.5;
    const xa = -seg.turn * (HALF + 16), xb = seg.turn * (HALF + 0.7);
    const wall = new THREE.Mesh(A.wall, A.stone);
    wall.scale.set(Math.abs(xb - xa), 34, 3);
    wall.position.set((xa + xb) / 2, 7, -(wallS + 1.5));
    wall.castShadow = true;
    wall.receiveShadow = true;
    g.add(wall);
    const arrow = new THREE.Mesh(A.arrow, A.gold);
    arrow.position.set(0, 5.5, -wallS + 0.05);
    arrow.scale.setScalar(1.1);
    if (seg.turn < 0) arrow.rotation.z = Math.PI;
    g.add(arrow);
    seg.arrow = arrow;
    for (let i = 0; i < 3; i++) {
      const band = new THREE.Mesh(A.box, A.rune);
      band.scale.set(Math.abs(xb - xa) - 2, 0.18, 0.1);
      band.position.set((xa + xb) / 2, 11 + i * 1.2, -wallS + 0.03);
      g.add(band);
    }
  }

  addBlock(seg, s, lane) {
    const A = this.assets;
    const m = new THREE.Group();
    const b = new THREE.Mesh(A.block, A.stone);
    b.position.y = 1.2;
    b.castShadow = true;
    b.receiveShadow = true;
    m.add(b);
    const ring = new THREE.Mesh(A.glyph, A.danger);
    ring.position.set(0, 1.25, 1.22);
    m.add(ring);
    const bar = new THREE.Mesh(A.glyphBar, A.danger);
    bar.position.set(0, 1.25, 1.22);
    m.add(bar);
    const x = laneX(lane);
    m.position.set(x, 0, -s);
    m.rotation.y = rand(-0.06, 0.06);
    seg.group.add(m);
    seg.obstacles.push({ type: 'block', s0: s - 1.2, s1: s + 1.2, x0: x - 1.5, x1: x + 1.5, h: 2.4, mesh: m });
  }

  addBarrier(seg, s) {
    const A = this.assets;
    const m = new THREE.Group();
    for (const sx of [-1, 1]) {
      const p = new THREE.Mesh(A.post, A.darkStone);
      p.position.set(sx * (HALF - 0.3), 0.75, 0);
      p.castShadow = true;
      m.add(p);
    }
    for (const y of [0.35, 0.95]) {
      const bar = new THREE.Mesh(A.bar, A.danger);
      bar.position.y = y;
      m.add(bar);
    }
    const f = new THREE.Mesh(A.fieldPlane, A.field);
    f.position.y = 0.55;
    m.add(f);
    m.position.set(0, 0, -s);
    seg.group.add(m);
    seg.obstacles.push({ type: 'barrier', s0: s - 0.3, s1: s + 0.3, x0: -HALF, x1: HALF, h: 1.05, mesh: m });
  }

  addCoin(seg, s, x, y) {
    const m = new THREE.Mesh(this.assets.coinGeo, this.assets.coin);
    m.position.set(x, y, -s);
    seg.group.add(m);
    seg.coins.push({ s, x, y, mesh: m, kind: 'coin' });
  }

  addNitro(seg, s, x) {
    const A = this.assets;
    const m = new THREE.Group();
    const c = new THREE.Mesh(A.nitroGeo, A.nitro);
    c.rotation.z = Math.PI / 2;
    m.add(c);
    const r = new THREE.Mesh(A.nitroRing, A.gold);
    m.add(r);
    const h = new THREE.Mesh(A.haloGeo, A.haloBlue);
    h.position.z = 0.1;
    m.add(h);
    m.position.set(x, 1.1, -s);
    seg.group.add(m);
    seg.coins.push({ s, x, y: 1.1, mesh: m, kind: 'nitro' });
  }

  animate(time, curIndex) {
    this.assets.fieldTex.offset.y = -time * 1.5;
    const pulse = 1.9 + Math.sin(time * 2.2) * 0.5;
    this.assets.rune.color.setRGB(0.21 * pulse, 0.88 * pulse, 1.0 * pulse);
    for (const seg of this.segments) {
      if (seg.index < curIndex || seg.index > curIndex + 1) continue;
      for (const c of seg.coins) {
        if (c.taken) continue;
        c.mesh.rotation.y = time * 3 + c.s * 0.1;
        if (c.kind === 'nitro') c.mesh.position.y = c.y + Math.sin(time * 3 + c.s) * 0.15;
      }
      if (seg.arrow) {
        const a = 3 + Math.sin(time * 8) * 1.5;
        seg.arrow.scale.setScalar(1.1 + Math.sin(time * 8) * 0.05);
        seg.arrow.material.color.setRGB(a, a * 0.62, a * 0.22);
      }
    }
  }
}
