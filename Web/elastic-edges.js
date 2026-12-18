'use strict';

(() => {
  const geometry = window.NoteGeometry;
  const axis = () => ({ offset: 0, rate: 0, drive: 0 });

  // The normal to each edge moves as an underdamped spring in the frame of the
  // dragged shape. Solve the free motion exactly between changes of velocity.
  function advance(state, drive, gain, sin, cos) {
    const offset = state.offset;
    const rate = state.rate + (state.drive - drive) * gain;
    state.offset = offset * cos + rate * sin;
    state.rate = rate * cos - offset * sin;
    state.drive = drive;
  }

  // Two cubic segments meet with a common tangent. A connected edge flexes
  // in halves so its midpoint stays exactly under the connector.
  function edge(horizontal, length, offset, pinned) {
    if (Math.abs(offset) < .005) return (horizontal ? 'h' : 'v') + length;
    const q = length / (pinned ? 8 : 4);
    const d = Math.round(offset * (pinned ? .55 : 1) * 1000) / 1000;
    const half = 2 * q;
    const seg = horizontal
      ? `c${q} 0 ${q} ${d} ${half} ${d}s${q} ${-d} ${half} ${-d}`
      : `c0 ${q} ${d} ${q} ${d} ${half}s${-d} ${q} ${-d} ${half}`;
    return pinned ? seg + seg : seg;
  }

  function contour(rounded, dx, dy, pins) {
    // The trailing edge lags more than the leading edge. Limit inward deflection
    // to the space between the outline and the stationary content.
    const w = rounded ? 76 : 94, h = rounded ? 74 : 94;
    // A center connector can land anywhere on a side. Keep only that
    // side straight during rebound, leaving the other sides free to flex.
    return (rounded ? 'M12 3' : 'M3 3') +
      edge(true, w, pins & 256 ? 0 : dy < 0 ? dy : dy * .26, pins & 1) + (rounded ? 'Q97 3 97 13' : '') +
      edge(false, h, pins & 512 ? 0 : dx > 0 ? dx : dx * .26, pins & 4) + (rounded ? 'Q97 97 88 97' : '') +
      edge(true, -w, pins & 1024 ? 0 : dy > 0 ? dy : dy * .26, pins & 16) + (rounded ? 'Q3 97 3 87' : '') +
      edge(false, -h, pins & 2048 ? 0 : dx < 0 ? dx : dx * .26, pins & 64) + (rounded ? 'Q3 3 12 3' : '') + 'Z';
  }

  window.NoteElasticEdges = class {
    constructor(canvas) {
      this.canvas = canvas;
      this.tick = this.tick.bind(this);
      this.frames = new Map();
    }

    begin(objects) {
      this.cancel();
      const settings = window.getMotionSettings?.() ?? { inertia: true, strength: 50, rebound: 50 };
      if (!settings.inertia || !settings.strength) return;
      for (const object of objects) {
        if (!geometry.isFrame(object)) continue;
        const item = this.canvas.items.get(object.id);
        const path = item?.firstElementChild?.firstElementChild;
        if (!path || path.localName !== 'path') continue;
        this.frames.set(object.id, { object, path, base: path.getAttribute('d'), pins: 0 });
      }
      if (!this.frames.size) return;
      this.page = this.canvas.page;
      this.batch = this.frames.size > 12;
      if (this.batch) {
        this.width = this.canvas.elements.canvas.clientWidth;
        this.height = this.canvas.elements.canvas.clientHeight;
      }
      const scene = this.canvas.objects;
      this.lines = scene.filter(o => geometry.isLine(o) &&
        (this.frames.has(o.start.objectId) || this.frames.has(o.end.objectId)));
      if (this.lines.length) this.sources = new Map(scene.map(o => [o.id, o]));
      this.x = axis();
      this.y = axis();
      this.gain = .31 / 32 * (settings.strength / 50);
      this.speed = 2 ** ((settings.rebound - 50) / 90);
      this.dx = this.dy = this.prevX = this.prevY = 0;
      this.released = false;
    }

    move(dx, dy, time = performance.now()) {
      if (!this.frames.size || this.released || (dx === this.dx && dy === this.dy)) return;
      this.dx = dx;
      this.dy = dy;
      this.lastMove = time;
      if (this.request == null) {
        this.lastTick = time;
        this.request = requestAnimationFrame(this.tick);
      }
    }

    updatePins() {
      if (!this.lines.length) return;
      for (const frame of this.frames.values()) frame.pins = 0;
      const find = id => this.sources.get(id);
      for (const line of this.lines) {
        const { from, to } = geometry.linePoints(line, find);
        for (const point of [from, to]) {
          const frame = this.frames.get(point.objectId);
          if (!frame) continue;
          if (point.anchor !== 8) frame.pins |= 1 << point.anchor;
          else {
            const o = frame.object, c = geometry.center(o);
            const dx = (point.x-c.x)/o.width, dy = (point.y-c.y)/o.height;
            frame.pins |= Math.abs(dx)>Math.abs(dy) ? (dx>0 ? 512 : 2048) : (dy>0 ? 1024 : 256);
          }
        }
      }
    }

    tick(now) {
      this.request = null;
      if (this.page !== this.canvas.page) return this.cancel();
      if (this.released && (now - this.lastMove) * this.speed > 350) return this.cancel();
      const dt = Math.max(1/240, Math.min(.05, (now - this.lastTick) / 1000));
      this.lastTick = now;
      const mx = this.dx - this.prevX, my = this.dy - this.prevY;
      this.prevX = this.dx;
      this.prevY = this.dy;
      if (mx || my) this.updatePins();
      const distance = Math.hypot(mx, my);
      const velocity = distance ? 1800 * Math.tanh(distance / (1800 * dt)) / distance : 0;
      const t = dt * this.speed, decay = Math.exp(-15.5 * t);
      const sin = decay * Math.sin(32 * t), cos = decay * Math.cos(32 * t);
      advance(this.x, mx * velocity, this.gain, sin, cos);
      advance(this.y, my * velocity, this.gain, sin, cos);
      const amplitude = Math.hypot(this.x.offset, this.y.offset);
      if (!distance && (Math.hypot(amplitude, this.x.rate, this.y.rate) < .055 ||
          (now - this.lastMove) * this.speed > 350)) {
        if (this.released) this.cancel();
        else this.restore();
        return;
      }

      const { x, y, zoom } = this.canvas.viewport;
      for (const frame of this.frames.values()) {
        const { path, object } = frame;
        if (!path.isConnected) continue;
        const w = object.width * zoom, h = object.height * zoom;
        if (w <= 0 || h <= 0) continue;
        if (this.batch) {
          const left = x + object.x * zoom, top = y + object.y * zoom;
          if (left > this.width + 10 || top > this.height + 10 || left + w < -10 || top + h < -10) continue;
        }
        // SVG viewBox coordinates scale independently on each axis. Cap in
        // screen pixels, with a smaller limit on tiny or zoomed-out frames.
        const cap = Math.min(8, w * .1, h * .1);
        const scale = geometry.shapeSpace(object).size * Math.min(1, cap / Math.max(amplitude, .001));
        const d = contour(object.type === 'roundedRectangle', this.x.offset * scale / w,
          this.y.offset * scale / h, frame.pins);
        if (d !== frame.last) {
          path.setAttribute('d', d);
          frame.last = d;
        }
      }
      this.request = requestAnimationFrame(this.tick);
    }

    restore() {
      for (const frame of this.frames.values()) {
        if (frame.last) frame.path.setAttribute('d', frame.base);
        frame.last = null;
      }
      this.x = axis();
      this.y = axis();
    }

    finish() {
      if (this.released) return;
      this.released = true;
      if (this.request == null) this.cancel();
      // A hidden/minimized WebView can suspend animation frames mid-bounce.
      // End the visual state even if the next frame is never delivered.
      else this.expiry = setTimeout(() => this.cancel(), 350 / this.speed + 20);
    }

    cancel() {
      clearTimeout(this.expiry);
      this.expiry = null;
      if (this.request != null) cancelAnimationFrame(this.request);
      this.request = null;
      this.restore();
      this.frames.clear();
      this.page = this.lines = this.sources = null;
    }
  };
})();
