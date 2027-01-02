/**
 * app.js
 * UI controller for "Diện tích hình phẳng giữa hai đồ thị"
 */
(function () {
  'use strict';

  const { PRESETS, formatViNum, analyzeProblem } = window.TwoCurvesMathEngine;

  const state = {
    presetId: 'parabola_line',
    config: { ...PRESETS.parabola_line },
    analysis: null,
    step: 0, // 0 = Đề, 1 = Giao điểm, 2 = Lập công thức + Dải mỏng, 3 = Tính + Đáp số
    stripX: 0.5,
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

    problemHintTag: document.getElementById('problem-hint-tag'),
    cardStep0: document.getElementById('card-step-0'),
    cardStep1: document.getElementById('card-step-1'),
    cardStep2: document.getElementById('card-step-2'),
    cardStep3: document.getElementById('card-step-3'),
    contentStep0: document.getElementById('content-step-0'),
    contentStep1: document.getElementById('content-step-1'),
    contentStep2: document.getElementById('content-step-2'),
    contentStep3: document.getElementById('content-step-3'),

    btnPrevStep: document.getElementById('btn-prev-step'),
    btnNextStep: document.getElementById('btn-next-step'),
    stepNumBtns: Array.from(document.querySelectorAll('.step-num-btn')),

    graphSvg: document.getElementById('graph-svg'),
    stripSliderBar: document.getElementById('strip-slider-bar'),
    btnPlayStrip: document.getElementById('btn-play-strip'),
    stripSlider: document.getElementById('strip-slider'),
    stripReadout: document.getElementById('strip-readout'),

    btnGraphSettings: document.getElementById('btn-graph-settings'),
    graphSettingsPopover: document.getElementById('graph-settings-popover'),
    btnGraphHome: document.getElementById('btn-graph-home'),
    optShowLabels: document.getElementById('opt-show-labels'),
    optFontScale: document.getElementById('opt-font-scale'),
    lblFontScale: document.getElementById('lbl-font-scale'),
    optShowAxes: document.getElementById('opt-show-axes'),
    optShowGrid: document.getElementById('opt-show-grid'),
    optShowTicks: document.getElementById('opt-show-ticks'),
    optAspectRatio: document.getElementById('opt-aspect-ratio'),
    lblAspectRatio: document.getElementById('lbl-aspect-ratio'),
    optStrokeScale: document.getElementById('opt-stroke-scale'),
    lblStrokeScale: document.getElementById('lbl-stroke-scale'),
    optPointScale: document.getElementById('opt-point-scale'),
    lblPointScale: document.getElementById('lbl-point-scale'),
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
    inputF: document.getElementById('input-f'),
    inputG: document.getElementById('input-g'),
    modalError: document.getElementById('modal-error'),

    toast: document.getElementById('toast')
  };

  let renderer = null;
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
  // Thin Strip Slider & Play/Pause Animation (Step 2)
  // =========================================================================
  function updateStripUI() {
    const { a, b } = state.analysis;
    dom.stripSlider.min = String(a);
    dom.stripSlider.max = String(b);
    dom.stripSlider.step = '0.01';
    dom.stripSlider.value = String(state.stripX);
    dom.stripReadout.textContent = `x = ${formatViNum(state.stripX, 2)}`;
    renderer.setStripX(state.stripX);
  }

  function stopStripAnim() {
    state.isPlaying = false;
    dom.btnPlayStrip.classList.remove('is-playing');
    if (state.playRaf) {
      cancelAnimationFrame(state.playRaf);
      state.playRaf = null;
    }
  }

  function startStripAnim() {
    const { a, b } = state.analysis;
    if (state.stripX >= b - 0.01) state.stripX = a;
    state.isPlaying = true;
    dom.btnPlayStrip.classList.add('is-playing');
    state.lastFrameTime = performance.now();

    const unitsPerMs = (b - a) / 4000;
    const tick = (now) => {
      if (!state.isPlaying) return;
      const dt = Math.min(80, now - state.lastFrameTime);
      state.lastFrameTime = now;
      state.stripX = Math.min(b, state.stripX + dt * unitsPerMs);
      updateStripUI();
      if (state.stripX >= b) {
        stopStripAnim();
      } else {
        state.playRaf = requestAnimationFrame(tick);
      }
    };
    state.playRaf = requestAnimationFrame(tick);
  }

  // =========================================================================
  // Steps & Rendering
  // =========================================================================
  function renderStepsContent() {
    const { fLatex, gLatex, roots, intervals, step1Latex, absGeneralLatex, step2IntegralLatex, step3EvalLatex, answerLatex } = state.analysis;

    dom.problemHintTag.textContent = `${roots.length} giao điểm`;

    dom.contentStep0.innerHTML = `
      <p>
        Cho hai hàm số ${renderMath(`f(x) = ${fLatex}`)} và ${renderMath(`g(x) = ${gLatex}`)}.
        Hình phẳng ${renderMath('(H)')} giới hạn bởi hai đồ thị ${renderMath('y = f(x)')}, ${renderMath('y = g(x)')}.
        Tính diện tích ${renderMath('S')} của ${renderMath('(H)')}.
      </p>
    `;

    dom.contentStep1.innerHTML = `
      <p class="formula-note">Xét phương trình hoành độ giao điểm của hai đồ thị:</p>
      <div class="formula-block">${renderMath(step1Latex, true)}</div>
    `;

    const compareItems = intervals
      .map(
        (seg) =>
          `<li class="compare-item">Trên ${renderMath(`[${seg.startLatex};\\,${seg.endLatex}]`)}: ${renderMath(seg.compareLatex)}</li>`
      )
      .join('');

    dom.contentStep2.innerHTML = `
      <p class="formula-note">So sánh vị trí hai đồ thị trên từng khoảng:</p>
      <ul class="compare-list">${compareItems}</ul>
      <div class="formula-block">${renderMath(absGeneralLatex, true)}</div>
      <div class="formula-block">${renderMath(step2IntegralLatex, true)}</div>
    `;

    dom.contentStep3.innerHTML = `
      <p class="formula-note">Tính tích phân xác định để tìm diện tích hình phẳng ${renderMath('(H)')}:</p>
      <div class="formula-block">${renderMath(step3EvalLatex, true)}</div>
      <div class="answer-box">
        <span class="answer-label">Đáp số</span>
        <div class="answer-math">${renderMath(answerLatex, true)}</div>
      </div>
    `;
  }

  function updateStepVisibility() {
    const s = state.step;
    if (s !== 2 && state.isPlaying) stopStripAnim();

    dom.cardStep0.classList.remove('is-hidden');
    dom.cardStep1.classList.toggle('is-hidden', s < 1);
    dom.cardStep2.classList.toggle('is-hidden', s < 2);
    dom.cardStep3.classList.toggle('is-hidden', s < 3);

    dom.cardStep0.classList.toggle('is-current', s === 0);
    dom.cardStep1.classList.toggle('is-current', s === 1);
    dom.cardStep2.classList.toggle('is-current', s === 2);
    dom.cardStep3.classList.toggle('is-current', s === 3);

    dom.stripSliderBar.hidden = s !== 2;

    dom.stepNumBtns.forEach((btn) => {
      const target = Number(btn.getAttribute('data-goto'));
      const active = target === s;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    dom.btnPrevStep.disabled = s <= 0;
    dom.btnNextStep.disabled = s >= 3;

    const cards = [dom.cardStep0, dom.cardStep1, dom.cardStep2, dom.cardStep3];
    if (cards[s] && typeof cards[s].scrollIntoView === 'function') {
      cards[s].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function setStep(nextStep) {
    const clamped = Math.max(0, Math.min(3, nextStep));
    if (clamped === state.step) return;
    state.step = clamped;
    updateStepVisibility();
    renderer.setStep(state.step);
    requestAnimationFrame(() => renderer.render());
  }

  function recomputeAndRender(resetViewport = true) {
    stopStripAnim();
    state.analysis = analyzeProblem(state.config);
    state.stripX = state.analysis.a + (state.analysis.b - state.analysis.a) * 0.52;
    renderStepsContent();
    updateStepVisibility();
    renderer.setStep(state.step);
    renderer.setAnalysis(state.analysis, resetViewport);
    updateStripUI();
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
    dom.inputF.value = state.config.fExpr;
    dom.inputG.value = state.config.gExpr;
    dom.modalError.hidden = true;
    dom.modalBackdrop.hidden = false;
    dom.inputF.focus();
  }

  function closeEditModal() { dom.modalBackdrop.hidden = true; }

  function handleEditSubmit(e) {
    e.preventDefault();
    dom.modalError.hidden = true;
    try {
      const fExpr = dom.inputF.value.trim();
      const gExpr = dom.inputG.value.trim();
      const nextConfig = {
        id: 'custom',
        fExpr,
        gExpr,
        fLatex: null,
        gLatex: null,
        searchMin: -10,
        searchMax: 10
      };
      analyzeProblem(nextConfig);
      state.config = nextConfig;
      state.presetId = 'custom';
      dom.presetSelect.value = 'custom';
      closeEditModal();
      recomputeAndRender(true);
      showToast('Đã cập nhật hai đồ thị, giao điểm và lời giải.');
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
  // Theme, Settings, Split, Presenter, Share, Export
  // =========================================================================
  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('two-curves-theme', theme); } catch (_) {}
    if (renderer) renderer.render();
  }

  function applyAnswerAccent() {
    const accent = renderer.options.printBW ? '#111827' : renderer.options.answerColor;
    document.documentElement.style.setProperty('--answer-accent', accent);
  }

  function formatAspectLabel(ratio) {
    const rounded = Math.round(ratio * 10) / 10;
    const str = Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
    return `${str} : 1`;
  }

  function syncSettingsControls() {
    dom.optShowLabels.checked = renderer.options.showLabels;
    dom.optFontScale.value = String(renderer.options.fontScale);
    dom.lblFontScale.textContent = `${renderer.options.fontScale}%`;
    dom.optShowAxes.checked = renderer.options.showAxes;
    dom.optShowGrid.checked = renderer.options.showGrid;
    dom.optShowTicks.checked = renderer.options.showTicks;
    dom.optAspectRatio.value = String(renderer.options.aspectRatio);
    dom.lblAspectRatio.textContent = formatAspectLabel(renderer.options.aspectRatio);
    dom.optStrokeScale.value = String(renderer.options.strokeScale);
    dom.lblStrokeScale.textContent = `${renderer.options.strokeScale}%`;
    dom.optPointScale.value = String(renderer.options.pointScale);
    dom.lblPointScale.textContent = `${renderer.options.pointScale}%`;
    dom.optPrintBw.checked = renderer.options.printBW;
    dom.optTransparentBg.checked = renderer.options.transparentBg;

    dom.swatchGroups.forEach((group) => {
      const target = group.getAttribute('data-color-target');
      const curHex = renderer.options[target];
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
      renderer.render();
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
      const payload = { p: state.presetId, c: state.config, s: state.step };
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
        state.step = Number.isInteger(parsed.s) ? Math.max(0, Math.min(3, parsed.s)) : 0;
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

    // Thin strip slider & Play/Pause
    dom.btnPlayStrip.addEventListener('click', () => {
      if (state.isPlaying) stopStripAnim();
      else startStripAnim();
    });
    dom.stripSlider.addEventListener('input', (e) => {
      if (state.isPlaying) stopStripAnim();
      state.stripX = Number(e.target.value);
      updateStripUI();
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.key === 'Escape') {
        if (!dom.modalBackdrop.hidden) closeEditModal();
        if (!dom.graphSettingsPopover.hidden) {
          dom.graphSettingsPopover.hidden = true;
          dom.btnGraphSettings.setAttribute('aria-expanded', 'false');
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
    dom.btnExport.addEventListener('click', async () => {
      try {
        await renderer.exportPNG(dom.annotationCanvas, `dien-tich-hai-do-thi-${state.presetId}.png`);
        showToast('Đã lưu ảnh đồ thị PNG!');
      } catch (_) {
        showToast('Không thể xuất ảnh PNG.');
      }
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
        renderer.render();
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
    dom.btnGraphSettings.addEventListener('click', (e) => {
      e.stopPropagation();
      const willShow = dom.graphSettingsPopover.hidden;
      dom.graphSettingsPopover.hidden = !willShow;
      dom.btnGraphSettings.setAttribute('aria-expanded', String(willShow));
    });
    document.addEventListener('click', (e) => {
      if (
        !dom.graphSettingsPopover.hidden &&
        !dom.graphSettingsPopover.contains(e.target) &&
        e.target !== dom.btnGraphSettings
      ) {
        dom.graphSettingsPopover.hidden = true;
        dom.btnGraphSettings.setAttribute('aria-expanded', 'false');
      }
    });

    dom.optShowLabels.addEventListener('change', () => renderer.setOptions({ showLabels: dom.optShowLabels.checked }));
    dom.optFontScale.addEventListener('input', () => {
      const v = Number(dom.optFontScale.value);
      dom.lblFontScale.textContent = `${v}%`;
      renderer.setOptions({ fontScale: v });
    });
    dom.optShowAxes.addEventListener('change', () => renderer.setOptions({ showAxes: dom.optShowAxes.checked }));
    dom.optShowGrid.addEventListener('change', () => renderer.setOptions({ showGrid: dom.optShowGrid.checked }));
    dom.optShowTicks.addEventListener('change', () => renderer.setOptions({ showTicks: dom.optShowTicks.checked }));
    dom.optAspectRatio.addEventListener('input', () => {
      const v = Number(dom.optAspectRatio.value);
      dom.lblAspectRatio.textContent = formatAspectLabel(v);
      renderer.setOptions({ aspectRatio: v });
    });
    dom.optStrokeScale.addEventListener('input', () => {
      const v = Number(dom.optStrokeScale.value);
      dom.lblStrokeScale.textContent = `${v}%`;
      renderer.setOptions({ strokeScale: v });
    });
    dom.optPointScale.addEventListener('input', () => {
      const v = Number(dom.optPointScale.value);
      dom.lblPointScale.textContent = `${v}%`;
      renderer.setOptions({ pointScale: v });
    });
    dom.swatchGroups.forEach((group) => {
      const target = group.getAttribute('data-color-target');
      group.querySelectorAll('.swatch-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          renderer.setOptions({ [target]: btn.getAttribute('data-hex') });
          syncSettingsControls();
        });
      });
    });
    dom.optPrintBw.addEventListener('change', () => {
      renderer.setOptions({ printBW: dom.optPrintBw.checked });
      applyAnswerAccent();
    });
    dom.optTransparentBg.addEventListener('change', () => {
      renderer.setOptions({ transparentBg: dom.optTransparentBg.checked });
    });
    dom.btnResetSettings.addEventListener('click', () => {
      renderer.resetOptions();
      syncSettingsControls();
      showToast('Đã khôi phục tùy chỉnh hình về mặc định.');
    });

    dom.btnGraphHome.addEventListener('click', () => {
      stopStripAnim();
      renderer.resetView();
    });

    window.addEventListener('resize', () => {
      resizeAnnotationCanvas();
      renderer.render();
    });
  }

  function init() {
    renderer = new window.TwoCurvesGraphRenderer(dom.graphSvg);

    let savedTheme = 'light';
    try {
      const t = localStorage.getItem('two-curves-theme');
      if (t === 'dark' || t === 'light') savedTheme = t;
    } catch (_) {}
    applyTheme(savedTheme);

    bindEvents();
    initAnnotationEvents();
    resizeAnnotationCanvas();
    syncSettingsControls();

    if (!tryLoadFromUrlHash()) {
      loadPreset('parabola_line');
    } else {
      recomputeAndRender(true);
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
