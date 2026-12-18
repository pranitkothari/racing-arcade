import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { makeSky, SUN_DIR, FOG_COLOR } from './sky.js';
import { makeGlowTexture } from './textures.js';
import { Track, laneX, HALF, LANE_W } from './track.js';
import { Car, PAINTS } from './car.js';
import { Particles, Dust } from './particles.js';
import { Sfx } from './audio.js';
import { Tilt } from './tilt.js';

// ---------------------------------------------------------------- constants
const GRAVITY = -26;
const JUMP_V = 9.6;
const AIR_JUMP_V = 8.8; // second jump, usable once per airtime (also rescues a short fall)
const HOLD_GRAVITY = 0.5; // gravity scale while rising with jump held -> higher, longer jumps
const HOLD_MAX = 0.32; // seconds of hold boost
const MIN_HOLD = 0.1; // a quick tap still gets a little boost
const COYOTE = 0.14; // grace period to jump after rolling off an edge
const BUFFER = 0.16; // jump pressed just before landing fires on touchdown
const NITRO_TIME = 3.6;
const speedAt = (d) => 30 + 38 * (1 - Math.exp(-d / 7000));
const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.shadowMap.type = THREE.PCFShadowMap;
$('game').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(FOG_COLOR, 0.0032);
scene.background = null;
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1600);

const sky = makeSky(true);
scene.add(sky);

// Environment map rendered from the sky itself so the paint reflects the sunset.
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = makeSky(false);
  envScene.add(envSky);
  const rt = pmrem.fromScene(envScene, 0.02, 0.1, 1000);
  scene.environment = rt.texture;
  scene.environmentIntensity = 0.6;
  envSky.geometry.dispose();
  pmrem.dispose();
}

const hemi = new THREE.HemisphereLight(0xffc9a0, 0x3a2236, 0.55);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffcf9a, 3.2);
sun.shadow.camera.left = -34;
sun.shadow.camera.right = 34;
sun.shadow.camera.top = 34;
sun.shadow.camera.bottom = -34;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 160;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);

const glowTex = makeGlowTexture();
const track = new Track(scene, renderer, glowTex);
track.speedFn = speedAt;
const car = new Car(glowTex);
scene.add(car.root);
const particles = new Particles(scene, glowTex);
const dust = new Dust(scene, glowTex);
const sfx = new Sfx();
const tilt = new Tilt();

// ---------------------------------------------------------------- post-processing
const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    blur: { value: 0 },
    vignette: { value: 0.9 },
    time: { value: 0 },
    flash: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float blur; uniform float vignette; uniform float time; uniform float flash;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 d = vUv - vec2(0.5, 0.55);
      vec3 col;
      if (blur > 0.001) {
        vec3 acc = vec3(0.0);
        for (int i = 0; i < 8; i++) {
          float k = float(i) / 7.0;
          vec2 o = d * blur * k * 0.08;
          acc.r += texture2D(tDiffuse, vUv - o * 1.15).r;
          acc.g += texture2D(tDiffuse, vUv - o).g;
          acc.b += texture2D(tDiffuse, vUv - o * 0.85).b;
        }
        col = acc / 8.0;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }
      col *= 1.0 - vignette * smoothstep(0.15, 0.9, dot(d, d) * 2.2);
      col += (hash(vUv * 731.0 + fract(time)) - 0.5) * 0.025;
      col = mix(col, vec3(1.0, 0.95, 0.9), flash);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

let composer, bloom, finalPass;
const QUALITY = {
  low: { pr: 1, shadows: false, shadowSize: 512, msaa: 0, bloom: true, clouds: false, dust: false },
  medium: { pr: 1.5, shadows: true, shadowSize: 1024, msaa: 2, bloom: true, clouds: true, dust: true },
  high: { pr: 2, shadows: true, shadowSize: 2048, msaa: 4, bloom: true, clouds: true, dust: true },
};
const QORDER = ['low', 'medium', 'high'];
let qualityName = store.get('rr_quality', isTouch ? 'medium' : 'high');
let qualityLocked = store.get('rr_quality_locked', '0') === '1';
let Q = QUALITY[qualityName];

function buildComposer() {
  if (composer) composer.dispose?.();
  const w = innerWidth, h = innerHeight;
  const pr = Math.min(devicePixelRatio || 1, Q.pr);
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h);
  const isWebGL2 = renderer.capabilities.isWebGL2 !== false;
  const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, {
    type: THREE.HalfFloatType,
    samples: isWebGL2 ? Q.msaa : 0,
  });
  composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(pr);
  composer.setSize(w, h);
  composer.addPass(new RenderPass(scene, camera));
  bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.45, 0.4, 1.0);
  bloom.enabled = Q.bloom;
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  finalPass = new ShaderPass(FinalShader);
  composer.addPass(finalPass);
}

