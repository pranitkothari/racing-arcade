// Tilt steering from the device orientation sensor.
// Works in portrait and landscape: the gravity direction is projected onto the
// screen's horizontal axis, so "lean the phone right" always means "go right".
export class Tilt {
  constructor() {
    this.supported = typeof window.DeviceOrientationEvent !== 'undefined';
    this.enabled = false;
    this.value = 0; // raw screen-x lean, roughly -1..1
    this.base = 0; // calibrated neutral
    this.lastEvent = 0;
    this.onEvent = (e) => {
      if (e.beta == null || e.gamma == null) return;
      const d = Math.PI / 180;
      const b = e.beta * d, g = e.gamma * d;
      const dx = Math.cos(b) * Math.sin(g); // downhill along device x
      const dy = -Math.sin(b); // downhill along device y
      const ang = ((screen.orientation && screen.orientation.angle) ?? window.orientation ?? 0) % 360;
      const a = (ang + 360) % 360;
      this.value = a === 90 ? -dy : a === 180 ? -dx : a === 270 ? dy : dx;
      this.lastEvent = performance.now();
    };
  }

  // Must be called from a user gesture (iOS asks for permission).
  async enable() {
    if (!this.supported) return 'unsupported';
    try {
      const DOE = window.DeviceOrientationEvent;
      if (typeof DOE.requestPermission === 'function') {
        const r = await DOE.requestPermission();
        if (r !== 'granted') return 'denied';
      }
    } catch {
      return 'denied';
    }
    window.addEventListener('deviceorientation', this.onEvent);
    this.enabled = true;
    // Sensors that are blocked (embedded frames, insecure http) never fire.
    const t0 = performance.now();
    await new Promise((r) => setTimeout(r, 1200));
    if (this.lastEvent < t0) {
      this.disable();
      return 'nodata';
    }
    this.calibrate();
    return 'ok';
  }

  disable() {
    window.removeEventListener('deviceorientation', this.onEvent);
    this.enabled = false;
  }

  calibrate() {
    this.base = this.value;
  }

  // -1..1 steering amount with a small dead zone.
  steer() {
    const d = this.value - this.base;
    const dz = 0.035, full = 0.3;
    if (Math.abs(d) < dz) return 0;
    const v = (Math.abs(d) - dz) / (full - dz);
    return Math.sign(d) * Math.min(1, v);
  }
}
