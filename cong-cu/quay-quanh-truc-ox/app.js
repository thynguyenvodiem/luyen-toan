/**
 * app.js
 * UI controller for "Quay hình phẳng quanh trục Ox"
 */
(function () {
  'use strict';

  const { PRESETS, analyzeProblem } = window.RevolveMathEngine;

  const state = {
    presetId: 'sqrt_paraboloid',
    config: { ...PRESETS.sqrt_paraboloid },
    analysis: null,
    step: 0, // 0 = Đề, 1 = Công thức, 2 = Thay số & Đáp số
    thetaDeg: 0,
    isPlaying: false,
    playRaf: null,
    lastFrameTime: 0,
    splitView: true,
    drawMode: false,
    drawTool: 'pen',
    drawColor: '#7a1026',
    theme: 'light'
  };

  const dom = {
    app: document.getElementById('app'),
    workspace: document.getElementById('workspace'),
    btnBack: document.getElementById('btn-back'),
    presetSelect: document.getElementById('preset-select'),
    btnEditData: document.getElementById('btn-edit-data'),
    btnDraw: document.getElementById('btn-draw'),
    btnPresent: document.getElementById('btn-present'),
    btnSplit: document.getElementById('btn-split'),
    btnShare: document.getElementById('btn-share'),
    btnExport: document.getElementById('btn-export'),
    btnTheme: document.getElementById('btn-theme'),

    problemBoundsTag: document.getElementById('problem-bounds-tag'),
    cardStep0: document.getElementById('card-step-0'),
    cardStep1: document.getElementById('card-step-1'),
    cardStep2: document.getElementById('card-step-2'),
    contentStep0: document.getElementById('content-step-0'),
    contentStep1: document.getElementById('content-step-1'),
    contentStep2: document.getElementById('content-step-2'),

    btnPrevStep: document.getElementById('btn-prev-step'),
    btnNextStep: document.getElementById('btn-next-step'),
    stepNumBtns: Array.from(document.querySelectorAll('.step-num-btn')),

    sceneCanvas: document.getElementById('scene-canvas'),
    btnPlayPause: document.getElementById('btn-play-pause'),
    angleSlider: document.getElementById('angle-slider'),
    angleReadout: document.getElementById('angle-readout'),

    btnSceneSettings: document.getElementById('btn-scene-settings'),
    sceneSettingsPopover: document.getElementById('scene-settings-popover'),
    btnSceneHome: document.getElementById('btn-scene-home'),
    optShowLabels: document.getElementById('opt-show-labels'),
    optFontScale: document.getElementById('opt-font-scale'),
    lblFontScale: document.getElementById('lbl-font-scale'),
    optStrokeScale: document.getElementById('opt-stroke-scale'),
    lblStrokeScale: document.getElementById('lbl-stroke-scale'),
    optPointScale: document.getElementById('opt-point-scale'),
    lblPointScale: document.getElementById('lbl-point-scale'),
    optParallel: document.getElementById('opt-parallel'),
    optPrintBw: document.getElementById('opt-print-bw'),
    optTransparentBg: document.getElementById('opt-transparent-bg'),
    swatchGroups: Array.from(document.querySelectorAll('.swatch-group')),
    btnResetSettings: document.getElementById('btn-reset-settings'),

    annotationCanvas: document.getElementById('annotation-canvas'),
    drawToolbar: document.getElementById('draw-toolbar'),
    drawColorBtns: Array.from(document.querySelectorAll('.draw-color')),
    btnDrawPen: document.getElementById('btn-draw-pen'),
    btnDrawHighlighter: document.getElementById('btn-draw-highlighter'),
    btnDrawEraser: document.getElementById('btn-draw-eraser'),
    btnDrawClear: document.getElementById('btn-draw-clear'),
    btnDrawClose: document.getElementById('btn-draw-close'),

    modalBackdrop: document.getElementById('edit-modal-backdrop'),
    btnModalClose: document.getElementById('btn-modal-close'),
    btnModalCancel: document.getElementById('btn-modal-cancel'),
    editForm: document.getElementById('edit-data-form'),
    inputExpr: document.getElementById('input-expr'),
    inputA: document.getElementById('input-a'),
    inputB: document.getElementById('input-b'),
    modalError: document.getElementById('modal-error'),

    toast: document.getElementById('toast')
  };

  let scene = null;
  let toastTimer = null;

  function renderMath(latex, displayMode = false) {
    if (window.katex && typeof window.katex.renderToString === 'function') {
      try {
        return window.katex.renderToString(latex, { displayMode, throwOnError: false, strict: false });
      } catch (_) {}
    }
    return `<code>${latex}</code>`;
  }

  function showToast(msg, duration = 2400) {
    dom.toast.textContent = msg;
    dom.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { dom.toast.hidden = true; }, duration);
  }

  // =========================================================================
  // Play / Pause 0° -> 360° Animation
  // =========================================================================
  function updateAngleUI() {
    const rounded = Math.round(state.thetaDeg);
    dom.angleSlider.value = String(rounded);
    dom.angleReadout.textContent = `${rounded}°`;
    scene.setThetaDeg(state.thetaDeg);
  }

  function stopAnimation() {
    state.isPlaying = false;
    dom.btnPlayPause.classList.remove('is-playing');
    if (state.playRaf) {
      cancelAnimationFrame(state.playRaf);
      state.playRaf = null;
    }
  }

  function startAnimation() {
    if (state.thetaDeg >= 359) {
      state.thetaDeg = 0;
    }
    state.isPlaying = true;
    dom.btnPlayPause.classList.add('is-playing');
    state.lastFrameTime = performance.now();

    // 360° in ~4.5 seconds (80 deg/sec)
    const degPerMs = 360 / 4500;

    const tick = (now) => {
      if (!state.isPlaying) return;
      const dt = Math.min(80, now - state.lastFrameTime);
      state.lastFrameTime = now;
      state.thetaDeg = Math.min(360, state.thetaDeg + dt * degPerMs);
      updateAngleUI();

      if (state.thetaDeg >= 360) {
        stopAnimation();
      } else {
        state.playRaf = requestAnimationFrame(tick);
      }
    };
    state.playRaf = requestAnimationFrame(tick);
  }

  function togglePlayPause() {
    if (state.isPlaying) stopAnimation();
    else startAnimation();
  }

  // =========================================================================
  // Steps & Rendering
  // =========================================================================
  function renderStepsContent() {
    const { aLatex, bLatex, exprLatex, generalLatex, substitutedLatex, answerLatex } = state.analysis;

    dom.problemBoundsTag.innerHTML = renderMath(`x \\in [${aLatex};\\,${bLatex}]`, false);

    dom.contentStep0.innerHTML = `
      <p>
        Cho hình phẳng ${renderMath('(H)')} giới hạn bởi đồ thị hàm số ${renderMath(`y = ${exprLatex}`)},
        trục hoành và hai đường thẳng ${renderMath(`x = ${aLatex}`)}, ${renderMath(`x = ${bLatex}`)}.
        Tính thể tích khối tròn xoay tạo thành khi quay ${renderMath('(H)')} quanh trục ${renderMath('Ox')}.
      </p>
    `;

    dom.contentStep1.innerHTML = `
      <p class="formula-note">Thể tích khối tròn xoay tạo thành khi quay hình phẳng giới hạn bởi đồ thị ${renderMath('y = f(x)')}, trục ${renderMath('Ox')} và hai đường thẳng ${renderMath(`x = ${aLatex}`)}, ${renderMath(`x = ${bLatex}`)} quanh trục ${renderMath('Ox')} được tính theo công thức:</p>
      <div class="formula-block">${renderMath(generalLatex, true)}</div>
    `;

    dom.contentStep2.innerHTML = `
      <p class="formula-note">Thay ${renderMath(`f(x) = ${exprLatex}`)} và cận ${renderMath(`a = ${aLatex}`)}, ${renderMath(`b = ${bLatex}`)} vào công thức:</p>
      <div class="formula-block">${renderMath(substitutedLatex, true)}</div>
      <div class="answer-box">
        <span class="answer-label">Đáp số</span>
        <div class="answer-math">${renderMath(answerLatex, true)}</div>
      </div>
    `;
  }

  function updateStepVisibility() {
    const s = state.step;
    dom.cardStep0.classList.remove('is-hidden');
    dom.cardStep1.classList.toggle('is-hidden', s < 1);
    dom.cardStep2.classList.toggle('is-hidden', s < 2);

    dom.cardStep0.classList.toggle('is-current', s === 0);
    dom.cardStep1.classList.toggle('is-current', s === 1);
    dom.cardStep2.classList.toggle('is-current', s === 2);

    dom.stepNumBtns.forEach((btn) => {
      const target = Number(btn.getAttribute('data-goto'));
      const active = target === s;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    dom.btnPrevStep.disabled = s <= 0;
    dom.btnNextStep.disabled = s >= 2;

    const activeCard = s === 0 ? dom.cardStep0 : s === 1 ? dom.cardStep1 : dom.cardStep2;
    if (activeCard && typeof activeCard.scrollIntoView === 'function') {
      activeCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function setStep(nextStep) {
    const clamped = Math.max(0, Math.min(2, nextStep));
    if (clamped === state.step) return;
    state.step = clamped;
    updateStepVisibility();
  }

  function recomputeAndRender(resetAngle = true) {
    state.analysis = analyzeProblem(state.config);
    if (resetAngle) {
      stopAnimation();
      state.thetaDeg = 0;
    }
    renderStepsContent();
    updateStepVisibility();
    scene.setAnalysis(state.analysis);
    updateAngleUI();
  }

  function loadPreset(presetId) {
    const p = PRESETS[presetId];
    if (!p) return;
    state.presetId = presetId;
    state.config = { ...p };
    dom.presetSelect.value = presetId;
    state.step = 0;
    recomputeAndRender(true);
  }

  // =========================================================================
  // Modal: Sửa số liệu
  // =========================================================================
  function openEditModal() {
    dom.inputExpr.value = state.config.expr;
    dom.inputA.value = state.config.aExpr !== undefined ? state.config.aExpr : state.config.a;
    dom.inputB.value = state.config.bExpr !== undefined ? state.config.bExpr : state.config.b;
    dom.modalError.hidden = true;
    dom.modalBackdrop.hidden = false;
    dom.inputExpr.focus();
  }

  function closeEditModal() { dom.modalBackdrop.hidden = true; }

  function handleEditSubmit(e) {
    e.preventDefault();
    dom.modalError.hidden = true;
    try {
      const expr = dom.inputExpr.value.trim();
      const aExpr = dom.inputA.value.trim();
      const bExpr = dom.inputB.value.trim();

      const nextConfig = {
        id: 'custom',
        expr,
        latexExpr: null,
        sqLatexExpr: null,
        aExpr,
        bExpr
      };

      const checked = analyzeProblem(nextConfig);
      nextConfig.a = checked.a;
      nextConfig.b = checked.b;

      state.config = nextConfig;
      state.presetId = 'custom';
      dom.presetSelect.value = 'custom';
      closeEditModal();
      recomputeAndRender(false);
      showToast('Đã cập nhật hàm số y = f(x), hình 3D và lời giải.');
    } catch (err) {
      dom.modalError.textContent = err.message || 'Số liệu không hợp lệ.';
      dom.modalError.hidden = false;
    }
  }

  // =========================================================================
  // Annotation Canvas
  // =========================================================================
  const drawState = { isDrawing: false, ctx: null, lastX: 0, lastY: 0 };

  function resizeAnnotationCanvas() {
    const canvas = dom.annotationCanvas;
    const rect = dom.workspace.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    let snapshot = null;
    if (canvas.width > 0 && canvas.height > 0) {
      snapshot = document.createElement('canvas');
      snapshot.width = canvas.width;
      snapshot.height = canvas.height;
      snapshot.getContext('2d').drawImage(canvas, 0, 0);
    }
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawState.ctx = ctx;
    if (snapshot) ctx.drawImage(snapshot, 0, 0, rect.width, rect.height);
  }

  function setDrawMode(enabled) {
    state.drawMode = enabled;
    dom.btnDraw.classList.toggle('is-active', enabled);
    dom.btnDraw.setAttribute('aria-pressed', String(enabled));
    dom.annotationCanvas.classList.toggle('is-drawing', enabled);
    dom.drawToolbar.hidden = !enabled;
  }

  function setDrawTool(tool) {
    state.drawTool = tool;
    dom.btnDrawPen.classList.toggle('is-active', tool === 'pen');
    dom.btnDrawHighlighter.classList.toggle('is-active', tool === 'highlighter');
    dom.btnDrawEraser.classList.toggle('is-active', tool === 'eraser');
  }

  function clearAnnotations() {
    if (!drawState.ctx) return;
    const rect = dom.workspace.getBoundingClientRect();
    drawState.ctx.clearRect(0, 0, rect.width, rect.height);
  }

  function initAnnotationEvents() {
    const canvas = dom.annotationCanvas;
    const getPos = (e) => {
      const rect = canvas.getBoundingClientRect();
      return [e.clientX - rect.left, e.clientY - rect.top];
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (!state.drawMode || e.button !== 0) return;
      drawState.isDrawing = true;
      canvas.setPointerCapture(e.pointerId);
      const [x, y] = getPos(e);
      drawState.lastX = x;
      drawState.lastY = y;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drawState.isDrawing || !drawState.ctx) return;
      const [x, y] = getPos(e);
      const ctx = drawState.ctx;
      ctx.save();
      if (state.drawTool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.lineWidth = 22;
      } else if (state.drawTool === 'highlighter') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = state.drawColor;
        ctx.globalAlpha = 0.25;
        ctx.lineWidth = 18;
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = state.drawColor;
        ctx.globalAlpha = 1;
        ctx.lineWidth = 3.2;
      }
      ctx.beginPath();
      ctx.moveTo(drawState.lastX, drawState.lastY);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.restore();
      drawState.lastX = x;
      drawState.lastY = y;
    });
    const end = () => { drawState.isDrawing = false; };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }

  // =========================================================================
  // Theme, Split, Presenter, Share, Settings
  // =========================================================================
  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('revolve-tool-theme', theme); } catch (_) {}
    if (scene) scene.render();
  }

  function applyAnswerAccent() {
    const accent = scene.options.printBW ? '#111827' : scene.options.answerColor;
    document.documentElement.style.setProperty('--answer-accent', accent);
  }

  function syncSettingsControls() {
    dom.optShowLabels.checked = scene.options.showLabels;
    dom.optFontScale.value = String(scene.options.fontScale);
    dom.lblFontScale.textContent = `${scene.options.fontScale}%`;
    dom.optStrokeScale.value = String(scene.options.strokeScale);
    dom.lblStrokeScale.textContent = `${scene.options.strokeScale}%`;
    dom.optPointScale.value = String(scene.options.pointScale);
    dom.lblPointScale.textContent = `${scene.options.pointScale}%`;
    dom.optParallel.checked = scene.options.parallelProjection;
    dom.optPrintBw.checked = scene.options.printBW;
    dom.optTransparentBg.checked = scene.options.transparentBg;

    dom.swatchGroups.forEach((group) => {
      const target = group.getAttribute('data-color-target');
      const curHex = scene.options[target];
      group.querySelectorAll('.swatch-btn').forEach((btn) => {
        btn.classList.toggle('is-active', btn.getAttribute('data-hex') === curHex);
      });
    });

    applyAnswerAccent();
  }

  function toggleSplitView() {
    state.splitView = !state.splitView;
    dom.workspace.classList.toggle('single-screen', !state.splitView);
    dom.btnSplit.classList.toggle('is-active', state.splitView);
    dom.btnSplit.setAttribute('aria-pressed', String(state.splitView));
    requestAnimationFrame(() => {
      resizeAnnotationCanvas();
      scene.render();
    });
  }

  function togglePresenterMode() {
    const isFs = Boolean(document.fullscreenElement);
    if (!isFs) {
      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {
          dom.app.classList.toggle('presenter-mode');
          const active = dom.app.classList.contains('presenter-mode');
          dom.btnPresent.classList.toggle('is-active', active);
          dom.btnPresent.setAttribute('aria-pressed', String(active));
        });
      }
    } else if (document.exitFullscreen) {
      document.exitFullscreen();
    }
  }

  async function handleShare() {
    try {
      const payload = { p: state.presetId, c: state.config, s: state.step, t: Math.round(state.thetaDeg) };
      const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
      let shareUrl = `${window.location.origin}${window.location.pathname}#s=${encoded}`;
      window.history.replaceState(null, '', `#s=${encoded}`);

      try {
        if (window.parent && window.parent !== window && window.parent.location.origin === window.location.origin) {
          const pUrl = new URL(window.parent.location.href);
          pUrl.hash = `s=${encoded}`;
          shareUrl = pUrl.toString();
        }
      } catch (_) {}

      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        showToast('Đã sao chép liên kết chia sẻ vào bộ nhớ tạm!');
      } else {
        showToast('Đã cập nhật liên kết trên thanh địa chỉ.');
      }
    } catch (_) {
      showToast('Không thể tạo liên kết chia sẻ.');
    }
  }

  function tryLoadFromUrlHash() {
    const hash = window.location.hash || '';
    if (!hash.startsWith('#s=')) return false;
    try {
      const parsed = JSON.parse(decodeURIComponent(escape(atob(hash.slice(3)))));
      if (parsed && parsed.c) {
        analyzeProblem(parsed.c);
        state.config = parsed.c;
        state.presetId = parsed.p || 'custom';
        state.step = Number.isInteger(parsed.s) ? Math.max(0, Math.min(2, parsed.s)) : 0;
        if (Number.isFinite(parsed.t)) state.thetaDeg = Math.max(0, Math.min(360, parsed.t));
        dom.presetSelect.value = PRESETS[state.presetId] ? state.presetId : 'custom';
        return true;
      }
    } catch (_) {
      return false;
    }
    return false;
  }

  function bindEvents() {
    dom.btnBack.addEventListener('click', () => {
      const evt = new CustomEvent('mathTool:back', { cancelable: true });
      const notCancelled = window.dispatchEvent(evt);
      if (notCancelled) {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ type: 'mathTool:back' }, '*');
        } else if (window.history.length > 1 && document.referrer) {
          window.history.back();
        } else {
          window.location.href = '../../lab.html';
        }
      }
    });

    dom.presetSelect.addEventListener('change', (e) => {
      if (e.target.value !== 'custom') loadPreset(e.target.value);
    });

    dom.btnPrevStep.addEventListener('click', () => setStep(state.step - 1));
    dom.btnNextStep.addEventListener('click', () => setStep(state.step + 1));
    dom.stepNumBtns.forEach((btn) => {
      btn.addEventListener('click', () => setStep(Number(btn.getAttribute('data-goto'))));
    });

    // Play/Pause & Angle slider
    dom.btnPlayPause.addEventListener('click', togglePlayPause);
    dom.angleSlider.addEventListener('input', (e) => {
      if (state.isPlaying) stopAnimation();
      state.thetaDeg = Number(e.target.value);
      updateAngleUI();
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.key === 'Escape') {
        if (!dom.modalBackdrop.hidden) closeEditModal();
        if (!dom.sceneSettingsPopover.hidden) {
          dom.sceneSettingsPopover.hidden = true;
          dom.btnSceneSettings.setAttribute('aria-expanded', 'false');
        }
        if (state.drawMode) setDrawMode(false);
        return;
      }
      if (inInput || !dom.modalBackdrop.hidden) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); setStep(state.step + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); setStep(state.step - 1); }
    });

    // Modal
    dom.btnEditData.addEventListener('click', openEditModal);
    dom.btnModalClose.addEventListener('click', closeEditModal);
    dom.btnModalCancel.addEventListener('click', closeEditModal);
    dom.modalBackdrop.addEventListener('click', (e) => {
      if (e.target === dom.modalBackdrop) closeEditModal();
    });
    dom.editForm.addEventListener('submit', handleEditSubmit);

    // Topbar tools
    dom.btnDraw.addEventListener('click', () => setDrawMode(!state.drawMode));
    dom.btnPresent.addEventListener('click', togglePresenterMode);
    dom.btnSplit.addEventListener('click', toggleSplitView);
    dom.btnShare.addEventListener('click', handleShare);
    dom.btnExport.addEventListener('click', () => {
      scene.exportPNG(dom.annotationCanvas, `quay-quanh-truc-ox-${state.presetId}.png`);
      showToast('Đã lưu ảnh PNG!');
    });
    dom.btnTheme.addEventListener('click', () => {
      applyTheme(state.theme === 'light' ? 'dark' : 'light');
    });

    document.addEventListener('fullscreenchange', () => {
      const isFs = Boolean(document.fullscreenElement);
      dom.app.classList.toggle('presenter-mode', isFs);
      dom.btnPresent.classList.toggle('is-active', isFs);
      dom.btnPresent.setAttribute('aria-pressed', String(isFs));
      requestAnimationFrame(() => {
        resizeAnnotationCanvas();
        scene.render();
      });
    });

    // Draw toolbar
    dom.drawColorBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.drawColor = btn.getAttribute('data-color');
        dom.drawColorBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
        if (state.drawTool === 'eraser') setDrawTool('pen');
      });
    });
    dom.btnDrawPen.addEventListener('click', () => setDrawTool('pen'));
    dom.btnDrawHighlighter.addEventListener('click', () => setDrawTool('highlighter'));
    dom.btnDrawEraser.addEventListener('click', () => setDrawTool('eraser'));
    dom.btnDrawClear.addEventListener('click', clearAnnotations);
    dom.btnDrawClose.addEventListener('click', () => setDrawMode(false));

    // Settings popover & Home
    dom.btnSceneSettings.addEventListener('click', (e) => {
      e.stopPropagation();
      const willShow = dom.sceneSettingsPopover.hidden;
      dom.sceneSettingsPopover.hidden = !willShow;
      dom.btnSceneSettings.setAttribute('aria-expanded', String(willShow));
    });
    document.addEventListener('click', (e) => {
      if (
        !dom.sceneSettingsPopover.hidden &&
        !dom.sceneSettingsPopover.contains(e.target) &&
        e.target !== dom.btnSceneSettings
      ) {
        dom.sceneSettingsPopover.hidden = true;
        dom.btnSceneSettings.setAttribute('aria-expanded', 'false');
      }
    });

    dom.optShowLabels.addEventListener('change', () => {
      scene.setOptions({ showLabels: dom.optShowLabels.checked });
    });
    dom.optFontScale.addEventListener('input', () => {
      const val = Number(dom.optFontScale.value);
      dom.lblFontScale.textContent = `${val}%`;
      scene.setOptions({ fontScale: val });
    });
    dom.optStrokeScale.addEventListener('input', () => {
      const val = Number(dom.optStrokeScale.value);
      dom.lblStrokeScale.textContent = `${val}%`;
      scene.setOptions({ strokeScale: val });
    });
    dom.optPointScale.addEventListener('input', () => {
      const val = Number(dom.optPointScale.value);
      dom.lblPointScale.textContent = `${val}%`;
      scene.setOptions({ pointScale: val });
    });
    dom.swatchGroups.forEach((group) => {
      const target = group.getAttribute('data-color-target');
      group.querySelectorAll('.swatch-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const hex = btn.getAttribute('data-hex');
          scene.setOptions({ [target]: hex });
          syncSettingsControls();
        });
      });
    });
    dom.optParallel.addEventListener('change', () => {
      scene.setOptions({ parallelProjection: dom.optParallel.checked });
    });
    dom.optPrintBw.addEventListener('change', () => {
      scene.setOptions({ printBW: dom.optPrintBw.checked });
      applyAnswerAccent();
    });
    dom.optTransparentBg.addEventListener('change', () => {
      scene.setOptions({ transparentBg: dom.optTransparentBg.checked });
    });
    dom.btnResetSettings.addEventListener('click', () => {
      scene.resetOptions();
      syncSettingsControls();
      showToast('Đã khôi phục tùy chỉnh hình về mặc định.');
    });

    dom.btnSceneHome.addEventListener('click', () => {
      stopAnimation();
      scene.resetCamera();
      state.thetaDeg = 0;
      updateAngleUI();
    });

    window.addEventListener('resize', () => {
      resizeAnnotationCanvas();
      scene.render();
    });
  }

  function init() {
    scene = new window.RevolveScene3D(dom.sceneCanvas);

    let savedTheme = 'light';
    try {
      const t = localStorage.getItem('revolve-tool-theme');
      if (t === 'dark' || t === 'light') savedTheme = t;
    } catch (_) {}
    applyTheme(savedTheme);

    bindEvents();
    initAnnotationEvents();
    resizeAnnotationCanvas();
    syncSettingsControls();

    if (!tryLoadFromUrlHash()) {
      loadPreset('sqrt_paraboloid');
    } else {
      recomputeAndRender(false);
    }

    window.addEventListener('load', () => {
      if (state.analysis) renderStepsContent();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