function applyQuality(name, locked) {
  qualityName = name;
  Q = QUALITY[name];
  if (locked !== undefined) {
    qualityLocked = locked;
    store.set('rr_quality_locked', locked ? '1' : '0');
  }
  store.set('rr_quality', name);
  renderer.shadowMap.enabled = Q.shadows;
  sun.castShadow = Q.shadows;
  sun.shadow.mapSize.set(Q.shadowSize, Q.shadowSize);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  sky.material.uniforms.clouds.value = Q.clouds ? 1 : 0;
  dust.points.visible = Q.dust;
  scene.traverse((o) => {
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.needsUpdate = true; });
  });
  buildComposer();
  resize();
  $('btnQuality').textContent = `Graphics: ${name[0].toUpperCase() + name.slice(1)}`;
}

function resize() {
  const w = innerWidth, h = innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
}
addEventListener('resize', () => { resize(); });

// ---------------------------------------------------------------- game state
let state = 'menu'; // menu | play | paused | dying | over
let time = 0;
const P = {};
let best = +store.get('rr_best', '0');
let paintIndex = +store.get('rr_paint', '0');
car.setPaint(paintIndex);

const visOffset = new THREE.Vector3();
let heading = 0, camYaw = 0, shake = 0, flash = 0, timeScale = 1;
let menuAngle = 0;
let bounce = 0, bounceV = 0;

function resetRun() {
  track.reset();
  particles.clear();
  Object.assign(P, {
    seg: track.get(0), s: 12, lane: 1, x: 0, prevX: 0, latVel: 0, y: 0, vy: 0, grounded: true, falling: false,
    v: 0, dist: 0, coins: 0, bonus: 0, nitro: 0, nitroT: 0, pendingTurn: false, inWindow: false, combo: 0,
    comboT: 0, deadT: 0, crashSpin: new THREE.Vector3(), deathKind: '',
    held: false, airT: 0, airJumps: 1, buffer: 0, fallT: 0,
  });
  visOffset.set(0, 0, 0);
  heading = camYaw = P.seg.yaw;
  car.body.rotation.set(0, 0, 0);
  car.body.position.set(0, 0, 0);
  timeScale = 1;
}

function worldPos(seg, s, x, y, out = new THREE.Vector3()) {
  return out.copy(seg.start).addScaledVector(seg.fwd, s).addScaledVector(seg.right, x).setY(seg.start.y + y);
}

const score = () => Math.floor(P.dist * 0.5) + P.coins * 10 + P.bonus;

// ---------------------------------------------------------------- actions
function onAction(a) {
  if (state === 'menu' && (a === 'start')) return startGame();
  if (state === 'over' && a === 'start') return startGame();
  if (a === 'pause') return state === 'play' ? pauseGame() : state === 'paused' ? resumeGame() : null;
  if (state !== 'play') return;
  const seg = P.seg;
  if (a === 'left' || a === 'right') {
    const dir = a === 'left' ? -1 : 1;
    if (P.inWindow && dir === seg.turn && !P.pendingTurn) {
      P.pendingTurn = true;
      sfx.tone(880, 0.08, 'triangle', 0.1);
      return;
    }
    const nl = Math.max(0, Math.min(2, P.lane + dir));
    if (tilt.enabled) return; // tilt steers; swipes only turn
    if (nl === P.lane) { shake = Math.max(shake, 0.15); return; }
    P.lane = nl;
    sfx.lane();
  } else if (a === 'up' || a === 'start') {
    P.held = true;
    tryJump();
  } else if (a === 'down') {
    if (P.nitro >= 1 && P.nitroT <= 0) {
      P.nitro = 0;
      P.nitroT = NITRO_TIME;
      sfx.boost();
      shake = 0.5;
      toast('NITRO!', '#4fc3ff');
    } else if (!P.grounded && !P.falling) {
      P.vy = Math.min(P.vy, -16);
    }
  }
}

function releaseJump() { if (P) P.held = false; }

function groundJump() {
  P.vy = JUMP_V;
  P.grounded = false;
  P.falling = false;
  P.airT = 0;
  P.airJumps = 1;
  P.buffer = 0;
  sfx.jump();
  emitWheelDust(10);
}

