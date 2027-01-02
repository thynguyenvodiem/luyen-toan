/**
 * scene3d.js
 * True 3D Canvas renderer for "Thể tích vật thể khi biết diện tích thiết diện S(x)":
 * - Full 3D (x, y, z) coordinates rotated by interactive yaw (360°) & pitch
 * - Animated lerp transition between Orthographic ("Chiếu song song") and Perspective ("Phối cảnh": fov / (fov + z))
 * - True Z-order depth sorting (painter's algorithm) for 3D Riemann-sliced disks/slabs AND smooth solid mode
 * - Soft 3D drop shadow, dashed interior Ox axis, translucent cutting plane, and crisp hatched cross-section
 * - Upright projected labels supporting symbolic bounds (O, π, π/2, x = ..., S(x) ≈ ...)
 */
(function (global) {
  'use strict';

  const { formatViNum } = global.VolumeMathEngine;

  function hexToRgba(hex, alpha) {
    const clean = String(hex || '#7a1026').replace('#', '');
    const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
    const num = parseInt(full, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  class VolumeScene3D {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.analysis = null;
      this.sliceX = 1.86;

      this.defaultOptions = {
        showLabels: true,
        fontScale: 105,
        parallelProjection: true,
        showSlices: true,
        primaryColor: '#7a1026',
        secondaryColor: '#1d4ed8',
        answerColor: '#9a6b00',
        strokeScale: 100,
        pointScale: 100,
        printBW: false,
        transparentBg: false
      };
      this.options = { ...this.defaultOptions };

      // Perspective animation blend: 0 = pure orthographic, 1 = full perspective
      this._perspBlend = 0;
      this._perspTarget = 0;
      this._animRaf = null;

      // Default 3/4 camera angle (radians)
      this.defaultCamera = { yaw: -0.52, pitch: 0.28 };
      this.camera = { ...this.defaultCamera };

      this._isDragging = false;
      this._dragStart = null;
      this._bindInteractions();
    }

    setAnalysis(analysis, initialX) {
      this.analysis = analysis;
      if (Number.isFinite(initialX)) {
        this.sliceX = Math.max(analysis.a, Math.min(analysis.b, initialX));
      } else {
        this.sliceX = analysis.a + (analysis.b - analysis.a) * 0.62;
      }
      this.render();
    }

    setSliceX(x) {
      if (!this.analysis) return;
      this.sliceX = Math.max(this.analysis.a, Math.min(this.analysis.b, x));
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
        // Smooth cubic easeInOut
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
        // Unrestricted smooth 360° horizontal orbit & generous vertical tilt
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
          brand: '#111827',
          axis: '#111827',
          text: '#111827',
          labelBg: '#ffffff',
          slabLight: 'rgba(229, 231, 235, 0.72)',
          slabDark: 'rgba(156, 163, 175, 0.50)',
          capFill: 'rgba(249, 250, 251, 0.85)',
          rimStroke: '#111827',
          rimSoft: 'rgba(17, 24, 39, 0.42)',
          planeFill: 'rgba(17, 24, 39, 0.06)',
          planeStroke: 'rgba(17, 24, 39, 0.55)',
          sliceFill: 'rgba(209, 213, 219, 0.55)',
          sliceHatch: '#111827',
          sliceStroke: '#111827',
          answerColor: '#111827',
          answerBg: '#ffffff',
          shadow: 'rgba(0, 0, 0, 0.07)'
        };
      }

      const pHex = this.options.primaryColor || '#7a1026';
      const sHex = this.options.secondaryColor || '#1d4ed8';
      const aHex = this.options.answerColor || '#9a6b00';

      return {
        isDark,
        bg: get('--graph-bg', '#ffffff'),
        brand: pHex,
        axis: get('--graph-axis', '#334155'),
        text: get('--text-primary', '#111827'),
        labelBg: get('--graph-label-bg', '#ffffff'),
        slabLight: hexToRgba(pHex, isDark ? 0.28 : 0.19),
        slabDark: hexToRgba(pHex, isDark ? 0.46 : 0.34),
        capFill: hexToRgba(pHex, isDark ? 0.18 : 0.10),
        rimStroke: pHex,
        rimSoft: hexToRgba(pHex, isDark ? 0.44 : 0.36),
        planeFill: hexToRgba(sHex, isDark ? 0.13 : 0.08),
        planeStroke: hexToRgba(sHex, isDark ? 0.58 : 0.45),
        sliceFill: hexToRgba(sHex, isDark ? 0.30 : 0.22),
        sliceHatch: hexToRgba(sHex, isDark ? 0.78 : 0.62),
        sliceStroke: sHex,
        answerColor: aHex,
        answerBg: isDark ? '#1e2430' : '#ffffff',
        shadow: isDark ? 'rgba(0, 0, 0, 0.28)' : 'rgba(15, 23, 42, 0.08)'
      };
    }

    _makeHatchPattern(ctx, fillColor, lineColor) {
      const size = 11;
      const pCanvas = document.createElement('canvas');
      pCanvas.width = size;
      pCanvas.height = size;
      const pCtx = pCanvas.getContext('2d');
      pCtx.fillStyle = fillColor;
      pCtx.fillRect(0, 0, size, size);
      pCtx.strokeStyle = lineColor;
      pCtx.lineWidth = 1.3;
      pCtx.beginPath();
      pCtx.moveTo(-size, size);
      pCtx.lineTo(size, -size);
      pCtx.moveTo(0, size);
      pCtx.lineTo(size, 0);
      pCtx.moveTo(0, size * 2);
      pCtx.lineTo(size * 2, 0);
      pCtx.stroke();
      return ctx.createPattern(pCanvas, 'repeat');
    }

    _crossSectionPoints(r, shape, segments = 56) {
      const pts = [];
      if (shape === 'square') {
        const s = r * 0.84;
        pts.push({ y: -s, z: -s });
        pts.push({ y: s, z: -s });
        pts.push({ y: s, z: s });
        pts.push({ y: -s, z: s });
        return pts;
      }
      if (shape === 'triangle') {
        const R = r * 0.96;
        const angles = [Math.PI / 2, Math.PI / 2 + (2 * Math.PI) / 3, Math.PI / 2 + (4 * Math.PI) / 3];
        for (let i = 0; i < 3; i++) {
          pts.push({ y: R * Math.cos(angles[i]), z: R * Math.sin(angles[i]) });
        }
        return pts;
      }
      for (let i = 0; i < segments; i++) {
        const t = (i / segments) * Math.PI * 2;
        pts.push({ y: r * Math.cos(t), z: r * Math.sin(t) });
      }
      return pts;
    }

    /**
     * True 3D projection of point (wx, wy, wz):
     * - Rotates around Z by yaw, then around X by pitch
     * - zCam > 0 is farther from camera; zCam < 0 is closer to camera
     * - Orthographic: scale = 1
     * - Perspective:  scale = fov / (fov + zCam) with fov = 3.45 (vivid visible difference!)
     * - Blended smoothly via this._perspBlend in [0, 1]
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

      // Positive zCam = deeper into screen (away from viewer)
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

    _drawPoly2D(ctx, pts2d, fillStyle, strokeStyle, lineWidth = 1.5, dash = []) {
      if (pts2d.length < 2) return;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts2d[0].sx, pts2d[0].sy);
      for (let i = 1; i < pts2d.length; i++) {
        ctx.lineTo(pts2d[i].sx, pts2d[i].sy);
      }
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (fillStyle) {
        ctx.fillStyle = fillStyle;
        ctx.fill();
      }
      if (strokeStyle) {
        if (dash.length) ctx.setLineDash(dash);
        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      }
      ctx.restore();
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
      const { a, b, aLabel, bLabel, fn, maxS, shape } = this.analysis;
      const span = b - a;
      const midX = (a + b) / 2;

      // 1. Background + subtle dot grid (skipped when exporting transparent PNG)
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

      // 2. World coordinates & projection helper
      const worldLen = 2.75;
      const maxR = 0.74;
      const toWorldX = (x) => ((x - midX) / span) * worldLen;
      const radiusAt = (x) => {
        const s = Math.max(0, fn(x));
        return maxS > 0 ? Math.sqrt(s / maxS) * maxR : 0;
      };

      const scale = Math.min(w / 4.8, h / 3.45);
      const cx = w * 0.50;
      const cy = h * 0.52;
      const proj = (wx, wy, wz) => this._project(wx, wy, wz, cx, cy, scale);

      // 3. Soft ambient drop shadow below solid
      const shCenter = proj(0, 0, -maxR * 1.15);
      ctx.save();
      const shGrad = ctx.createRadialGradient(
        shCenter.sx, shCenter.sy, scale * 0.15,
        shCenter.sx, shCenter.sy, scale * 1.65
      );
      shGrad.addColorStop(0, colors.shadow);
      shGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = shGrad;
      ctx.beginPath();
      ctx.ellipse(shCenter.sx, shCenter.sy, scale * 1.55, scale * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Determine camera-facing direction along Ox:
      // Compare zCam of a vs b -> smaller zCam is closer to viewer
      const pEndA = proj(toWorldX(a), 0, 0);
      const pEndB = proj(toWorldX(b), 0, 0);
      const bIsCloser = pEndB.zCam < pEndA.zCam;

      // Helper to render the translucent cutting plane + hatched cross-section at sliceX
      const drawCuttingPlaneAndSlice = () => {
        const sliceWX = toWorldX(this.sliceX);
        const planeHalf = maxR * 0.98;
        const plane2d = [
          proj(sliceWX, -planeHalf, -planeHalf),
          proj(sliceWX, planeHalf, -planeHalf),
          proj(sliceWX, planeHalf, planeHalf),
          proj(sliceWX, -planeHalf, planeHalf)
        ];
        this._drawPoly2D(ctx, plane2d, colors.planeFill, colors.planeStroke, 1.3 * sw);

        const sliceR = radiusAt(this.sliceX);
        if (sliceR > 0.008) {
          const slice2d = this._crossSectionPoints(sliceR, shape, 96).map((pt) =>
            proj(sliceWX, pt.y, pt.z)
          );
          const hatch = this._makeHatchPattern(ctx, colors.sliceFill, colors.sliceHatch);
          this._drawPoly2D(ctx, slice2d, hatch, colors.sliceStroke, 2.3 * sw);
        }
      };

      // Helper to draw a single 3D slab (Riemann disk/prism) from x0 to x1 with radius r
      const drawSlab = (x0, x1, r) => {
        if (r < 0.01) return;
        const wx0 = toWorldX(x0);
        const wx1 = toWorldX(x1);
        const segs = shape === 'circle' ? 48 : shape === 'square' ? 4 : 3;
        const prof = this._crossSectionPoints(r, shape, segs);

        const ring0 = prof.map((pt) => proj(wx0, pt.y, pt.z));
        const ring1 = prof.map((pt) => proj(wx1, pt.y, pt.z));

        // Build side quads and depth-sort them back-to-front
        const quads = [];
        for (let i = 0; i < segs; i++) {
          const j = (i + 1) % segs;
          const q = [ring0[i], ring0[j], ring1[j], ring1[i]];
          const avgZ = (q[0].zCam + q[1].zCam + q[2].zCam + q[3].zCam) / 4;
          // Simple top-down directional lighting based on average wz
          const avgWz = (prof[i].z + prof[j].z) / 2;
          quads.push({ q, avgZ, avgWz });
        }
        quads.sort((u, v) => v.avgZ - u.avgZ);

        // Draw far cap first (subtle)
        const nearRing = bIsCloser ? ring1 : ring0;
        const farRing = bIsCloser ? ring0 : ring1;

        this._drawPoly2D(ctx, farRing, null, colors.rimSoft, 0.9 * sw);

        // Draw side quads back-to-front
        for (let k = 0; k < quads.length; k++) {
          const { q, avgWz } = quads[k];
          const fill = avgWz >= 0 ? colors.slabLight : colors.slabDark;
          this._drawPoly2D(ctx, q, fill, shape === 'circle' ? null : colors.rimSoft, 0.9 * sw);
        }

        // Draw near cap with crisp rim
        this._drawPoly2D(ctx, nearRing, colors.capFill, colors.rimStroke, 1.55 * sw);
      };

      // 4. Draw Ox axis segment behind solid (farther end)
      const axisStartWX = toWorldX(a) - 0.55;
      const axisEndWX = toWorldX(b) + 0.65;
      const pAxisStart = proj(axisStartWX, 0, 0);
      const pAxisEnd = proj(axisEndWX, 0, 0);

      const drawArrow = (from, to, color, width = 1.9) => {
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

      // Draw far outer axis ray BEFORE the solid
      if (bIsCloser) {
        this._drawPoly2D(ctx, [pAxisStart, pEndA], null, colors.axis, 1.8 * sw);
      } else {
        drawArrow(pEndB, pAxisEnd, colors.axis, 1.85 * sw);
      }

      // 5. Render 3D Solid (Z-sorted back-to-front with cutting plane inserted at exact depth!)
      if (this.options.showSlices) {
        const numSlabs = 16;
        const dx = span / numSlabs;
        const items = [];

        for (let i = 0; i < numSlabs; i++) {
          const x0 = a + i * dx;
          const x1 = x0 + dx;
          const xm = (x0 + x1) / 2;
          const pMid = proj(toWorldX(xm), 0, 0);
          items.push({
            type: 'slab',
            zCam: pMid.zCam,
            x0,
            x1,
            r: radiusAt(xm)
          });
        }

        // Insert active cutting plane at its exact 3D depth
        const pSliceCenter = proj(toWorldX(this.sliceX), 0, 0);
        items.push({
          type: 'cut',
          zCam: pSliceCenter.zCam - 0.001
        });

        // Painter's algorithm: farthest zCam first, nearest zCam last
        items.sort((u, v) => v.zCam - u.zCam);

        items.forEach((item) => {
          if (item.type === 'slab') {
            drawSlab(item.x0, item.x1, item.r);
          } else {
            drawCuttingPlaneAndSlice();
          }
        });
      } else {
        // Smooth continuous solid mode (120 cosine-clustered rings, Z-sorted)
        const numRings = 120;
        const xs = [];
        for (let i = 0; i <= numRings; i++) {
          const u = 0.5 * (1 - Math.cos((Math.PI * i) / numRings));
          xs.push(a + span * u);
        }

        const sliceWX = toWorldX(this.sliceX);
        const pSlice = proj(sliceWX, 0, 0);

        // Exact continuous silhouette finder for circles (eliminates discrete vertex jumps in perspective!)
        const { yaw, pitch } = this.camera;
        const orthoTopTheta = Math.atan2(Math.cos(pitch), Math.sin(pitch) * Math.cos(yaw));
        const orthoBotTheta = orthoTopTheta + Math.PI;

        const findExactCircleExtremum = (wx, r, centerTheta, findMin) => {
          if (r < 1e-5) return proj(wx, 0, 0);
          if (this._perspBlend < 1e-4) {
            return proj(wx, r * Math.cos(centerTheta), r * Math.sin(centerTheta));
          }
          let lo = centerTheta - 0.65;
          let hi = centerTheta + 0.65;
          const phi = 0.61803398875;
          for (let it = 0; it < 16; it++) {
            const m1 = hi - (hi - lo) * phi;
            const m2 = lo + (hi - lo) * phi;
            const y1 = proj(wx, r * Math.cos(m1), r * Math.sin(m1)).sy;
            const y2 = proj(wx, r * Math.cos(m2), r * Math.sin(m2)).sy;
            if (findMin ? y1 < y2 : y1 > y2) {
              hi = m2;
            } else {
              lo = m1;
            }
          }
          const best = 0.5 * (lo + hi);
          return proj(wx, r * Math.cos(best), r * Math.sin(best));
        };

        const drawSmoothHalf = (startIdx, endIdx) => {
          if (endIdx <= startIdx) return;
          const topEnv = [];
          const botEnv = [];
          const segs = shape === 'square' ? 4 : 3;

          for (let i = startIdx; i <= endIdx; i++) {
            const x = xs[i];
            const wx = toWorldX(x);
            const r = radiusAt(x);
            if (shape === 'circle') {
              topEnv.push(findExactCircleExtremum(wx, r, orthoTopTheta, true));
              botEnv.push(findExactCircleExtremum(wx, r, orthoBotTheta, false));
            } else {
              const prof = this._crossSectionPoints(r, shape, segs);
              let minP = null;
              let maxP = null;
              for (let j = 0; j < prof.length; j++) {
                const pp = proj(wx, prof[j].y, prof[j].z);
                if (!minP || pp.sy < minP.sy) minP = pp;
                if (!maxP || pp.sy > maxP.sy) maxP = pp;
              }
              if (minP) topEnv.push(minP);
              if (maxP) botEnv.push(maxP);
            }
          }

          const grad = ctx.createLinearGradient(0, cy - maxR * scale, 0, cy + maxR * scale);
          grad.addColorStop(0, colors.slabLight);
          grad.addColorStop(0.55, colors.capFill);
          grad.addColorStop(1, colors.slabDark);

          ctx.save();
          ctx.beginPath();
          topEnv.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy)));
          for (let i = botEnv.length - 1; i >= 0; i--) ctx.lineTo(botEnv[i].sx, botEnv[i].sy);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();
          ctx.restore();

          // Outline
          ctx.save();
          ctx.strokeStyle = colors.rimStroke;
          ctx.lineWidth = 2.1 * sw;
          ctx.lineJoin = 'round';
          ctx.beginPath();
          topEnv.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy)));
          ctx.stroke();
          ctx.beginPath();
          botEnv.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy)));
          ctx.stroke();
          ctx.restore();
        };

        // Find split index near sliceX
        let splitIdx = xs.findIndex((v) => v >= this.sliceX);
        if (splitIdx < 0) splitIdx = numRings;

        const drawEndCapSmooth = (xEnd) => {
          const r = radiusAt(xEnd);
          if (r < 0.012) return;
          const pts2d = this._crossSectionPoints(r, shape, 72).map((pt) => proj(toWorldX(xEnd), pt.y, pt.z));
          this._drawPoly2D(ctx, pts2d, colors.capFill, colors.rimStroke, 1.85 * sw);
        };

        if (bIsCloser) {
          drawEndCapSmooth(a);
          drawSmoothHalf(0, splitIdx);
          drawCuttingPlaneAndSlice();
          drawSmoothHalf(splitIdx, numRings);
          drawEndCapSmooth(b);
        } else {
          drawEndCapSmooth(b);
          drawSmoothHalf(splitIdx, numRings);
          drawCuttingPlaneAndSlice();
          drawSmoothHalf(0, splitIdx);
          drawEndCapSmooth(a);
        }
        void pSlice;
      }

      // 6. Dashed interior Ox axis + solid near outer Ox ray + arrowhead
      ctx.save();
      ctx.strokeStyle = colors.axis;
      ctx.lineWidth = 1.5 * sw;
      ctx.globalAlpha = 0.72;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(pEndA.sx, pEndA.sy);
      ctx.lineTo(pEndB.sx, pEndB.sy);
      ctx.stroke();
      ctx.restore();

      if (bIsCloser) {
        drawArrow(pEndB, pAxisEnd, colors.axis, 1.85 * sw);
      } else {
        this._drawPoly2D(ctx, [pAxisStart, pEndA], null, colors.axis, 1.8 * sw);
      }

      // Key dots on Ox (scaled by pointScale)
      const drawAxisDot = (xVal, color, radius = 4) => {
        const pp = proj(toWorldX(xVal), 0, 0);
        const rScaled = Math.max(1.8, radius * ps);
        ctx.save();
        ctx.beginPath();
        ctx.arc(pp.sx, pp.sy, rScaled, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = colors.labelBg;
        ctx.lineWidth = Math.max(1.1, 1.6 * sw);
        ctx.stroke();
        ctx.restore();
        return pp;
      };

      const dotA = drawAxisDot(a, colors.axis, 3.8);
      const dotB = drawAxisDot(b, colors.axis, 3.8);
      const dotX = drawAxisDot(this.sliceX, colors.sliceStroke, 4.8);
      const hasOriginInside = a < 0 && b > 0;
      const dotO = hasOriginInside ? drawAxisDot(0, colors.axis, 3.5) : null;

      // 7. Upright projected labels (never flipped when rotating!)
      if (this.options.showLabels) {
        const fs = (base) => Math.round((base * this.options.fontScale) / 100);

        const drawPill = (text, px, py, opts = {}) => {
          const fontSize = fs(opts.size || 13);
          ctx.save();
          ctx.font = `${opts.weight || 700} ${opts.italic ? 'italic ' : ''}${fontSize}px "Be Vietnam Pro", sans-serif`;
          const m = ctx.measureText(text);
          const padX = 7;
          const padY = 4;
          const bw = m.width + padX * 2;
          const bh = fontSize + padY * 2;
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

        // Axis arrow label x (offset slightly along arrow direction)
        const axAngle = Math.atan2(pAxisEnd.sy - pEndB.sy, pAxisEnd.sx - pEndB.sx);
        ctx.save();
        ctx.font = `italic 700 ${fs(15)}px Georgia, "Times New Roman", serif`;
        ctx.fillStyle = colors.axis;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('x', pAxisEnd.sx + Math.cos(axAngle) * 14, pAxisEnd.sy + Math.sin(axAngle) * 14);
        ctx.restore();

        const lblA = Math.abs(a) < 1e-9 ? 'O' : aLabel;
        drawPill(lblA, dotA.sx, dotA.sy + 20, {
          size: 12.5,
          italic: lblA === 'O',
          color: colors.axis,
          border: colors.planeStroke
        });

        const lblB = Math.abs(b) < 1e-9 ? 'O' : bLabel;
        drawPill(lblB, dotB.sx, dotB.sy + 20, {
          size: 12.5,
          italic: lblB === 'O',
          color: colors.axis,
          border: colors.planeStroke
        });

        if (dotO) {
          drawPill('O', dotO.sx, dotO.sy + 20, {
            size: 12.5,
            italic: true,
            color: colors.axis,
            border: colors.planeStroke
          });
        }

        const sVal = Math.max(0, fn(this.sliceX));
        const nearEnd =
          Math.abs(dotX.sx - dotA.sx) < 46 ||
          Math.abs(dotX.sx - dotB.sx) < 46 ||
          (dotO && Math.abs(dotX.sx - dotO.sx) < 46);
        const xLabelY = dotX.sy + (nearEnd ? 46 : 24);
        drawPill(`x ≈ ${formatViNum(this.sliceX, 2)}`, dotX.sx, xLabelY, {
          size: 12.5,
          color: colors.sliceStroke,
          bg: colors.isDark ? '#1e2430' : '#fffbeb',
          border: colors.sliceStroke
        });

        const sliceWX = toWorldX(this.sliceX);
        const sliceR = radiusAt(this.sliceX);
        const topSlicePt = proj(sliceWX, 0, Math.max(sliceR, 0.30) + 0.32);
        drawPill(`S(x) ≈ ${formatViNum(sVal, 2)}`, topSlicePt.sx, topSlicePt.sy - 10, {
          size: 13,
          color: colors.answerColor,
          bg: colors.answerBg,
          border: colors.answerColor
        });
      }
    }

    exportPNG(annotationCanvas, filename = 'the-tich-thiet-dien.png') {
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

  global.VolumeScene3D = VolumeScene3D;
})(window);
