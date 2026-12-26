// Unified Phone Accelerometer + Manual Tilt/Flip Controller
// - Supports iOS 13+ DeviceMotionEvent.requestPermission() and Android W3C DeviceMotionEvent
// - Handles 360° gravity (including completely upside-down!) + real shake impulses
// - Falls back smoothly to manual flip 180° / drag-to-tilt / slider / keyboard on desktop

export class MotionController {
  constructor({ onShake, onStateChange }) {
    this.onShake = onShake;
    this.onStateChange = onStateChange;

    // Mode: 'manual' (desktop / before sensor permission) or 'sensor' (live phone accelerometer)
    this.mode = "manual";
    this.sensorSupported = typeof window !== "undefined" && "DeviceMotionEvent" in window;
    this.needsPermission =
      this.sensorSupported && typeof window.DeviceMotionEvent.requestPermission === "function";
    this.isSecure = typeof window !== "undefined" && window.isSecureContext;

    // Platform detection for iOS vs Android DeviceMotion sign convention
    const ua = navigator.userAgent || "";
    this.isIOS =
      /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    this.invertSensorAxis = false;

    // Smooth gravity vector in board local coordinates (+x right, +y down)
    this.gx = 0;
    this.gy = 1;

    // Manual angle in degrees (0 = upright, 180 = upside down)
    this.targetAngleDeg = 0;
    this.currentAngleDeg = 0;
    this.isUpsideDown = false;

    // Live sensor smoothing state
    this.sensorGx = 0;
    this.sensorGy = 1;
    this.hasSensorSample = false;
    this.lastShakeTime = 0;

    this._boundMotion = this._handleDeviceMotion.bind(this);
  }

  getVisualBoardRotationDeg() {
    // When using phone's real accelerometer, the user's hand physically rotates the phone,
    // so keep the canvas unrotated (0°) while gravity rotates freely inside!
    // In manual/desktop mode, rotate the visual acrylic board itself so flipping feels tangible!
    return this.mode === "sensor" ? 0 : this.currentAngleDeg;
  }

  setInvertSensorAxis(flag) {
    this.invertSensorAxis = Boolean(flag);
  }

  async enablePhoneSensors() {
    if (!this.sensorSupported) {
      return { ok: false, reason: "This device doesn't expose motion sensors." };
    }
    if (!this.isSecure) {
      return {
        ok: false,
        reason: "Phone motion sensors require HTTPS. Open the https:// link from the local server.",
      };
    }

    try {
      if (this.needsPermission) {
        const res = await window.DeviceMotionEvent.requestPermission();
        if (res !== "granted") {
          return {
            ok: false,
            reason: "Motion permission was denied. Enable Motion & Orientation Access in Safari settings.",
          };
        }
      }

      window.addEventListener("devicemotion", this._boundMotion, { passive: true });
      this.mode = "sensor";
      this.hasSensorSample = false;
      this._emitState();

      // Verify a sample actually arrives (desktop browsers sometimes expose DeviceMotionEvent but emit no data)
      setTimeout(() => {
        if (this.mode === "sensor" && !this.hasSensorSample) {
          this.disablePhoneSensors();
          this.onStateChange?.({
            mode: this.mode,
            toast: "No accelerometer data detected — using manual flip & tilt controls.",
          });
        }
      }, 1500);

      return { ok: true };
    } catch (err) {
      return { ok: false, reason: err?.message || "Could not enable motion sensors." };
    }
  }

  disablePhoneSensors() {
    window.removeEventListener("devicemotion", this._boundMotion);
    this.mode = "manual";
    this._emitState();
  }