function tryJump() {
  if (P.grounded && !P.falling) return groundJump();
  if (P.falling && P.fallT < COYOTE) return groundJump();
  if (P.airJumps > 0 && (!P.falling || P.y > -1.4)) {
    // Double jump: also pulls you back out of a chasm if you react quickly.
    P.vy = AIR_JUMP_V + Math.max(0, -P.y) * 3.5;
    P.falling = false;
    P.airJumps = 0;
    P.airT = 0;
    P.buffer = 0;
    sfx.jump();
    sfx.tone(990, 0.12, 'triangle', 0.12, 330);
    worldPos(P.seg, P.s, P.x, P.y + 0.2, _v);
    particles.emit(_v, 34, 0x7fe0ff, { speed: 7, life: 0.45, size: 0.6, gravity: 0, spread: 1, up: -0.2 });
    return;
  }
  P.buffer = BUFFER;
}

const _v = new THREE.Vector3(), _w = new THREE.Vector3();
function emitWheelDust(n) {
  worldPos(P.seg, P.s - 1.5, P.x, 0.2, _v);
  particles.emit(_v, n, 0xe0b08a, { speed: 4, life: 0.6, size: 1.2, gravity: 2, spread: 1, up: 0.4 });
}

function doTurn() {
  const seg = P.seg;
  const next = track.get(seg.index + 1);
  const oldPos = worldPos(seg, P.s, P.x, P.y);
  P.s -= seg.L;
  P.seg = next;
  P.pendingTurn = false;
  P.inWindow = false;
  const newPos = worldPos(next, P.s, P.x, P.y);
  visOffset.add(oldPos.sub(newPos));
  track.ensure(next.index);
  P.bonus += 25;
  toast('+25 TURN', '#ffd27a');
  sfx.turn();
  worldPos(next, P.s, P.x, 0.3, _v);
  particles.emit(_v, 26, 0xffb060, { speed: 9, life: 0.5, size: 0.5, gravity: -14, spread: 1, up: 0.3 });
  // Keep coordinates small (float precision) by re-basing the world.
  if (next.start.length() > 1500) {
    const off = next.start.clone();
    off.y = 0;
    track.shift(off);
    particles.shift(off);
  }
}

function crash(kind) {
  if (state !== 'play') return;
  state = 'dying';
  P.deathKind = kind;
  P.deadT = 0;
  timeScale = 0.35;
  shake = 1.4;
  flash = 0.8;
  if (navigator.vibrate) navigator.vibrate([60, 40, 120]);
  worldPos(P.seg, P.s, P.x, P.y + 0.8, _v);
  if (kind === 'fall') {
    sfx.fall();
  } else {
    sfx.crash();
    particles.emit(_v, 140, 0xff7a2a, { speed: 18, life: 1.2, size: 1.1, gravity: -9, spread: 1, up: 0.6 });
    particles.emit(_v, 80, 0xfff0c0, { speed: 26, life: 0.6, size: 0.4, gravity: -20, spread: 1, up: 0.8 });
    particles.emit(_v, 40, 0x553322, { speed: 6, life: 2.0, size: 2.5, gravity: 2, spread: 1, up: 1 });
    P.crashSpin.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 6);
    P.vy = 7;
    P.grounded = false;
    P.v = -6;
  }
}

function smash(o) {
  o.dead = true;
  o.mesh.visible = false;
  P.bonus += 50;
  shake = Math.max(shake, 0.6);
  sfx.smash();
  worldPos(P.seg, (o.s0 + o.s1) / 2, (o.x0 + o.x1) / 2, 1.2, _v);
  particles.emit(_v, 60, 0xd9a878, { speed: 16, life: 1.0, size: 1.0, gravity: -18, spread: 1, up: 0.6 });
  particles.emit(_v, 30, 0xff4a20, { speed: 20, life: 0.5, size: 0.5, gravity: -10, spread: 1, up: 0.5 });
  toast('+50 SMASH', '#ff9a5a');
}

