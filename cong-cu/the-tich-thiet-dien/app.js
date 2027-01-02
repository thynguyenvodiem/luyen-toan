/**
 * app.js
 * UI controller for "Thể tích vật thể khi biết diện tích thiết diện S(x)"
 */
(function () {
  'use strict';

  const { PRESETS, formatViNum, formatCleanNum, analyzeProblem } = window.VolumeMathEngine;

  const state = {
    presetId: 'linear_cone',
    config: { ...PRESETS.linear_cone },
    analysis: null,
    step: 0, // 0 = Đề, 1 = Lời giải & Đáp số
    sliceX: PRESETS.linear_cone.defaultX,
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
    contentStep0: document.getElementById('content-step-0'),
    contentStep1: document.getElementById('content-step-1'),

    btnPrevStep: document.getElementById('btn-prev-step'),
    btnNextStep: document.getElementById('btn-next-step'),
    stepNumBtns: Array.from(document.querySelectorAll('.step-num-btn')),

    sceneCanvas: document.getElementById('scene-canvas'),
    sliceSlider: document.getElementById('slice-slider'),
    sliceReadout: document.getElementById('slice-readout'),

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
    optShowSlices: document.getElementById('opt-show-slices'),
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
      } catch (_) {
        // fallback
      }
    }
    return `<code>${latex}</code>`;
  }

  function showToast(msg, duration = 2400) {
    dom.toast.textContent = msg;
    dom.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.toast.hidden = true;
    }, duration);
  }

  function updateSliderUI() {
    const { a, b, fn } = state.analysis;
    dom.sliceSlider.min = String(a);
    dom.sliceSlider.max = String(b);
    dom.sliceSlider.step = '0.01';
    dom.sliceSlider.value = String(state.sliceX);

    const sVal = Math.max(0, fn(state.sliceX));
    dom.sliceReadout.textContent = `${formatViNum(state.sliceX, 2)} (S ≈ ${formatViNum(sVal, 2)})`;
  }

  function renderStepsContent() {
    const { aLatex, bLatex, exprLatex, generalLatex, substitutedLatex, answerLatex } = state.analysis;

    dom.problemBoundsTag.innerHTML = renderMath(`x \\in [${aLatex};\\,${bLatex}]`, false);

    dom.contentStep0.innerHTML = `
      <p>
        Một vật thể nằm giữa hai mặt phẳng ${renderMath(`x = ${aLatex}`)} và ${renderMath(`x = ${bLatex}`)}.
        Mặt phẳng vuông góc với trục ${renderMath('Ox')} tại điểm có hoành độ ${renderMath('x')}
        (${renderMath(`${aLatex} \\le x \\le ${bLatex}`)}) cắt vật thể theo thiết diện có diện tích
        ${renderMath(`S(x) = ${exprLatex}`)}. Tính thể tích của vật thể.
      </p>
    `;

    dom.contentStep1.innerHTML = `
      <p class="formula-note">Áp dụng công thức tính thể tích vật thể theo diện tích thiết diện ${renderMath('S(x)')}:</p>
      <div class="formula-block">${renderMath(generalLatex, true)}</div>
      <p class="formula-note">Thay ${renderMath(`S(x) = ${exprLatex}`)} vào công thức tích phân:</p>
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
    dom.cardStep0.classList.toggle('is-current', s === 0);
    dom.cardStep1.classList.toggle('is-current', s === 1);

    dom.stepNumBtns.forEach((btn) => {
      const target = Number(btn.getAttribute('data-goto'));
      const active = target === s;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    dom.btnPrevStep.disabled = s <= 0;
    dom.btnNextStep.disabled = s >= 1;
  }

  function setStep(nextStep) {
    const clamped = Math.max(0, Math.min(1, nextStep));
    if (clamped === state.step) return;
    state.step = clamped;
    updateStepVisibility();
  }

  function recomputeAndRender(resetSlice = true) {
    state.analysis = analyzeProblem(state.config);
    if (resetSlice) {
      state.sliceX = Number.isFinite(state.config.defaultX)
        ? Math.max(state.analysis.a, Math.min(state.analysis.b, state.config.defaultX))
        : state.analysis.a + (state.analysis.b - state.analysis.a) * 0.62;
    } else {
      state.sliceX = Math.max(state.analysis.a, Math.min(state.analysis.b, state.sliceX));
    }

    renderStepsContent();
    updateStepVisibility();
    updateSliderUI();
    scene.setAnalysis(state.analysis, state.sliceX);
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
    const shapeRadio = dom.editForm.querySelector(`input[name="shape"][value="${state.config.shape || 'circle'}"]`);
    if (shapeRadio) shapeRadio.checked = true;
    dom.modalError.hidden = true;
    dom.modalBackdrop.hidden = false;
    dom.inputExpr.focus();
  }

  function closeEditModal() {
    dom.modalBackdrop.hidden = true;
  }

  function handleEditSubmit(e) {
    e.preventDefault();
    dom.modalError.hidden = true;
    try {
      const expr = dom.inputExpr.value.trim();
      const aExpr = dom.inputA.value.trim();
      const bExpr = dom.inputB.value.trim();
      const shapeEl = dom.editForm.querySelector('input[name="shape"]:checked');
      const shape = shapeEl ? shapeEl.value : 'circle';

      const nextConfig = {
        id: 'custom',
        expr,
        latexExpr: null,
        aExpr,
        bExpr,
        shape
      };

      const checked = analyzeProblem(nextConfig);
      nextConfig.a = checked.a;
      nextConfig.b = checked.b;
      nextConfig.defaultX = checked.a + (checked.b - checked.a) * 0.6;

      state.config = nextConfig;
      state.presetId = 'custom';
      dom.presetSelect.value = 'custom';
      closeEditModal();
      recomputeAndRender(true);
      showToast('Đã cập nhật hàm S(x), hình 3D và lời giải.');
    } catch (err) {
      dom.modalError.textContent = err.message || 'Số liệu không hợp lệ.';
      dom.modalError.hidden = false;
    }
  }

  // =========================================================================
  // Freehand Annotation Canvas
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
  // Theme, Split, Presenter, Share, Export
  // =========================================================================
  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('volume-tool-theme', theme); } catch (_) {}
    if (scene) scene.render();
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
      const payload = { p: state.presetId, c: state.config, s: state.step, x: state.sliceX };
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
        state.step = parsed.s === 1 ? 1 : 0;
        if (Number.isFinite(parsed.x)) state.sliceX = parsed.x;
        dom.presetSelect.value = PRESETS[state.presetId] ? state.presetId : 'custom';
        return true;
      }
    } catch (_) {
      return false;
    }
    return false;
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
    dom.optShowSlices.checked = scene.options.showSlices;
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

  function bindEvents() {
    // Back button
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

    // Real-time slice slider
    dom.sliceSlider.addEventListener('input', (e) => {
      state.sliceX = Number(e.target.value);
      updateSliderUI();
      scene.setSliceX(state.sliceX);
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

    // Topbar right tools
    dom.btnDraw.addEventListener('click', () => setDrawMode(!state.drawMode));
    dom.btnPresent.addEventListener('click', togglePresenterMode);
    dom.btnSplit.addEventListener('click', toggleSplitView);
    dom.btnShare.addEventListener('click', handleShare);
    dom.btnExport.addEventListener('click', () => {
      scene.exportPNG(dom.annotationCanvas, `the-tich-thiet-dien-${state.presetId}.png`);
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

    // Scene settings popover ("TUỲ CHỈNH HÌNH") & Home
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
    dom.optShowSlices.addEventListener('change', () => {
      scene.setOptions({ showSlices: dom.optShowSlices.checked });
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
      scene.resetCamera();
      state.sliceX = Number.isFinite(state.config.defaultX)
        ? Math.max(state.analysis.a, Math.min(state.analysis.b, state.config.defaultX))
        : state.analysis.a + (state.analysis.b - state.analysis.a) * 0.62;
      updateSliderUI();
      scene.setSliceX(state.sliceX);
    });

    window.addEventListener('resize', () => {
      resizeAnnotationCanvas();
      scene.render();
    });
  }

  function init() {
    scene = new window.VolumeScene3D(dom.sceneCanvas);

    let savedTheme = 'light';
    try {
      const t = localStorage.getItem('volume-tool-theme');
      if (t === 'dark' || t === 'light') savedTheme = t;
    } catch (_) {}
    applyTheme(savedTheme);

    bindEvents();
    initAnnotationEvents();
    resizeAnnotationCanvas();
    syncSettingsControls();

    if (!tryLoadFromUrlHash()) {
      loadPreset('linear_cone');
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
