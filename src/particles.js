// Pooled additive point-sprite particles (sparks, debris, pickups, ambient dust).
import * as THREE from 'three';

const vert = /* glsl */`
  attribute float size;
  attribute float alpha;
  attribute vec3 color;
  varying float vAlpha;
  varying vec3 vColor;
  uniform float scale;
  void main() {
    vAlpha = alpha;
    vColor = color;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * scale / max(0.1, -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;
const frag = /* glsl */`
  uniform sampler2D map;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    float a = texture2D(map, gl_PointCoord).a * vAlpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vColor * a, a);
  }
`;

function material(tex) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, scale: { value: 400 } },
    vertexShader: vert,
    fragmentShader: frag,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

export class Particles {
  constructor(scene, tex, n = 700) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3);
    this.size = new Float32Array(n);
    this.alpha = new Float32Array(n);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.maxLife = new Float32Array(n);
    this.grav = new Float32Array(n);
    this.baseSize = new Float32Array(n);
    this.cursor = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = material(tex);
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  emit(p, count, color, opts = {}) {
    const { speed = 8, life = 0.8, size = 0.6, gravity = -12, spread = 1, up = 0.5, dir = null, jitter = 0.2 } = opts;
    const c = new THREE.Color(color);
    for (let k = 0; k < count; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.n;
      this.pos[i * 3] = p.x + (Math.random() - 0.5) * jitter;
      this.pos[i * 3 + 1] = p.y + (Math.random() - 0.5) * jitter;
      this.pos[i * 3 + 2] = p.z + (Math.random() - 0.5) * jitter;
      let vx = (Math.random() - 0.5) * 2 * spread, vy = Math.random() * spread + up, vz = (Math.random() - 0.5) * 2 * spread;
      const l = Math.hypot(vx, vy, vz) || 1;
      const sp = speed * (0.4 + Math.random() * 0.6);
      vx = (vx / l) * sp; vy = (vy / l) * sp; vz = (vz / l) * sp;
      if (dir) { vx += dir.x; vy += dir.y; vz += dir.z; }
      this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
      const lf = life * (0.6 + Math.random() * 0.6);
      this.life[i] = lf;
      this.maxLife[i] = lf;
      this.grav[i] = gravity;
      this.baseSize[i] = size * (0.6 + Math.random() * 0.8);
      const b = 0.8 + Math.random() * 0.6;
      this.col[i * 3] = c.r * b; this.col[i * 3 + 1] = c.g * b; this.col[i * 3 + 2] = c.b * b;
    }
  }

  shift(o) {
    for (let i = 0; i < this.n; i++) {
      this.pos[i * 3] -= o.x; this.pos[i * 3 + 1] -= o.y; this.pos[i * 3 + 2] -= o.z;
    }
  }

  clear() {
    this.life.fill(0);
    this.alpha.fill(0);
  }

  update(dt, pixelScale) {
    this.mat.uniforms.scale.value = pixelScale;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const t = Math.max(0, this.life[i] / this.maxLife[i]);
      this.vel[i * 3 + 1] += this.grav[i] * dt;
      const drag = Math.exp(-1.5 * dt);
      this.vel[i * 3] *= drag; this.vel[i * 3 + 2] *= drag;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.alpha[i] = t;
      this.size[i] = this.baseSize[i] * (0.4 + t * 0.6);
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.color.needsUpdate = a.size.needsUpdate = a.alpha.needsUpdate = true;
  }
}

// Ambient floating dust motes that wrap around the camera.
export class Dust {
  constructor(scene, tex, n = 260) {
    this.n = n;
    this.box = 70;
    this.pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3), size = new Float32Array(n), alpha = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.pos[i * 3] = (Math.random() - 0.5) * this.box;
      this.pos[i * 3 + 1] = (Math.random() - 0.3) * 30;
      this.pos[i * 3 + 2] = (Math.random() - 0.5) * this.box;
      col[i * 3] = 1.0; col[i * 3 + 1] = 0.72; col[i * 3 + 2] = 0.45;
      size[i] = 0.15 + Math.random() * 0.25;
      alpha[i] = 0.3 + Math.random() * 0.5;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(size, 1));
    g.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1));
    this.mat = material(tex);
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.offset = new THREE.Vector3();
  }

  update(dt, camPos, pixelScale, time) {
    this.mat.uniforms.scale.value = pixelScale;
    const B = this.box, H = B / 2;
    const p = this.pos;
    for (let i = 0; i < this.n; i++) {
      p[i * 3 + 1] += Math.sin(time * 0.5 + i) * dt * 0.3;
      for (let k = 0; k < 3; k += 2) {
        let v = p[i * 3 + k] - camPos.getComponent(k);
        if (v > H) p[i * 3 + k] -= B;
        else if (v < -H) p[i * 3 + k] += B;
      }
      const vy = p[i * 3 + 1] - camPos.y;
      if (vy > 25) p[i * 3 + 1] -= 40;
      else if (vy < -15) p[i * 3 + 1] += 40;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
