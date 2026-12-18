// Procedurally modelled hyper-car: sculpted extruded body, glass canopy,
// clearcoat paint, emissive light bars, neon rims and underglow.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

export const PAINTS = [
  { name: 'Crimson', color: 0xb3001b, accent: 0xff3355 },
  { name: 'Solar Gold', color: 0xc98a12, accent: 0xffc247 },
  { name: 'Electric', color: 0x0b4dd8, accent: 0x38d6ff },
  { name: 'Jade', color: 0x0b7a55, accent: 0x3dffb0 },
  { name: 'Pearl', color: 0xe8e4dc, accent: 0xff8a3d },
  { name: 'Obsidian', color: 0x111216, accent: 0xb46bff },
];

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function bodyGeometry() {
  // Side profile: u = longitudinal (negative = front), v = height.
  const s = new THREE.Shape();
  const wr = 0.43; // wheel arch radius
  const fw = -1.38, rw = 1.36; // wheel centres
  const wy = 0.36;
  s.moveTo(-2.22, 0.22);
  s.bezierCurveTo(-2.34, 0.3, -2.34, 0.48, -2.2, 0.52);
  s.bezierCurveTo(-1.8, 0.62, -1.2, 0.76, -0.62, 0.82);
  s.lineTo(0.95, 0.9);
  s.bezierCurveTo(1.5, 0.92, 2.0, 0.92, 2.22, 0.86);
  s.bezierCurveTo(2.3, 0.7, 2.3, 0.45, 2.2, 0.26);
  s.lineTo(rw + wr + 0.05, 0.2);
  s.absarc(rw, wy, wr + 0.04, 0, Math.PI, false);
  s.lineTo(fw + wr + 0.04, 0.16);
  s.absarc(fw, wy, wr + 0.04, 0, Math.PI, false);
  s.lineTo(-2.22, 0.22);

  const depth = 1.62;
  const g = new THREE.ExtrudeGeometry(s, {
    depth, bevelEnabled: true, bevelThickness: 0.17, bevelSize: 0.12, bevelSegments: 6, curveSegments: 28,
  });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2);
  // Sculpt: taper the nose and tail in plan view, pinch the top.
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const nose = smooth(-0.6, -2.35, z);
    const tail = smooth(1.4, 2.4, z);
    const top = smooth(0.45, 0.95, y);
    const k = 1 - nose * 0.2 - tail * 0.06 - top * 0.08;
    p.setX(i, x * k);
    // Drop the nose slightly for a wedge stance.
    p.setY(i, y - nose * 0.05 * smooth(0.3, 0.6, y));
  }
  g.computeBoundingSphere();
  return toCreasedNormals(g, 0.6);
}

function canopyGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-0.7, 0.8);
  s.bezierCurveTo(-0.35, 1.08, -0.05, 1.2, 0.25, 1.21);
  s.bezierCurveTo(0.65, 1.21, 1.05, 1.08, 1.55, 0.88);
  s.lineTo(-0.7, 0.8);
  const depth = 1.15;
  const g = new THREE.ExtrudeGeometry(s, {
    depth, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.1, bevelSegments: 6, curveSegments: 24,
  });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) * (1 - smooth(0.85, 1.3, y) * 0.22));
  }
  return toCreasedNormals(g, 0.7);
}

function wheel(mats, accent) {
  const outer = new THREE.Group();
  const w = new THREE.Group();
  outer.add(w);
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.34, 32, 1), mats.tire);
  tire.rotation.z = Math.PI / 2;
  tire.castShadow = true;
  w.add(tire);
  const side = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.07, 10, 32), mats.tire);
  side.rotation.y = Math.PI / 2;
  side.position.x = 0.16;
  w.add(side);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.05, 32), mats.rim);
  rim.rotation.z = Math.PI / 2;
  rim.position.x = 0.17;
  w.add(rim);
  const spokeGeo = new THREE.BoxGeometry(0.04, 0.5, 0.07);
  for (let i = 0; i < 5; i++) {
    const sp = new THREE.Mesh(spokeGeo, mats.rimDark);
    sp.position.x = 0.2;
    sp.rotation.x = (i / 5) * Math.PI * 2;
    w.add(sp);
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.014, 6, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(accent).multiplyScalar(4) }));
  ring.rotation.y = Math.PI / 2;
  ring.position.x = 0.2;
  w.add(ring);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 12), mats.rim);
  hub.rotation.z = Math.PI / 2;
  hub.position.x = 0.21;
  w.add(hub);
  return { group: outer, spin: w, ring };
}