  _handleDeviceMotion(event) {
    const acc = event.accelerationIncludingGravity;
    if (!acc || (acc.x == null && acc.y == null)) return;

    this.hasSensorSample = true;

    // Convert device accelerationIncludingGravity to screen-local gravity (+x right, +y down)
    // iOS: upright portrait gives (x ≈ 0, y ≈ -9.8), tilted right gives x ≈ +9.8
    // Android W3C: upright portrait gives (x ≈ 0, y ≈ +9.8), tilted right gives x ≈ -9.8
    let rawX = acc.x || 0;
    let rawY = acc.y || 0;

    let sx, sy;
    if (this.isIOS) {
      sx = rawX / 9.81;
      sy = -rawY / 9.81;
    } else {
      sx = -rawX / 9.81;
      sy = rawY / 9.81;
    }

    if (this.invertSensorAxis) {
      sx = -sx;
      sy = -sy;
    }

    // Compensate if screen auto-rotated (e.g., landscape or upside-down on Android/iPad)
    const screenAngle =
      (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === "number"
        ? window.screen.orientation.angle
        : typeof window.orientation === "number"
          ? window.orientation
          : 0);

    let gx = sx;
    let gy = sy;
    if (screenAngle === 90) {
      gx = -sy;
      gy = sx;
    } else if (screenAngle === -90 || screenAngle === 270) {
      gx = sy;
      gy = -sx;
    } else if (screenAngle === 180) {
      gx = -sx;
      gy = -sy;
    }

    // Clamp magnitude cleanly to ~1.2g so beads don't tunnel under violent swings
    const mag = Math.hypot(gx, gy);
    if (mag > 1.25) {
      gx = (gx / mag) * 1.25;
      gy = (gy / mag) * 1.25;
    }

    // Low-pass filter for silky smooth gravity feel
    const alpha = 0.32;
    this.sensorGx += (gx - this.sensorGx) * alpha;
    this.sensorGy += (gy - this.sensorGy) * alpha;

    // Detect physical shake / tap from linear acceleration (excluding gravity)
    const lin = event.acceleration;
    if (lin && (lin.x != null || lin.y != null)) {
      const linMag = Math.hypot(lin.x || 0, lin.y || 0);
      const now = performance.now();
      if (linMag > 4.2 && now - this.lastShakeTime > 120) {
        this.lastShakeTime = now;
        const sign = this.isIOS ? 1 : -1;
        const ix = Math.max(-180, Math.min(180, (lin.x || 0) * sign * 16));
        const iy = Math.max(-180, Math.min(180, -(lin.y || 0) * sign * 16));
        this.onShake?.(ix, iy);
      }
    }
  }

  flipUpsideDown() {
    if (this.mode === "sensor") {
      // Allow virtual toggle even if sensor mode is on? Switch to manual so flip stays put
      this.disablePhoneSensors();
    }
    this.isUpsideDown = !this.isUpsideDown;
    this.targetAngleDeg = this.isUpsideDown ? 180 : 0;
    this._emitState();
  }

  setManualAngle(deg) {
    if (this.mode === "sensor") {
      this.disablePhoneSensors();
    }
    this.targetAngleDeg = deg;
    this.isUpsideDown = Math.abs(this._normalizeAngle(deg)) > 90;
    this._emitState();
  }

  _normalizeAngle(deg) {
    let a = ((deg + 180) % 360 + 360) % 360 - 180;
    return a;
  }

  update(dt) {
    if (this.mode === "sensor" && this.hasSensorSample) {
      this.gx = this.sensorGx;
      this.gy = this.sensorGy;
      this.isUpsideDown = this.gy < -0.25;
    } else {
      // Smooth spring interpolation toward targetAngleDeg
      const diff = this.targetAngleDeg - this.currentAngleDeg;
      const step = 1 - Math.exp(-9.5 * dt);
      this.currentAngleDeg += diff * step;
      if (Math.abs(diff) < 0.08) this.currentAngleDeg = this.targetAngleDeg;

      // Gravity in world space always points straight down (0, +1).
      // When the board visually rotates clockwise by theta, local board gravity rotates by -theta:
      // local gx = sin(theta), local gy = cos(theta)
      const rad = (this.currentAngleDeg * Math.PI) / 180;
      this.gx = Math.sin(rad);
      this.gy = Math.cos(rad);
    }

    return {
      gx: this.gx,
      gy: this.gy,
      angleDeg: (Math.atan2(this.gx, this.gy) * 180) / Math.PI,
      visualRotationDeg: this.getVisualBoardRotationDeg(),
      isUpsideDown: this.gy < -0.25,
      isFlat: Math.hypot(this.gx, this.gy) < 0.14,
    };
  }

  _emitState() {
    this.onStateChange?.({
      mode: this.mode,
      isUpsideDown: this.isUpsideDown,
      targetAngleDeg: this.targetAngleDeg,
    });
  }
}
