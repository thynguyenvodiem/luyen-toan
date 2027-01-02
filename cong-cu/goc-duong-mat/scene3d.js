/**
 * scene3d.js
 * Interactive 3D Polyhedron & Orthogonal Projection Animation Renderer for "Góc giữa đường thẳng và mặt phẳng":
 * - True 3D (x, y, z) projection with 360° drag/touch orbit (yaw, pitch)
 * - Smooth animated lerp between Orthographic ("Chiếu song song") and Perspective ("Phối cảnh": fov / (fov + z))
 * - Automatic hidden-edge detection via face normals (dashed for occluded edges, solid for visible edges)
 * - 2-Stage Projection Animation (projProgress 0 -> 100%):
 *   * Stage 1 (0-48%): Glowing blue point drops perpendicularly P_top -> H_foot drawing dashed perpendicular,
 *     pulses on landing at H_foot, and stamps a 3D right-angle square symbol!
 *   * Stage 2 (48-100%): Line Q->P_top sweeps/folds onto Q->H_foot with translucent sweep ribbon & bold dashed projection!
 * - Steps 2 & 3: Shaded right triangle, 3D angle arc φ at vertex Q, and angle value badge
 * - Full TUỲ CHỈNH HÌNH support: colors, font/stroke/point scales, B&W print, transparent PNG export
 */
