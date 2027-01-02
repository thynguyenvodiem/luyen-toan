/**
 * graph-renderer.js
 * Crisp SVG coordinate system renderer for "Diện tích hình phẳng giữa hai đồ thị":
 * - Dynamic pan & zoom + auto-fit Home reset
 * - Curve y = f(x) (primary color + glow) & y = g(x) (secondary color + glow) + smart labels
 * - Step-synced visuals:
 *   * Step 0 (Đề): neutral gray hatched/shaded area between f(x) and g(x)
 *   * Step 1 (Giao điểm): highlighted intersection dots + vertical dashed guides to Ox with x labels
 *   * Step 2 (Lập công thức): translucent blue/answer shaded area + interactive vertical thin strip at x
 *     with live dynamic height label |g(x) - f(x)| = ...
 *   * Step 3 (Tính): hides thin strip, displays crisp area value badge (e.g. 9/2) in center of region
 * - Full TUỲ CHỈNH HÌNH support: colors, fontScale, strokeScale, pointScale, B&W print, transparent PNG export
 */
(function (global) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const { formatViNum, formatCleanNum } = global.TwoCurvesMathEngine;

  function el(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) {
          node.setAttribute(k, String(attrs[k]));
        }
      }
    }
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function hexToRgba(hex, alpha) {
    const clean = String(hex || '#7a1026').replace('#', '');
    const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
    const num = parseInt(full, 16);
    return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
  }

  function niceStep(range, targetTicks) {
    const rough = range / Math.max(2, targetTicks);
    const pow10 = Math.pow(10, Math.floor(Math.log10(rough)));
    const frac = rough / pow10;
    let nice;
    if (frac <= 1.2) nice = 1;
    else if (frac <= 2.5) nice = 2;
    else if (frac <= 5.5) nice = 5;
    else nice = 10;
    return nice * pow10;
  }

  class TwoCurvesGraphRenderer {
    constructor(svgElement) {
      this.svg = svgElement;
      this.analysis = null;
      this.step = 0; // 0 = Đề, 1 = Giao điểm, 2 = Lập công thức + Dải mỏng, 3 = Tính + Đáp số
      this.stripX = 0.5;

      this.defaultOptions = {
        showLabels: true,
        fontScale: 105,
        showAxes: true,
        showGrid: true,
        showTicks: true,
        aspectRatio: 1.0,
        primaryColor: '#7a1026',
        secondaryColor: '#1d4ed8',
        answerColor: '#1d4ed8',
        strokeScale: 100,
        pointScale: 100,
        printBW: false,
        transparentBg: false
      };
      this.options = { ...this.defaultOptions };

      this.view = { xMin: -3, xMax: 4, yMin: -2, yMax: 6 };
      this.defaultView = { ...this.view };

      this._isPanning = false;
      this._panStart = null;
      this._bindInteractions();
    }

    setAnalysis(analysis, resetViewport = true) {
      this.analysis = analysis;
      this.stripX = analysis.a + (analysis.b - analysis.a) * 0.52;
      if (resetViewport) {
        this.computeDefaultView();
        this.view = { ...this.defaultView };
      }
      this.render();
    }

    setStep(step) {
      this.step = step;
      this.render();
    }

    setStripX(x) {
      if (!this.analysis) return;
      this.stripX = Math.max(this.analysis.a, Math.min(this.analysis.b, x));
      this.render();
    }

    setOptions(opts) {
      const prevAspect = this.options.aspectRatio;
      this.options = { ...this.options, ...opts };
      if (
        opts.aspectRatio !== undefined &&
        Math.abs(this.options.aspectRatio - prevAspect) > 1e-6 &&
        this.analysis
      ) {
        // Re-scale horizontal span around current center so Ox : Oy ratio updates smoothly in real time
        const ratioChange = prevAspect / Math.max(0.2, this.options.aspectRatio);
        const cx = 0.5 * (this.view.xMin + this.view.xMax);
        const halfW = 0.5 * (this.view.xMax - this.view.xMin) * ratioChange;
        this.view = { ...this.view, xMin: cx - halfW, xMax: cx + halfW };
      }
      this.render();
    }

    resetOptions() {
      this.options = { ...this.defaultOptions };
      this.view = { ...this.defaultView };
      this.render();
    }

    resetView() {
      this.view = { ...this.defaultView };
      this.render();
    }

    computeDefaultView() {
      if (!this.analysis) return;
      const { a, b, fFn, gFn } = this.analysis;
      const spanX = Math.max(2, b - a);
      const padX = Math.max(1.2, spanX * 0.42);
      let xMin = Math.min(a - padX, -0.8);
      let xMax = Math.max(b + padX, 0.8);

      let minY = 0;
      let maxY = 0;
      const sMin = a - spanX * 0.15;
      const sMax = b + spanX * 0.15;
      for (let i = 0; i <= 160; i++) {
        const x = sMin + ((sMax - sMin) * i) / 160;
        const fy = fFn(x);
        const gy = gFn(x);
        if (Number.isFinite(fy) && Math.abs(fy) < 1e3) {
          if (fy < minY) minY = fy;
          if (fy > maxY) maxY = fy;
        }
        if (Number.isFinite(gy) && Math.abs(gy) < 1e3) {
          if (gy < minY) minY = gy;
          if (gy > maxY) maxY = gy;
        }
      }

      const spanY = Math.max(2.5, maxY - minY);
      const padY = Math.max(0.9, spanY * 0.28);
      let yMin = Math.min(minY - padY, -0.8);
      let yMax = Math.max(maxY + padY, 0.8);

      const rect = this.svg.getBoundingClientRect();
      const w = rect.width || 720;
      const h = rect.height || 520;
      const aspect = w / Math.max(200, h);
      const curW = xMax - xMin;
      const curH = yMax - yMin;

      if (curW / curH < aspect * 0.72) {
        const extra = (curH * aspect * 0.85 - curW) / 2;
        xMin -= extra;
        xMax += extra;
      } else if (curW / curH > aspect * 1.55) {
        const extra = (curW / (aspect * 1.25) - curH) / 2;
        yMin -= extra;
        yMax += extra;
      }

      this.defaultView = { xMin, xMax, yMin, yMax };
    }

    _getSize() {
      const rect = this.svg.getBoundingClientRect();
      return {
        w: Math.max(320, Math.round(rect.width) || 720),
        h: Math.max(260, Math.round(rect.height) || 520)
      };
    }

    _toScreen(x, y, size) {
      const { xMin, xMax, yMin, yMax } = this.view;
      return [
        ((x - xMin) / (xMax - xMin)) * size.w,
        size.h - ((y - yMin) / (yMax - yMin)) * size.h
      ];
    }

    _bindInteractions() {
      this.svg.addEventListener('wheel', (e) => {
        e.preventDefault();
        const size = this._getSize();
        const rect = this.svg.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;

        const { xMin, xMax, yMin, yMax } = this.view;
        const worldX = xMin + (mx / size.w) * (xMax - xMin);
        const worldY = yMax - (my / size.h) * (yMax - yMin);

        const factor = e.deltaY > 0 ? 1.12 : 1 / 1.12;
        const newW = Math.min(200, Math.max(0.5, (xMax - xMin) * factor));
        const newH = Math.min(200, Math.max(0.5, (yMax - yMin) * factor));

        const rx = (worldX - xMin) / (xMax - xMin);
        const ry = (yMax - worldY) / (yMax - yMin);

        this.view = {
          xMin: worldX - rx * newW,
          xMax: worldX + (1 - rx) * newW,
          yMin: worldY - (1 - ry) * newH,
          yMax: worldY + ry * newH
        };
        this.render();
      }, { passive: false });

      this.svg.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        this._isPanning = true;
        this.svg.classList.add('is-panning');
        this.svg.setPointerCapture(e.pointerId);
        this._panStart = { clientX: e.clientX, clientY: e.clientY, view: { ...this.view } };
      });

      this.svg.addEventListener('pointermove', (e) => {
        if (!this._isPanning || !this._panStart) return;
        const size = this._getSize();
        const v0 = this._panStart.view;
        const dxW = ((e.clientX - this._panStart.clientX) / size.w) * (v0.xMax - v0.xMin);
        const dyW = ((e.clientY - this._panStart.clientY) / size.h) * (v0.yMax - v0.yMin);
        this.view = {
          xMin: v0.xMin - dxW,
          xMax: v0.xMax - dxW,
          yMin: v0.yMin + dyW,
          yMax: v0.yMax + dyW
        };
        this.render();
      });

      const endPan = () => {
        if (!this._isPanning) return;
        this._isPanning = false;
        this.svg.classList.remove('is-panning');
        this._panStart = null;
      };
      this.svg.addEventListener('pointerup', endPan);
      this.svg.addEventListener('pointercancel', endPan);
    }

    _readThemeColors() {
      const cs = getComputedStyle(document.documentElement);
      const get = (n, fb) => cs.getPropertyValue(n).trim() || fb;
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

      if (this.options.printBW) {
        return {
          isDark: false,
          bg: '#ffffff',
          grid: '#e5e7eb',
          axis: '#111827',
          tickText: '#111827',
          dash: '#374151',
          labelBg: '#ffffff',
          primary: '#111827',
          primaryGlow: 'rgba(17, 24, 39, 0.14)',
          secondary: '#374151',
          secondaryGlow: 'rgba(55, 65, 81, 0.14)',
          answer: '#111827',
          neutralFill: 'rgba(156, 163, 175, 0.34)',
          answerFill: 'rgba(156, 163, 175, 0.42)',
          stripFill: 'rgba(17, 24, 39, 0.28)',
          stripStroke: '#111827'
        };
      }

      const pHex = this.options.primaryColor || '#7a1026';
      const sHex = this.options.secondaryColor || '#1d4ed8';
      const aHex = this.options.answerColor || '#1d4ed8';

      return {
        isDark,
        bg: get('--graph-bg', '#ffffff'),
        grid: get('--graph-grid', '#eceff4'),
        axis: get('--graph-axis', '#334155'),
        tickText: get('--graph-tick-text', '#475569'),
        dash: get('--graph-dash', '#64748b'),
        labelBg: get('--graph-label-bg', '#ffffff'),
        primary: pHex,
        primaryGlow: hexToRgba(pHex, isDark ? 0.30 : 0.20),
        secondary: sHex,
        secondaryGlow: hexToRgba(sHex, isDark ? 0.30 : 0.20),
        answer: aHex,
        neutralFill: isDark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(148, 163, 184, 0.38)',
        answerFill: hexToRgba(aHex, isDark ? 0.30 : 0.24),
        stripFill: hexToRgba(aHex, isDark ? 0.56 : 0.46),
        stripStroke: aHex
      };
    }

    render(forTransparentExport = false) {
      if (!this.analysis) return;
      const size = this._getSize();
      const colors = this._readThemeColors();
      const sw = (this.options.strokeScale || 100) / 100;
      const ps = (this.options.pointScale || 100) / 100;
      const fs = (base) => Math.round((base * (this.options.fontScale || 105)) / 100);

      const { xMin, xMax, yMin, yMax } = this.view;
      const { fFn, gFn, roots, intervals, areaBadgeText } = this.analysis;
      const toScreen = (x, y) => this._toScreen(x, y, size);

      this.svg.setAttribute('viewBox', `0 0 ${size.w} ${size.h}`);
      this.svg.innerHTML = '';

      // 1. Defs (arrowheads & neutral hatch)
      const defs = el('defs');
      const marker = el('marker', {
        id: 'axis-arrow',
        viewBox: '0 0 10 10',
        refX: '8.5',
        refY: '5',
        markerWidth: '7',
        markerHeight: '7',
        orient: 'auto-start-reverse'
      });
      marker.appendChild(el('path', { d: 'M 0 1.2 L 9 5 L 0 8.8 z', fill: colors.axis }));
      defs.appendChild(marker);

      const hatch = el('pattern', {
        id: 'neutral-hatch',
        width: '10',
        height: '10',
        patternUnits: 'userSpaceOnUse',
        patternTransform: 'rotate(45)'
      });
      hatch.appendChild(el('rect', { width: '10', height: '10', fill: colors.neutralFill }));
      hatch.appendChild(el('line', {
        x1: '0', y1: '0', x2: '0', y2: '10',
        stroke: colors.dash, 'stroke-width': '1.1', 'stroke-opacity': '0.32'
      }));
      defs.appendChild(hatch);
      this.svg.appendChild(defs);

      // 2. Background (omitted when exporting transparent PNG)
      if (!forTransparentExport) {
        this.svg.appendChild(el('rect', {
          x: 0, y: 0, width: size.w, height: size.h, fill: colors.bg
        }));
      }

      const stepX = niceStep(xMax - xMin, Math.round(size.w / 72));
      const stepY = niceStep(yMax - yMin, Math.round(size.h / 68));

      // 3. Grid
      if (this.options.showGrid && !this.options.printBW) {
        const gridG = el('g');
        const startX = Math.ceil(xMin / stepX) * stepX;
        for (let gx = startX; gx <= xMax + 1e-9; gx += stepX) {
          if (Math.abs(gx) < 1e-9) continue;
          const [sx] = toScreen(gx, 0);
          gridG.appendChild(el('line', {
            x1: sx.toFixed(1), y1: 0, x2: sx.toFixed(1), y2: size.h,
            stroke: colors.grid, 'stroke-width': '1'
          }));
        }
        const startY = Math.ceil(yMin / stepY) * stepY;
        for (let gy = startY; gy <= yMax + 1e-9; gy += stepY) {
          if (Math.abs(gy) < 1e-9) continue;
          const [, sy] = toScreen(0, gy);
          gridG.appendChild(el('line', {
            x1: 0, y1: sy.toFixed(1), x2: size.w, y2: sy.toFixed(1),
            stroke: colors.grid, 'stroke-width': '1'
          }));
        }
        this.svg.appendChild(gridG);
      }

      // 4. Shaded Area between f(x) and g(x) across all enclosed sub-intervals
      const areaG = el('g');
      let bestRegionCentroid = null;
      let bestRegionArea = -1;

      intervals.forEach((seg) => {
        const samples = 110;
        const topPts = [];
        const botPts = [];
        let cxSum = 0, cySum = 0, wSum = 0;

        for (let i = 0; i <= samples; i++) {
          // Cosine-clustered sampling hugs vertical-tangent curves like sqrt(x) cleanly at endpoints
          const u = 0.5 * (1 - Math.cos((Math.PI * i) / samples));
          const x = seg.start + (seg.end - seg.start) * u;
          const fy = fFn(x);
          const gy = gFn(x);
          if (!Number.isFinite(fy) || !Number.isFinite(gy)) continue;
          const hi = Math.max(fy, gy);
          const lo = Math.min(fy, gy);
          const [sx, syHi] = toScreen(x, hi);
          const [, syLo] = toScreen(x, lo);
          topPts.push(`${sx.toFixed(2)} ${syHi.toFixed(2)}`);
          botPts.unshift(`${sx.toFixed(2)} ${syLo.toFixed(2)}`);

          const weight = hi - lo;
          cxSum += x * weight;
          cySum += ((hi + lo) * 0.5) * weight;
          wSum += weight;
        }

        if (topPts.length > 1) {
          const d = `M ${topPts.join(' L ')} L ${botPts.join(' L ')} Z`;
          const fill = this.step >= 2 ? colors.answerFill : 'url(#neutral-hatch)';
          areaG.appendChild(el('path', { d, fill, class: 'shaded-region' }));
        }

        if (wSum > 0 && seg.area > bestRegionArea) {
          bestRegionArea = seg.area;
          bestRegionCentroid = { x: cxSum / wSum, y: cySum / wSum };
        }
      });
      this.svg.appendChild(areaG);

      // 5. Coordinate Axes (Ox, Oy) + Ticks
      const axesG = el('g');
      const [ox, oy] = toScreen(0, 0);
      const axisPad = 14;

      if (this.options.showAxes) {
        if (oy >= -20 && oy <= size.h + 20) {
          axesG.appendChild(el('line', {
            x1: axisPad, y1: oy.toFixed(1), x2: size.w - axisPad, y2: oy.toFixed(1),
            stroke: colors.axis, 'stroke-width': (1.75 * sw).toFixed(2),
            'marker-end': 'url(#axis-arrow)'
          }));
          if (this.options.showLabels) {
            axesG.appendChild(el('text', {
              x: (size.w - axisPad - 2).toFixed(1),
              y: Math.min(size.h - 10, oy + 20).toFixed(1),
              fill: colors.axis, 'font-size': fs(15), 'font-style': 'italic',
              'font-weight': '700', 'font-family': 'Georgia, serif', 'text-anchor': 'end'
            }, 'x'));
          }
        }

        if (ox >= -20 && ox <= size.w + 20) {
          axesG.appendChild(el('line', {
            x1: ox.toFixed(1), y1: size.h - axisPad, x2: ox.toFixed(1), y2: axisPad,
            stroke: colors.axis, 'stroke-width': (1.75 * sw).toFixed(2),
            'marker-end': 'url(#axis-arrow)'
          }));
          if (this.options.showLabels) {
            axesG.appendChild(el('text', {
              x: Math.max(12, ox - 14).toFixed(1),
              y: (axisPad + 12).toFixed(1),
              fill: colors.axis, 'font-size': fs(15), 'font-style': 'italic',
              'font-weight': '700', 'font-family': 'Georgia, serif', 'text-anchor': 'end'
            }, 'y'));
          }
        }

        if (this.options.showLabels && ox > 16 && ox < size.w - 16 && oy > 16 && oy < size.h - 16) {
          axesG.appendChild(el('text', {
            x: (ox - 10).toFixed(1), y: (oy + 18).toFixed(1),
            fill: colors.axis, 'font-size': fs(13.5), 'font-style': 'italic',
            'font-weight': '600', 'font-family': 'Georgia, serif', 'text-anchor': 'end'
          }, 'O'));
        }

        const isNearRootX = (val) =>
          this.step >= 1 && roots.some((r) => Math.abs(r.x - val) < stepX * 0.36);

        if (oy >= 0 && oy <= size.h) {
          const startX = Math.ceil(xMin / stepX) * stepX;
          for (let gx = startX; gx <= xMax + 1e-9; gx += stepX) {
            if (Math.abs(gx) < 1e-9) continue;
            const [sx] = toScreen(gx, 0);
            if (sx < 26 || sx > size.w - 28) continue;
            axesG.appendChild(el('line', {
              x1: sx.toFixed(1), y1: (oy - 4).toFixed(1),
              x2: sx.toFixed(1), y2: (oy + 4).toFixed(1),
              stroke: colors.axis, 'stroke-width': (1.25 * sw).toFixed(2)
            }));
            if (this.options.showTicks && this.options.showLabels && !isNearRootX(gx)) {
              axesG.appendChild(el('text', {
                x: sx.toFixed(1), y: (oy + 18).toFixed(1),
                fill: colors.tickText, 'font-size': fs(11.5), 'font-weight': '500', 'text-anchor': 'middle'
              }, formatCleanNum(gx)));
            }
          }
        }

        if (ox >= 0 && ox <= size.w) {
          const startY = Math.ceil(yMin / stepY) * stepY;
          for (let gy = startY; gy <= yMax + 1e-9; gy += stepY) {
            if (Math.abs(gy) < 1e-9) continue;
            const [, sy] = toScreen(0, gy);
            if (sy < 26 || sy > size.h - 24) continue;
            axesG.appendChild(el('line', {
              x1: (ox - 4).toFixed(1), y1: sy.toFixed(1),
              x2: (ox + 4).toFixed(1), y2: sy.toFixed(1),
              stroke: colors.axis, 'stroke-width': (1.25 * sw).toFixed(2)
            }));
            if (this.options.showTicks && this.options.showLabels) {
              axesG.appendChild(el('text', {
                x: (ox - 9).toFixed(1), y: (sy + 4).toFixed(1),
                fill: colors.tickText, 'font-size': fs(11.5), 'font-weight': '500', 'text-anchor': 'end'
              }, formatCleanNum(gy)));
            }
          }
        }
      }
      this.svg.appendChild(axesG);

      // 6. Curves y = f(x) (primary) and y = g(x) (secondary) with soft halos
      // Uses domain-boundary bisection so curves like sqrt(x) touch x = 0 exactly!
      const drawCurve = (fn, strokeColor, glowColor) => {
        const samples = Math.max(360, Math.round(size.w * 0.78));
        const yPad = (yMax - yMin) * 2;
        const isValid = (y) => Number.isFinite(y) && y >= yMin - yPad && y <= yMax + yPad;

        const bisectDomainEdge = (badX, goodX) => {
          let lo = badX;
          let hi = goodX;
          for (let it = 0; it < 24; it++) {
            const m = 0.5 * (lo + hi);
            if (isValid(fn(m))) hi = m;
            else lo = m;
          }
          // Snap tiny near-zero boundary to exact 0
          if (Math.abs(hi) < 1e-5 && isValid(fn(0))) return 0;
          return hi;
        };

        const segs = [];
        let cur = [];
        let prevX = null;
        let prevValid = false;

        for (let i = 0; i <= samples; i++) {
          const x = xMin + ((xMax - xMin) * i) / samples;
          const y = fn(x);
          const valid = isValid(y);

          if (valid && !prevValid && prevX !== null) {
            // Entered domain: locate exact boundary & add fine micro-steps for vertical tangent (sqrt)
            const edgeX = bisectDomainEdge(prevX, x);
            const micro = [0, 0.02, 0.08, 0.25, 0.55];
            for (let m = 0; m < micro.length; m++) {
              const mx = edgeX + (x - edgeX) * micro[m];
              const my = fn(mx);
              if (isValid(my)) {
                const [msx, msy] = toScreen(mx, my);
                cur.push(`${msx.toFixed(2)} ${msy.toFixed(2)}`);
              }
            }
          } else if (!valid && prevValid && prevX !== null) {
            // Left domain: locate exact right boundary
            const edgeX = bisectDomainEdge(x, prevX);
            const micro = [0.45, 0.75, 0.92, 0.98, 1];
            for (let m = 0; m < micro.length; m++) {
              const mx = prevX + (edgeX - prevX) * micro[m];
              const my = fn(mx);
              if (isValid(my)) {
                const [msx, msy] = toScreen(mx, my);
                cur.push(`${msx.toFixed(2)} ${msy.toFixed(2)}`);
              }
            }
            if (cur.length > 1) segs.push(cur);
            cur = [];
          }

          if (valid) {
            const [sx, sy] = toScreen(x, y);
            cur.push(`${sx.toFixed(2)} ${sy.toFixed(2)}`);
          }

          prevX = x;
          prevValid = valid;
        }
        if (cur.length > 1) segs.push(cur);
        const d = segs.map((s) => `M ${s.join(' L ')}`).join(' ');
        if (!d) return;

        const g = el('g');
        g.appendChild(el('path', {
          d, fill: 'none', stroke: glowColor,
          'stroke-width': (8.5 * sw).toFixed(2),
          'stroke-linecap': 'round', 'stroke-linejoin': 'round'
        }));
        g.appendChild(el('path', {
          d, fill: 'none', stroke: strokeColor,
          'stroke-width': (2.9 * sw).toFixed(2),
          'stroke-linecap': 'round', 'stroke-linejoin': 'round'
        }));
        this.svg.appendChild(g);
      };

      drawCurve(fFn, colors.primary, colors.primaryGlow);
      drawCurve(gFn, colors.secondary, colors.secondaryGlow);

      // Track occupied screen-space rectangles so labels NEVER collide with nodes, roots, axes, or controls
      const occupied = [
        { x: size.w - 118, y: 0, w: 118, h: 66 } // top-right gear & Home buttons
      ];
      const boxesOverlap = (aBox, bBox, pad = 6) => !(
        aBox.x + aBox.w + pad <= bBox.x ||
        bBox.x + bBox.w + pad <= aBox.x ||
        aBox.y + aBox.h + pad <= bBox.y ||
        bBox.y + bBox.h + pad <= aBox.y
      );
      const isFree = (box) =>
        box.x >= 10 &&
        box.y >= 10 &&
        box.x + box.w <= size.w - 10 &&
        box.y + box.h <= size.h - 10 &&
        !occupied.some((ob) => boxesOverlap(box, ob));

      if (ox > 16 && ox < size.w - 16 && oy > 16 && oy < size.h - 16) {
        occupied.push({ x: ox - 28, y: oy - 4, w: 32, h: 28 }); // Origin O area
      }

      // 7. Step 2: Vertical Thin Strip (dải mỏng dx) at stripX + non-overlapping dynamic height readout
      if (this.step === 2) {
        const fy = fFn(this.stripX);
        const gy = gFn(this.stripX);
        if (Number.isFinite(fy) && Number.isFinite(gy)) {
          const hi = Math.max(fy, gy);
          const lo = Math.min(fy, gy);
          const [sx, syHi] = toScreen(this.stripX, hi);
          const [, syLo] = toScreen(this.stripX, lo);
          const stripW = 12;

          const stripG = el('g');
          stripG.appendChild(el('rect', {
            x: (sx - stripW / 2).toFixed(1),
            y: syHi.toFixed(1),
            width: stripW,
            height: Math.max(2, syLo - syHi).toFixed(1),
            fill: colors.stripFill,
            stroke: colors.stripStroke,
            'stroke-width': (1.6 * sw).toFixed(2),
            rx: '2'
          }));

          // Subtle white center dot on strip (matching textbook strip visual)
          stripG.appendChild(el('circle', {
            cx: sx.toFixed(1),
            cy: ((syHi + syLo) / 2).toFixed(1),
            r: Math.max(2.2, 3.6 * ps).toFixed(1),
            fill: '#ffffff',
            stroke: colors.stripStroke,
            'stroke-width': (1.8 * sw).toFixed(2)
          }));

          // Reserve strip bounding box
          occupied.push({ x: sx - 10, y: syHi - 6, w: 20, h: Math.max(12, syLo - syHi + 12) });

          if (this.options.showLabels) {
            const diffVal = Math.abs(gy - fy);
            const labelStr = gy >= fy
              ? `g(x) − f(x) = ${formatViNum(diffVal, 2)}`
              : `f(x) − g(x) = ${formatViNum(diffVal, 2)}`;
            const fontSize = fs(13);
            const boxW = labelStr.length * (fontSize * 0.56) + 20;
            const boxH = fontSize + 12;

            // Place cleanly in upper-right whitespace right below the gear/Home buttons (never overlaps roots/axes!)
            const bx = Math.max(14, size.w - boxW - 16);
            const by = 64;
            occupied.push({ x: bx, y: by, w: boxW, h: boxH });

            stripG.appendChild(el('rect', {
              x: bx.toFixed(1), y: by.toFixed(1),
              width: boxW.toFixed(1), height: boxH.toFixed(1), rx: '8',
              fill: colors.labelBg, stroke: colors.stripStroke, 'stroke-width': '1.5'
            }));
            stripG.appendChild(el('text', {
              x: (bx + boxW / 2).toFixed(1), y: (by + boxH / 2 + fontSize * 0.34).toFixed(1),
              fill: colors.stripStroke, 'font-size': fontSize, 'font-weight': '700', 'text-anchor': 'middle'
            }, labelStr));
          }
          this.svg.appendChild(stripG);
        }
      }

      // 8. Step 1+: Highlighted intersection points & dashed drop lines to Ox
      if (this.step >= 1) {
        const ptsG = el('g');
        roots.forEach((r) => {
          const [sx, sy] = toScreen(r.x, r.y);
          // Reserve intersection dot area
          occupied.push({ x: sx - 12, y: sy - 12, w: 24, h: 24 });

          // Dashed drop line to Ox
          if (Math.abs(sy - oy) > 3) {
            ptsG.appendChild(el('line', {
              x1: sx.toFixed(1), y1: sy.toFixed(1),
              x2: sx.toFixed(1), y2: oy.toFixed(1),
              stroke: colors.dash, 'stroke-width': (1.45 * sw).toFixed(2),
              'stroke-dasharray': '5 4'
            }));
          }

          // White dot with dark border at intersection
          ptsG.appendChild(el('circle', {
            cx: sx.toFixed(1), cy: sy.toFixed(1),
            r: Math.max(2.5, 5.2 * ps).toFixed(1),
            fill: '#ffffff', stroke: colors.axis,
            'stroke-width': (2.2 * sw).toFixed(2)
          }));

          // X-axis projection dot & label
          ptsG.appendChild(el('circle', {
            cx: sx.toFixed(1), cy: oy.toFixed(1),
            r: Math.max(2, 3.4 * ps).toFixed(1),
            fill: colors.axis
          }));

          if (this.options.showLabels && Math.abs(r.x) > 1e-6) {
            const fontSize = fs(12);
            const boxW = Math.max(24, r.label.length * (fontSize * 0.65) + 12);
            const boxH = fontSize + 8;
            const ly = r.y < 0 ? oy - 18 : oy + 20;
            const rxBox = sx - boxW / 2;
            const ryBox = ly - boxH / 2;
            occupied.push({ x: rxBox, y: ryBox, w: boxW, h: boxH });

            ptsG.appendChild(el('rect', {
              x: rxBox.toFixed(1), y: ryBox.toFixed(1),
              width: boxW.toFixed(1), height: boxH.toFixed(1), rx: '5',
              fill: colors.labelBg, stroke: colors.axis, 'stroke-width': '1.2'
            }));
            ptsG.appendChild(el('text', {
              x: sx.toFixed(1), y: (ly + fontSize * 0.34).toFixed(1),
              fill: colors.axis, 'font-size': fontSize, 'font-weight': '700', 'text-anchor': 'middle'
            }, r.label));
          }
        });
        this.svg.appendChild(ptsG);
      }

      // 9. Step 3: Reserve & render Bold Area Badge on top in center of shaded region
      let areaBadgeEl = null;
      if (this.step === 3 && this.options.showLabels && bestRegionCentroid) {
        const [bx, by] = toScreen(bestRegionCentroid.x, bestRegionCentroid.y);
        const fontSize = fs(17);
        const textStr = `S = ${areaBadgeText}`;
        const boxW = Math.max(66, textStr.length * (fontSize * 0.6) + 22);
        const boxH = fontSize + 14;
        occupied.push({ x: bx - boxW / 2, y: by - boxH / 2, w: boxW, h: boxH });

        const badgeG = el('g');
        badgeG.appendChild(el('rect', {
          x: (bx - boxW / 2).toFixed(1), y: (by - boxH / 2).toFixed(1),
          width: boxW.toFixed(1), height: boxH.toFixed(1), rx: '10',
          fill: colors.answer, stroke: '#ffffff', 'stroke-width': '2.4'
        }));
        badgeG.appendChild(el('text', {
          x: bx.toFixed(1), y: (by + fontSize * 0.35).toFixed(1),
          fill: '#ffffff', 'font-size': fontSize, 'font-weight': '800', 'text-anchor': 'middle'
        }, textStr));
        areaBadgeEl = badgeG;
      }

      // 10. Collision-free curve labels y = f(x) and y = g(x)
      if (this.options.showLabels) {
        this._renderCurveLabels(size, colors, toScreen, fs, occupied, isFree);
      }

      if (areaBadgeEl) {
        this.svg.appendChild(areaBadgeEl);
      }
    }

    _renderCurveLabels(size, colors, toScreen, fs, occupied, isFree) {
      const { a, b, fFn, gFn } = this.analysis;
      const { xMin, xMax } = this.view;
      const [, oy] = toScreen(0, 0);

      const placeLabel = (fn, text, color, xCandidates, offsets) => {
        const fontSize = fs(13);
        const pillW = 76;
        const pillH = fontSize + 12;

        for (let i = 0; i < xCandidates.length; i++) {
          const cx = xCandidates[i];
          const cy = fn(cx);
          if (!Number.isFinite(cy)) continue;
          const [sx, sy] = toScreen(cx, cy);
          if (sx < 18 || sx > size.w - 18 || sy < 18 || sy > size.h - 18) continue;

          for (let j = 0; j < offsets.length; j++) {
            const [oxOff, oyOff] = offsets[j];
            const box = { x: sx + oxOff, y: sy + oyOff, w: pillW, h: pillH };
            // Avoid sitting right on top of Ox axis line
            if (Math.abs(box.y + box.h / 2 - oy) < 16) continue;
            if (!isFree(box)) continue;

            occupied.push(box);
            const g = el('g', { 'pointer-events': 'none' });
            g.appendChild(el('rect', {
              x: box.x.toFixed(1), y: box.y.toFixed(1), width: pillW, height: pillH, rx: '7',
              fill: colors.labelBg, stroke: color, 'stroke-width': '1.5'
            }));
            g.appendChild(el('text', {
              x: (box.x + pillW / 2).toFixed(1), y: (box.y + pillH / 2 + fontSize * 0.34).toFixed(1),
              fill: color, 'font-size': fontSize, 'font-style': 'italic', 'font-weight': '700',
              'font-family': 'Georgia, serif', 'text-anchor': 'middle'
            }, text));
            this.svg.appendChild(g);
            return;
          }
        }
      };

      const offsets = [
        [12, -32],
        [-88, -32],
        [12, 12],
        [-88, 12]
      ];

      placeLabel(fFn, 'y = f(x)', colors.primary, [
        a - (a - xMin) * 0.28,
        b + (xMax - b) * 0.16,
        a - (a - xMin) * 0.12,
        b + (xMax - b) * 0.30,
        a + (b - a) * 0.20
      ], offsets);

      placeLabel(gFn, 'y = g(x)', colors.secondary, [
        b + (xMax - b) * 0.26,
        b + (xMax - b) * 0.45,
        a - (a - xMin) * 0.36,
        b + (xMax - b) * 0.14,
        a + (b - a) * 0.72
      ], offsets);
    }

    async exportPNG(annotationCanvas, filename = 'dien-tich-hai-do-thi.png') {
      const size = this._getSize();
      const scale = 2;

      if (this.options.transparentBg) {
        this.render(true);
      }

      const clone = this.svg.cloneNode(true);
      clone.setAttribute('width', String(size.w));
      clone.setAttribute('height', String(size.h));

      if (this.options.transparentBg) {
        this.render(false);
      }

      const svgStr = new XMLSerializer().serializeToString(clone);
      const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);

      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = size.w * scale;
          canvas.height = size.h * scale;
          const ctx = canvas.getContext('2d');
          ctx.scale(scale, scale);
          ctx.drawImage(img, 0, 0, size.w, size.h);

          if (annotationCanvas && annotationCanvas.width > 0 && annotationCanvas.height > 0) {
            const svgRect = this.svg.getBoundingClientRect();
            const annRect = annotationCanvas.getBoundingClientRect();
            const offsetX = svgRect.left - annRect.left;
            const offsetY = svgRect.top - annRect.top;
            const dpr = annotationCanvas.width / Math.max(1, annRect.width);
            ctx.drawImage(
              annotationCanvas,
              offsetX * dpr, offsetY * dpr,
              svgRect.width * dpr, svgRect.height * dpr,
              0, 0, size.w, size.h
            );
          }

          URL.revokeObjectURL(url);
          const a = document.createElement('a');
          a.download = filename;
          a.href = canvas.toDataURL('image/png');
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          resolve();
        };
        img.onerror = (err) => {
          URL.revokeObjectURL(url);
          reject(err);
        };
        img.src = url;
      });
    }
  }

  global.TwoCurvesGraphRenderer = TwoCurvesGraphRenderer;
})(window);