// ---------------------------------------------------------------- simulation
function stepPlay(dt) {
  const seg = P.seg;
  const nitroOn = P.nitroT > 0;
  if (nitroOn) P.nitroT -= dt;
  const target = speedAt(P.dist) * (nitroOn ? 1.5 : 1);
  P.v += (target - P.v) * (1 - Math.exp(-dt * (nitroOn ? 4 : 1.6)));
  P.s += P.v * dt;
  P.dist += P.v * dt;

  // Corner handling.
  const win = Math.max(28, P.v * 1.0);
  P.inWindow = P.s >= seg.L - win && P.s < seg.L + HALF;
  if (nitroOn && P.inWindow) P.pendingTurn = true;
  if (P.pendingTurn && P.s >= seg.L) doTurn();
  else if (!P.pendingTurn && P.s >= seg.L + HALF - 0.9) {
    P.s = seg.L + HALF - 0.9;
    return crash('wall');
  }

  // Lateral motion: lanes from swipes/keys, or continuous tilt steering
  // with a gentle magnet toward lane centres so pickups stay easy to hit.
  let tx = laneX(P.lane);
  if (tilt.enabled) {
    tx = tilt.steer() * LANE_W * 1.08;
    const nearest = Math.max(0, Math.min(2, Math.round(tx / LANE_W + 1)));
    const lx = laneX(nearest);
    if (Math.abs(tx - lx) < 1.1) tx += (lx - tx) * 0.55;
    tx = Math.max(-LANE_W, Math.min(LANE_W, tx));
    P.lane = nearest;
  }
  P.prevX = P.x;
  P.x += (tx - P.x) * (1 - Math.exp(-dt * 13));
  P.latVel = (P.x - P.prevX) / Math.max(dt, 1e-4);

  // Vertical motion & gaps.
  const cur = P.seg;
  const overGap = cur.gaps.some((g) => P.s > g.s0 + 0.6 && P.s < g.s1 - 0.6);
  P.buffer -= dt;
  if (!P.grounded) {
    P.airT += dt;
    let g = GRAVITY;
    if (P.vy > 0 && (P.held || P.airT < MIN_HOLD) && P.airT < HOLD_MAX) g *= HOLD_GRAVITY;
    else if (P.vy < 0) g *= 1.12;
    P.vy += g * dt;
    P.y += P.vy * dt;
    // Came up short and hit the far edge of a chasm.
    if (P.y < -0.35 && !overGap && !nitroOn) {
      P.falling = false;
      return crash('ledge');
    }
    if (P.y <= 0 && P.vy <= 0 && !P.falling) {
      if (overGap && !nitroOn) {
        P.falling = true;
        P.fallT = 0;
      } else {
        P.y = 0;
        if (P.vy < -6) { bounceV = P.vy * 0.04; sfx.land(); emitWheelDust(14); shake = Math.max(shake, 0.25); }
        P.vy = 0;
        P.grounded = true;
        P.airJumps = 1;
        if (P.buffer > 0) groundJump();
      }
    }
  } else if (overGap && !nitroOn) {
    P.grounded = false;
    P.falling = true;
    P.fallT = 0;
    P.airT = 1;
    P.vy = 0;
  }
  if (P.falling) {
    P.fallT += dt;
    P.v *= Math.exp(-dt * 0.8);
    if (P.y < -2.5) return crash('fall');
  }

  // Obstacles.
  for (const o of cur.obstacles) {
    if (o.dead) continue;
    if (P.s + 2.0 < o.s0 || P.s - 2.0 > o.s1) continue;
    if (P.x + 0.8 < o.x0 || P.x - 0.8 > o.x1) continue;
    if (P.y >= o.h) continue;
    if (nitroOn) smash(o);
    else return crash('hit');
  }

  // Pickups.
  for (const c of cur.coins) {
    if (c.taken) continue;
    if (Math.abs(c.s - P.s) > 2.4 || Math.abs(c.x - P.x) > 1.7 || Math.abs(c.y - (P.y + 0.7)) > 1.7) continue;
    c.taken = true;
    c.mesh.visible = false;
    worldPos(cur, c.s, c.x, c.y, _v);
    if (c.kind === 'nitro') {
      P.nitro = Math.min(1, P.nitro + 0.5);
      sfx.nitroPickup();
      particles.emit(_v, 40, 0x4fc3ff, { speed: 8, life: 0.7, size: 0.7, gravity: 0, spread: 1, up: 0 });
      toast(P.nitro >= 1 ? 'NITRO READY ▼' : '+NITRO', '#4fc3ff');
    } else {
      P.coins++;
      P.nitro = Math.min(1, P.nitro + 0.02);
      P.combo = P.comboT > 0 ? P.combo + 1 : 0;
      P.comboT = 0.6;
      sfx.coin(P.combo);
      particles.emit(_v, 12, 0xffc040, { speed: 5, life: 0.45, size: 0.5, gravity: 0, spread: 1, up: 0 });
    }
  }
  P.comboT -= dt;
}

