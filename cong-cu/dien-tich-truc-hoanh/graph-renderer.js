/**
 * graph-renderer.js
 * Crisp SVG coordinate system & shaded area renderer with:
 * - Dynamic pan & zoom + auto-fit Home reset
 * - Step-synced region colors (neutral gray at Step 0; warm amber + / cool blue - at Steps 1 & 2)
 * - Dashed boundary lines at a, b and interior roots
 * - Bold burgundy curve with soft halo + smartly placed y = f(x) label
 * - High-DPI PNG export (combining SVG + optional freehand annotation canvas)
 */
(function (global) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const key in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, key)) {
          node.setAttribute(key, String(attrs[key]));
        }
      }
    }
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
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

  class GraphRenderer {
    constructor(svgElement) {
      this.svg = svgElement;
      this.analysis = null;
      this.step = 0;
      this.hoveredInterval = -1;
      this.options = {
        showGrid: true,
        showTicks: true,
        showLabels: true,
        showSigns: true
      };

      // World viewport bounds
      this.view = { xMin: -2, xMax: 5, yMin: -2, yMax: 4 };
      this.defaultView = { ...this.view };

      this._isPanning = false;
      this._panStart = null;
      this._onHoverChange = null;

      this._bindInteractions();
    }

    setHoverCallback(cb) {
      this._onHoverChange = cb;
    }

    setHoveredInterval(idx) {
      if (this.hoveredInterval === idx) return;
      this.hoveredInterval = idx;
      const paths = this.svg.querySelectorAll('.shaded-region');
      paths.forEach((p) => {
        const pIdx = Number(p.getAttribute('data-interval-idx'));
        p.classList.toggle('is-hovered', pIdx === idx);
      });
    }

    setOptions(opts) {
      this.options = { ...this.options, ...opts };
      this.render();
    }

    setStep(step) {
      this.step = step;
      this.render();
    }

    setAnalysis(analysis, resetViewport = true) {
      this.analysis = analysis;
      if (resetViewport) {
        this.computeDefaultView();
        this.view = { ...this.defaultView };
      }
      this.render();
    }

    resetView() {
      this.view = { ...this.defaultView };
      this.render();
    }

    computeDefaultView() {
      if (!this.analysis) return;
      const { a, b, fn } = this.analysis;
      const spanX = Math.max(2, b - a);
      const padX = Math.max(1.4, spanX * 0.45);
      let xMin = Math.min(a - padX, -0.9);
      let xMax = Math.max(b + padX, 0.9);

      // Sample y values across [a - 0.25*spanX, b + 0.25*spanX]
      let minY = 0;
      let maxY = 0;
      const sampleMin = a - spanX * 0.2;
      const sampleMax = b + spanX * 0.2;
      const steps = 160;
      for (let i = 0; i <= steps; i++) {
        const x = sampleMin + ((sampleMax - sampleMin) * i) / steps;
        const y = fn(x);
        if (Number.isFinite(y) && Math.abs(y) < 1e4) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }

      // Ensure sensible vertical span
      const spanY = Math.max(2.6, maxY - minY);
      const padY = Math.max(0.9, spanY * 0.28);
      let yMin = Math.min(minY - padY, -0.8);
      let yMax = Math.max(maxY + padY, 0.8);

      // Adjust aspect ratio gently so units look natural
      const rect = this.svg.getBoundingClientRect();
      const w = rect.width || 720;
      const h = rect.height || 520;
      const aspect = w / Math.max(200, h);

      const curW = xMax - xMin;
      const curH = yMax - yMin;
      const targetRatio = aspect;
      const curRatio = curW / curH;

      if (curRatio < targetRatio * 0.72) {
        const neededW = curH * targetRatio * 0.85;
        const extra = (neededW - curW) / 2;
        xMin -= extra;
        xMax += extra;
      } else if (curRatio > targetRatio * 1.6) {
        const neededH = curW / (targetRatio * 1.25);
        const extra = (neededH - curH) / 2;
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
      const sx = ((x - xMin) / (xMax - xMin)) * size.w;
      const sy = size.h - ((y - yMin) / (yMax - yMin)) * size.h;
      return [sx, sy];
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
        this._panStart = {
          clientX: e.clientX,
          clientY: e.clientY,
          view: { ...this.view }
        };
      });

      this.svg.addEventListener('pointermove', (e) => {
        if (!this._isPanning || !this._panStart) return;
        const size = this._getSize();
        const dxPx = e.clientX - this._panStart.clientX;
        const dyPx = e.clientY - this._panStart.clientY;
        const v0 = this._panStart.view;
        const dxWorld = (dxPx / size.w) * (v0.xMax - v0.xMin);
        const dyWorld = (dyPx / size.h) * (v0.yMax - v0.yMin);

        this.view = {
          xMin: v0.xMin - dxWorld,
          xMax: v0.xMax - dxWorld,
          yMin: v0.yMin + dyWorld,
          yMax: v0.yMax + dyWorld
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
      const get = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
      return {
        brand: get('--brand', '#7a1026'),
        brandGlow: get('--brand-glow', 'rgba(122, 16, 38, 0.22)'),
        bg: get('--graph-bg', '#ffffff'),
        grid: get('--graph-grid', '#eceff4'),
        axis: get('--graph-axis', '#334155'),
        tickText: get('--graph-tick-text', '#475569'),
        dash: get('--graph-dash', '#64748b'),
        labelBg: get('--graph-label-bg', '#ffffff'),
        neutralFill: get('--region-neutral-fill', 'rgba(148, 163, 184, 0.42)'),
        neutralStroke: get('--region-neutral-stroke', 'rgba(100, 116, 139, 0.55)'),
        posFill: get('--region-pos-fill', 'rgba(217, 155, 38, 0.44)'),
        posStroke: get('--region-pos-stroke', '#b47b11'),
        posBadgeBg: get('--region-pos-badge-bg', '#fef3c7'),
        posBadgeText: get('--region-pos-badge-text', '#92400e'),
        negFill: get('--region-neg-fill', 'rgba(37, 99, 235, 0.30)'),
        negStroke: get('--region-neg-stroke', '#1d4ed8'),
        negBadgeBg: get('--region-neg-badge-bg', '#dbeafe'),
        negBadgeText: get('--region-neg-badge-text', '#1e40af')
      };
    }

    render() {
      if (!this.analysis) return;
      const size = this._getSize();
      const colors = this._readThemeColors();
      const { xMin, xMax, yMin, yMax } = this.view;
      const { a, b, fn, intervals, splitRoots } = this.analysis;
      const toScreen = (x, y) => this._toScreen(x, y, size);

      this.svg.setAttribute('viewBox', `0 0 ${size.w} ${size.h}`);
      this.svg.innerHTML = '';

      // 1. Defs (arrowheads & hatch pattern)
      const defs = el('defs');
      const markerX = el('marker', {
        id: 'axis-arrow',
        viewBox: '0 0 10 10',
        refX: '8.5',
        refY: '5',
        markerWidth: '7',
        markerHeight: '7',
        orient: 'auto-start-reverse'
      });
      markerX.appendChild(el('path', { d: 'M 0 1.2 L 9 5 L 0 8.8 z', fill: colors.axis }));
      defs.appendChild(markerX);

      // Subtle diagonal stripe pattern for Step 0 neutral shading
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
        stroke: colors.neutralStroke,
        'stroke-width': '1.2',
        'stroke-opacity': '0.32'
      }));
      defs.appendChild(hatch);
      this.svg.appendChild(defs);

      // 2. Opaque background
      this.svg.appendChild(el('rect', {
        x: 0, y: 0, width: size.w, height: size.h,
        fill: colors.bg
      }));

      const stepX = niceStep(xMax - xMin, Math.round(size.w / 72));
      const stepY = niceStep(yMax - yMin, Math.round(size.h / 68));

      // 3. Grid lines
      if (this.options.showGrid) {
        const gridGroup = el('g', { class: 'layer-grid' });
        const startX = Math.ceil(xMin / stepX) * stepX;
        for (let gx = startX; gx <= xMax + 1e-9; gx += stepX) {
          if (Math.abs(gx) < 1e-9) continue;
          const [sx] = toScreen(gx, 0);
          gridGroup.appendChild(el('line', {
            x1: sx.toFixed(1), y1: 0, x2: sx.toFixed(1), y2: size.h,
            stroke: colors.grid, 'stroke-width': '1'
          }));
        }
        const startY = Math.ceil(yMin / stepY) * stepY;
        for (let gy = startY; gy <= yMax + 1e-9; gy += stepY) {
          if (Math.abs(gy) < 1e-9) continue;
          const [, sy] = toScreen(0, gy);
          gridGroup.appendChild(el('line', {
            x1: 0, y1: sy.toFixed(1), x2: size.w, y2: sy.toFixed(1),
            stroke: colors.grid, 'stroke-width': '1'
          }));
        }
        this.svg.appendChild(gridGroup);
      }

      // 4. Shaded area regions per sub-interval
      const regionsGroup = el('g', { class: 'layer-regions' });
      const signBadges = [];
      const [, axisY0] = toScreen(0, 0);

      intervals.forEach((seg, idx) => {
        const samples = Math.max(48, Math.round(((seg.end - seg.start) / (xMax - xMin)) * 220));
        const pts = [];
        const [sxStart] = toScreen(seg.start, 0);
        const [sxEnd] = toScreen(seg.end, 0);

        pts.push(`M ${sxStart.toFixed(2)} ${axisY0.toFixed(2)}`);

        let areaCentroidX = 0;
        let areaCentroidY = 0;
        let weightSum = 0;

        for (let i = 0; i <= samples; i++) {
          const x = seg.start + ((seg.end - seg.start) * i) / samples;
          const y = fn(x);
          if (!Number.isFinite(y)) continue;
          const [sx, sy] = toScreen(x, y);
          pts.push(`L ${sx.toFixed(2)} ${sy.toFixed(2)}`);

          const w = Math.abs(y);
          areaCentroidX += x * w;
          areaCentroidY += (y * 0.48) * w;
          weightSum += w;
        }

        pts.push(`L ${sxEnd.toFixed(2)} ${axisY0.toFixed(2)} Z`);

        const isStepColor = this.step >= 1;
        const fill = !isStepColor
          ? 'url(#neutral-hatch)'
          : (seg.sign > 0 ? colors.posFill : colors.negFill);
        const stroke = !isStepColor
          ? colors.neutralStroke
          : (seg.sign > 0 ? colors.posStroke : colors.negStroke);

        const path = el('path', {
          d: pts.join(' '),
          fill,
          stroke,
          'stroke-width': isStepColor ? '1.3' : '1',
          'stroke-opacity': '0.65',
          class: `shaded-region${this.hoveredInterval === idx ? ' is-hovered' : ''}`,
          'data-interval-idx': idx
        });

        path.addEventListener('pointerenter', () => {
          this.setHoveredInterval(idx);
          if (this._onHoverChange) this._onHoverChange(idx);
        });
        path.addEventListener('pointerleave', () => {
          this.setHoveredInterval(-1);
          if (this._onHoverChange) this._onHoverChange(-1);
        });

        regionsGroup.appendChild(path);

        if (isStepColor && this.options.showSigns && weightSum > 1e-4) {
          const cx = areaCentroidX / weightSum;
          const cy = areaCentroidY / weightSum;
          const [bx, by] = toScreen(cx, cy);
          const spanPx = Math.abs(sxEnd - sxStart);
          if (spanPx >= 26) {
            signBadges.push({ bx, by, sign: seg.sign });
          }
        }
      });
      this.svg.appendChild(regionsGroup);

      // 5. Dashed vertical lines at a, b, and interior roots
      const dashGroup = el('g', { class: 'layer-boundaries' });
      const drawBoundary = (xVal, isEndpoint) => {
        const yVal = fn(xVal);
        const [sx, sy0] = toScreen(xVal, 0);
        const [, syCurve] = toScreen(xVal, Number.isFinite(yVal) ? yVal : 0);

        if (isEndpoint && Math.abs(syCurve - sy0) > 2) {
          dashGroup.appendChild(el('line', {
            x1: sx.toFixed(1),
            y1: sy0.toFixed(1),
            x2: sx.toFixed(1),
            y2: syCurve.toFixed(1),
            stroke: colors.dash,
            'stroke-width': '1.8',
            'stroke-dasharray': '5 4'
          }));
        } else if (!isEndpoint) {
          // Subtle short vertical guide around root
          dashGroup.appendChild(el('line', {
            x1: sx.toFixed(1),
            y1: (sy0 - 26).toFixed(1),
            x2: sx.toFixed(1),
            y2: (sy0 + 26).toFixed(1),
            stroke: colors.dash,
            'stroke-width': '1.4',
            'stroke-dasharray': '4 4',
            'stroke-opacity': '0.75'
          }));
        }
      };

      drawBoundary(a, true);
      drawBoundary(b, true);
      splitRoots.forEach((r) => drawBoundary(r, false));
      this.svg.appendChild(dashGroup);

      // 6. Coordinate Axes (Ox, Oy) + Ticks + Labels
      const axesGroup = el('g', { class: 'layer-axes' });
      const [ox, oy] = toScreen(0, 0);
      const axisPad = 14;

      // X-axis
      if (oy >= -20 && oy <= size.h + 20) {
        axesGroup.appendChild(el('line', {
          x1: axisPad, y1: oy.toFixed(1),
          x2: size.w - axisPad, y2: oy.toFixed(1),
          stroke: colors.axis, 'stroke-width': '1.8',
          'marker-end': 'url(#axis-arrow)'
        }));
        axesGroup.appendChild(el('text', {
          x: (size.w - axisPad - 2).toFixed(1),
          y: Math.min(size.h - 10, oy + 20).toFixed(1),
          fill: colors.axis,
          'font-size': '15',
          'font-style': 'italic',
          'font-weight': '700',
          'font-family': 'Georgia, "Times New Roman", serif',
          'text-anchor': 'end'
        }, 'x'));
      }

      // Y-axis
      if (ox >= -20 && ox <= size.w + 20) {
        axesGroup.appendChild(el('line', {
          x1: ox.toFixed(1), y1: size.h - axisPad,
          x2: ox.toFixed(1), y2: axisPad,
          stroke: colors.axis, 'stroke-width': '1.8',
          'marker-end': 'url(#axis-arrow)'
        }));
        axesGroup.appendChild(el('text', {
          x: Math.max(12, ox - 16).toFixed(1),
          y: (axisPad + 12).toFixed(1),
          fill: colors.axis,
          'font-size': '15',
          'font-style': 'italic',
          'font-weight': '700',
          'font-family': 'Georgia, "Times New Roman", serif',
          'text-anchor': 'end'
        }, 'y'));
      }

      // Origin O
      if (ox > 16 && ox < size.w - 16 && oy > 16 && oy < size.h - 16) {
        axesGroup.appendChild(el('text', {
          x: (ox - 10).toFixed(1),
          y: (oy + 18).toFixed(1),
          fill: colors.axis,
          'font-size': '14',
          'font-style': 'italic',
          'font-weight': '600',
          'font-family': 'Georgia, "Times New Roman", serif',
          'text-anchor': 'end'
        }, 'O'));
      }

      // Special x-values (a, b, roots) so regular ticks don't collide with them
      const specialXs = [a, b, ...splitRoots];
      const isNearSpecialX = (val) => specialXs.some((sxVal) => Math.abs(sxVal - val) < stepX * 0.35);

      if (this.options.showTicks) {
        const tickLen = 4.5;
        // X ticks
        if (oy >= 0 && oy <= size.h) {
          const startX = Math.ceil(xMin / stepX) * stepX;
          for (let gx = startX; gx <= xMax + 1e-9; gx += stepX) {
            if (Math.abs(gx) < 1e-9) continue;
            const [sx] = toScreen(gx, 0);
            if (sx < 26 || sx > size.w - 28) continue;
            axesGroup.appendChild(el('line', {
              x1: sx.toFixed(1), y1: (oy - tickLen).toFixed(1),
              x2: sx.toFixed(1), y2: (oy + tickLen).toFixed(1),
              stroke: colors.axis, 'stroke-width': '1.3'
            }));
            if (!(this.options.showLabels && isNearSpecialX(gx))) {
              axesGroup.appendChild(el('text', {
                x: sx.toFixed(1),
                y: (oy + 19).toFixed(1),
                fill: colors.tickText,
                'font-size': '12',
                'font-weight': '500',
                'text-anchor': 'middle'
              }, global.MathEngine.formatNum(gx)));
            }
          }
        }
        // Y ticks
        if (ox >= 0 && ox <= size.w) {
          const startY = Math.ceil(yMin / stepY) * stepY;
          for (let gy = startY; gy <= yMax + 1e-9; gy += stepY) {
            if (Math.abs(gy) < 1e-9) continue;
            const [, sy] = toScreen(0, gy);
            if (sy < 26 || sy > size.h - 24) continue;
            axesGroup.appendChild(el('line', {
              x1: (ox - tickLen).toFixed(1), y1: sy.toFixed(1),
              x2: (ox + tickLen).toFixed(1), y2: sy.toFixed(1),
              stroke: colors.axis, 'stroke-width': '1.3'
            }));
            axesGroup.appendChild(el('text', {
              x: (ox - 10).toFixed(1),
              y: (sy + 4).toFixed(1),
              fill: colors.tickText,
              'font-size': '12',
              'font-weight': '500',
              'text-anchor': 'end'
            }, global.MathEngine.formatNum(gy)));
          }
        }
      }
      this.svg.appendChild(axesGroup);

      // 7. Function Curve y = f(x) (burgundy with soft outer halo)
      const curveGroup = el('g', { class: 'layer-curve' });
      const curveSamples = Math.max(320, Math.round(size.w * 0.75));
      const segments = [];
      let currentSeg = [];

      for (let i = 0; i <= curveSamples; i++) {
        const x = xMin + ((xMax - xMin) * i) / curveSamples;
        const y = fn(x);
        if (!Number.isFinite(y) || y < yMin - (yMax - yMin) * 2 || y > yMax + (yMax - yMin) * 2) {
          if (currentSeg.length > 1) segments.push(currentSeg);
          currentSeg = [];
          continue;
        }
        const [sx, sy] = toScreen(x, y);
        currentSeg.push(`${sx.toFixed(2)} ${sy.toFixed(2)}`);
      }
      if (currentSeg.length > 1) segments.push(currentSeg);

      const dCurve = segments.map((seg) => `M ${seg.join(' L ')}`).join(' ');

      if (dCurve) {
        // Outer halo
        curveGroup.appendChild(el('path', {
          d: dCurve,
          fill: 'none',
          stroke: colors.brandGlow,
          'stroke-width': '9',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round'
        }));
        // Main crisp burgundy stroke
        curveGroup.appendChild(el('path', {
          d: dCurve,
          fill: 'none',
          stroke: colors.brand,
          'stroke-width': '3.1',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round'
        }));
      }
      this.svg.appendChild(curveGroup);

      // 8. Sign badges (+ / −) on shaded regions (Steps 1 & 2)
      if (signBadges.length > 0) {
        const badgeGroup = el('g', { class: 'layer-sign-badges', 'pointer-events': 'none' });
        signBadges.forEach(({ bx, by, sign }) => {
          const isPos = sign > 0;
          badgeGroup.appendChild(el('circle', {
            cx: bx.toFixed(1),
            cy: by.toFixed(1),
            r: '13',
            fill: isPos ? colors.posBadgeBg : colors.negBadgeBg,
            stroke: isPos ? colors.posStroke : colors.negStroke,
            'stroke-width': '1.4'
          }));
          badgeGroup.appendChild(el('text', {
            x: bx.toFixed(1),
            y: (by + 5).toFixed(1),
            fill: isPos ? colors.posBadgeText : colors.negBadgeText,
            'font-size': '16',
            'font-weight': '700',
            'text-anchor': 'middle'
          }, isPos ? '+' : '−'));
        });
        this.svg.appendChild(badgeGroup);
      }

      // 9. Boundary & Root Dots + Highlighted Labels on Ox
      const pointsGroup = el('g', { class: 'layer-points' });
      const drawXMarker = (xVal, isRoot) => {
        const [sx, sy0] = toScreen(xVal, 0);
        const yCurve = fn(xVal);
        const [, syCurve] = toScreen(xVal, Number.isFinite(yCurve) ? yCurve : 0);

        // Dot on curve for endpoints
        if (!isRoot && Number.isFinite(yCurve)) {
          pointsGroup.appendChild(el('circle', {
            cx: sx.toFixed(1),
            cy: syCurve.toFixed(1),
            r: '4.2',
            fill: colors.labelBg,
            stroke: colors.brand,
            'stroke-width': '2.2'
          }));
        }

        // Dot on Ox
        pointsGroup.appendChild(el('circle', {
          cx: sx.toFixed(1),
          cy: sy0.toFixed(1),
          r: isRoot ? '4.8' : '3.6',
          fill: isRoot ? colors.brand : colors.axis,
          stroke: colors.labelBg,
          'stroke-width': '1.8'
        }));

        if (this.options.showLabels) {
          const labelStr = global.MathEngine.formatNum(xVal);
          // Place label below Ox unless curve is immediately below at endpoint
          const placeAbove = !isRoot && Number.isFinite(yCurve) && yCurve < 0;
          const labelY = placeAbove ? sy0 - 15 : sy0 + 21;
          const boxW = Math.max(22, labelStr.length * 8.5 + 10);

          pointsGroup.appendChild(el('rect', {
            x: (sx - boxW / 2).toFixed(1),
            y: (labelY - 13).toFixed(1),
            width: boxW.toFixed(1),
            height: '18',
            rx: '5',
            fill: colors.labelBg,
            stroke: isRoot ? colors.brand : colors.dash,
            'stroke-width': isRoot ? '1.3' : '1'
          }));
          pointsGroup.appendChild(el('text', {
            x: sx.toFixed(1),
            y: labelY.toFixed(1),
            fill: isRoot ? colors.brand : colors.axis,
            'font-size': '12.5',
            'font-weight': '700',
            'text-anchor': 'middle'
          }, labelStr));
        }
      };

      drawXMarker(a, false);
      drawXMarker(b, false);
      splitRoots.forEach((r) => drawXMarker(r, true));
      this.svg.appendChild(pointsGroup);

      // 10. Bordered y = f(x) label pill near curve
      if (this.options.showLabels) {
        this._renderFunctionLabel(size, colors, toScreen);
      }
    }

    _renderFunctionLabel(size, colors, toScreen) {
      const { a, b, fn } = this.analysis;
      const { xMin, xMax, yMin, yMax } = this.view;
      const [, oy] = toScreen(0, 0);
      const pillW = 76;
      const pillH = 28;

      // Sample candidate points along the visible curve and pick one cleanly away from axes and edges
      const candidates = [
        b + (xMax - b) * 0.22,
        b - (b - a) * 0.08,
        a + (b - a) * 0.5,
        a + (b - a) * 0.22,
        a - (a - xMin) * 0.22,
        b + (xMax - b) * 0.45
      ];

      let best = null;
      let bestScore = -Infinity;

      for (let i = 0; i < candidates.length; i++) {
        const cx = candidates[i];
        const cy = fn(cx);
        if (!Number.isFinite(cy)) continue;
        const [sx, sy] = toScreen(cx, cy);
        if (sx < 36 || sx > size.w - pillW - 24 || sy < 44 || sy > size.h - 44) continue;

        // Prefer positions further from the x-axis so pill never collides with x-axis tick badges
        const distFromXAxis = Math.abs(sy - oy);
        const score = distFromXAxis - i * 8;
        if (score > bestScore) {
          bestScore = score;
          best = { sx, sy, cy };
        }
      }

      if (!best) {
        const cx = (a + b) * 0.5;
        const cy = Number.isFinite(fn(cx)) ? fn(cx) : 0;
        const [sx, sy] = toScreen(cx, cy);
        best = { sx, sy, cy };
      }

      let px = Math.min(size.w - pillW - 14, Math.max(14, best.sx + 10));
      // Offset away from the x-axis: if curve is above Ox, place pill above curve; if below, place below
      let py = best.cy >= 0 ? best.sy - pillH - 10 : best.sy + 12;
      if (Math.abs(py + pillH / 2 - oy) < 28) {
        py = oy - pillH - 22;
      }
      py = Math.min(size.h - pillH - 14, Math.max(14, py));

      const g = el('g', { class: 'layer-fn-label', 'pointer-events': 'none' });
      g.appendChild(el('rect', {
        x: px.toFixed(1),
        y: py.toFixed(1),
        width: pillW,
        height: pillH,
        rx: '8',
        fill: colors.labelBg,
        stroke: colors.brand,
        'stroke-width': '1.5'
      }));
      g.appendChild(el('text', {
        x: (px + pillW / 2).toFixed(1),
        y: (py + 19).toFixed(1),
        fill: colors.brand,
        'font-size': '14',
        'font-style': 'italic',
        'font-weight': '700',
        'font-family': 'Georgia, "Times New Roman", serif',
        'text-anchor': 'middle'
      }, 'y = f(x)'));

      this.svg.appendChild(g);
    }

    /**
     * Export the current SVG graph (and optional annotation overlay) as a crisp 2x PNG.
     */
    async exportPNG(annotationCanvas, filename = 'dien-tich-truc-hoanh.png') {
      const size = this._getSize();
      const scale = 2;
      const clone = this.svg.cloneNode(true);
      clone.setAttribute('width', String(size.w));
      clone.setAttribute('height', String(size.h));

      const serializer = new XMLSerializer();
      const svgString = serializer.serializeToString(clone);
      const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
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

          // Composite any freehand strokes over the graph area
          if (annotationCanvas && annotationCanvas.width > 0 && annotationCanvas.height > 0) {
            const svgRect = this.svg.getBoundingClientRect();
            const annRect = annotationCanvas.getBoundingClientRect();
            const offsetX = svgRect.left - annRect.left;
            const offsetY = svgRect.top - annRect.top;
            const dpr = annotationCanvas.width / Math.max(1, annRect.width);
            ctx.drawImage(
              annotationCanvas,
              offsetX * dpr,
              offsetY * dpr,
              svgRect.width * dpr,
              svgRect.height * dpr,
              0,
              0,
              size.w,
              size.h
            );
          }

          URL.revokeObjectURL(url);
          const pngUrl = canvas.toDataURL('image/png');
          const link = document.createElement('a');
          link.download = filename;
          link.href = pngUrl;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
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

  global.GraphRenderer = GraphRenderer;
})(window);
