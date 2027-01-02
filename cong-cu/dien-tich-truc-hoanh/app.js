/**
 * app.js
 * Main UI controller for "Viết công thức diện tích hình vẽ với trục hoành"
 */
(function () {
  'use strict';

  const { PRESETS, formatNum, analyzeProblem, parseRootsInput } = window.MathEngine;

  // =========================================================================
  // State
  // =========================================================================
  const state = {
    presetId: 'above',
    config: { ...PRESETS.above, poly: { ...PRESETS.above.poly }, roots: [...PRESETS.above.roots] },
    analysis: null,
    step: 0, // 0 = Đề, 1 = Đọc hình, 2 = Công thức
    splitView: true,
    drawMode: false,
    drawTool: 'pen', // 'pen' | 'highlighter' | 'eraser'
    drawColor: '#7a1026',
    theme: 'light'
  };

  // =========================================================================
  // DOM References
  // =========================================================================
  const dom = {
    app: document.getElementById('app'),
    workspace: document.getElementById('workspace'),
    presetSelect: document.getElementById('preset-select'),
    btnBack: document.getElementById('btn-back'),
    btnEditData: document.getElementById('btn-edit-data'),
    btnDraw: document.getElementById('btn-draw'),
    btnPresent: document.getElementById('btn-present'),
    btnSplit: document.getElementById('btn-split'),
    btnShare: document.getElementById('btn-share'),
    btnExport: document.getElementById('btn-export'),
    btnTheme: document.getElementById('btn-theme'),

    stepsScroll: document.getElementById('steps-scroll'),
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

    graphSvg: document.getElementById('graph-svg'),
    graphLegend: document.getElementById('graph-legend'),
    btnGraphSettings: document.getElementById('btn-graph-settings'),
    graphSettingsPopover: document.getElementById('graph-settings-popover'),
    btnGraphHome: document.getElementById('btn-graph-home'),
    optGrid: document.getElementById('opt-grid'),
    optTicks: document.getElementById('opt-ticks'),
    optLabels: document.getElementById('opt-labels'),
    optSigns: document.getElementById('opt-signs'),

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
    modalError: document.getElementById('modal-error'),
    modeTabs: Array.from(document.querySelectorAll('.mode-tab')),
    panelRoots: document.getElementById('panel-mode-roots'),
    panelPoly: document.getElementById('panel-mode-poly'),
    panelExpr: document.getElementById('panel-mode-expr'),
    inputA: document.getElementById('input-a'),
    inputB: document.getElementById('input-b'),
    inputRoots: document.getElementById('input-roots'),
    inputScaleK: document.getElementById('input-scale-k'),
    inputShiftC: document.getElementById('input-shift-c'),
    fieldNoRootShift: document.getElementById('field-no-root-shift'),
    inputC3: document.getElementById('input-c3'),
    inputC2: document.getElementById('input-c2'),
    inputC1: document.getElementById('input-c1'),
    inputC0: document.getElementById('input-c0'),
    inputExpr: document.getElementById('input-expr'),

    toast: document.getElementById('toast')
  };

  let renderer = null;
  let activeModalMode = 'roots';
  let toastTimer = null;

  // =========================================================================
  // KaTeX Helper
  // =========================================================================
  function renderMath(latex, displayMode = false) {
    if (window.katex && typeof window.katex.renderToString === 'function') {
      try {
        return window.katex.renderToString(latex, {
          displayMode,
          throwOnError: false,
          strict: false
        });
      } catch (_) {
        // fallback below
      }
    }
    return `<code>${latex}</code>`;
  }

  // =========================================================================
  // Toast Helper
  // =========================================================================
  function showToast(message, duration = 2400) {
    dom.toast.textContent = message;
    dom.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.toast.hidden = true;
    }, duration);
  }

  // =========================================================================
  // Core Render Pipeline
  // =========================================================================
  function recomputeAndRender(resetViewport = true) {
    state.analysis = analyzeProblem(state.config);
    renderStepsContent();
    updateStepVisibility();
    renderLegend();
    renderer.setStep(state.step);
    renderer.setAnalysis(state.analysis, resetViewport);
  }

  function renderStepsContent() {
    const { a, b, step1Items, step2 } = state.analysis;

    // Bounds pill
    dom.problemBoundsTag.innerHTML = renderMath(`x \\in [${formatNum(a)};\\,${formatNum(b)}]`, false);

    // Step 0: Đề
    dom.contentStep0.innerHTML = `
      <p>
        Cho hàm số ${renderMath('y = f(x)')} liên tục trên ${renderMath('\\mathbb{R}')} và có đồ thị như hình vẽ.
        Viết công thức tính diện tích ${renderMath('S')} của phần tô màu.
      </p>
    `;

    // Step 1: Đọc hình
    const listItemsHtml = step1Items
      .map((item) => {
        const dotClass = item.sign > 0 ? 'is-pos' : 'is-neg';
        return `
          <li class="sign-item" data-interval-idx="${item.index}">
            <span class="sign-dot ${dotClass}" aria-hidden="true"></span>
            <span class="sign-text">
              Trên ${renderMath(item.rangeLatex)}, ${item.positionText}: ${renderMath(item.condLatex)}.
            </span>
          </li>
        `;
      })
      .join('');

    dom.contentStep1.innerHTML = `
      <p class="formula-note">Quan sát vị trí đồ thị ${renderMath('y = f(x)')} so với trục hoành ${renderMath('Ox')} trên từng khoảng:</p>
      <ul class="sign-list">${listItemsHtml}</ul>
    `;

    // Bind hover sync between Step 1 items and SVG regions
    dom.contentStep1.querySelectorAll('.sign-item').forEach((li) => {
      const idx = Number(li.getAttribute('data-interval-idx'));
      li.addEventListener('mouseenter', () => renderer.setHoveredInterval(idx));
      li.addEventListener('mouseleave', () => renderer.setHoveredInterval(-1));
    });

    // Step 2: Công thức
    let step2Html = `
      <p class="formula-note">Áp dụng công thức diện tích hình phẳng giới hạn bởi đồ thị ${renderMath('y = f(x)')}, trục hoành và hai đường thẳng ${renderMath(`x = ${formatNum(a)}`)}, ${renderMath(`x = ${formatNum(b)}`)}:</p>
      <div class="formula-block">${renderMath(step2.generalLatex, true)}</div>
    `;

    if (step2.splitAbsLatex) {
      step2Html += `
        <p class="formula-note">Tách tích phân theo các giao điểm với trục hoành:</p>
        <div class="formula-block">${renderMath(step2.splitAbsLatex, true)}</div>
      `;
    }

    step2Html += `
      <p class="formula-note">Phá dấu giá trị tuyệt đối theo dấu của ${renderMath('f(x)')} trên từng khoảng:</p>
      <div class="answer-box">
        <span class="answer-label">Đáp số</span>
        <div class="answer-math">${renderMath(step2.finalLatex, true)}</div>
      </div>
    `;

    dom.contentStep2.innerHTML = step2Html;
  }

  function updateStepVisibility() {
    const s = state.step;

    dom.cardStep0.classList.remove('is-hidden');
    dom.cardStep1.classList.toggle('is-hidden', s < 1);
    dom.cardStep2.classList.toggle('is-hidden', s < 2);

    dom.cardStep0.classList.toggle('is-current', s === 0);
    dom.cardStep1.classList.toggle('is-current', s === 1);
    dom.cardStep2.classList.toggle('is-current', s === 2);

    // Step nav buttons
    dom.stepNumBtns.forEach((btn) => {
      const target = Number(btn.getAttribute('data-goto'));
      const active = target === s;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    dom.btnPrevStep.disabled = s <= 0;
    dom.btnNextStep.disabled = s >= 2;

    // Scroll active card into view smoothly
    const activeCard = s === 0 ? dom.cardStep0 : s === 1 ? dom.cardStep1 : dom.cardStep2;
    if (activeCard && typeof activeCard.scrollIntoView === 'function') {
      activeCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function renderLegend() {
    if (state.step === 0) {
      dom.graphLegend.innerHTML = `
        <span class="legend-item">
          <span class="legend-swatch neutral"></span>
          <span>Phần hình phẳng cần tính diện tích S</span>
        </span>
      `;
      return;
    }

    const hasPos = state.analysis.intervals.some((seg) => seg.sign > 0);
    const hasNeg = state.analysis.intervals.some((seg) => seg.sign < 0);
    const parts = [];
    if (hasPos) {
      parts.push(`
        <span class="legend-item">
          <span class="legend-swatch pos"></span>
          <span>f(x) ≥ 0 (trên Ox)</span>
        </span>
      `);
    }
    if (hasNeg) {
      parts.push(`
        <span class="legend-item">
          <span class="legend-swatch neg"></span>
          <span>f(x) ≤ 0 (dưới Ox)</span>
        </span>
      `);
    }
    dom.graphLegend.innerHTML = parts.join('');
  }

  function setStep(nextStep) {
    const clamped = Math.max(0, Math.min(2, nextStep));
    if (clamped === state.step) return;
    state.step = clamped;
    updateStepVisibility();
    renderLegend();
    renderer.setStep(state.step);
  }

  function loadPreset(presetId) {
    const p = PRESETS[presetId];
    if (!p) return;
    state.presetId = presetId;
    state.config = {
      ...p,
      poly: { ...p.poly },
      roots: [...p.roots]
    };
    dom.presetSelect.value = presetId;
    state.step = 0;
    recomputeAndRender(true);
  }

  // =========================================================================
  // Modal: Sửa số liệu
  // =========================================================================
  function setModalMode(mode) {
    activeModalMode = mode;
    dom.modeTabs.forEach((tab) => {
      tab.classList.toggle('is-active', tab.getAttribute('data-mode') === mode);
    });
    dom.panelRoots.hidden = mode !== 'roots';
    dom.panelPoly.hidden = mode !== 'poly';
    dom.panelExpr.hidden = mode !== 'expr';
    dom.modalError.hidden = true;
  }

  function syncShiftVisibility() {
    const hasRoots = dom.inputRoots.value.trim().length > 0;
    dom.fieldNoRootShift.style.opacity = hasRoots ? '0.45' : '1';
  }

  function openEditModal() {
    const cfg = state.config;
    dom.inputA.value = cfg.a;
    dom.inputB.value = cfg.b;
    dom.inputRoots.value = (cfg.roots || []).join(', ');
    dom.inputScaleK.value = cfg.k !== undefined ? cfg.k : -0.5;
    dom.inputShiftC.value = cfg.shiftC !== undefined ? cfg.shiftC : 2.5;

    const poly = cfg.poly || { c3: 0, c2: -0.5, c1: 2, c0: 0.5 };
    dom.inputC3.value = poly.c3;
    dom.inputC2.value = poly.c2;
    dom.inputC1.value = poly.c1;
    dom.inputC0.value = poly.c0;
    dom.inputExpr.value = cfg.expr || '';

    setModalMode(cfg.mode || 'roots');
    syncShiftVisibility();
    dom.modalError.hidden = true;
    dom.modalBackdrop.hidden = false;
    dom.inputA.focus();
  }

  function closeEditModal() {
    dom.modalBackdrop.hidden = true;
  }

  function handleEditSubmit(e) {
    e.preventDefault();
    dom.modalError.hidden = true;

    try {
      const a = Number(dom.inputA.value);
      const b = Number(dom.inputB.value);
      if (!Number.isFinite(a) || !Number.isFinite(b) || a >= b) {
        throw new Error('Cận tích phân phải là số hợp lệ và thỏa mãn a < b.');
      }

      const nextConfig = {
        ...state.config,
        a,
        b,
        mode: activeModalMode
      };

      if (activeModalMode === 'roots') {
        const roots = parseRootsInput(dom.inputRoots.value);
        const k = Number(dom.inputScaleK.value);
        const shiftC = Number(dom.inputShiftC.value);
        if (!Number.isFinite(k) || k === 0) {
          throw new Error('Hệ số tỉ lệ k phải là số khác 0.');
        }
        nextConfig.roots = roots;
        nextConfig.k = k;
        nextConfig.shiftC = Number.isFinite(shiftC) ? shiftC : 0;
      } else if (activeModalMode === 'poly') {
        nextConfig.poly = {
          c3: Number(dom.inputC3.value) || 0,
          c2: Number(dom.inputC2.value) || 0,
          c1: Number(dom.inputC1.value) || 0,
          c0: Number(dom.inputC0.value) || 0
        };
      } else if (activeModalMode === 'expr') {
        nextConfig.expr = dom.inputExpr.value.trim();
      }

      // Validate by running full analysis before committing
      analyzeProblem(nextConfig);

      state.config = nextConfig;
      state.presetId = 'custom';
      dom.presetSelect.value = 'custom';
      closeEditModal();
      recomputeAndRender(true);
      showToast('Đã cập nhật số liệu và lời giải.');
    } catch (err) {
      dom.modalError.textContent = err.message || 'Số liệu không hợp lệ.';
      dom.modalError.hidden = false;
    }
  }

  // =========================================================================
  // Freehand Annotation Canvas
  // =========================================================================
  const drawState = {
    isDrawing: false,
    ctx: null,
    lastX: 0,
    lastY: 0
  };

  function resizeAnnotationCanvas() {
    const canvas = dom.annotationCanvas;
    const rect = dom.workspace.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;

    // Preserve existing drawing on resize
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

    if (snapshot) {
      ctx.drawImage(snapshot, 0, 0, rect.width, rect.height);
    }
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

    const endStroke = () => {
      drawState.isDrawing = false;
    };
    canvas.addEventListener('pointerup', endStroke);
    canvas.addEventListener('pointercancel', endStroke);
  }

  // =========================================================================
  // Theme, Split View, Presenter, Share, Export
  // =========================================================================
  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('area-tool-theme', theme);
    } catch (_) {
      // ignore storage errors
    }
    if (renderer) renderer.render();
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
          // Fallback CSS-only presenter mode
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
      const payload = {
        p: state.presetId,
        c: state.config,
        s: state.step
      };
      const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
      let shareUrl = `${window.location.origin}${window.location.pathname}#s=${encoded}`;
      window.history.replaceState(null, '', `#s=${encoded}`);

      // When embedded inside lab.html, share the clean parent URL with ?tool=...#s=...
      try {
        if (window.parent && window.parent !== window && window.parent.location.origin === window.location.origin) {
          const pUrl = new URL(window.parent.location.href);
          pUrl.hash = `s=${encoded}`;
          shareUrl = pUrl.toString();
        }
      } catch (_) {
        // cross-origin fallback keeps direct tool URL
      }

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
      const encoded = hash.slice(3);
      const parsed = JSON.parse(decodeURIComponent(escape(atob(encoded))));
      if (parsed && parsed.c) {
        analyzeProblem(parsed.c);
        state.config = parsed.c;
        state.presetId = parsed.p || 'custom';
        state.step = Number.isInteger(parsed.s) ? Math.max(0, Math.min(2, parsed.s)) : 0;
        dom.presetSelect.value = PRESETS[state.presetId] ? state.presetId : 'custom';
        return true;
      }
    } catch (_) {
      return false;
    }
    return false;
  }

  async function handleExportPng() {
    try {
      const filename = `dien-tich-truc-hoanh-${state.presetId}.png`;
      await renderer.exportPNG(dom.annotationCanvas, filename);
      showToast('Đã lưu ảnh đồ thị PNG!');
    } catch (_) {
      showToast('Không thể xuất ảnh PNG.');
    }
  }

  // =========================================================================
  // Event Binding & Initialization
  // =========================================================================
  function bindEvents() {
    // Back button (notifies parent lab.html iframe or navigates back to lab.html)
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

    // Preset dropdown
    dom.presetSelect.addEventListener('change', (e) => {
      if (e.target.value !== 'custom') {
        loadPreset(e.target.value);
      }
    });

    // Step navigation
    dom.btnPrevStep.addEventListener('click', () => setStep(state.step - 1));
    dom.btnNextStep.addEventListener('click', () => setStep(state.step + 1));
    dom.stepNumBtns.forEach((btn) => {
      btn.addEventListener('click', () => setStep(Number(btn.getAttribute('data-goto'))));
    });

    // Keyboard shortcuts (Left / Right arrows + Escape)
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

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setStep(state.step + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setStep(state.step - 1);
      }
    });

    // Edit Modal
    dom.btnEditData.addEventListener('click', openEditModal);
    dom.btnModalClose.addEventListener('click', closeEditModal);
    dom.btnModalCancel.addEventListener('click', closeEditModal);
    dom.modalBackdrop.addEventListener('click', (e) => {
      if (e.target === dom.modalBackdrop) closeEditModal();
    });
    dom.modeTabs.forEach((tab) => {
      tab.addEventListener('click', () => setModalMode(tab.getAttribute('data-mode')));
    });
    dom.inputRoots.addEventListener('input', syncShiftVisibility);
    dom.editForm.addEventListener('submit', handleEditSubmit);

    // Topbar right tools
    dom.btnDraw.addEventListener('click', () => setDrawMode(!state.drawMode));
    dom.btnPresent.addEventListener('click', togglePresenterMode);
    dom.btnSplit.addEventListener('click', toggleSplitView);
    dom.btnShare.addEventListener('click', handleShare);
    dom.btnExport.addEventListener('click', handleExportPng);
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

    // Graph floating controls
    dom.btnGraphHome.addEventListener('click', () => renderer.resetView());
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

    const syncGraphOpts = () => {
      renderer.setOptions({
        showGrid: dom.optGrid.checked,
        showTicks: dom.optTicks.checked,
        showLabels: dom.optLabels.checked,
        showSigns: dom.optSigns.checked
      });
    };
    dom.optGrid.addEventListener('change', syncGraphOpts);
    dom.optTicks.addEventListener('change', syncGraphOpts);
    dom.optLabels.addEventListener('change', syncGraphOpts);
    dom.optSigns.addEventListener('change', syncGraphOpts);

    // Resize observer
    window.addEventListener('resize', () => {
      resizeAnnotationCanvas();
      renderer.render();
    });
  }

  function init() {
    renderer = new window.GraphRenderer(dom.graphSvg);

    // Restore saved theme
    let savedTheme = 'light';
    try {
      const t = localStorage.getItem('area-tool-theme');
      if (t === 'dark' || t === 'light') savedTheme = t;
    } catch (_) {
      // ignore
    }
    applyTheme(savedTheme);

    bindEvents();
    initAnnotationEvents();
    resizeAnnotationCanvas();

    // Load from URL hash if shared, otherwise default preset 1
    if (!tryLoadFromUrlHash()) {
      loadPreset('above');
    } else {
      recomputeAndRender(true);
    }

    // Re-render KaTeX once deferred katex script finishes loading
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