function stepDying(dt) {
  P.deadT += dt;
  if (P.deathKind === 'fall') {
    P.vy += GRAVITY * dt;
    P.y += P.vy * dt;
    P.s += P.v * dt;
    P.v *= Math.exp(-dt * 1.2);
    car.body.rotation.x += dt * 0.8;
  } else {
    P.vy += GRAVITY * dt;
    P.y = Math.max(0, P.y + P.vy * dt);
    if (P.y === 0) { P.vy = Math.abs(P.vy) > 3 ? -P.vy * 0.35 : 0; P.crashSpin.multiplyScalar(0.6); }
    P.s += P.v * dt;
    P.v *= Math.exp(-dt * 3);
    car.body.rotation.x += P.crashSpin.x * dt;
    car.body.rotation.z += P.crashSpin.z * dt;
    heading += P.crashSpin.y * dt;
    if (Math.random() < 0.5) {
      worldPos(P.seg, P.s, P.x, P.y + 0.8, _v);
      particles.emit(_v, 2, 0x3a2a24, { speed: 2, life: 1.6, size: 3, gravity: 3, spread: 0.5, up: 1 });
    }
  }
  timeScale = Math.min(1, timeScale + dt * 0.8);
  if (P.deadT > 1.6) gameOver();
}

// ---------------------------------------------------------------- visuals
const lerpAngle = (a, b, t) => {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

const carPos = new THREE.Vector3();
const camFwd = new THREE.Vector3();
const anchor = new THREE.Vector3();
const lookAt = new THREE.Vector3();

function updateVisuals(dt, rdt) {
  const seg = P.seg;
  const nitroOn = P.nitroT > 0 && state === 'play';
  visOffset.multiplyScalar(Math.exp(-dt * 7));

  worldPos(seg, P.s, P.x, P.y, carPos).add(visOffset);
  car.root.position.copy(carPos);
  if (state !== 'dying') heading = lerpAngle(heading, seg.yaw, 1 - Math.exp(-dt * 9));
  const steer = THREE.MathUtils.clamp(P.latVel * 0.022, -0.35, 0.35);
  car.root.rotation.y = heading - (state === 'dying' ? 0 : steer);

  // Suspension spring + attitude.
  bounceV += (-bounce * 180 - bounceV * 14) * dt;
  bounce += bounceV * dt;
  if (state === 'play' || state === 'menu') {
    car.body.position.y = bounce + (P.grounded ? Math.sin(time * 40) * 0.004 * (P.v / 30) : 0);
    car.body.rotation.z = THREE.MathUtils.clamp(P.latVel * 0.01, -0.12, 0.12);
    car.body.rotation.x = P.grounded ? (nitroOn ? 0.03 : 0) : THREE.MathUtils.clamp(P.vy * 0.018, -0.2, 0.2);
  }
  car.update(dt, state === 'dying' ? 0 : P.v, nitroOn, time);

  // Camera.
  if (state === 'menu') {
    menuAngle += rdt * 0.25;
    const r = 8.5;
    camera.position.set(carPos.x + Math.sin(menuAngle) * r, carPos.y + 2.4 + Math.sin(menuAngle * 0.7) * 0.6, carPos.z + Math.cos(menuAngle) * r);
    camera.lookAt(carPos.x, carPos.y + 0.7, carPos.z);
    camera.fov = baseFov();
  } else {
    camYaw = lerpAngle(camYaw, seg.yaw, 1 - Math.exp(-dt * 4.5));
    camFwd.set(-Math.sin(camYaw), 0, -Math.cos(camYaw));
    worldPos(seg, P.s, P.x * 0.7, (P.falling || P.deathKind === 'fall') ? Math.max(P.y, -1) * 0.3 : P.y * 0.45, anchor).add(visOffset);
    const portrait = camera.aspect < 1;
    const sp = Math.max(0, P.v - 30);
    const dist = (portrait ? 10 : 7.8) + sp * 0.03 + (nitroOn ? 1.2 : 0);
    const h = (portrait ? 4.6 : 3.3) + sp * 0.01;
    camera.position.copy(anchor).addScaledVector(camFwd, -dist);
    camera.position.y += h;
    lookAt.copy(anchor).addScaledVector(camFwd, 12);
    lookAt.y += portrait ? 0.6 : 1.3;
    if (shake > 0) {
      const s = shake * shake * 0.35;
      camera.position.x += (Math.random() - 0.5) * s;
      camera.position.y += (Math.random() - 0.5) * s;
      lookAt.x += (Math.random() - 0.5) * s;
      shake = Math.max(0, shake - rdt * 2.2);
    }
    camera.lookAt(lookAt);
    const fovTarget = baseFov() + sp * 0.18 + (nitroOn ? 12 : 0);
    camera.fov += (fovTarget - camera.fov) * (1 - Math.exp(-rdt * 4));
  }
  camera.updateProjectionMatrix();

  // Lighting follows the action.
  sun.position.copy(carPos).addScaledVector(SUN_DIR, 80);
  sun.target.position.copy(carPos);
  sky.position.copy(camera.position);
  sky.material.uniforms.time.value = time;

  track.animate(time, P.seg.index);
  const pixelScale = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  particles.update(dt, pixelScale);
  if (Q.dust) dust.update(rdt, camera.position, pixelScale, time);

  // Nitro trail sparks.
  if (nitroOn) {
    for (const sx of [-0.4, 0.4]) {
      worldPos(seg, P.s - 2.6, P.x + sx, P.y + 0.42, _w).add(visOffset);
      particles.emit(_w, 2, 0x5fb8ff, { speed: 3, life: 0.35, size: 0.7, gravity: 0, spread: 1, up: 0, jitter: 0.1 });
    }
  }

  finalPass.uniforms.time.value = time;
  const blurTarget = nitroOn ? 1 : state === 'play' ? Math.max(0, (P.v - 45) / 60) : 0;
  finalPass.uniforms.blur.value += (blurTarget - finalPass.uniforms.blur.value) * (1 - Math.exp(-rdt * 5));
  finalPass.uniforms.flash.value = flash;
  flash = Math.max(0, flash - rdt * 2.5);
  bloom.strength = 0.45 + (nitroOn ? 0.25 : 0);
}

function baseFov() {
  const a = camera.aspect;
  if (a >= 1) return 62;
  // Keep a usable horizontal field of view in portrait.
  const hfov = THREE.MathUtils.degToRad(58);
  return Math.min(92, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hfov / 2) / a)));
}

