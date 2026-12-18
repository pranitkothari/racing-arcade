// Procedural golden-hour sky dome with sun, glow and drifting cloud bands.
import * as THREE from 'three';

export const SUN_DIR = new THREE.Vector3(-0.55, 0.22, -0.8).normalize();
export const FOG_COLOR = new THREE.Color(0xc47862);

const vert = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }
`;

const frag = /* glsl */`
  uniform vec3 sunDir;
  uniform float time;
  uniform float clouds;
  varying vec3 vDir;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 zenith = vec3(0.09, 0.12, 0.32);
    vec3 mid = vec3(0.55, 0.32, 0.42);
    vec3 horizon = vec3(1.0, 0.52, 0.34);
    vec3 below = vec3(0.42, 0.20, 0.24);
    vec3 col;
    if (h > 0.0) {
      col = mix(horizon, mid, smoothstep(0.0, 0.18, h));
      col = mix(col, zenith, smoothstep(0.15, 0.75, h));
    } else {
      col = mix(horizon, below, smoothstep(0.0, -0.35, h));
    }

    float sd = max(dot(d, sunDir), 0.0);
    col += vec3(1.6, 0.85, 0.45) * pow(sd, 8.0) * 0.3;
    col += vec3(2.0, 1.2, 0.6) * pow(sd, 90.0) * 0.6;
    col += vec3(10.0, 7.0, 4.5) * smoothstep(0.9993, 0.9997, sd);

    if (clouds > 0.5 && h > -0.02) {
      vec2 uv = d.xz / (h + 0.12) * 1.4;
      uv.x += time * 0.004;
      float c = fbm(uv * 1.5);
      c = smoothstep(0.48, 0.85, c) * smoothstep(-0.02, 0.12, h) * (1.0 - smoothstep(0.5, 0.95, h));
      vec3 cloudCol = mix(vec3(0.55, 0.30, 0.38), vec3(1.6, 0.9, 0.55), pow(sd, 3.0) + 0.15);
      col = mix(col, cloudCol, c * 0.8);
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;

export function makeSky(withClouds = true) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      sunDir: { value: SUN_DIR.clone() },
      time: { value: 0 },
      clouds: { value: withClouds ? 1 : 0 },
    },
    vertexShader: vert,
    fragmentShader: frag,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}
