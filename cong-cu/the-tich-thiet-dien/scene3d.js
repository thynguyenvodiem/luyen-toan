/**
 * scene3d.js
 * High-precision 3D Canvas renderer for "Thể tích vật thể khi biết diện tích thiết diện S(x)":
 * - Cosine-clustered 140-slice sampling along [a, b] for silky-smooth tips even where S'(x) -> infinity
 * - Exact analytical silhouette for circular cross-sections (zero polygonal kinks)
 * - Correct silhouette & hidden-edge detection for square and equilateral triangle cross-sections
 * - Seamless 45-degree diagonal hatching on the active cross-section
 * - Generous auto-framing so solid, cutting plane, and labels never clip
 * - Supports parallel (orthographic) vs perspective projection, drag-to-orbit, Home reset, and 2x PNG export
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
        fontScale: 105,
        parallelProjection: true
      };
      this.options = { ...this.defaultOptions };

      // Balanced 3/4 view angle so base cross-sections show clear 3D depth
      this.defaultCamera = { yaw: -0.58, pitch: 0.24 };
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
        this.camera.pitch = Math.max(-0.15, Math.min(0.70, this._dragStart.pitch + dy * 0.0055));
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
        solidTop: isDark ? 'rgba(185, 28, 60, 0.28)' : 'rgba(122, 16, 38, 0.19)',
        solidMid: isDark ? 'rgba(185, 28, 60, 0.10)' : 'rgba(122, 16, 38, 0.06)',
        solidBot: isDark ? 'rgba(185, 28, 60, 0.24)' : 'rgba(122, 16, 38, 0.16)',
        solidStroke: isDark ? '#e11d48' : '#7a1026',
        solidBackStroke: isDark ? 'rgba(225, 29, 72, 0.44)' : 'rgba(122, 16, 38, 0.36)',
        ribStroke: isDark ? 'rgba(225, 29, 72, 0.18)' : 'rgba(122, 16, 38, 0.14)',
        planeFill: isDark ? 'rgba(148, 163, 184, 0.11)' : 'rgba(100, 116, 139, 0.09)',
        planeStroke: isDark ? 'rgba(148, 163, 184, 0.50)' : 'rgba(71, 85, 105, 0.42)',
        sliceFill: isDark ? 'rgba(217, 155, 38, 0.32)' : 'rgba(217, 155, 38, 0.28)',
        sliceHatch: isDark ? 'rgba(250, 204, 21, 0.70)' : 'rgba(146, 64, 14, 0.58)',
        sliceStroke: isDark ? '#facc15' : '#92400e'
      };
    }

    /**
     * Seamless 45-degree continuous diagonal hatch pattern (zero broken dashes).
     */
    _makeHatchPattern(ctx, fillColor, lineColor) {
      const size = 12;
      const pCanvas = document.createElement('canvas');
      pCanvas.width = size;
      pCanvas.height = size;
      const pCtx = pCanvas.getContext('2d');
      pCtx.fillStyle = fillColor;
      pCtx.fillRect(0, 0, size, size);
      pCtx.strokeStyle = lineColor;
      pCtx.lineWidth = 1.3;
      pCtx.beginPath();
      // Main diagonal + wrapped corners for seamless tiling
      pCtx.moveTo(-size, size);
      pCtx.lineTo(size, -size);
      pCtx.moveTo(0, size);
      pCtx.lineTo(size, 0);
      pCtx.moveTo(0, size * 2);
      pCtx.lineTo(size * 2, 0);
      pCtx.stroke();
      return ctx.createPattern(pCanvas, 'repeat');
    }

    /**
     * Generate 2D cross-section profile points (y, z) in local units for radius r.
     */
    _crossSectionPoints(r, shape, segments = 96) {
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
        // Centered equilateral triangle (fits neatly inside [-0.95r, +0.95r])
        const R = r * 0.98;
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

    _project(wx, wy, wz, cx, cy, scale) {
      const { yaw, pitch } = this.camera;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);

      const x1 = wx * cosY - wy * sinY;
      const y1 = wx * sinY + wy * cosY;
      const z1 = wz;

      const y2 = y1 * cosP - z1 * sinP;
      const z2 = y1 * sinP + z1 * cosP;

      let persp = 1;
      if (!this.options.parallelProjection) {
        const camDist = 6.8;
        persp = camDist / Math.max(1.8, camDist - y2);
      }

      return {
        sx: cx + x1 * scale * persp,
        sy: cy - z2 * scale * persp,
        depth: y2
      };
    }

    /**
     * Draw a smooth closed or open polyline with rounded joins.
     */
    _strokePath(ctx, pts2d, color, width, dash = [], closed = false) {
      if (pts2d.length < 2) return;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts2d[0].sx, pts2d[0].sy);
      for (let i = 1; i < pts2d.length; i++) {
        ctx.lineTo(pts2d[i].sx, pts2d[i].sy);
      }
      if (closed) ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      if (dash.length) ctx.setLineDash(dash);
      ctx.stroke();
      ctx.restore();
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

      // World normalization & generous auto-framing (zero clipping on top/bottom/sides)
      const worldLen = 2.85;
      const maxR = 0.78;
      const toWorldX = (x) => ((x - midX) / span) * worldLen;
      const radiusAt = (x) => {
        const s = Math.max(0, fn(x));
        return maxS > 0 ? Math.sqrt(s / maxS) * maxR : 0;
      };

      const scale = Math.min(w / 4.7, h / 3.35);
      const cx = w * 0.49;
      const cy = h * 0.54;
      const proj = (wx, wy, wz) => this._project(wx, wy, wz, cx, cy, scale);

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
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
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

      // 1. Subtle Ox axis line behind solid
      const axisStartWX = toWorldX(a) - 0.52;
      const axisEndWX = toWorldX(b) + 0.62;
      const pAxisStart = proj(axisStartWX, 0, 0);
      const pAxisEnd = proj(axisEndWX, 0, 0);

      ctx.save();
      ctx.strokeStyle = colors.axis;
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.moveTo(pAxisStart.sx, pAxisStart.sy);
      ctx.lineTo(pAxisEnd.sx, pAxisEnd.sy);
      ctx.stroke();
      ctx.restore();

      // 2. Cosine-clustered 140 slices along [a, b] for silky-smooth curved tips
      const numSlices = 140;
      const sliceXs = [];
      for (let i = 0; i <= numSlices; i++) {
        const u = 0.5 * (1 - Math.cos((Math.PI * i) / numSlices));
        sliceXs.push(a + span * u);
      }

      // Compute exact analytical top/bottom silhouette angles for circular cross-sections
      const { yaw, pitch } = this.camera;
      const circleThetaTop = Math.atan2(Math.cos(pitch), Math.sin(pitch) * Math.cos(yaw));
      const circleThetaBot = circleThetaTop + Math.PI;

      const topEnv = [];
      const botEnv = [];

      if (shape === 'circle') {
        for (let i = 0; i <= numSlices; i++) {
          const x = sliceXs[i];
          const wx = toWorldX(x);
          const r = radiusAt(x);
          topEnv.push(proj(wx, r * Math.cos(circleThetaTop), r * Math.sin(circleThetaTop)));
          botEnv.push(proj(wx, r * Math.cos(circleThetaBot), r * Math.sin(circleThetaBot)));
        }
      } else {
        // Polygon cross-section (square / triangle): track each vertex curve smoothly
        const sampleMidProfile = this._crossSectionPoints(maxR, shape);
        const vertCount = sampleMidProfile.length;
        const vertexCurves = Array.from({ length: vertCount }, () => []);

        for (let i = 0; i <= numSlices; i++) {
          const x = sliceXs[i];
          const wx = toWorldX(x);
          const r = radiusAt(x);
          const prof = this._crossSectionPoints(r, shape);
          let bestTop = null;
          let bestBot = null;
          for (let v = 0; v < vertCount; v++) {
            const pp = proj(wx, prof[v].y, prof[v].z);
            vertexCurves[v].push(pp);
            if (!bestTop || pp.sy < bestTop.sy) bestTop = pp;
            if (!bestBot || pp.sy > bestBot.sy) bestBot = pp;
          }
          topEnv.push(bestTop);
          botEnv.push(bestBot);
        }

        // Fill body gradient between top and bottom silhouette
        const grad = ctx.createLinearGradient(0, cy - maxR * scale, 0, cy + maxR * scale);
        grad.addColorStop(0, colors.solidTop);
        grad.addColorStop(0.5, colors.solidMid);
        grad.addColorStop(1, colors.solidBot);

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

        // Classify each longitudinal ridge: outermost top/bottom ridges are ALWAYS solid;
        // interior ridges are dashed if behind the average depth, solid if in front.
        const midIdx = Math.floor(numSlices / 2);
        const midPts = vertexCurves.map((c) => c[midIdx]);
        const minMidSy = Math.min(...midPts.map((p) => p.sy));
        const maxMidSy = Math.max(...midPts.map((p) => p.sy));
        const avgMidDepth = midPts.reduce((acc, p) => acc + p.depth, 0) / vertCount;

        for (let v = 0; v < vertCount; v++) {
          const mp = midPts[v];
          const isOuterSilhouette = Math.abs(mp.sy - minMidSy) < 2 || Math.abs(mp.sy - maxMidSy) < 2;
          const isHiddenBack = !isOuterSilhouette && mp.depth < avgMidDepth;
          this._strokePath(
            ctx,
            vertexCurves[v],
            isHiddenBack ? colors.solidBackStroke : colors.solidStroke,
            isHiddenBack ? 1.45 : 2.15,
            isHiddenBack ? [6, 4] : []
          );
        }
      }

      // For circular solid: fill gradient, draw subtle 3D ribs, and draw crisp analytical silhouette
      if (shape === 'circle') {
        const grad = ctx.createLinearGradient(0, cy - maxR * scale, 0, cy + maxR * scale);
        grad.addColorStop(0, colors.solidTop);
        grad.addColorStop(0.5, colors.solidMid);
        grad.addColorStop(1, colors.solidBot);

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

        // Subtle interior latitude ellipses for clear 3D volume feel
        [0.25, 0.5, 0.75].forEach((frac) => {
          const rx = a + span * frac;
          if (Math.abs(rx - this.sliceX) < span * 0.07) return;
          const rr = radiusAt(rx);
          if (rr < 0.06) return;
          const rwx = toWorldX(rx);
          const pts = this._crossSectionPoints(rr, 'circle', 64).map((pt) => proj(rwx, pt.y, pt.z));
          this._strokePath(ctx, pts, colors.ribStroke, 1.0, [4, 4], true);
        });

        // Crisp smooth top & bottom silhouette curves
        this._strokePath(ctx, topEnv, colors.solidStroke, 2.25);
        this._strokePath(ctx, botEnv, colors.solidStroke, 2.25);
      }

      // Draw end caps at x = a and x = b with smooth front/back split
      const drawEndCap = (xEnd) => {
        const rEnd = radiusAt(xEnd);
        if (rEnd < 0.015) return;
        const wxEnd = toWorldX(xEnd);
        const rawPts = this._crossSectionPoints(rEnd, shape, 96);
        const pts3d = rawPts.map((pt) => ({ x: wxEnd, y: pt.y, z: pt.z }));
        const projected = pts3d.map((p) => proj(p.x, p.y, p.z));

        drawPoly(pts3d, colors.solidMid, null);

        if (shape === 'circle') {
          const avgDepth = projected.reduce((acc, p) => acc + p.depth, 0) / projected.length;
          const frontArc = [];
          const backArc = [];
          // Group contiguous front/back segments cleanly
          let curRun = [];
          let curIsBack = projected[0].depth < avgDepth;
          const runs = [];
          for (let i = 0; i <= projected.length; i++) {
            const p = projected[i % projected.length];
            const isBack = p.depth < avgDepth;
            if (isBack !== curIsBack && curRun.length > 0) {
              curRun.push(p);
              runs.push({ isBack: curIsBack, pts: curRun });
              curRun = [p];
              curIsBack = isBack;
            } else {
              curRun.push(p);
            }
          }
          if (curRun.length > 1) runs.push({ isBack: curIsBack, pts: curRun });
          runs.forEach((run) => {
            this._strokePath(
              ctx,
              run.pts,
              run.isBack ? colors.solidBackStroke : colors.solidStroke,
              run.isBack ? 1.5 : 2.15,
              run.isBack ? [5, 4] : []
            );
          });
          void frontArc;
          void backArc;
        } else {
          this._strokePath(ctx, projected, colors.solidStroke, 2.0, [], true);
        }
      };

      drawEndCap(a);
      drawEndCap(b);

      // 3. Draw vertical translucent cutting plane at sliceX
      const sliceWX = toWorldX(this.sliceX);
      const planeHalf = maxR * 1.16;
      const planeCorners = [
        { x: sliceWX, y: -planeHalf, z: -planeHalf },
        { x: sliceWX, y: planeHalf, z: -planeHalf },
        { x: sliceWX, y: planeHalf, z: planeHalf },
        { x: sliceWX, y: -planeHalf, z: planeHalf }
      ];
      drawPoly(planeCorners, colors.planeFill, colors.planeStroke, 1.35);

      // 4. Draw smoothly hatched cross-section at sliceX
      const sliceR = radiusAt(this.sliceX);
      if (sliceR > 0.008) {
        const slicePts = this._crossSectionPoints(sliceR, shape, 96).map((pt) => ({
          x: sliceWX,
          y: pt.y,
          z: pt.z
        }));
        const hatch = this._makeHatchPattern(ctx, colors.sliceFill, colors.sliceHatch);
        drawPoly(slicePts, hatch, colors.sliceStroke, 2.25);
      }

      // 5. Foreground Ox axis segments & arrowhead
      const drawArrow = (from, to, color, width = 1.85) => {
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

      drawArrow(proj(toWorldX(b), 0, 0), pAxisEnd, colors.axis, 1.8);
      this._strokePath(ctx, [pAxisStart, proj(toWorldX(a), 0, 0)], colors.axis, 1.7);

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
      const dotX = drawAxisDot(this.sliceX, colors.sliceStroke, 4.8);
      const hasOriginInside = a < 0 && b > 0;
      const dotO = hasOriginInside ? drawAxisDot(0, colors.axis, 3.5) : null;

      // 6. On-canvas labels (respecting showLabels & fontScale %)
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

        ctx.save();
        ctx.font = `italic 700 ${fs(15)}px Georgia, "Times New Roman", serif`;
        ctx.fillStyle = colors.axis;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText('x', pAxisEnd.sx + 7, pAxisEnd.sy + 1);
        ctx.restore();

        const labelA = Math.abs(a) < 1e-9 ? 'O' : formatCleanViNum(a);
        drawPill(labelA, dotA.sx, dotA.sy + 20, {
          size: 12.5,
          italic: labelA === 'O',
          color: colors.axis,
          border: colors.planeStroke
        });

        const labelB = Math.abs(b) < 1e-9 ? 'O' : formatCleanViNum(b);
        drawPill(labelB, dotB.sx, dotB.sy + 20, {
          size: 12.5,
          italic: labelB === 'O',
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
        drawPill(`x = ${formatViNum(this.sliceX, 2)}`, dotX.sx, xLabelY, {
          size: 12.5,
          color: colors.sliceStroke,
          bg: colors.isDark ? '#1e2430' : '#fffbeb',
          border: colors.sliceStroke
        });

        const topPlanePt = proj(sliceWX, 0, Math.max(sliceR, 0.30) + 0.28);
        drawPill(`S(x) = ${formatViNum(sVal, 2)}`, topPlanePt.sx, topPlanePt.sy - 10, {
          size: 13,
          color: colors.brand,
          bg: colors.labelBg,
          border: colors.brand
        });
      }
    }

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