// ---------------------------------------------------------------- HUD
const hud = {
  score: $('hScore'), coins: $('hCoins'), speed: $('hSpeed'), dist: $('hDist'),
  nitro: $('nitroFill'), nitroWrap: $('nitroWrap'), turn: $('turnHint'), turnArrow: $('turnArrow'),
};
const last = {};
function setText(el, key, v) { if (last[key] !== v) { last[key] = v; el.textContent = v; } }
function updateHud() {
  setText(hud.score, 'score', score().toLocaleString());
  setText(hud.coins, 'coins', String(P.coins));
  setText(hud.speed, 'speed', String(Math.round(P.v * 3.6)));
  setText(hud.dist, 'dist', `${Math.floor(P.dist)} m`);
  const n = P.nitroT > 0 ? P.nitroT / NITRO_TIME : P.nitro;
  hud.nitro.style.transform = `scaleX(${n})`;
  hud.nitroWrap.classList.toggle('ready', P.nitro >= 1 && P.nitroT <= 0);
  hud.nitroWrap.classList.toggle('active', P.nitroT > 0);
  const showTurn = state === 'play' && P.inWindow;
  hud.turn.classList.toggle('show', showTurn);
  if (showTurn) {
    hud.turn.classList.toggle('done', P.pendingTurn);
    hud.turnArrow.classList.toggle('left', P.seg.turn < 0);
  }
}

let toastTimer = 0;
function toast(text, color) {
  const t = $('toast');
  t.textContent = text;
  t.style.color = color;
  t.classList.remove('pop');
  void t.offsetWidth;
  t.classList.add('pop');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('pop'), 900);
}

function show(id) {
  for (const p of ['menu', 'pause', 'over']) $(p).classList.toggle('show', p === id);
  $('hud').classList.toggle('show', id === null && state !== 'menu');
}

// ---------------------------------------------------------------- flow
function startGame() {
  sfx.unlock();
  resetRun();
  P.v = speedAt(0) * 0.6;
  if (tilt.enabled) tilt.calibrate();
  state = 'play';
  show(null);
  $('hud').classList.add('show');
  const hint = $('hint');
  hint.classList.add('show');
  setTimeout(() => hint.classList.remove('show'), 4500);
  perf.reset();
}

function pauseGame() {
  if (state !== 'play') return;
  state = 'paused';
  show('pause');
  sfx.engine(0, false, false);
}
function resumeGame() {
  if (state !== 'paused') return;
  if (tilt.enabled) tilt.calibrate();
  state = 'play';
  show(null);
}