(function (global) {
  'use strict';

  function hexToRgba(hex, alpha) {
    const clean = String(hex || '#7a1026').replace('#', '');
    const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
    const num = parseInt(full, 16);
    return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
  }

  function sub3(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
  function add3(a, b) { return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }; }
  function mul3(a, s) { return { x: a.x * s, y: a.y * s, z: a.z * s }; }
  function lerp3(a, b, t) { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }; }
  function len3(a) { return Math.hypot(a.x, a.y, a.z) || 1e-9; }
  function norm3(a) { const l = len3(a); return { x: a.x / l, y: a.y / l, z: a.z / l }; }
  function cross3(a, b) {
    return {
      x: a.y * b.z - a.z * b.y,
      y: a.z * b.x - a.x * b.z,
      z: a.x * b.y - a.y * b.x
    };
  }
  function dot3(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }

  class AngleScene3D {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.model = null;
      this.step = 0; // 0 = Đề, 1 = Hình chiếu, 2 = Gọi tên góc, 3 = Tính góc
      this.projProgress = 100; // 0..100 for Step 1 animation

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

      this.defaultCamera = { yaw: -0.62, pitch: 0.34 };
      this.camera = { ...this.defaultCamera };

      this._isDragging = false;
      this._dragStart = null;
      this._bindInteractions();
    }

    setModel(model, resetCamera = true) {
      this.model = model;
      if (resetCamera && model && model.config) {
        this.defaultCamera = {
          yaw: Number.isFinite(model.config.defaultYaw) ? model.config.defaultYaw : -0.62,
          pitch: Number.isFinite(model.config.defaultPitch) ? model.config.defaultPitch : 0.34
        };
        this.camera = { ...this.defaultCamera };
      }
      this.render();
    }

    setStep(step) {
      this.step = step;
      this.render();
    }

    setProjProgress(pct) {
      this.projProgress = Math.max(0, Math.min(100, pct));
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
      if (needAnim) this._startProjectionAnimation();
      else {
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
      const startB = this._perspBlend;
      const targetB = this._perspTarget;
      const t0 = performance.now();
      const step = (now) => {
        const raw = Math.min(1, (now - t0) / 320);
        const ease = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
        this._perspBlend = startB + (targetB - startB) * ease;
        this.render();
        if (raw < 1) this._animRaf = requestAnimationFrame(step);
        else { this._perspBlend = targetB; this._animRaf = null; }
      };
      this._animRaf = requestAnimationFrame(step);
    }

    _bindInteractions() {
      this.canvas.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        this._isDragging = true;
        this.canvas.classList.add('is-dragging');
        this.canvas.setPointerCapture(e.pointerId);
        this._dragStart = { x: e.clientX, y: e.clientY, yaw: this.camera.yaw, pitch: this.camera.pitch };
      });
      this.canvas.addEventListener('pointermove', (e) => {
        if (!this._isDragging || !this._dragStart) return;
        const dx = e.clientX - this._dragStart.x;
        const dy = e.clientY - this._dragStart.y;
        this.camera.yaw = this._dragStart.yaw + dx * 0.0075;
        this.camera.pitch = Math.max(-1.0, Math.min(1.05, this._dragStart.pitch + dy * 0.0075));
        this.render();
      });
      const end = () => {
        this._isDragging = false;
        this.canvas.classList.remove('is-dragging');
        this._dragStart = null;
      };
      this.canvas.addEventListener('pointerup', end);
      this.canvas.addEventListener('pointercancel', end);
    }

    _readThemeColors() {
      const cs = getComputedStyle(document.documentElement);
      const get = (n, fb) => cs.getPropertyValue(n).trim() || fb;
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

      if (this.options.printBW) {
        return {
          isDark: false,
          bg: '#ffffff',
          edgeSolid: '#111827',
          edgeDash: 'rgba(17, 24, 39, 0.45)',
          planeFill: 'rgba(156, 163, 175, 0.16)',
          primary: '#111827',
          secondary: '#111827',
          secondaryFill: 'rgba(156, 163, 175, 0.30)',
          projection: '#111827',
          answer: '#111827',
          labelBg: '#ffffff',
          text: '#111827'
        };
      }

      const pHex = this.options.primaryColor || '#7a1026';
      const sHex = this.options.secondaryColor || '#1d4ed8';
      const aHex = this.options.answerColor || '#9a6b00';
      // Distinct bold color for the final projected segment (e.g. AD), always contrasting with primary & secondary
      const greenUsed = [pHex, sHex].some((c) => c.toLowerCase() === '#2d5a43');
      const projHex = greenUsed ? '#d97706' : '#059669';

      return {
        isDark,
        bg: get('--graph-bg', '#ffffff'),
        edgeSolid: isDark ? '#cbd5e1' : '#334155',
        edgeDash: isDark ? 'rgba(148, 163, 184, 0.42)' : 'rgba(71, 85, 105, 0.42)',
        planeFill: isDark ? 'rgba(148, 163, 184, 0.11)' : 'rgba(100, 116, 139, 0.08)',
        primary: pHex,
        secondary: sHex,
        secondaryFill: hexToRgba(sHex, isDark ? 0.28 : 0.20),
        projection: projHex,
        answer: aHex,
        labelBg: get('--graph-label-bg', '#ffffff'),
        text: get('--text-primary', '#111827')
      };
    }

    /**
     * Rotate 3D point into camera space:
     * returns { x1, yScreen, zCam } where zCam > 0 is deeper into screen.
     */
    _toCamera(p) {
      const { yaw, pitch } = this.camera;
      const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch), sinP = Math.sin(pitch);

      const x1 = p.x * cosY - p.y * sinY;
      const y1 = p.x * sinY + p.y * cosY;
      const z1 = p.z;

      const zCam = y1 * cosP - z1 * sinP;
      const yScreen = y1 * sinP + z1 * cosP;
      return { x1, yScreen, zCam };
    }

    _project(p, cx, cy, scale) {
      const c = this._toCamera(p);
      const fov = 5.2;
      const perspOnly = fov / Math.max(1.4, fov + c.zCam);
      const pf = 1 + (perspOnly - 1) * this._perspBlend;
      return {
        sx: cx + c.x1 * scale * pf,
        sy: cy - c.yScreen * scale * pf,
        zCam: c.zCam
      };
    }

    render(renderOpts = {}) {
      if (!this.model) return;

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
      const fs = (base) => Math.round((base * (this.options.fontScale || 105)) / 100);

      const { vertices, faces, extraEdges, targetPlane, pTop, hFoot, qInt, angleBadge } = this.model;

      // Center vertical height so solid sits centered nicely
      const vKeys = Object.keys(vertices);
      let zMin = Infinity, zMax = -Infinity;
      vKeys.forEach((k) => {
        if (vertices[k].z < zMin) zMin = vertices[k].z;
        if (vertices[k].z > zMax) zMax = vertices[k].z;
      });
      const zCenter = 0.5 * (zMin + zMax);
      const centered = {};
      vKeys.forEach((k) => {
        centered[k] = { x: vertices[k].x, y: vertices[k].y, z: vertices[k].z - zCenter };
      });

      // 1. Background
      if (transparent) {
        ctx.clearRect(0, 0, w, h);
      } else {
        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, w, h);
        if (!this.options.printBW) {
          ctx.fillStyle = colors.isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(100, 116, 139, 0.08)';
          for (let gx = 28; gx < w; gx += 28) {
            for (let gy = 28; gy < h; gy += 28) ctx.fillRect(gx, gy, 1.3, 1.3);
          }
        }
      }

      const spanZ = Math.max(2.2, zMax - zMin + 0.8);
      const scale = Math.min(w / 4.2, h / (spanZ * 1.32));
      const cx = w * 0.50;
      const cy = h * 0.53;
      const proj = (pt) => this._project(pt, cx, cy, scale);

      const drawSeg = (p1, p2, color, lw, dash = []) => {
        const a = proj(p1), b = proj(p2);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.strokeStyle = color;
        ctx.lineWidth = lw;
        ctx.lineCap = 'round';
        if (dash.length) ctx.setLineDash(dash);
        ctx.stroke();
        ctx.restore();
      };

      const drawPoly3D = (pts, fill, stroke, lw = 1.4, dash = []) => {
        const ps2 = pts.map(proj);
        ctx.save();
        ctx.beginPath();
        ps2.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy)));
        ctx.closePath();
        ctx.lineJoin = 'round';
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        if (stroke) {
          if (dash.length) ctx.setLineDash(dash);
          ctx.strokeStyle = stroke;
          ctx.lineWidth = lw;
          ctx.stroke();
        }
        ctx.restore();
      };

      // 2. Highlight Target Plane softly (e.g. (ABCD) or (SAB))
      if (targetPlane.length >= 3) {
        drawPoly3D(targetPlane.map((k) => centered[k]), colors.planeFill, null);
      }

      // 3. Automatic Hidden-Edge Detection via 3D Face Normals
      // Compute face visibility in camera space (outward normal zCam < 0 means facing viewer)
      const edgeVisibility = new Map();
      const edgeKey = (u, v) => (u < v ? `${u}|${v}` : `${v}|${u}`);

      faces.forEach((face) => {
        const p0 = proj(centered[face[0]]);
        const p1 = proj(centered[face[1]]);
        const p2 = proj(centered[face[2]]);
        // Projected 2D cross product (flip sy since canvas y points down)
        const ux = p1.sx - p0.sx, uy = -(p1.sy - p0.sy);
        const vx = p2.sx - p0.sx, vy = -(p2.sy - p0.sy);
        const crossZ = ux * vy - uy * vx;
        const isFront = crossZ > 0;

        for (let i = 0; i < face.length; i++) {
          const u = face[i];
          const v = face[(i + 1) % face.length];
          const ek = edgeKey(u, v);
          if (!edgeVisibility.has(ek)) edgeVisibility.set(ek, { u, v, visible: false });
          if (isFront) edgeVisibility.get(ek).visible = true;
        }
      });

      const targetEdgeKey = edgeKey(qInt, pTop);
      const targetEdgeInfo = edgeVisibility.get(targetEdgeKey);
      const isTargetVisible = targetEdgeInfo ? targetEdgeInfo.visible : false;

      // Draw dashed (hidden) edges first, then solid (visible) edges (skip target edge to avoid grey overlap)
      edgeVisibility.forEach(({ u, v, visible }, ek) => {
        if (ek === targetEdgeKey) return;
        if (!visible) drawSeg(centered[u], centered[v], colors.edgeDash, 1.4 * sw, [6, 4]);
      });

      // Extra interior base diagonals (e.g. AC, BD for regular pyramid)
      (extraEdges || []).forEach(([u, v]) => {
        drawSeg(centered[u], centered[v], colors.edgeDash, 1.2 * sw, [4, 4]);
      });

      edgeVisibility.forEach(({ u, v, visible }, ek) => {
        if (ek === targetEdgeKey) return;
        if (visible) drawSeg(centered[u], centered[v], colors.edgeSolid, 1.85 * sw);
      });

      // 4. Target Line Q -> P_top (always highlighted in primary burgundy)
      const P = centered[pTop];
      const H = centered[hFoot];
      const Q = centered[qInt];

      // 3D Right-angle square helper at vertex H in plane (H->P, H->Q)
      const drawRightAngle3D = (color) => {
        const u = norm3(sub3(P, H));
        const v = norm3(sub3(Q, H));
        const s = 0.24;
        const p1 = add3(H, mul3(u, s));
        const p2 = add3(p1, mul3(v, s));
        const p3 = add3(H, mul3(v, s));
        ctx.save();
        ctx.beginPath();
        const s1 = proj(p1), s2 = proj(p2), s3 = proj(p3);
        ctx.moveTo(s1.sx, s1.sy);
        ctx.lineTo(s2.sx, s2.sy);
        ctx.lineTo(s3.sx, s3.sy);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.65 * sw;
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.restore();
      };

      // Reusable 3D Angle Arc φ at vertex Q between Q->H and Q->P
      const drawAngleArc3D = (showExactValue) => {
        const vQH = norm3(sub3(H, Q));
        const vQP = norm3(sub3(P, Q));
        const arcR = Math.min(len3(sub3(H, Q)), len3(sub3(P, Q))) * 0.30;
        const arcPts = [];
        for (let k = 0; k <= 20; k++) {
          const t = k / 20;
          const dir = norm3(lerp3(vQH, vQP, t));
          arcPts.push(proj(add3(Q, mul3(dir, arcR))));
        }

        const q2 = proj(Q);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(q2.sx, q2.sy);
        arcPts.forEach((ap) => ctx.lineTo(ap.sx, ap.sy));
        ctx.closePath();
        ctx.fillStyle = hexToRgba(colors.answer, 0.30);
        ctx.fill();

        ctx.beginPath();
        arcPts.forEach((ap, idx) => (idx === 0 ? ctx.moveTo(ap.sx, ap.sy) : ctx.lineTo(ap.sx, ap.sy)));
        ctx.strokeStyle = colors.answer;
        ctx.lineWidth = 2.4 * sw;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.restore();

        if (this.options.showLabels) {
          const midDir = norm3(lerp3(vQH, vQP, 0.5));
          const lblPos = proj(add3(Q, mul3(midDir, arcR * 1.55)));
          const txt = showExactValue
            ? (String(angleBadge).startsWith('≈') ? `φ ${angleBadge}` : `φ = ${angleBadge}`)
            : 'φ';
          const fontSize = fs(13);
          ctx.save();
          ctx.font = `800 ${fontSize}px "Be Vietnam Pro", sans-serif`;
          const tw = ctx.measureText(txt).width;
          const bw = tw + 14;
          const bh = fontSize + 8;
          ctx.fillStyle = colors.labelBg;
          ctx.strokeStyle = colors.answer;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(lblPos.sx - bw / 2, lblPos.sy - bh / 2, bw, bh, 7);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = colors.answer;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(txt, lblPos.sx, lblPos.sy + 0.5);
          ctx.restore();
        }
      };

      // Helper: draw expanding 3D pulse ring lying flat on the target plane around center pt
      const drawPlanePulse3D = (centerPt, radius3D, alpha, color) => {
        if (alpha <= 0.01) return;
        const uAxis = norm3(sub3(H, Q));
        const perpAxis = norm3(sub3(P, H));
        // vAxis lies in target plane, perpendicular to uAxis and perpAxis
        const vAxis = norm3({
          x: perpAxis.y * uAxis.z - perpAxis.z * uAxis.y,
          y: perpAxis.z * uAxis.x - perpAxis.x * uAxis.z,
          z: perpAxis.x * uAxis.y - perpAxis.y * uAxis.x
        });
        ctx.save();
        ctx.beginPath();
        for (let k = 0; k <= 36; k++) {
          const ang = (k / 36) * Math.PI * 2;
          const offset = add3(mul3(uAxis, Math.cos(ang) * radius3D), mul3(vAxis, Math.sin(ang) * radius3D));
          const sp = proj(add3(centerPt, offset));
          if (k === 0) ctx.moveTo(sp.sx, sp.sy);
          else ctx.lineTo(sp.sx, sp.sy);
        }
        ctx.closePath();
        ctx.strokeStyle = hexToRgba(color, alpha);
        ctx.lineWidth = 2.2 * sw;
        ctx.stroke();
        ctx.restore();
      };

      // Helper: draw highlighted projection segment Q -> H in a distinct bold color with soft glow
      const projEdgeInfo = edgeVisibility.get(edgeKey(qInt, hFoot));
      const isProjVisible = projEdgeInfo ? projEdgeInfo.visible : false;
      const drawHighlightedProjection = (intensity = 1) => {
        const dash = isProjVisible ? [] : [8, 5];
        if (!this.options.printBW && intensity > 0.05) {
          drawSeg(Q, H, hexToRgba(colors.projection, 0.28 * intensity), (8.5 * sw) * (0.7 + 0.3 * intensity), []);
        }
        drawSeg(Q, H, colors.projection, 3.4 * sw, dash);
      };

      // 5. STEP-SYNCED VISUALS & 3-STAGE PROJECTION ANIMATION
      if (this.step === 1) {
        const p = this.projProgress / 100;

        // ---- GIAI ĐOẠN 1 (0% -> 35%): Chiếu đỉnh P xuống H trên mặt phẳng ----
        const raw1 = Math.max(0, Math.min(1, p / 0.35));
        const t1 = raw1 < 0.5 ? 2 * raw1 * raw1 : 1 - Math.pow(-2 * raw1 + 2, 2) / 2;
        const dropPt = lerp3(P, H, t1);

        if (t1 > 0.01) {
          drawSeg(P, dropPt, colors.secondary, 2.3 * sw, [6, 4]);
        }

        // Glowing falling blue dot from P to H
        if (t1 > 0 && t1 < 0.99) {
          const dp2 = proj(dropPt);
          ctx.save();
          ctx.beginPath();
          ctx.arc(dp2.sx, dp2.sy, 11.5 * ps, 0, Math.PI * 2);
          ctx.fillStyle = hexToRgba(colors.secondary, 0.28);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(dp2.sx, dp2.sy, 5.4 * ps, 0, Math.PI * 2);
          ctx.fillStyle = colors.secondary;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        // Pulse ring at H upon landing (p in [0.33, 0.54]) + right-angle mark at H
        if (p >= 0.33 && p <= 0.54) {
          const pr = (p - 0.33) / 0.21;
          drawPlanePulse3D(H, 0.08 + pr * 0.38, (1 - pr) * 0.9, colors.secondary);
        }
        if (p >= 0.34) {
          drawRightAngle3D(colors.secondary);
        }

        // ---- GIAI ĐOẠN 2 (35% -> 65%): Điểm Q đã nằm trên mặt phẳng nên hình chiếu là chính Q ----
        if (p >= 0.35 && p <= 0.68) {
          const raw2 = Math.max(0, Math.min(1, (p - 0.35) / 0.30));
          // Two gentle rhythmic pulse waves on the target plane around Q
          const wave1 = (raw2 * 2) % 1;
          const pulseGlow = 0.55 + 0.45 * Math.sin(raw2 * Math.PI * 4);
          drawPlanePulse3D(Q, 0.08 + wave1 * 0.42, (1 - wave1) * 0.92, colors.secondary);

          const q2 = proj(Q);
          ctx.save();
          ctx.beginPath();
          ctx.arc(q2.sx, q2.sy, (10 + pulseGlow * 5) * ps, 0, Math.PI * 2);
          ctx.fillStyle = hexToRgba(colors.secondary, 0.24 * pulseGlow);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(q2.sx, q2.sy, 6.2 * ps, 0, Math.PI * 2);
          ctx.fillStyle = colors.secondary;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.2;
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        // ---- GIAI ĐOẠN 3 (65% -> 100%): Ngả/gập đoạn PQ xuống mặt phẳng tạo hình chiếu HQ ----
        if (p > 0.65) {
          const raw3 = Math.max(0, Math.min(1, (p - 0.65) / 0.35));
          const t3 = raw3 < 0.5 ? 2 * raw3 * raw3 : 1 - Math.pow(-2 * raw3 + 2, 2) / 2;
          const movingTip = lerp3(P, H, t3);

          // Translucent blue sweep ribbon from Q-P to Q-movingTip
          drawPoly3D([Q, P, movingTip], colors.secondaryFill, null);

          // Folding segment Q -> movingTip (smoothly transitions to bold distinct projection color near 100%)
          if (t3 < 0.92) {
            drawSeg(Q, movingTip, colors.secondary, 2.4 * sw, []);
          } else {
            const glowPhase = Math.min(1, (t3 - 0.92) / 0.08);
            drawHighlightedProjection(glowPhase);
          }

          // When animation reaches 100%, reveal angle arc φ immediately on the shaded triangle
          if (p >= 0.99) {
            drawAngleArc3D(false);
          }
        }
      } else if (this.step >= 2) {
        // Steps 2 & 3: Shaded right triangle Δ(P, H, Q) + right angle + distinct bold projection + 3D angle arc φ at Q
        drawPoly3D([P, H, Q], colors.secondaryFill, null);
        drawSeg(P, H, colors.secondary, 2.2 * sw, [6, 4]);
        drawHighlightedProjection(1);
        drawRightAngle3D(colors.secondary);
        drawAngleArc3D(this.step === 3);
      }

      // Draw target line Q -> P_top: solid red when visible, dashed red when occluded or interior
      if (isTargetVisible) {
        drawSeg(Q, P, colors.primary, 3.0 * sw);
      } else {
        drawSeg(Q, P, colors.primary, 2.6 * sw, [8, 5]);
      }

      // 6. Vertices & Upright Labels
      vKeys.forEach((k) => {
        const pt = proj(centered[k]);
        const isKeyPt = k === pTop || k === hFoot || k === qInt;
        const r = Math.max(2, (isKeyPt ? 4.4 : 3.2) * ps);
        ctx.save();
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, r, 0, Math.PI * 2);
        ctx.fillStyle = k === hFoot && this.step >= 1 ? colors.secondary : isKeyPt ? colors.primary : colors.edgeSolid;
        ctx.fill();
        ctx.strokeStyle = colors.labelBg;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();

        if (this.options.showLabels) {
          // Offset label outward from solid center so it never sits on top of edges
          const dirOut = norm3(centered[k]);
          const lp = proj(add3(centered[k], mul3(dirOut, 0.24)));
          const fontSize = fs(14);
          ctx.save();
          ctx.font = `700 ${fontSize}px Georgia, "Times New Roman", serif`;
          ctx.fillStyle = isKeyPt ? colors.primary : colors.text;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(k, lp.sx, lp.sy);
          ctx.restore();
        }
      });
    }

    exportPNG(annotationCanvas, filename = 'goc-duong-mat.png') {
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
          offsetX * dpr, offsetY * dpr,
          rect.width * dpr, rect.height * dpr,
          0, 0, out.width, out.height
        );
      }

      const a = document.createElement('a');
      a.download = filename;
      a.href = out.toDataURL('image/png');
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  }

  global.AngleScene3D = AngleScene3D;
})(window);