export class Car {
  constructor(glowTex) {
    this.root = new THREE.Group(); // positioned on the track
    this.body = new THREE.Group(); // tilts/bounces inside root
    this.root.add(this.body);

    this.paint = new THREE.MeshPhysicalMaterial({
      color: PAINTS[0].color, metalness: 0.55, roughness: 0.32,
      clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.4,
    });
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0x020305, metalness: 0.5, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.3,
    });
    const carbon = new THREE.MeshStandardMaterial({ color: 0x0b0c0f, metalness: 0.4, roughness: 0.45 });
    const mats = {
      tire: new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 }),
      rim: new THREE.MeshStandardMaterial({ color: 0xc8ccd4, metalness: 1, roughness: 0.18 }),
      rimDark: new THREE.MeshStandardMaterial({ color: 0x23252b, metalness: 1, roughness: 0.3 }),
    };

    const body = new THREE.Mesh(bodyGeometry(), this.paint);
    body.castShadow = true;
    this.body.add(body);
    const canopy = new THREE.Mesh(canopyGeometry(), glass);
    canopy.castShadow = true;
    canopy.position.y = 0.02;
    this.body.add(canopy);

    // Splitter, side skirts, diffuser.
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.05, 0.5), carbon);
    splitter.position.set(0, 0.17, -2.05);
    this.body.add(splitter);
    for (const sx of [-1, 1]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 1.7), carbon);
      skirt.position.set(sx * 0.98, 0.22, 0);
      this.body.add(skirt);
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.6), carbon);
      intake.position.set(sx * 0.92, 0.55, 0.65);
      intake.rotation.y = sx * 0.12;
      this.body.add(intake);
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.14), this.paint);
      mirror.position.set(sx * 0.82, 0.98, -0.5);
      this.body.add(mirror);
    }
    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.16, 0.35), carbon);
    diffuser.position.set(0, 0.3, 2.18);
    this.body.add(diffuser);

    // Rear wing.
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.05, 0.38), carbon);
    wing.position.set(0, 1.16, 1.95);
    wing.rotation.x = -0.12;
    wing.castShadow = true;
    this.body.add(wing);
    for (const sx of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.16), carbon);
      strut.position.set(sx * 0.55, 1.0, 1.95);
      this.body.add(strut);
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.46), carbon);
      plate.position.set(sx * 0.96, 1.12, 1.95);
      this.body.add(plate);
    }

    // Lights (emissive > 1 so they bloom).
    this.headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xdff3ff).multiplyScalar(2.2) });
    this.tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff1030).multiplyScalar(3.5) });
    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.035, 0.06), this.headMat);
      hl.position.set(sx * 0.56, 0.5, -2.36);
      hl.rotation.y = sx * -0.35;
      this.body.add(hl);
      const drl = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.25), this.headMat);
      drl.position.set(sx * 0.78, 0.44, -2.18);
      this.body.add(drl);
    }
    // Rear fascia: black panel, full-width light bar, vents, exhausts.
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.36, 0.06), carbon);
    fascia.position.set(0, 0.6, 2.4);
    this.body.add(fascia);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.05, 0.04), this.tailMat);
    tail.position.set(0, 0.74, 2.44);
    this.body.add(tail);
    for (const sx of [-1, 1]) {
      const t2 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.04), this.tailMat);
      t2.position.set(sx * 0.68, 0.64, 2.44);
      this.body.add(t2);
      const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.25, 16, 1, true), mats.rim);
      ex.rotation.x = Math.PI / 2;
      ex.position.set(sx * 0.32, 0.36, 2.42);
      this.body.add(ex);
    }
    for (let i = 0; i < 4; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.025, 0.03), mats.rimDark);
      slat.position.set(0, 0.5 + i * 0.045, 2.44);
      this.body.add(slat);
    }
    // Tail-light bloom sprite.
    const tg = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.7), new THREE.MeshBasicMaterial({
      map: glowTex, color: 0xff2040, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    tg.position.set(0, 0.72, 2.5);
    this.body.add(tg);
    // Engine-cover louvres behind the canopy.
    for (let i = 0; i < 5; i++) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.02, 0.06), carbon);
      l.position.set(0, 0.99 - i * 0.012, 1.45 + i * 0.13);
      l.rotation.x = -0.08;
      this.body.add(l);
    }

    // Wheels.
    this.wheels = [];
    this.rings = [];
    for (const [x, z] of [[-0.86, -1.38], [0.86, -1.38], [-0.86, 1.36], [0.86, 1.36]]) {
      const w = wheel(mats, PAINTS[0].accent);
      w.group.position.set(x, 0.4, z);
      if (x < 0) w.group.rotation.y = Math.PI;
      this.root.add(w.group);
      this.wheels.push({ spin: w.spin, sign: x < 0 ? -1 : 1 });
      this.rings.push(w.ring);
    }

    // Underglow.
    this.glowMat = new THREE.MeshBasicMaterial({
      map: glowTex, color: PAINTS[0].accent, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 6.5), this.glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.03;
    this.root.add(glow);
    this.glow = glow;

    // Nitro exhaust flames.
    this.flameMat = new THREE.MeshBasicMaterial({
      map: glowTex, color: new THREE.Color(0x4fb8ff).multiplyScalar(3), transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0,
    });
    this.flames = [];
    for (const sx of [-0.4, 0.4]) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 2.2), this.flameMat);
      f.position.set(sx, 0.42, 2.9);
      f.rotation.x = -Math.PI / 2;
      this.body.add(f);
      this.flames.push(f);
    }

    this.wheelSpin = 0;
  }

  setPaint(i) {
    const p = PAINTS[i] || PAINTS[0];
    this.paint.color.set(p.color);
    this.glowMat.color.set(p.accent);
    for (const r of this.rings) r.material.color.set(p.accent).multiplyScalar(4);
  }

  update(dt, speed, nitro, time) {
    this.wheelSpin -= (speed * dt) / 0.4;
    for (const w of this.wheels) w.spin.rotation.x = this.wheelSpin * w.sign;
    this.flameMat.opacity = nitro ? 0.85 + Math.sin(time * 60) * 0.15 : 0;
    for (const f of this.flames) f.scale.set(1, nitro ? 1 + Math.sin(time * 47) * 0.25 : 0.01, 1);
    this.glowMat.opacity = 0.65 + Math.sin(time * 3) * 0.1;
  }
}
