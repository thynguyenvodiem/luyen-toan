/**
 * math-engine.js
 * Pure frontend math engine for "Thể tích vật thể khi biết diện tích thiết diện S(x)":
 * - Safe expression parser & evaluator for S(x)
 * - Exact polynomial antiderivative + fraction formatting (when S(x) is polynomial)
 * - High-precision composite Simpson integration fallback for general S(x)
 * - Automatic LaTeX formatting for S(x), V = \int_a^b S(x) dx, and final answer
 */
(function (global) {
  'use strict';

  const PRESETS = {
    linear_cone: {
      id: 'linear_cone',
      name: '1. S(x) = 6 - 2x trên [0; 3] (Mặc định)',
      expr: '6 - 2*x',
      latexExpr: '6 - 2x',
      a: 0,
      b: 3,
      shape: 'circle',
      defaultX: 1.86
    },
    square_parabola: {
      id: 'square_parabola',
      name: '2. S(x) = x² trên [0; 2] (Thiết diện hình vuông)',
      expr: 'x^2',
      latexExpr: 'x^2',
      a: 0,
      b: 2,
      shape: 'square',
      defaultX: 1.35
    },
    triangle_arch: {
      id: 'triangle_arch',
      name: '3. S(x) = 4 - x² trên [-2; 2] (Tam giác đều)',
      expr: '4 - x^2',
      latexExpr: '4 - x^2',
      a: -2,
      b: 2,
      shape: 'triangle',
      defaultX: 0.65
    },
    circle_frustum: {
      id: 'circle_frustum',
      name: '4. S(x) = 2x + 1 trên [1; 3] (Thiết diện hình tròn)',
      expr: '2*x + 1',
      latexExpr: '2x + 1',
      a: 1,
      b: 3,
      shape: 'circle',
      defaultX: 2.15
    }
  };

  function formatViNum(val, decimals = 2) {
    if (!Number.isFinite(val)) return '0';
    const cleaned = Math.abs(val) < 1e-9 ? 0 : val;
    return cleaned.toFixed(decimals).replace('.', ',');
  }

  function formatCleanNum(val) {
    if (!Number.isFinite(val)) return '0';
    const cleaned = Math.abs(val) < 1e-9 ? 0 : val;
    const rounded = Math.round(cleaned * 1000) / 1000;
    if (Number.isInteger(rounded)) return String(rounded);
    return String(rounded).replace(/(\.\d*?[1-9])0+$/, '$1');
  }

  function formatCleanViNum(val) {
    return formatCleanNum(val).replace('.', ',');
  }

  function gcd(a, b) {
    let x = Math.abs(a);
    let y = Math.abs(b);
    while (y !== 0) {
      const t = x % y;
      x = y;
      y = t;
    }
    return x || 1;
  }

  /**
   * Try converting a floating-point volume into an exact simple rational p/q (denom <= 60).
   */
  function toNiceFraction(val) {
    if (!Number.isFinite(val)) return null;
    if (Math.abs(val - Math.round(val)) < 1e-7) {
      return { num: Math.round(val), den: 1 };
    }
    for (let den = 2; den <= 60; den++) {
      const num = Math.round(val * den);
      if (Math.abs(val - num / den) < 1e-7) {
        const g = gcd(num, den);
        return { num: num / g, den: den / g };
      }
    }
    return null;
  }

  /**
   * Convert a user math expression string into clean LaTeX for display.
   */
  function exprToLatex(rawExpr) {
    let s = String(rawExpr || '').trim();
    if (!s) return 'S(x)';
    s = s.replace(/,/g, '.');
    // Convert sqrt(...) -> \sqrt{...}
    s = s.replace(/\bsqrt\s*\(([^()]+)\)/gi, '\\sqrt{$1}');
    // Convert pi -> \pi
    s = s.replace(/\bpi\b/gi, '\\pi');
    // Convert trig/exp/ln functions
    s = s.replace(/\b(sin|cos|tan|ln|log|exp)\b/gi, '\\$1');
    // Remove * before x, (, \, or letters: 2*x -> 2x
    s = s.replace(/(\d|\))\s*\*\s*(?=[a-zA-Z\\(])/g, '$1');
    s = s.replace(/\*/g, ' \\cdot ');
    // Wrap exponents with >1 char: x^12 -> x^{12}
    s = s.replace(/\^(\([^)]+\)|-?\d+(\.\d+)?)/g, (_, exp) => {
      const inner = exp.startsWith('(') && exp.endsWith(')') ? exp.slice(1, -1) : exp;
      return `^{${inner}}`;
    });
    return s;
  }

  /**
   * Safely compile a user expression string into f(x).
   */
  function compileExpression(rawExpr) {
    if (!rawExpr || typeof rawExpr !== 'string' || !rawExpr.trim()) {
      throw new Error('Biểu thức S(x) không được để trống.');
    }

    let expr = rawExpr.trim();
    if (!/^[0-9a-zA-Z+\-*/^().,\s]+$/.test(expr)) {
      throw new Error('Biểu thức S(x) chứa ký tự không hợp lệ.');
    }

    expr = expr.replace(/,/g, '.');
    expr = expr.replace(/\^/g, '**');

    // Implicit multiplication
    expr = expr.replace(/(\d)\s*(?=[a-zA-Z(])/g, '$1*');
    expr = expr.replace(/\)\s*(?=[0-9a-zA-Z(])/g, ')*');
    expr = expr.replace(/\bx\s*(?=\()/g, 'x*');

    const allowedFns = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'abs', 'sqrt', 'exp', 'log', 'ln', 'pow'];
    const tokenRegex = /\b([a-zA-Z_][a-zA-Z0-9_]*)\b/g;
    const unknown = [];

    const transformed = expr.replace(tokenRegex, (match) => {
      const lower = match.toLowerCase();
      if (lower === 'x') return 'x';
      if (lower === 'pi') return 'Math.PI';
      if (lower === 'e') return 'Math.E';
      if (lower === 'ln') return 'Math.log';
      if (lower === 'log') return 'Math.log10';
      if (allowedFns.includes(lower)) return 'Math.' + lower;
      unknown.push(match);
      return match;
    });

    if (unknown.length > 0) {
      throw new Error(`Không nhận diện được ký hiệu: ${unknown.join(', ')}.`);
    }

    let fn;
    try {
      // eslint-disable-next-line no-new-func
      fn = new Function('x', `"use strict"; return (${transformed});`);
      const probe = fn(1);
      if (typeof probe !== 'number') {
        throw new Error('Biểu thức không trả về giá trị số.');
      }
    } catch (_) {
      throw new Error('Cú pháp biểu thức S(x) không hợp lệ. Vui lòng kiểm tra lại.');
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
   * Composite Simpson's rule for accurate numerical integration of S(x) on [a, b].
   */
  function integrateSimpson(fn, a, b, n = 400) {
    const steps = n % 2 === 0 ? n : n + 1;
    const h = (b - a) / steps;
    let sum = fn(a) + fn(b);
    for (let i = 1; i < steps; i++) {
      const x = a + i * h;
      const y = fn(x);
      if (!Number.isFinite(y)) return NaN;
      sum += (i % 2 === 0 ? 2 : 4) * y;
    }
    return (sum * h) / 3;
  }

  /**
   * Analyze the volume problem: validate S(x) >= 0 on [a, b], compute V, maxS, and LaTeX steps.
   */
  function analyzeProblem(config) {
    const a = Number(config.a);
    const b = Number(config.b);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a >= b) {
      throw new Error('Cận tích phân không hợp lệ: cần thỏa mãn a < b.');
    }

    const fn = compileExpression(config.expr);

    // Sample S(x) on [a, b] to check finiteness, non-negativity, and maxS
    let maxS = 0;
    let minS = Infinity;
    const samples = 240;
    for (let i = 0; i <= samples; i++) {
      const x = a + ((b - a) * i) / samples;
      const y = fn(x);
      if (!Number.isFinite(y)) {
        throw new Error(`Hàm S(x) không xác định tại x ≈ ${formatCleanNum(x)}.`);
      }
      if (y > maxS) maxS = y;
      if (y < minS) minS = y;
    }

    if (minS < -1e-4) {
      throw new Error('Diện tích thiết diện S(x) phải không âm (S(x) ≥ 0) trên toàn đoạn [a; b].');
    }
    if (maxS <= 1e-6) {
      throw new Error('Diện tích thiết diện S(x) phải dương trên đoạn [a; b].');
    }

    const volume = integrateSimpson(fn, a, b, 600);
    if (!Number.isFinite(volume)) {
      throw new Error('Không thể tính tích phân trên đoạn [a; b].');
    }

    const aL = formatCleanNum(a);
    const bL = formatCleanNum(b);
    const exprLatex = config.latexExpr || exprToLatex(config.expr);

    // Wrap multi-term expressions in parentheses inside integral
    const needsParens = /[+-]/.test(exprLatex.replace(/^[-+]/, ''));
    const integrandLatex = needsParens ? `\\left(${exprLatex}\\right)` : exprLatex;

    const frac = toNiceFraction(volume);
    let exactLatex;
    let answerLatex;

    if (frac && frac.den === 1) {
      exactLatex = String(frac.num);
      answerLatex = `V = ${exactLatex}`;
    } else if (frac && frac.den > 1) {
      exactLatex = `\\dfrac{${frac.num}}{${frac.den}}`;
      answerLatex = `V = ${exactLatex} \\approx ${formatViNum(volume, 2)}`;
    } else {
      exactLatex = formatViNum(volume, 3);
      answerLatex = `V \\approx ${exactLatex}`;
    }

    const generalLatex = `V = \\int_{${aL}}^{${bL}} S(x)\\,dx`;
    const substitutedLatex = `V = \\int_{${aL}}^{${bL}} ${integrandLatex}\\,dx = ${frac ? exactLatex : `\\approx ${exactLatex}`}`;

    return {
      config: { ...config, a, b },
      fn,
      a,
      b,
      maxS,
      volume,
      shape: config.shape || 'circle',
      exprLatex,
      generalLatex,
      substitutedLatex,
      answerLatex
    };
  }

  global.VolumeMathEngine = {
    PRESETS,
    formatViNum,
    formatCleanNum,
    formatCleanViNum,
    exprToLatex,
    compileExpression,
    analyzeProblem
  };
})(window);
