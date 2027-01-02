/**
 * math-engine.js
 * Pure frontend math engine for:
 * - Presets & custom function parsing (roots, polynomial, free expression)
 * - Automatic root finding & interval sign analysis on [a, b]
 * - Automatic LaTeX generation for Step 1 ("Đọc hình") and Step 2 ("Công thức")
 */
(function (global) {
  'use strict';

  const PRESETS = {
    above: {
      id: 'above',
      name: '1. Phần tô nằm trên trục hoành',
      a: 1,
      b: 3,
      mode: 'poly',
      roots: [],
      k: -0.5,
      shiftC: 2.5,
      poly: { c3: 0, c2: -0.5, c1: 2, c0: 0.5 },
      expr: '-0.5*(x-2)^2 + 2.5'
    },
    below: {
      id: 'below',
      name: '2. Phần tô nằm dưới trục hoành',
      a: -1,
      b: 2,
      mode: 'poly',
      roots: [],
      k: 0.4,
      shiftC: -2.4,
      poly: { c3: 0, c2: 0.4, c1: -0.8, c0: -2 },
      expr: '0.4*(x-1)^2 - 2.4'
    },
    'one-cross': {
      id: 'one-cross',
      name: '3. Đồ thị cắt trục hoành một lần',
      a: -1,
      b: 3,
      mode: 'poly',
      roots: [1],
      k: -0.6,
      shiftC: 0,
      poly: { c3: 0.25, c2: -0.75, c1: -0.75, c0: 1.25 },
      expr: '0.25*(x-1)*((x-1)^2 - 6)'
    },
    'two-cross': {
      id: 'two-cross',
      name: '4. Đồ thị cắt trục hoành hai lần',
      a: -2,
      b: 3,
      mode: 'roots',
      roots: [-1, 2],
      k: -0.5,
      shiftC: 0,
      poly: { c3: 0, c2: -0.5, c1: 0.5, c0: 1 },
      expr: '-0.5*(x+1)*(x-2)'
    }
  };

  /**
   * Format a number cleanly for display and LaTeX.
   */
  function formatNum(val) {
    if (!Number.isFinite(val)) return '0';
    const cleaned = Math.abs(val) < 1e-9 ? 0 : val;
    const rounded = Math.round(cleaned * 100) / 100;
    if (Number.isInteger(rounded)) return String(rounded);
    return String(rounded).replace(/(\.\d*?[1-9])0+$/, '$1');
  }

  /**
   * Format a number for Vietnamese math text (uses dot or comma? In LaTeX Vietnamese textbooks,
   * decimal numbers inside intervals like [1; 3] use semicolon so dot/comma is unambiguous).
   */
  function formatLatexNum(val) {
    return formatNum(val);
  }

  /**
   * Safely compile a user math expression into a JS function f(x).
   */
  function compileExpression(rawExpr) {
    if (!rawExpr || typeof rawExpr !== 'string') {
      throw new Error('Biểu thức hàm số không được để trống.');
    }

    let expr = rawExpr.trim();
    if (!expr) {
      throw new Error('Biểu thức hàm số không được để trống.');
    }

    // Reject disallowed characters
    if (!/^[0-9a-zA-Z+\-*/^().,\s]+$/.test(expr)) {
      throw new Error('Biểu thức chứa ký tự không hợp lệ.');
    }

    // Normalize common notation
    expr = expr.replace(/,/g, '.');
    expr = expr.replace(/\^/g, '**');

    // Insert implicit multiplication:
    // 2x -> 2*x, 2(x+1) -> 2*(x+1), (x+1)(x-2) -> (x+1)*(x-2), x(x+1) -> x*(x+1), )x -> )*x
    expr = expr.replace(/(\d)\s*(?=[a-zA-Z(])/g, '$1*');
    expr = expr.replace(/\)\s*(?=[0-9a-zA-Z(])/g, ')*');
    expr = expr.replace(/\bx\s*(?=\()/g, 'x*');

    // Replace known math tokens with Math.*
    const allowedFns = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'abs', 'sqrt', 'exp', 'log', 'ln', 'pow', 'floor', 'ceil'];
    const tokenRegex = /\b([a-zA-Z_][a-zA-Z0-9_]*)\b/g;
    const unknownTokens = [];

    const transformed = expr.replace(tokenRegex, (match) => {
      const lower = match.toLowerCase();
      if (lower === 'x') return 'x';
      if (lower === 'pi') return 'Math.PI';
      if (lower === 'e') return 'Math.E';
      if (lower === 'ln') return 'Math.log';
      if (lower === 'log') return 'Math.log10';
      if (allowedFns.includes(lower)) return 'Math.' + lower;
      unknownTokens.push(match);
      return match;
    });

    if (unknownTokens.length > 0) {
      throw new Error(`Không nhận diện được ký hiệu: ${unknownTokens.join(', ')}.`);
    }

    let fn;
    try {
      // eslint-disable-next-line no-new-func
      fn = new Function('x', `"use strict"; return (${transformed});`);
      // Quick smoke test
      const testVal = fn(0);
      if (typeof testVal !== 'number') {
        throw new Error('Biểu thức không trả về giá trị số.');
      }
    } catch (err) {
      throw new Error('Cú pháp biểu thức không hợp lệ. Vui lòng kiểm tra lại dấu ngoặc và phép toán.');
    }

    return function safeFn(x) {
      try {
        const v = fn(x);
        return Number.isFinite(v) ? v : NaN;
      } catch (_) {
        return NaN;
      }
    };
  }

  /**
   * Build evaluator function f(x) from structured problem config.
   */
  function buildFunction(config) {
    const mode = config.mode || 'poly';

    if (mode === 'roots') {
      const roots = Array.isArray(config.roots) ? config.roots.filter(Number.isFinite) : [];
      const k = Number.isFinite(config.k) && config.k !== 0 ? config.k : 1;
      const shiftC = Number.isFinite(config.shiftC) ? config.shiftC : 2;
      const mid = (config.a + config.b) / 2;

      if (roots.length === 0) {
        // Smooth parabola centered at mid, shifted by shiftC, never crossing Ox if k and shiftC have opposite signs or appropriate offset
        return (x) => k * (x - mid) * (x - mid) + shiftC;
      }

      return (x) => {
        let prod = k;
        for (let i = 0; i < roots.length; i++) {
          prod *= (x - roots[i]);
        }
        return prod;
      };
    }

    if (mode === 'poly') {
      const p = config.poly || { c3: 0, c2: -0.5, c1: 2, c0: 0.5 };
      const c3 = Number(p.c3) || 0;
      const c2 = Number(p.c2) || 0;
      const c1 = Number(p.c1) || 0;
      const c0 = Number(p.c0) || 0;
      return (x) => ((c3 * x + c2) * x + c1) * x + c0;
    }

    if (mode === 'expr') {
      return compileExpression(config.expr);
    }

    throw new Error('Chế độ hàm số không hợp lệ.');
  }

  /**
   * Refine a root in [left, right] where f(left) and f(right) have opposite signs.
   */
  function bisectRoot(fn, left, right) {
    let lo = left;
    let hi = right;
    let flo = fn(lo);
    for (let i = 0; i < 60; i++) {
      const mid = 0.5 * (lo + hi);
      const fmid = fn(mid);
      if (Math.abs(fmid) < 1e-12 || hi - lo < 1e-11) return mid;
      if ((flo > 0 && fmid > 0) || (flo < 0 && fmid < 0)) {
        lo = mid;
        flo = fmid;
      } else {
        hi = mid;
      }
    }
    return 0.5 * (lo + hi);
  }

  /**
   * Snap near-integer or clean half/quarter roots if f(snapped) is effectively 0.
   */
  function snapRoot(fn, r) {
    const candidates = [
      Math.round(r),
      Math.round(r * 2) / 2,
      Math.round(r * 4) / 4,
      Math.round(r * 10) / 10,
      Math.round(r * 100) / 100
    ];
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (Math.abs(c - r) < 2e-3 && Math.abs(fn(c)) < 1e-6) {
        return Math.abs(c) < 1e-9 ? 0 : c;
      }
    }
    return Math.round(r * 1000) / 1000;
  }

  /**
   * Find all interior sign-changing roots of f(x) on (a, b).
   */
  function findInteriorRoots(fn, a, b) {
    const N = 2000;
    const dx = (b - a) / N;
    const rawRoots = [];
    const eps = 1e-7;

    let prevX = a;
    let prevY = fn(prevX);

    for (let i = 1; i <= N; i++) {
      const curX = a + i * dx;
      const curY = fn(curX);

      if (!Number.isFinite(prevY) || !Number.isFinite(curY)) {
        prevX = curX;
        prevY = curY;
        continue;
      }

      if (Math.abs(curY) < eps) {
        rawRoots.push(curX);
      } else if ((prevY > 0 && curY < 0) || (prevY < 0 && curY > 0)) {
        rawRoots.push(bisectRoot(fn, prevX, curX));
      }

      prevX = curX;
      prevY = curY;
    }

    // Deduplicate & filter strictly inside (a, b)
    const margin = Math.max(1e-3, (b - a) * 1e-4);
    const cleaned = [];
    rawRoots.sort((u, v) => u - v);

    for (let i = 0; i < rawRoots.length; i++) {
      const r = snapRoot(fn, rawRoots[i]);
      if (r <= a + margin || r >= b - margin) continue;
      if (cleaned.length === 0 || Math.abs(r - cleaned[cleaned.length - 1]) > 1e-2) {
        cleaned.push(r);
      }
    }

    return cleaned;
  }

  /**
   * Determine dominant sign of f(x) on (x0, x1): +1 for >= 0, -1 for <= 0.
   */
  function detectIntervalSign(fn, x0, x1) {
    const probes = [0.15, 0.32, 0.5, 0.68, 0.85];
    let sum = 0;
    for (let i = 0; i < probes.length; i++) {
      const y = fn(x0 + (x1 - x0) * probes[i]);
      if (Number.isFinite(y)) sum += y;
    }
    return sum >= 0 ? 1 : -1;
  }

  /**
   * Analyze a problem config completely:
   * - Evaluates function
   * - Finds interior roots & splits [a, b] into sign-consistent sub-intervals
   * - Generates LaTeX strings for Step 1 and Step 2
   */
  function analyzeProblem(config) {
    const a = Number(config.a);
    const b = Number(config.b);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a >= b) {
      throw new Error('Cận tích phân không hợp lệ: cần thỏa mãn a < b.');
    }

    const fn = buildFunction(config);
    const candidateRoots = findInteriorRoots(fn, a, b);

    // Build initial sub-intervals
    const rawBounds = [a, ...candidateRoots, b];
    const rawIntervals = [];
    for (let i = 0; i < rawBounds.length - 1; i++) {
      const start = rawBounds[i];
      const end = rawBounds[i + 1];
      const sign = detectIntervalSign(fn, start, end);
      rawIntervals.push({ start, end, sign });
    }

    // Merge consecutive intervals with identical sign (e.g. tangent touch without crossing)
    const intervals = [];
    for (let i = 0; i < rawIntervals.length; i++) {
      const cur = rawIntervals[i];
      if (intervals.length > 0 && intervals[intervals.length - 1].sign === cur.sign) {
        intervals[intervals.length - 1].end = cur.end;
      } else {
        intervals.push({ ...cur });
      }
    }

    // Interior split points that actually separate opposite signs
    const splitRoots = [];
    for (let i = 0; i < intervals.length - 1; i++) {
      splitRoots.push(intervals[i].end);
    }

    // Build Step 1 ("Đọc hình") descriptors
    const step1Items = intervals.map((seg, idx) => {
      const aStr = formatLatexNum(seg.start);
      const bStr = formatLatexNum(seg.end);
      const isPos = seg.sign > 0;
      return {
        index: idx,
        start: seg.start,
        end: seg.end,
        sign: seg.sign,
        rangeLatex: `[${aStr};\\,${bStr}]`,
        condLatex: isPos ? 'f(x) \\ge 0' : 'f(x) \\le 0',
        positionText: isPos
          ? 'đồ thị nằm phía trên trục hoành'
          : 'đồ thị nằm phía dưới trục hoành'
      };
    });

    // Build Step 2 ("Công thức") LaTeX
    const aL = formatLatexNum(a);
    const bL = formatLatexNum(b);

    const generalLatex = `S = \\int_{${aL}}^{${bL}} |f(x)|\\,dx`;

    let splitAbsLatex = null;
    if (intervals.length > 1) {
      const terms = intervals.map(
        (seg) => `\\int_{${formatLatexNum(seg.start)}}^{${formatLatexNum(seg.end)}} |f(x)|\\,dx`
      );
      splitAbsLatex = `S = ${terms.join(' + ')}`;
    }

    const finalTerms = intervals.map((seg, idx) => {
      const sL = formatLatexNum(seg.start);
      const eL = formatLatexNum(seg.end);
      const integral = `\\int_{${sL}}^{${eL}} f(x)\\,dx`;
      if (idx === 0) {
        return seg.sign > 0 ? integral : `-${integral}`;
      }
      return seg.sign > 0 ? `+ ${integral}` : `- ${integral}`;
    });

    const finalLatex = `S = ${finalTerms.join(' ')}`;

    return {
      config: { ...config, a, b },
      fn,
      a,
      b,
      splitRoots,
      intervals,
      step1Items,
      step2: {
        generalLatex,
        splitAbsLatex,
        finalLatex
      }
    };
  }

  /**
   * Parse comma/semicolon-separated numbers string into sorted numeric array.
   */
  function parseRootsInput(str) {
    if (!str || !str.trim()) return [];
    const parts = str
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const nums = [];
    for (let i = 0; i < parts.length; i++) {
      const v = Number(parts[i]);
      if (!Number.isFinite(v)) {
        throw new Error(`Nghiệm "${parts[i]}" không phải là số hợp lệ.`);
      }
      nums.push(v);
    }
    nums.sort((u, v) => u - v);
    return nums;
  }

  global.MathEngine = {
    PRESETS,
    formatNum,
    formatLatexNum,
    compileExpression,
    buildFunction,
    analyzeProblem,
    parseRootsInput
  };
})(window);
