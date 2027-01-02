/**
 * scene3d.js
 * Interactive 3D Canvas renderer for "Thể tích vật thể khi biết diện tích thiết diện S(x)":
 * - Renders 3D solid along Ox from x = a to x = b with soft burgundy gradient & dashed hidden back edges
 * - Supports 3 cross-section shapes: circle, square, equilateral triangle (scaled by sqrt(S(x)))
 * - Renders translucent perpendicular cutting plane at x & gold/brown hatched cross-section
 * - Supports parallel (orthographic) vs perspective projection toggle
 * - Supports show/hide labels toggle & label font-size scaling (%)
 * - Supports gentle drag-to-orbit + Home reset + 2x PNG export
 */
(function (global) {
  'use strict';

  const { formatViNum, formatCleanViNum } = global.VolumeMathEngine;

  class VolumeScene3D {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.analysis = null;
      this.sliceX = 1.86;

      this.defaultOptions = {
        showLabels: true,
        fontScale: 105, // %
        parallelProjection: true
      };
      this.options = { ...this.defaultOptions };

      // Camera orbit angles (radians)
      this.defaultCamera = { yaw: -0.42, pitch: 0.28 };
      this.camera = { ...this.defaultCamera };

      this._isDragging = false;
      this._dragStart = null;
      this._hatchPattern = null;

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
      this.options = { ...this.options, ...opts };
      this.render();
    }

    resetOptions() {
      this.options = { ...this.defaultOptions };
      this.camera = { ...this.defaultCamera };
      this.render();
    }

    resetCamera() {
      this.camera = { ...this.defaultCamera };
      this.render();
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
        this.camera.yaw = Math.max(-1.05, Math.min(0.45, this._dragStart.yaw + dx * 0.0055));
        this.camera.pitch = Math.max(-0.15, Math.min(0.75, this._dragStart.pitch + dy * 0.0055));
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
      return {
        isDark,
        bg: get('--graph-bg', '#ffffff'),
        brand: get('--brand', '#7a1026'),
        axis: get('--graph-axis', '#334155'),
        text: get('--text-primary', '#111827'),
        muted: get('--text-muted', '#64748b'),
        labelBg: get('--graph-label-bg', '#ffffff'),
        solidTop: isDark ? 'rgba(185, 28, 60, 0.28)' : 'rgba(122, 16, 38, 0.20)',
        solidBot: isDark ? 'rgba(185, 28, 60, 0.10)' : 'rgba(122, 16, 38, 0.07)',
        solidStroke: isDark ? '#e11d48' : '#7a1026',
        solidBackStroke: isDark ? 'rgba(225, 29, 72, 0.42)' : 'rgba(122, 16, 38, 0.34)',
        planeFill: isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(100, 116, 139, 0.10)',
        planeStroke: isDark ? 'rgba(148, 163, 184, 0.55)' : 'rgba(71, 85, 105, 0.45)',
        sliceFill: isDark ? 'rgba(217, 155, 38, 0.34)' : 'rgba(217, 155, 38, 0.30)',
        sliceHatch: isDark ? 'rgba(250, 204, 21, 0.72)' : 'rgba(161, 98, 7, 0.65)',
        sliceStroke: isDark ? '#facc15' : '#92400e'
      };
    }

    _makeHatchPattern(ctx, fillColor, lineColor) {
      const pCanvas = document.createElement('canvas');
      pCanvas.width = 10;
      pCanvas.height = 10;
      const pCtx = pCanvas.getContext('2d');
      pCtx.fillStyle = fillColor;
      pCtx.fillRect(0, 0, 10, 10);
      pCtx.strokeStyle = lineColor;
      pCtx.lineWidth = 1.5;
      pCtx.beginPath();
      pCtx.moveTo(-2, 10);
      pCtx.lineTo(10, -2);
      pCtx.moveTo(0, 12);
      pCtx.lineTo(12, 0);
      pCtx.stroke();
      return ctx.createPattern(pCanvas, 'repeat');
    }

    /**
     * Generate 2D cross-section profile points (y, z) in local normalized units for radius r.
     */
    _crossSectionPoints(r, shape, segments = 48) {
      const pts = [];
      if (shape === 'square') {
        const s = r * 0.88;
        pts.push({ y: -s, z: -s });
        pts.push({ y: s, z: -s });
        pts.push({ y: s, z: s });
        pts.push({ y: -s, z: s });
        return pts;
      }
      if (shape === 'triangle') {
        const R = r * 1.16;
        // Equilateral triangle with horizontal bottom edge
        const angles = [Math.PI / 2, Math.PI / 2 + (2 * Math.PI) / 3, Math.PI / 2 + (4 * Math.PI) / 3];
        for (let i = 0; i < 3; i++) {
          pts.push({ y: R * Math.cos(angles[i]), z: R * Math.sin(angles[i]) });
        }
        return pts;
      }
      // Default: circle
      for (let i = 0; i < segments; i++) {
        const t = (i / segments) * Math.PI * 2;
        pts.push({ y: r * Math.cos(t), z: r * Math.sin(t) });
      }
      return pts;
    }

    /**
     * Project a 3D point (wx, wy, wz) in normalized scene coordinates to 2D canvas pixels.
     * wx: along Ox (horizontal right), wy: depth (into/out of screen), wz: vertical up.
     */
    _project(wx, wy, wz, cx, cy, scale) {
      const { yaw, pitch } = this.camera;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);

      // Rotate around vertical Z axis (yaw)
      const x1 = wx * cosY - wy * sinY;
      const y1 = wx * sinY + wy * cosY;
      const z1 = wz;

      // Tilt by pitch around screen X axis
      const y2 = y1 * cosP - z1 * sinP;
      const z2 = y1 * sinP + z1 * cosP;

      let persp = 1;
      if (!this.options.parallelProjection) {
        const camDist = 6.2;
        persp = camDist / Math.max(1.5, camDist - y2);
      }

      return {
        sx: cx + x1 * scale * persp,
        sy: cy - z2 * scale * persp,
        depth: y2
      };
    }

    render() {
      if (!this.analysis) return;

      const rect = this.canvas.getBoundingClientRect();
      const w = Math.max(300, Math.round(rect.width) || 680);
      const h = Math.max(240, Math.round(rect.height) || 460);
      const dpr = Math.min(2, window.devicePixelRatio || 1);

      if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
        this.canvas.width = Math.round(w * dpr);
        this.canvas.height = Math.round(h * dpr);
      }

      const ctx = this.ctx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const colors = this._readThemeColors();
      const { a, b, fn, maxS, shape } = this.analysis;
      const span = b - a;
      const midX = (a + b) / 2;

      // Clear & paint opaque background
      ctx.fillStyle = colors.bg;
      ctx.fillRect(0, 0, w, h);

      // Subtle background dot grid
      ctx.fillStyle = colors.isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(100, 116, 139, 0.09)';
      const gridStep = 28;
      for (let gx = gridStep; gx < w; gx += gridStep) {
        for (let gy = gridStep; gy < h; gy += gridStep) {
          ctx.fillRect(gx, gy, 1.4, 1.4);
        }
      }

      // Normalize world coordinates: Ox maps [a, b] -> [-1.45, +1.45], max radius -> 0.85
      const worldLen = 2.9;
      const maxR = 0.86;
      const toWorldX = (x) => ((x - midX) / span) * worldLen;
      const radiusAt = (x) => {
        const s = Math.max(0, fn(x));
        return maxS > 0 ? Math.sqrt(s / maxS) * maxR : 0;
      };

      const scale = Math.min(w / 4.5, h / 2.9);
      const cx = w * 0.50;
      const cy = h * 0.53;
      const proj = (wx, wy, wz) => this._project(wx, wy, wz, cx, cy, scale);

      // Helper to draw a closed 3D polygon
      const drawPoly = (pts3d, fillStyle, strokeStyle, lineWidth = 1.6, dash = []) => {
        if (pts3d.length < 2) return;
        ctx.save();
        ctx.beginPath();
        pts3d.forEach((p, idx) => {
          const pp = proj(p.x, p.y, p.z);
          if (idx === 0) ctx.moveTo(pp.sx, pp.sy);
          else ctx.lineTo(pp.sx, pp.sy);
        });
        ctx.closePath();
        if (fillStyle) {
          ctx.fillStyle = fillStyle;
          ctx.fill();
        }
        if (strokeStyle) {
          ctx.setLineDash(dash);
          ctx.strokeStyle = strokeStyle;
          ctx.lineWidth = lineWidth;
          ctx.stroke();
        }
        ctx.restore();
      };

      // 1. Draw Ox axis behind solid (from a - margin to b + margin)
      const axisStartWX = toWorldX(a) - 0.55;
      const axisEndWX = toWorldX(b) + 0.65;
      const pAxisStart = proj(axisStartWX, 0, 0);
      const pAxisEnd = proj(axisEndWX, 0, 0);

      // Subtle guide axis line
      ctx.save();
      ctx.strokeStyle = colors.axis;
      ctx.lineWidth = 1.6;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.moveTo(pAxisStart.sx, pAxisStart.sy);
      ctx.lineTo(pAxisEnd.sx, pAxisEnd.sy);
      ctx.stroke();
      ctx.restore();

      // 2. Build solid longitudinal slices from a to b
      const numSlices = 44;
      const rings = [];
      for (let i = 0; i <= numSlices; i++) {
        const x = a + (span * i) / numSlices;
        const wx = toWorldX(x);
        const r = radiusAt(x);
        const profile = this._crossSectionPoints(r, shape, 40);
        rings.push({
          x,
          wx,
          r,
          pts: profile.map((pt) => ({ x: wx, y: pt.y, z: pt.z }))
        });
      }

      // Compute outer silhouette envelope for clean gradient fill
      const topEnv = [];
      const botEnv = [];
      for (let i = 0; i <= numSlices; i++) {
        const ring = rings[i];
        let minSy = Infinity;
        let maxSy = -Infinity;
        let topP = null;
        let botP = null;
        for (let j = 0; j < ring.pts.length; j++) {
          const pp = proj(ring.pts[j].x, ring.pts[j].y, ring.pts[j].z);
          if (pp.sy < minSy) {
            minSy = pp.sy;
            topP = pp;
          }
          if (pp.sy > maxSy) {
            maxSy = pp.sy;
            botP = pp;
          }
        }
        if (topP) topEnv.push(topP);
        if (botP) botEnv.push(botP);
      }

      // Draw translucent burgundy gradient body
      if (topEnv.length > 1 && botEnv.length > 1) {
        const grad = ctx.createLinearGradient(0, cy - maxR * scale, 0, cy + maxR * scale);
        grad.addColorStop(0, colors.solidTop);
        grad.addColorStop(0.55, colors.solidBot);
        grad.addColorStop(1, colors.solidTop);

        ctx.save();
        ctx.beginPath();
        topEnv.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy)));
        for (let i = botEnv.length - 1; i >= 0; i--) {
          ctx.lineTo(botEnv[i].sx, botEnv[i].sy);
        }
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.restore();
      }

      // Draw back-half dashed cross-section ring at x = a and x = b
      const drawEndCap = (ring, isLeftCap) => {
        if (ring.r < 0.015) return;
        const projected = ring.pts.map((pt) => proj(pt.x, pt.y, pt.z));
        // Fill end cap softly
        drawPoly(ring.pts, colors.solidBot, null);

        // Split segments into front vs back using average depth
        const avgDepth = projected.reduce((acc, p) => acc + p.depth, 0) / projected.length;
        for (let i = 0; i < projected.length; i++) {
          const p1 = projected[i];
          const p2 = projected[(i + 1) % projected.length];
          const segDepth = (p1.depth + p2.depth) / 2;
          const isBack = isLeftCap ? segDepth < avgDepth : segDepth < avgDepth;
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(p1.sx, p1.sy);
          ctx.lineTo(p2.sx, p2.sy);
          ctx.strokeStyle = isBack ? colors.solidBackStroke : colors.solidStroke;
          ctx.lineWidth = isBack ? 1.4 : 2.1;
          if (isBack) ctx.setLineDash([5, 4]);
          ctx.stroke();
          ctx.restore();
        }
      };

      drawEndCap(rings[0], true);
      drawEndCap(rings[rings.length - 1], false);

      // Draw longitudinal ridge lines for square/triangle, or top/bottom silhouette for circle
      if (shape === 'square' || shape === 'triangle') {
        const vertCount = rings[0].pts.length;
        const midRingProj = rings[Math.floor(numSlices / 2)].pts.map((pt) => proj(pt.x, pt.y, pt.z));
        const avgMidDepth = midRingProj.reduce((acc, p) => acc + p.depth, 0) / vertCount;

        for (let v = 0; v < vertCount; v++) {
          const isBackEdge = midRingProj[v].depth < avgMidDepth - 0.05;
          ctx.save();
          ctx.beginPath();
          for (let i = 0; i <= numSlices; i++) {
            const pp = proj(rings[i].pts[v].x, rings[i].pts[v].y, rings[i].pts[v].z);
            if (i === 0) ctx.moveTo(pp.sx, pp.sy);
            else ctx.lineTo(pp.sx, pp.sy);
          }
          ctx.strokeStyle = isBackEdge ? colors.solidBackStroke : colors.solidStroke;
          ctx.lineWidth = isBackEdge ? 1.4 : 2.1;
          if (isBackEdge) ctx.setLineDash([5, 4]);
          ctx.stroke();
          ctx.restore();
        }
      } else {
        // Circle silhouette outlines (top & bottom curves)
        ctx.save();
        ctx.strokeStyle = colors.solidStroke;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        topEnv.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy)));
        ctx.stroke();

        ctx.beginPath();
        botEnv.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy)));
        ctx.stroke();
        ctx.restore();
      }

      // 3. Draw vertical cutting plane at sliceX
      const sliceWX = toWorldX(this.sliceX);
      const planeHalf = maxR * 1.32;
      const planeCorners = [
        { x: sliceWX, y: -planeHalf, z: -planeHalf },
        { x: sliceWX, y: planeHalf, z: -planeHalf },
        { x: sliceWX, y: planeHalf, z: planeHalf },
        { x: sliceWX, y: -planeHalf, z: planeHalf }
      ];
      drawPoly(planeCorners, colors.planeFill, colors.planeStroke, 1.35);

      // 4. Draw hatched cross-section at sliceX
      const sliceR = radiusAt(this.sliceX);
      if (sliceR > 0.008) {
        const slicePts = this._crossSectionPoints(sliceR, shape, 48).map((pt) => ({
          x: sliceWX,
          y: pt.y,
          z: pt.z
        }));
        const hatch = this._makeHatchPattern(ctx, colors.sliceFill, colors.sliceHatch);
        drawPoly(slicePts, hatch, colors.sliceStroke, 2.3);
      }

      // 5. Draw Ox axis foreground arrow & key ticks (O, a, x, b)
      const drawArrow = (from, to, color, width = 1.9) => {
        const angle = Math.atan2(to.sy - from.sy, to.sx - from.sx);
        const head = 9;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = width;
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

      // Draw visible front axis segments + arrowhead
      drawArrow(proj(toWorldX(b), 0, 0), pAxisEnd, colors.axis, 1.8);
      ctx.save();
      ctx.strokeStyle = colors.axis;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(pAxisStart.sx, pAxisStart.sy);
      const pA = proj(toWorldX(a), 0, 0);
      ctx.lineTo(pA.sx, pA.sy);
      ctx.stroke();
      ctx.restore();

      // Key points on Ox
      const drawAxisDot = (xVal, color, radius = 4) => {
        const pp = proj(toWorldX(xVal), 0, 0);
        ctx.save();
        ctx.beginPath();
        ctx.arc(pp.sx, pp.sy, radius, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = colors.labelBg;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
        return pp;
      };

      const dotA = drawAxisDot(a, colors.axis, 3.8);
      const dotB = drawAxisDot(b, colors.axis, 3.8);
      const dotX = drawAxisDot(this.sliceX, colors.sliceStroke, 5);
      const hasOriginInside = a < 0 && b > 0;
      const dotO = hasOriginInside ? drawAxisDot(0, colors.axis, 3.5) : null;

      // 6. Labels (controlled by showLabels & fontScale %)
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

        // Axis label x
        ctx.save();
        ctx.font = `italic 700 ${fs(15)}px Georgia, "Times New Roman", serif`;
        ctx.fillStyle = colors.axis;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText('x', pAxisEnd.sx + 7, pAxisEnd.sy + 1);
        ctx.restore();

        // Endpoint a (or O if a === 0)
        const labelA = Math.abs(a) < 1e-9 ? 'O' : formatCleanViNum(a);
        drawPill(labelA, dotA.sx, dotA.sy + 20, {
          size: 12.5,
          italic: labelA === 'O',
          color: colors.axis,
          border: colors.planeStroke
        });

        // Endpoint b (or O if b === 0)
        const labelB = Math.abs(b) < 1e-9 ? 'O' : formatCleanViNum(b);
        drawPill(labelB, dotB.sx, dotB.sy + 20, {
          size: 12.5,
          italic: labelB === 'O',
          color: colors.axis,
          border: colors.planeStroke
        });

        // Origin O if strictly between a and b
        if (dotO) {
          drawPill('O', dotO.sx, dotO.sy + 20, {
            size: 12.5,
            italic: true,
            color: colors.axis,
            border: colors.planeStroke
          });
        }

        // Current slice x label below Ox
        const sVal = Math.max(0, fn(this.sliceX));
        const xLabelY = dotX.sy + (Math.abs(dotX.sx - dotA.sx) < 42 || Math.abs(dotX.sx - dotB.sx) < 42 ? 44 : 24);
        drawPill(`x = ${formatViNum(this.sliceX, 2)}`, dotX.sx, xLabelY, {
          size: 12.5,
          color: colors.sliceStroke,
          bg: colors.isDark ? '#1e2430' : '#fffbeb',
          border: colors.sliceStroke
        });

        // Cross-section area S(x) label above the cutting plane
        const topPlanePt = proj(sliceWX, 0, Math.max(sliceR, 0.35) + 0.32);
        drawPill(`S(x) = ${formatViNum(sVal, 2)}`, topPlanePt.sx, topPlanePt.sy - 12, {
          size: 13,
          color: colors.brand,
          bg: colors.labelBg,
          border: colors.brand
        });
      }
    }

    /**
     * Export crisp 2x PNG combining the 3D scene and optional freehand annotation canvas.
     */
    exportPNG(annotationCanvas, filename = 'the-tich-thiet-dien.png') {
      const rect = this.canvas.getBoundingClientRect();
      const scale = 2;
      const out = document.createElement('canvas');
      out.width = Math.round(rect.width * scale);
      out.height = Math.round(rect.height * scale);
      const ctx = out.getContext('2d');
      ctx.drawImage(this.canvas, 0, 0, out.width, out.height);

      if (annotationCanvas && annotationCanvas.width > 0 && annotationCanvas.height > 0) {
        const annRect = annotationCanvas.getBoundingClientRect();
        const offsetX = rect.left - annRect.left;
        const offsetY = rect.top - annRect.top;
        const dpr = annotationCanvas.width / Math.max(1, annRect.width);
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