function gameOver() {
  state = 'over';
  const sc = score();
  const isBest = sc > best;
  if (isBest) { best = sc; store.set('rr_best', String(best)); }
  $('oScore').textContent = sc.toLocaleString();
  $('oBest').textContent = best.toLocaleString();
  $('oCoins').textContent = P.coins;
  $('oDist').textContent = `${Math.floor(P.dist)} m`;
  $('oReason').textContent = P.deathKind === 'fall' ? 'Lost to the abyss' : P.deathKind === 'wall' ? 'Missed the turn' : P.deathKind === 'ledge' ? 'Came up short' : 'Wrecked';
  $('oNew').style.display = isBest ? 'block' : 'none';
  sfx.engine(0, false, false);
  show('over');
  $('hud').classList.remove('show');
}

function toMenu() {
  state = 'menu';
  resetRun();
  $('mBest').textContent = best.toLocaleString();
  show('menu');
}

// ---------------------------------------------------------------- input
const keymap = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up', Space: 'up', ArrowDown: 'down', KeyS: 'down', ShiftLeft: 'down', ShiftRight: 'down',
  KeyP: 'pause', Escape: 'pause', Enter: 'start',
};
const jumpKeys = new Set(['ArrowUp', 'KeyW', 'Space']);
addEventListener('keyup', (e) => { if (jumpKeys.has(e.code)) releaseJump(); });
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'KeyM') { toggleMute(); return; }
  const a = keymap[e.code];
  if (!a) return;
  e.preventDefault();
  sfx.unlock();
  if (a === 'up' && (state === 'menu' || state === 'over') && e.code === 'Space') return startGame();
  onAction(a);
});

// Swipe on the play surface (touch, pen, or mouse drag on a Mac trackpad).
const surface = renderer.domElement;
let sw = null;
surface.addEventListener('pointerdown', (e) => {
  sw = { x: e.clientX, y: e.clientY, id: e.pointerId, done: false, t: performance.now() };
  sfx.unlock();
});
surface.addEventListener('pointermove', (e) => {
  if (!sw || sw.done || e.pointerId !== sw.id) return;
  const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
  const th = Math.max(22, Math.min(innerWidth, innerHeight) * 0.045);
  if (Math.hypot(dx, dy) < th) return;
  sw.done = true;
  if (Math.abs(dx) > Math.abs(dy)) onAction(dx > 0 ? 'right' : 'left');
  else onAction(dy < 0 ? 'up' : 'down');
});
const endSwipe = () => { sw = null; releaseJump(); };
surface.addEventListener('pointerup', (e) => {
  // A quick tap anywhere jumps (great with tilt steering).
  if (sw && !sw.done && e.pointerId === sw.id && performance.now() - sw.t < 280 && state === 'play') {
    onAction('up');
    releaseJump();
    sw = null;
    return;
  }
  endSwipe();
});
surface.addEventListener('pointercancel', endSwipe);
document.addEventListener('touchmove', (e) => { if (e.target === surface) e.preventDefault(); }, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

$('btnNitro').addEventListener('pointerdown', (e) => { e.stopPropagation(); onAction('down'); });
$('btnPause').addEventListener('click', () => onAction('pause'));
$('btnPlay').addEventListener('click', startGame);
$('btnResume').addEventListener('click', resumeGame);
$('btnRestart').addEventListener('click', startGame);
$('btnPauseMenu').addEventListener('click', toMenu);
$('btnRetry').addEventListener('click', startGame);
$('btnOverMenu').addEventListener('click', toMenu);
$('btnQuality').addEventListener('click', () => {
  const next = QORDER[(QORDER.indexOf(qualityName) + 1) % QORDER.length];
  applyQuality(next, true);
});
function toggleMute() {
  sfx.setMuted(!sfx.muted);
  $('btnSound').textContent = `Sound: ${sfx.muted ? 'Off' : 'On'}`;
}
$('btnSound').addEventListener('click', toggleMute);

// Tilt steering toggle (touch devices with motion sensors only).
const btnTilt = $('btnTilt');
const tiltLabel = () => { btnTilt.textContent = `Tilt: ${tilt.enabled ? 'On' : 'Off'}`; };
if (isTouch && tilt.supported) {
  btnTilt.style.display = '';
  tiltLabel();
  btnTilt.addEventListener('click', async () => {
    sfx.unlock();
    if (tilt.enabled) {
      tilt.disable();
      store.set('rr_tilt', '0');
    } else {
      btnTilt.textContent = 'Tilt: …';
      const r = await tilt.enable();
      if (r === 'ok') store.set('rr_tilt', '1');
      else {
        toast(r === 'denied' ? 'MOTION ACCESS DENIED' : 'NO MOTION SENSOR HERE', '#ff9a5a');
        $('tiltNote').textContent = r === 'denied'
          ? 'Allow Motion & Orientation access for this site, then try again.'
          : 'This browser frame blocks motion sensors. Open the game from its own web address (https) to use tilt.';
      }
    }
    tiltLabel();
    updateHelp();
  });
  // Android grants without a prompt, so restore the saved choice silently.
  // (iOS needs a tap for permission; there the silent attempt just fails and stays Off.)
  if (store.get('rr_tilt', '0') === '1') {
    tilt.enable().then(() => { tiltLabel(); updateHelp(); });
  }
}
$('btnSound').textContent = `Sound: ${sfx.muted ? 'Off' : 'On'}`;

// Paint picker.
const sw$ = $('swatches');
PAINTS.forEach((p, i) => {
  const b = document.createElement('button');
  b.className = 'swatch' + (i === paintIndex ? ' on' : '');
  b.style.setProperty('--c', '#' + p.color.toString(16).padStart(6, '0'));
  b.style.setProperty('--a', '#' + p.accent.toString(16).padStart(6, '0'));
  b.title = p.name;
  b.setAttribute('aria-label', p.name);
  b.addEventListener('click', () => {
    paintIndex = i;
    store.set('rr_paint', String(i));
    car.setPaint(i);
    sw$.querySelectorAll('.swatch').forEach((el, k) => el.classList.toggle('on', k === i));
    $('paintName').textContent = p.name;
  });
  sw$.appendChild(b);
});
$('paintName').textContent = PAINTS[paintIndex].name;
function updateHelp() {
  $('controls').innerHTML = isTouch
    ? (tilt.enabled ? '<b>Tilt</b> to steer · <b>Swipe ← →</b> turn at gates' : '<b>Swipe ← →</b> lanes &amp; turns')
      + ' · <b>Tap</b> or <b>swipe ↑</b> jump, again in the air to double jump · <b>Swipe ↓</b> nitro'
    : '<b>← →</b> / <b>A D</b> lanes &amp; turns · <b>↑ / Space</b> jump (hold = higher, press again = double jump) · <b>↓ / Shift</b> nitro · <b>P</b> pause · <b>M</b> mute';
  $('hint').innerHTML = isTouch
    ? (tilt.enabled ? '<b>Tilt</b> the phone to steer. Swipe toward the arrow to <b>turn</b> at gates.' : 'Swipe <b>left/right</b> to change lanes — and to <b>turn</b> at glowing gates.')
      + '<br><b>Tap</b> to jump, tap again mid-air to <b>double jump</b>.'
    : '<b>← →</b> change lanes — and <b>turn</b> at glowing gates.<br><b>Space</b> jumps (hold for higher, tap again mid-air to <b>double jump</b>).';
}
updateHelp();

document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });

