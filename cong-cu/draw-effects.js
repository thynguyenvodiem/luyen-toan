/**
 * draw-effects.js
 * Shared upgrade for #draw-toolbar & #annotation-canvas across all Vọc Toán tools:
 *  - "Laser": glowing laser pointer dot with smooth fading comet trail (works on hover & drag)
 *  - "Tự xóa": disappearing ink pen that stays opaque while drawing, then smoothly fades away right after lifting the pen
 */
(function () {
  'use strict';

  function initDrawEffects() {
    const toolbar = document.getElementById('draw-toolbar');
    const annoCanvas = document.getElementById('annotation-canvas');
    if (!toolbar || !annoCanvas || toolbar.dataset.drawEffectsReady === '1') return;
    toolbar.dataset.drawEffectsReady = '1';

    // Position floating draw toolbar neatly at top-center (away from main 3D figure/graph & bottom slider)
    // and make it draggable via a subtle grip handle
    toolbar.style.top = '10px';
    toolbar.style.bottom = 'auto';
    toolbar.style.left = '50%';
    toolbar.style.transform = 'translateX(-50%)';
    toolbar.style.padding = '5px 10px';
    toolbar.style.maxWidth = '96vw';
    toolbar.style.overflowX = 'auto';
    toolbar.style.backdropFilter = 'blur(8px)';
    toolbar.querySelectorAll('.draw-tool-btn').forEach((b) => {
      b.style.whiteSpace = 'nowrap';
      b.style.flexShrink = '0';
    });

    // Add drag grip handle so teacher can drag toolbar anywhere if needed
    const grip = document.createElement('span');
    grip.title = 'Kéo để di chuyển thanh bút';
    grip.setAttribute('aria-hidden', 'true');
    grip.textContent = '⋮⋮';
    grip.style.cssText =
      'cursor:grab;user-select:none;color:#94a3b8;font-size:13px;font-weight:700;padding:0 4px 0 2px;letter-spacing:-1px;flex-shrink:0;touch-action:none;';
    toolbar.insertBefore(grip, toolbar.firstChild);

    let dragBar = null;
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const rect = toolbar.getBoundingClientRect();
      const parentRect = toolbar.offsetParent
        ? toolbar.offsetParent.getBoundingClientRect()
        : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
      // Switch from centered transform to explicit left/top coordinates
      toolbar.style.transform = 'none';
      toolbar.style.left = `${rect.left - parentRect.left}px`;
      toolbar.style.top = `${rect.top - parentRect.top}px`;
      dragBar = {
        startX: e.clientX,
        startY: e.clientY,
        origLeft: rect.left - parentRect.left,
        origTop: rect.top - parentRect.top,
        maxLeft: Math.max(8, parentRect.width - rect.width - 8),
        maxTop: Math.max(8, parentRect.height - rect.height - 8)
      };
      grip.style.cursor = 'grabbing';
      try { grip.setPointerCapture(e.pointerId); } catch (_) {}
    });
    grip.addEventListener('pointermove', (e) => {
      if (!dragBar) return;
      const nx = Math.max(8, Math.min(dragBar.maxLeft, dragBar.origLeft + (e.clientX - dragBar.startX)));
      const ny = Math.max(8, Math.min(dragBar.maxTop, dragBar.origTop + (e.clientY - dragBar.startY)));
      toolbar.style.left = `${nx}px`;
      toolbar.style.top = `${ny}px`;
    });
    const endBarDrag = () => {
      if (!dragBar) return;
      dragBar = null;
      grip.style.cursor = 'grab';
    };
    grip.addEventListener('pointerup', endBarDrag);
    grip.addEventListener('pointercancel', endBarDrag);

    const btnPen = document.getElementById('btn-draw-pen');
    const btnHi = document.getElementById('btn-draw-highlighter');
    const btnEraser = document.getElementById('btn-draw-eraser');
    const btnClear = document.getElementById('btn-draw-clear');
    const btnClose = document.getElementById('btn-draw-close');

    // Create transparent ephemeral overlay canvas right above #annotation-canvas
    const fxCanvas = document.createElement('canvas');
    fxCanvas.id = 'annotation-fx-canvas';
    fxCanvas.setAttribute('aria-hidden', 'true');
    fxCanvas.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:21;';
    annoCanvas.insertAdjacentElement('afterend', fxCanvas);
    const fxCtx = fxCanvas.getContext('2d');

    // Inject "Tự xóa" (disappearing pen) and "Laser" buttons right after "Tẩy"
    const btnFade = document.createElement('button');
    btnFade.id = 'btn-draw-fade';
    btnFade.className = 'draw-tool-btn';
    btnFade.type = 'button';
    btnFade.textContent = 'Tự xóa';
    btnFade.title = 'Bút viết xong tự mờ và biến mất ngay';
    btnFade.style.whiteSpace = 'nowrap';
    btnFade.style.flexShrink = '0';

    const btnLaser = document.createElement('button');
    btnLaser.id = 'btn-draw-laser';
    btnLaser.className = 'draw-tool-btn';
    btnLaser.type = 'button';
    btnLaser.textContent = 'Laser';
    btnLaser.title = 'Con trỏ laser phát sáng có vệt mờ';
    btnLaser.style.whiteSpace = 'nowrap';
    btnLaser.style.flexShrink = '0';

    if (btnEraser && btnEraser.parentNode === toolbar) {
      btnEraser.insertAdjacentElement('afterend', btnLaser);
      btnEraser.insertAdjacentElement('afterend', btnFade);
    } else {
      toolbar.appendChild(btnFade);
      toolbar.appendChild(btnLaser);
    }

    let mode = null; // null (native pen/hi/eraser) | 'fade' | 'laser'
    let activeFadeStroke = null;
    const fadingStrokes = []; // { color, points: [{x,y}], fadeStart, fadeDur }
    const laserTrail = []; // { x, y, t }
    let laserHead = null; // { x, y, t }
    let rafId = null;

    function getActiveColor() {
      const act = toolbar.querySelector('.draw-color.is-active');
      return (act && act.getAttribute('data-color')) || '#dc2626';
    }

    function resizeFxCanvas() {
      const parent = annoCanvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      if (fxCanvas.width !== Math.round(w * dpr) || fxCanvas.height !== Math.round(h * dpr)) {
        fxCanvas.width = Math.round(w * dpr);
        fxCanvas.height = Math.round(h * dpr);
      }
      fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function setCustomMode(nextMode) {
      mode = nextMode;
      btnFade.classList.toggle('is-active', mode === 'fade');
      btnLaser.classList.toggle('is-active', mode === 'laser');
      if (mode) {
        if (btnPen) btnPen.classList.remove('is-active');
        if (btnHi) btnHi.classList.remove('is-active');
        if (btnEraser) btnEraser.classList.remove('is-active');
        annoCanvas.style.cursor = mode === 'laser' ? 'none' : 'crosshair';
      } else {
        annoCanvas.style.cursor = '';
        laserHead = null;
      }
    }

    btnFade.addEventListener('click', () => setCustomMode('fade'));
    btnLaser.addEventListener('click', () => setCustomMode('laser'));

    [btnPen, btnHi, btnEraser].forEach((b) => {
      if (b) b.addEventListener('click', () => setCustomMode(null));
    });

    function clearEphemeral() {
      activeFadeStroke = null;
      fadingStrokes.length = 0;
      laserTrail.length = 0;
      laserHead = null;
      resizeFxCanvas();
      fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
    }

    if (btnClear) btnClear.addEventListener('click', clearEphemeral);
    if (btnClose) btnClose.addEventListener('click', () => {
      clearEphemeral();
      setCustomMode(null);
    });

    function ensureAnimLoop() {
      if (rafId) return;
      rafId = requestAnimationFrame(renderFx);
    }

    function renderFx(now) {
      rafId = null;
      resizeFxCanvas();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = fxCanvas.width / dpr;
      const h = fxCanvas.height / dpr;
      fxCtx.clearRect(0, 0, w, h);

      let keepRunning = false;

      // 1. Active disappearing-pen stroke (being drawn right now)
      if (activeFadeStroke && activeFadeStroke.points.length > 0) {
        drawSmoothStroke(fxCtx, activeFadeStroke.points, activeFadeStroke.color, 3.2, 1);
        keepRunning = true;
      }

      // 2. Released disappearing-pen strokes (hold briefly then fade out smoothly)
      for (let i = fadingStrokes.length - 1; i >= 0; i--) {
        const st = fadingStrokes[i];
        let alpha = 1;
        if (now > st.fadeStart) {
          alpha = 1 - (now - st.fadeStart) / st.fadeDur;
        }
        if (alpha <= 0.01) {
          fadingStrokes.splice(i, 1);
          continue;
        }
        drawSmoothStroke(fxCtx, st.points, st.color, 3.2, Math.max(0, Math.min(1, alpha)));
        keepRunning = true;
      }

      // 3. Laser pointer comet trail + glowing laser dot
      const LASER_LIFE = 420; // ms
      while (laserTrail.length > 0 && now - laserTrail[0].t > LASER_LIFE) {
        laserTrail.shift();
      }

      if (laserTrail.length > 1) {
        const laserColor = mode === 'laser' ? '#ef4444' : '#ef4444';
        for (let i = 1; i < laserTrail.length; i++) {
          const p0 = laserTrail[i - 1];
          const p1 = laserTrail[i];
          const age = (now - p1.t) / LASER_LIFE;
          const life = Math.max(0, 1 - age);
          if (life <= 0.01) continue;

          // Outer glow tail
          fxCtx.save();
          fxCtx.beginPath();
          fxCtx.moveTo(p0.x, p0.y);
          fxCtx.lineTo(p1.x, p1.y);
          fxCtx.strokeStyle = `rgba(239, 68, 68, ${life * 0.35})`;
          fxCtx.lineWidth = 10 * life;
          fxCtx.lineCap = 'round';
          fxCtx.stroke();

          // Bright inner laser core
          fxCtx.beginPath();
          fxCtx.moveTo(p0.x, p0.y);
          fxCtx.lineTo(p1.x, p1.y);
          fxCtx.strokeStyle = `rgba(255, 110, 110, ${life * 0.92})`;
          fxCtx.lineWidth = 3.6 * life;
          fxCtx.lineCap = 'round';
          fxCtx.stroke();
          fxCtx.restore();
        }
        keepRunning = true;
      }

      if (mode === 'laser' && laserHead && now - laserHead.t < 2500) {
        const { x, y } = laserHead;
        fxCtx.save();
        const grad = fxCtx.createRadialGradient(x, y, 1, x, y, 15);
        grad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
        grad.addColorStop(0.28, 'rgba(239, 68, 68, 0.95)');
        grad.addColorStop(0.65, 'rgba(239, 68, 68, 0.32)');
        grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
        fxCtx.fillStyle = grad;
        fxCtx.beginPath();
        fxCtx.arc(x, y, 15, 0, Math.PI * 2);
        fxCtx.fill();

        fxCtx.beginPath();
        fxCtx.arc(x, y, 3.6, 0, Math.PI * 2);
        fxCtx.fillStyle = '#ffffff';
        fxCtx.fill();
        fxCtx.restore();
        if (laserTrail.length > 0) keepRunning = true;
      }

      if (keepRunning) {
        rafId = requestAnimationFrame(renderFx);
      }
    }

    function drawSmoothStroke(ctx, pts, color, width, alpha) {
      if (!pts || pts.length === 0) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, width * 0.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) * 0.5;
        const my = (pts[i].y + pts[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
      ctx.restore();
    }

    function getLocalPos(e) {
      const rect = annoCanvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    // Capture-phase interception on #annotation-canvas so native pen never draws permanent ink in Laser / Tự xóa modes
    annoCanvas.addEventListener(
      'pointerdown',
      (e) => {
        if (!mode || !annoCanvas.classList.contains('is-drawing')) return;
        e.stopImmediatePropagation();
        const pt = getLocalPos(e);
        const now = performance.now();

        if (mode === 'laser') {
          try { annoCanvas.setPointerCapture(e.pointerId); } catch (_) {}
          laserHead = { x: pt.x, y: pt.y, t: now };
          laserTrail.push({ x: pt.x, y: pt.y, t: now });
          ensureAnimLoop();
        } else if (mode === 'fade') {
          try { annoCanvas.setPointerCapture(e.pointerId); } catch (_) {}
          activeFadeStroke = {
            color: getActiveColor(),
            points: [pt]
          };
          ensureAnimLoop();
        }
      },
      true
    );

    annoCanvas.addEventListener(
      'pointermove',
      (e) => {
        if (!mode || !annoCanvas.classList.contains('is-drawing')) return;
        e.stopImmediatePropagation();
        const pt = getLocalPos(e);
        const now = performance.now();

        if (mode === 'laser') {
          laserHead = { x: pt.x, y: pt.y, t: now };
          laserTrail.push({ x: pt.x, y: pt.y, t: now });
          if (laserTrail.length > 60) laserTrail.shift();
          ensureAnimLoop();
        } else if (mode === 'fade' && activeFadeStroke) {
          activeFadeStroke.points.push(pt);
          ensureAnimLoop();
        }
      },
      true
    );

    const endFadeOrLaser = (e) => {
      if (!mode) return;
      e.stopImmediatePropagation();
      if (mode === 'fade' && activeFadeStroke) {
        const now = performance.now();
        fadingStrokes.push({
          color: activeFadeStroke.color,
          points: activeFadeStroke.points,
          fadeStart: now + 450, // hold briefly so students see it, then fade immediately
          fadeDur: 750
        });
        activeFadeStroke = null;
        ensureAnimLoop();
      }
    };

    annoCanvas.addEventListener('pointerup', endFadeOrLaser, true);
    annoCanvas.addEventListener('pointercancel', endFadeOrLaser, true);
    annoCanvas.addEventListener(
      'pointerleave',
      () => {
        if (mode === 'laser') {
          laserHead = null;
          ensureAnimLoop();
        }
      },
      true
    );

    window.addEventListener('resize', resizeFxCanvas);
    resizeFxCanvas();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDrawEffects);
  } else {
    initDrawEffects();
  }
})();
