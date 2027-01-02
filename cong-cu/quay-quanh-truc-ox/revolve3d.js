/**
 * revolve3d.js
 * True 3D Surface-of-Revolution Canvas Renderer for "Quay hình phẳng quanh trục Ox":
 * - Full 3D (x, y, z) coordinates rotated by interactive yaw (360°) & pitch
 * - Smooth animated lerp between Orthographic ("Chiếu song song") and Perspective ("Phối cảnh": fov / (fov + z))
 * - Real-time sweep angle theta in [0°, 360°]:
 *   * theta = 0°: displays flat region (H) bounded by y = f(x), Ox, and dashed verticals x = a, x = b
 *   * 0° < theta <= 360°: builds a true Z-sorted 3D mesh with meridian/latitude lines, subtle 3D shading,
 *     visible hollow interior when theta < 360°, and sealed solid when theta = 360°
 * - Full TUỲ CHỈNH HÌNH support: colors (primary/secondary/answer), stroke/point scales, B&W print, transparent PNG
 */
(function (global) {
  'use strict';

  function hexToRgba(hex, alpha) {
    const clean = String(hex || '#7a1026').replace('#', '');
    const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
    const num = parseInt(full, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  class RevolveScene3D {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.analysis = null;
      this.thetaDeg = 0; // 0 .. 360

      this.defaultOptions = {
        showLabels: true,
        fontScale: 105,
        parallelProjection: true,
        primaryColor: '#7a1026',
        secondaryColor: '#1d4ed8',
        answerColor: '#9a6b00',
        strokeScale: 100,
        pointScale: 100,
        printBW: false,
        transparentBg: false
      };
      this.options = { ...this.defaultOptions };

      this._perspBlend = 0;
      this._perspTarget = 0;
      this._animRaf = null;

      // Clear 3/4 GeoGebra-style isometric camera angle so circular bases open up nicely
      this.defaultCamera = { yaw: -0.62, pitch: 0.34 };
      this.camera = { ...this.defaultCamera };

      this._isDragging = false;
      this._dragStart = null;
      this._bindInteractions();
    }

    setAnalysis(analysis) {
      this.analysis = analysis;
      this.render();
    }

    setThetaDeg(deg) {
      this.thetaDeg = Math.max(0, Math.min(360, deg));
      this.render();
    }

    setOptions(opts) {
      const prevParallel = this.options.parallelProjection;
      this.options = { ...this.options, ...opts };
      if (this.options.parallelProjection !== prevParallel) {
        this._perspTarget = this.options.parallelProjection ? 0 : 1;
        this._startProjectionAnimation();
      } else {
        this.render();
      }
    }

    resetOptions() {
      const needAnim = !this.options.parallelProjection;
      this.options = { ...this.defaultOptions };
      this.camera = { ...this.defaultCamera };
      this._perspTarget = 0;
      if (needAnim) {
        this._startProjectionAnimation();
      } else {
        this._perspBlend = 0;
        this.render();
      }
    }

    resetCamera() {
      this.camera = { ...this.defaultCamera };
      this.render();
    }

    _startProjectionAnimation() {
      if (this._animRaf) cancelAnimationFrame(this._animRaf);
      const startBlend = this._perspBlend;
      const targetBlend = this._perspTarget;
      const duration = 320;
      const t0 = performance.now();

      const step = (now) => {
        const raw = Math.min(1, (now - t0) / duration);
        const ease = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
        this._perspBlend = startBlend + (targetBlend - startBlend) * ease;
        this.render();
        if (raw < 1) {
          this._animRaf = requestAnimationFrame(step);
        } else {
          this._perspBlend = targetBlend;
          this._animRaf = null;
        }
      };
      this._animRaf = requestAnimationFrame(step);
    }

    _bindInteractions() {
      this.canvas.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        this._isDragging = true;
        this.canvas.classList.add('is-dragging');
        this.canvas.setPointerCapture(e.pointerId);
        this._dragStart = {
          x: e.clientX,
          y: e.clientY,
          yaw: this.camera.yaw,
          pitch: this.camera.pitch
        };
      });

      this.canvas.addEventListener('pointermove', (e) => {
        if (!this._isDragging || !this._dragStart) return;
        const dx = e.clientX - this._dragStart.x;
        const dy = e.clientY - this._dragStart.y;
        this.camera.yaw = this._dragStart.yaw + dx * 0.0075;
        this.camera.pitch = Math.max(-1.05, Math.min(1.05, this._dragStart.pitch + dy * 0.0075));
        this.render();
      });

      const endDrag = () => {
        if (!this._isDragging) return;
        this._isDragging = false;
        this.canvas.classList.remove('is-dragging');
        this._dragStart = null;
      };
      this.canvas.addEventListener('pointerup', endDrag);
      this.canvas.addEventListener('pointercancel', endDrag);
    }

    _readThemeColors() {
      const cs = getComputedStyle(document.documentElement);
      const get = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

      if (this.options.printBW) {
        return {
          isDark: false,
          bg: '#ffffff',
          axis: '#111827',
          text: '#111827',
          labelBg: '#ffffff',
          primary: '#111827',
          regionFill: 'rgba(156, 163, 175, 0.34)',
          regionStroke: '#111827',
          meshHex: '#374151',
          meshWire: 'rgba(17, 24, 39, 0.28)',
          answerColor: '#111827',
          shadow: 'rgba(0, 0, 0, 0.06)'
        };
      }

      const pHex = this.options.primaryColor || '#7a1026';
      const sHex = this.options.secondaryColor || '#1d4ed8';
      const aHex = this.options.answerColor || '#9a6b00';

      return {
        isDark,
        bg: get('--graph-bg', '#ffffff'),
        axis: get('--graph-axis', '#334155'),
        text: get('--text-primary', '#111827'),
        labelBg: get('--graph-label-bg', '#ffffff'),
        primary: pHex,
        regionFill: hexToRgba(sHex, isDark ? 0.30 : 0.24),
        regionStroke: sHex,
        meshHex: sHex,
        meshWire: hexToRgba(sHex, isDark ? 0.30 : 0.24),
        answerColor: aHex,
        shadow: isDark ? 'rgba(0, 0, 0, 0.28)' : 'rgba(15, 23, 42, 0.08)'
      };
    }

    /**
     * True 3D projection:
     * - wx: along Ox (horizontal)
     * - wy: depth (into/out of screen)
     * - wz: vertical (y = f(x) at theta = 0°)
     */
    _project(wx, wy, wz, cx, cy, scale) {
      const { yaw, pitch } = this.camera;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);

      const x1 = wx * cosY - wy * sinY;
      const y1 = wx * sinY + wy * cosY;
      const z1 = wz;

      const zCam = -(y1 * cosP - z1 * sinP);
      const yScreen = y1 * sinP + z1 * cosP;

      const fov = 3.45;
      const perspOnly = fov / Math.max(1.15, fov + zCam);
      const projFactor = 1 + (perspOnly - 1) * this._perspBlend;

      return {
        sx: cx + x1 * scale * projFactor,
        sy: cy - yScreen * scale * projFactor,
        zCam
      };
    }

    render(renderOpts = {}) {
      if (!this.analysis) return;

      const targetCtx = renderOpts.ctx || this.ctx;
      const transparent = Boolean(renderOpts.transparent);
      const rect = this.canvas.getBoundingClientRect();
      const w = renderOpts.width || Math.max(300, Math.round(rect.width) || 680);
      const h = renderOpts.height || Math.max(240, Math.round(rect.height) || 460);
      const dpr = renderOpts.dpr || Math.min(2, window.devicePixelRatio || 1);

      if (!renderOpts.ctx) {
        if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
          this.canvas.width = Math.round(w * dpr);
          this.canvas.height = Math.round(h * dpr);
        }
      }

      const ctx = targetCtx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const colors = this._readThemeColors();
      const sw = (this.options.strokeScale || 100) / 100;
      const ps = (this.options.pointScale || 100) / 100;
      const { a, b, aLabel, bLabel, fn, maxAbsY } = this.analysis;
      const span = b - a;
      const midX = (a + b) / 2;
      const thetaRad = (this.thetaDeg * Math.PI) / 180;

      // 1. Background + dot grid
      if (transparent) {
        ctx.clearRect(0, 0, w, h);
      } else {
        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, w, h);
        if (!this.options.printBW) {
          ctx.fillStyle = colors.isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(100, 116, 139, 0.08)';
          for (let gx = 28; gx < w; gx += 28) {
            for (let gy = 28; gy < h; gy += 28) {
              ctx.fillRect(gx, gy, 1.3, 1.3);
            }
          }
        }
      }

      // 2. Normalized world coordinates
      const worldLen = 2.75;
      const maxR = 0.88;
      const toWorldX = (x) => ((x - midX) / span) * worldLen;
      const toWorldY = (y) => (maxAbsY > 0 ? (y / maxAbsY) * maxR : 0);

      const scale = Math.min(w / 4.7, h / 3.25);
      const cx = w * 0.50;
      const cy = h * 0.54;
      const proj = (wx, wy, wz) => this._project(wx, wy, wz, cx, cy, scale);

      // Soft ground shadow
      const shCenter = proj(0, 0, -maxR * 1.15);
      ctx.save();
      const shGrad = ctx.createRadialGradient(
        shCenter.sx, shCenter.sy, scale * 0.12,
        shCenter.sx, shCenter.sy, scale * 1.55
      );
      shGrad.addColorStop(0, colors.shadow);
      shGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = shGrad;
      ctx.beginPath();
      ctx.ellipse(shCenter.sx, shCenter.sy, scale * 1.48, scale * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Axis helper
      const drawArrow = (from, to, color, width) => {
        const angle = Math.atan2(to.sy - from.sy, to.sx - from.sx);
        const head = 9;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = width;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(from.sx, from.sy);
        ctx.lineTo(to.sx, to.sy);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(to.sx, to.sy);
        ctx.lineTo(to.sx - head * Math.cos(angle - 0.42), to.sy - head * Math.sin(angle - 0.42));
        ctx.lineTo(to.sx - head * Math.cos(angle + 0.42), to.sy - head * Math.sin(angle + 0.42));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };

      const drawPoly2D = (pts, fill, stroke, lw = 1.4, dash = []) => {
        if (pts.length < 2) return;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pts[0].sx, pts[0].sy);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].sx, pts[i].sy);
        ctx.closePath();
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        if (fill) {
          ctx.fillStyle = fill;
          ctx.fill();
        }
        if (stroke) {
          if (dash.length) ctx.setLineDash(dash);
          ctx.strokeStyle = stroke;
          ctx.lineWidth = lw;
          ctx.stroke();
        }
        ctx.restore();
      };

      // 2b. Subtle 3D horizontal reference grid (O-x-z floor plane) + depth axis Oz for immediate 3D spatial clarity
      const gridY = maxR * 1.15;
      const gridXMin = -worldLen * 0.68;
      const gridXMax = worldLen * 0.68;
      ctx.save();
      ctx.strokeStyle = colors.isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(100, 116, 139, 0.15)';
      ctx.lineWidth = 1;
      const gxSteps = 6;
      const gySteps = 4;
      for (let i = 0; i <= gxSteps; i++) {
        const gx = gridXMin + ((gridXMax - gridXMin) * i) / gxSteps;
        const p1 = proj(gx, -gridY, 0);
        const p2 = proj(gx, gridY, 0);
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
        ctx.stroke();
      }
      for (let j = 0; j <= gySteps; j++) {
        const gy = -gridY + ((2 * gridY) * j) / gySteps;
        const p1 = proj(gridXMin, gy, 0);
        const p2 = proj(gridXMax, gy, 0);
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
        ctx.stroke();
      }
      ctx.restore();

      // 3. Draw vertical y-axis & depth z-axis at x = 0 (if 0 is near [a, b])
      const originWX = toWorldX(0);
      const showYAxis = originWX >= -worldLen * 0.85 && originWX <= worldLen * 0.85;
      const pYBot = showYAxis ? proj(originWX, 0, -maxR * 0.35) : null;
      const pYTop = showYAxis ? proj(originWX, 0, maxR * 1.28) : null;
      const pZBack = showYAxis ? proj(originWX, -maxR * 0.85, 0) : null;
      const pZFront = showYAxis ? proj(originWX, maxR * 1.22, 0) : null;
      if (showYAxis) {
        drawArrow(pZBack, pZFront, colors.isDark ? 'rgba(203, 213, 225, 0.55)' : 'rgba(51, 65, 85, 0.45)', 1.35 * sw);
        drawArrow(pYBot, pYTop, colors.axis, 1.55 * sw);
      }

      // 4. Sample profile curve along [a, b]
      const nx = 36;
      const xs = [];
      const rs = [];
      for (let i = 0; i <= nx; i++) {
        // Slightly denser near endpoints for sqrt(x) smooth nose
        const u = 0.5 * (1 - Math.cos((Math.PI * i) / nx));
        const x = a + span * u;
        xs.push(x);
        rs.push(toWorldY(fn(x)));
      }

      // Helper to build flat profile sheet polygon at rotation angle phi
      const buildProfileSheet = (phi) => {
        const sinP = Math.sin(phi);
        const cosP = Math.cos(phi);
        const pts = [];
        pts.push(proj(toWorldX(xs[0]), 0, 0));
        for (let i = 0; i <= nx; i++) {
          const r = rs[i];
          pts.push(proj(toWorldX(xs[i]), r * sinP, r * cosP));
        }
        pts.push(proj(toWorldX(xs[nx]), 0, 0));
        return pts;
      };

      // 5. Build Z-sorted 3D faces when theta > 0°
      const faces = [];

      if (this.thetaDeg > 0.5) {
        const nPhi = Math.max(4, Math.round((this.thetaDeg / 360) * 34));
        const dPhi = thetaRad / nPhi;

        // Revolution surface quads
        for (let j = 0; j < nPhi; j++) {
          const phi0 = j * dPhi;
          const phi1 = (j + 1) * dPhi;
          const phiMid = 0.5 * (phi0 + phi1);
          const s0 = Math.sin(phi0), c0 = Math.cos(phi0);
          const s1 = Math.sin(phi1), c1 = Math.cos(phi1);

          for (let i = 0; i < nx; i++) {
            const r0 = rs[i];
            const r1 = rs[i + 1];
            if (Math.abs(r0) < 1e-4 && Math.abs(r1) < 1e-4) continue;

            const wx0 = toWorldX(xs[i]);
            const wx1 = toWorldX(xs[i + 1]);

            const p00 = proj(wx0, r0 * s0, r0 * c0);
            const p10 = proj(wx1, r1 * s0, r1 * c0);
            const p11 = proj(wx1, r1 * s1, r1 * c1);
            const p01 = proj(wx0, r0 * s1, r0 * c1);

            const avgZ = (p00.zCam + p10.zCam + p11.zCam + p01.zCam) / 4;

            // Directional shading: upper-front quads brighter, lower/inner quads slightly deeper
            const light = 0.5 + 0.35 * Math.cos(phiMid - 0.35) + 0.15 * Math.sin(phiMid);
            const alpha = this.options.printBW
              ? (0.14 + 0.18 * (1 - light))
              : (colors.isDark ? 0.22 + 0.24 * (1 - light) : 0.16 + 0.22 * (1 - light));

            // Draw faint meridian/latitude ribs on every 4th x-step or every 3rd phi-step
            const drawWire = (i % 4 === 0 || j % 3 === 0);

            faces.push({
              zCam: avgZ,
              pts: [p00, p10, p11, p01],
              fill: hexToRgba(colors.meshHex, alpha),
              stroke: drawWire ? colors.meshWire : null,
              lw: 0.7 * sw
            });
          }
        }

        // End-cap circular sectors at x = a and x = b (if radius > 0)
        const addEndCapSector = (xVal, rVal) => {
          if (Math.abs(rVal) < 0.015) return;
          const wx = toWorldX(xVal);
          const center = proj(wx, 0, 0);
          const capPts = [center];
          let zSum = center.zCam;
          for (let j = 0; j <= nPhi; j++) {
            const phi = j * dPhi;
            const pt = proj(wx, rVal * Math.sin(phi), rVal * Math.cos(phi));
            capPts.push(pt);
            zSum += pt.zCam;
          }
          faces.push({
            zCam: zSum / capPts.length,
            pts: capPts,
            fill: hexToRgba(colors.meshHex, colors.isDark ? 0.20 : 0.13),
            stroke: hexToRgba(colors.meshHex, 0.55),
            lw: 1.25 * sw
          });
        };

        addEndCapSector(a, rs[0]);
        addEndCapSector(b, rs[nx]);

        // When theta < 358°, add the two open cut-section profile sheets (at phi = 0 and phi = theta)
        // so the hollow/cut interior is unmistakably visible!
        if (this.thetaDeg < 358) {
          const sheet0 = buildProfileSheet(0);
          const z0 = sheet0.reduce((acc, p) => acc + p.zCam, 0) / sheet0.length;
          faces.push({
            zCam: z0,
            pts: sheet0,
            fill: colors.regionFill,
            stroke: colors.regionStroke,
            lw: 1.6 * sw
          });

          const sheetT = buildProfileSheet(thetaRad);
          const zT = sheetT.reduce((acc, p) => acc + p.zCam, 0) / sheetT.length;
          faces.push({
            zCam: zT,
            pts: sheetT,
            fill: colors.regionFill,
            stroke: colors.primary,
            lw: 1.85 * sw
          });
        }

        // Painter's algorithm: draw farthest faces first, nearest last
        faces.sort((u, v) => v.zCam - u.zCam);
        for (let k = 0; k < faces.length; k++) {
          const f = faces[k];
          drawPoly2D(f.pts, f.fill, f.stroke, f.lw);
        }
      } else {
        // theta = 0°: Flat 2D region (H) + faint dashed circular revolution preview ring & rotation arrow around Ox
        const flatPts = buildProfileSheet(0);
        drawPoly2D(flatPts, colors.regionFill, null);

        // Faint dashed circular preview ring at x with max radius (helps students anticipate the 3D revolution)
        let maxIdx = 0;
        for (let i = 1; i <= nx; i++) {
          if (Math.abs(rs[i]) > Math.abs(rs[maxIdx])) maxIdx = i;
        }
        const previewR = Math.abs(rs[maxIdx]);
        if (previewR > 0.08) {
          const pwx = toWorldX(xs[maxIdx]);
          const ringPts = [];
          for (let k = 0; k <= 64; k++) {
            const ang = (k / 64) * Math.PI * 2;
            ringPts.push(proj(pwx, previewR * Math.sin(ang), previewR * Math.cos(ang)));
          }
          drawPoly2D(ringPts, null, hexToRgba(colors.regionStroke, 0.36), 1.3 * sw, [4, 4]);
        }

        // Small curved revolution indicator arrow around the Ox axis at the right end
        const arrowWX = toWorldX(b) + 0.30;
        const ar = 0.24;
        const arcPts = [];
        for (let k = 0; k <= 18; k++) {
          const ang = -0.35 + (k / 18) * (Math.PI * 1.35);
          arcPts.push(proj(arrowWX, ar * Math.sin(ang), ar * Math.cos(ang)));
        }
        ctx.save();
        ctx.strokeStyle = colors.answerColor;
        ctx.lineWidth = 1.8 * sw;
        ctx.lineCap = 'round';
        ctx.beginPath();
        arcPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy)));
        ctx.stroke();
        const tip = arcPts[arcPts.length - 1];
        const prev = arcPts[arcPts.length - 2];
        const tipAng = Math.atan2(tip.sy - prev.sy, tip.sx - prev.sx);
        ctx.fillStyle = colors.answerColor;
        ctx.beginPath();
        ctx.moveTo(tip.sx, tip.sy);
        ctx.lineTo(tip.sx - 7 * Math.cos(tipAng - 0.5), tip.sy - 7 * Math.sin(tipAng - 0.5));
        ctx.lineTo(tip.sx - 7 * Math.cos(tipAng + 0.5), tip.sy - 7 * Math.sin(tipAng + 0.5));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // 6. Always draw crisp primary curve y = f(x) at phi = 0 and dashed vertical bounds at a, b
      const pEndA = proj(toWorldX(a), 0, 0);
      const pEndB = proj(toWorldX(b), 0, 0);
      const pCurveA = proj(toWorldX(a), 0, rs[0]);
      const pCurveB = proj(toWorldX(b), 0, rs[nx]);

      // Dashed vertical boundary lines at x = a and x = b
      if (Math.abs(rs[0]) > 0.015) {
        drawPoly2D([pEndA, pCurveA], null, colors.axis, 1.45 * sw, [5, 4]);
      }
      if (Math.abs(rs[nx]) > 0.015) {
        drawPoly2D([pEndB, pCurveB], null, colors.axis, 1.45 * sw, [5, 4]);
      }

      // Bold primary curve y = f(x)
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= nx; i++) {
        const pp = proj(toWorldX(xs[i]), 0, rs[i]);
        if (i === 0) ctx.moveTo(pp.sx, pp.sy);
        else ctx.lineTo(pp.sx, pp.sy);
      }
      ctx.strokeStyle = colors.primary;
      ctx.lineWidth = 2.8 * sw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();

      // 7. Ox Axis (dashed interior when rotated, solid exterior + arrowhead)
      const pAxisStart = proj(toWorldX(a) - 0.50, 0, 0);
      const pAxisEnd = proj(toWorldX(b) + 0.62, 0, 0);

      ctx.save();
      ctx.strokeStyle = colors.axis;
      ctx.lineWidth = 1.65 * sw;
      if (this.thetaDeg > 15) {
        ctx.setLineDash([6, 5]);
        ctx.globalAlpha = 0.72;
      }
      ctx.beginPath();
      ctx.moveTo(pEndA.sx, pEndA.sy);
      ctx.lineTo(pEndB.sx, pEndB.sy);
      ctx.stroke();
      ctx.restore();

      drawPoly2D([pAxisStart, pEndA], null, colors.axis, 1.8 * sw);
      drawArrow(pEndB, pAxisEnd, colors.axis, 1.85 * sw);

      // Key points (scaled by pointScale)
      const drawDot = (pt, color, radius = 4) => {
        const rScaled = Math.max(1.8, radius * ps);
        ctx.save();
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, rScaled, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = colors.labelBg;
        ctx.lineWidth = Math.max(1.1, 1.5 * sw);
        ctx.stroke();
        ctx.restore();
      };

      drawDot(pEndA, colors.axis, 3.9);
      drawDot(pEndB, colors.axis, 3.9);
      const hasOriginInside = a < 0 && b > 0;
      const pOrigin = hasOriginInside ? proj(toWorldX(0), 0, 0) : null;
      if (pOrigin) drawDot(pOrigin, colors.axis, 3.6);

      // 8. Upright projected labels
      if (this.options.showLabels) {
        const fs = (base) => Math.round((base * this.options.fontScale) / 100);

        const drawPill = (text, px, py, opts = {}) => {
          const fontSize = fs(opts.size || 13);
          ctx.save();
          ctx.font = `${opts.weight || 700} ${opts.italic ? 'italic ' : ''}${fontSize}px "Be Vietnam Pro", sans-serif`;
          const m = ctx.measureText(text);
          const bw = m.width + 14;
          const bh = fontSize + 8;
          const rx = Math.max(8, Math.min(w - bw - 8, px - bw / 2));
          const ry = Math.max(8, Math.min(h - bh - 8, py - bh / 2));

          ctx.fillStyle = opts.bg || colors.labelBg;
          ctx.strokeStyle = opts.border || 'transparent';
          ctx.lineWidth = opts.border ? 1.3 : 0;
          ctx.beginPath();
          ctx.roundRect(rx, ry, bw, bh, 6);
          ctx.fill();
          if (opts.border) ctx.stroke();

          ctx.fillStyle = opts.color || colors.text;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(text, rx + bw / 2, ry + bh / 2 + 0.5);
          ctx.restore();
        };

        // Axis labels x & y
        const axAngle = Math.atan2(pAxisEnd.sy - pEndB.sy, pAxisEnd.sx - pEndB.sx);
        ctx.save();
        ctx.font = `italic 700 ${fs(15)}px Georgia, "Times New Roman", serif`;
        ctx.fillStyle = colors.axis;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('x', pAxisEnd.sx + Math.cos(axAngle) * 14, pAxisEnd.sy + Math.sin(axAngle) * 14);
        if (showYAxis && pYTop) {
          ctx.fillText('y', pYTop.sx - 14, pYTop.sy + 4);
        }
        ctx.restore();

        const lblA = Math.abs(a) < 1e-9 ? 'O' : aLabel;
        drawPill(lblA, pEndA.sx, pEndA.sy + 21, {
          size: 12.5,
          italic: lblA === 'O',
          color: colors.axis,
          border: hexToRgba(colors.axis, 0.35)
        });

        const lblB = Math.abs(b) < 1e-9 ? 'O' : bLabel;
        drawPill(lblB, pEndB.sx, pEndB.sy + 21, {
          size: 12.5,
          italic: lblB === 'O',
          color: colors.axis,
          border: hexToRgba(colors.axis, 0.35)
        });

        if (pOrigin) {
          drawPill('O', pOrigin.sx, pOrigin.sy + 21, {
            size: 12.5,
            italic: true,
            color: colors.axis,
            border: hexToRgba(colors.axis, 0.35)
          });
        }

        // y = f(x) pill near top of curve
        const midIdx = Math.floor(nx * 0.62);
        const pMidCurve = proj(toWorldX(xs[midIdx]), 0, rs[midIdx]);
        drawPill('y = f(x)', pMidCurve.sx + 10, pMidCurve.sy - 22, {
          size: 13,
          italic: true,
          color: colors.primary,
          bg: colors.labelBg,
          border: colors.primary
        });

        // (H) label inside flat region when theta < 45°
        if (this.thetaDeg < 45) {
          const pH = proj(toWorldX(xs[Math.floor(nx * 0.58)]), 0, rs[Math.floor(nx * 0.58)] * 0.45);
          drawPill('(H)', pH.sx, pH.sy, {
            size: 13,
            color: colors.regionStroke,
            bg: colors.labelBg,
            border: colors.regionStroke
          });
        }
      }
    }

    exportPNG(annotationCanvas, filename = 'quay-quanh-truc-ox.png') {
      const rect = this.canvas.getBoundingClientRect();
      const w = Math.max(300, Math.round(rect.width) || 680);
      const h = Math.max(240, Math.round(rect.height) || 460);
      const scale = 2;
      const out = document.createElement('canvas');
      out.width = w * scale;
      out.height = h * scale;
      const ctx = out.getContext('2d');

      if (this.options.transparentBg) {
        this.render({ ctx, width: w, height: h, dpr: scale, transparent: true });
      } else {
        ctx.drawImage(this.canvas, 0, 0, out.width, out.height);
      }

      if (annotationCanvas && annotationCanvas.width > 0 && annotationCanvas.height > 0) {
        const annRect = annotationCanvas.getBoundingClientRect();
        const offsetX = rect.left - annRect.left;
        const offsetY = rect.top - annRect.top;
        const dpr = annotationCanvas.width / Math.max(1, annRect.width);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(
          annotationCanvas,
          offsetX * dpr,
          offsetY * dpr,
          rect.width * dpr,
          rect.height * dpr,
          0,
          0,
          out.width,
          out.height
        );
      }

      const url = out.toDataURL('image/png');
      const a = document.createElement('a');
      a.download = filename;
      a.href = url;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  }

  global.RevolveScene3D = RevolveScene3D;
})(window);