// ---------------------------------------------------------------- adaptive quality
const perf = {
  t: 0, frames: 0, slow: 0,
  reset() { this.t = 0; this.frames = 0; this.slow = 0; },
  sample(rdt) {
    if (qualityLocked || state !== 'play') return;
    this.t += rdt;
    this.frames++;
    if (this.t >= 2.5) {
      const fps = this.frames / this.t;
      this.slow = fps < 42 ? this.slow + 1 : 0;
      this.t = 0;
      this.frames = 0;
      if (this.slow >= 2) {
        const i = QORDER.indexOf(qualityName);
        if (i > 0) applyQuality(QORDER[i - 1]);
        this.slow = 0;
      }
    }
  },
};

// ---------------------------------------------------------------- loop
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const rdt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  if (state === 'paused') { composer.render(); return; }
  const dt = rdt * timeScale;
  time += rdt;
  if (state === 'play') {
    // Sub-step for robust collisions at high speed.
    const steps = Math.ceil(dt / (1 / 120));
    for (let i = 0; i < steps && state === 'play'; i++) stepPlay(dt / steps);
    sfx.engine(P.v, true, P.nitroT > 0);
    updateHud();
  } else if (state === 'dying') {
    stepDying(dt);
    sfx.engine(0, false, false);
    updateHud();
  }
  updateVisuals(dt, rdt);
  perf.sample(rdt);
  composer.render();
}

// Test/debug hook (read-only use by automated checks).
window.__rr = { P, track, onAction, stepPlay, releaseJump, tilt, get state() { return state; } };

// ---------------------------------------------------------------- boot
applyQuality(qualityName);
toMenu();
$('mBest').textContent = best.toLocaleString();
requestAnimationFrame((t) => {
  lastT = t;
  $('loading').classList.add('hide');
  frame(t);
});
