/**
 * math-engine.js
 * Pure frontend math engine for "Quay hình phẳng quanh trục Ox":
 * - 4 curated presets: y = sqrt(x) on [0;4], y = x on [0;3], y = x^2 on [0;2], y = sin(x) on [0;pi]
 * - Supports symbolic bounds (pi, pi/2, 2*pi, sqrt(2), e, fractions, decimals)
 * - Computes V = pi * \int_a^b [f(x)]^2 dx with exact recognition for (p/q)*pi and (p/q)*pi^2
 */
(function (global) {
  'use strict';

  const PRESETS = {
    sqrt_paraboloid: {
      id: 'sqrt_paraboloid',
      name: '1. y = √x, x = 0, x = 4 (Mặc định)',
      expr: 'sqrt(x)',
      latexExpr: '\\sqrt{x}',
      sqLatexExpr: 'x',
      aExpr: '0',
      bExpr: '4'
    },
    linear_cone: {
      id: 'linear_cone',
      name: '2. y = x, x = 0, x = 3 (Hình nón)',
      expr: 'x',
      latexExpr: 'x',
      sqLatexExpr: 'x^2',
      aExpr: '0',
      bExpr: '3'
    },
    quadratic_horn: {
      id: 'quadratic_horn',
      name: '3. y = x², x = 0, x = 2',
      expr: 'x^2',
      latexExpr: 'x^2',
      sqLatexExpr: 'x^4',
      aExpr: '0',
      bExpr: '2'
    },
    sine_spindle: {
      id: 'sine_spindle',
      name: '4. y = sin x, x = 0, x = π',
      expr: 'sin(x)',
      latexExpr: '\\sin x',
      sqLatexExpr: '\\sin^2 x',
      aExpr: '0',
      bExpr: 'pi'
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

  function toNiceFraction(val, maxDen = 60) {
    if (!Number.isFinite(val)) return null;
    if (Math.abs(val - Math.round(val)) < 1e-6) {
      return { num: Math.round(val), den: 1 };
    }
    for (let den = 2; den <= maxDen; den++) {
      const num = Math.round(val * den);
      if (Math.abs(val - num / den) < 1e-6) {
        const g = gcd(num, den);
        return { num: num / g, den: den / g };
      }
    }
    return null;
  }

  /**
   * Recognize exact symbolic volume V = pi * I:
   * - (p/q) * pi
   * - (p/q) * pi^2
   */
  function recognizeRevolutionVolume(integralVal) {
    // 1. Check I = p/q -> V = (p/q) * pi
    const frac = toNiceFraction(integralVal, 60);
    if (frac && frac.num > 0) {
      if (frac.den === 1) {
        const coeff = frac.num === 1 ? '' : String(frac.num);
        return `${coeff}\\pi`;
      }
      const numStr = frac.num === 1 ? '\\pi' : `${frac.num}\\pi`;
      return `\\dfrac{${numStr}}{${frac.den}}`;
    }

    // 2. Check I = (p/q) * pi -> V = (p/q) * pi^2
    const piFrac = toNiceFraction(integralVal / Math.PI, 24);
    if (piFrac && piFrac.num > 0) {
      if (piFrac.den === 1) {
        const coeff = piFrac.num === 1 ? '' : String(piFrac.num);
        return `${coeff}\\pi^2`;
      }
      const numStr = piFrac.num === 1 ? '\\pi^2' : `${piFrac.num}\\pi^2`;
      return `\\dfrac{${numStr}}{${piFrac.den}}`;
    }

    return null;
  }

  function exprToLatex(rawExpr) {
    let s = String(rawExpr || '').trim();
    if (!s) return 'f(x)';
    s = s.replace(/π/g, 'pi').replace(/√\s*\(([^()]+)\)/g, 'sqrt($1)').replace(/√\s*([a-zA-Z0-9]+)/g, 'sqrt($1)');
    s = s.replace(/,/g, '.');
    s = s.replace(/\bsqrt\s*\(([^()]+)\)/gi, '\\sqrt{$1}');
    s = s.replace(/\bpi\b/gi, '\\pi');
    s = s.replace(/\b(sin|cos|tan|ln|log|exp)\s*\(\s*x\s*\)/gi, '\\$1 x');
    s = s.replace(/\b(sin|cos|tan|ln|log|exp)\b/gi, '\\$1');
    s = s.replace(/(\d|\))\s*\*\s*(?=[a-zA-Z\\(])/g, '$1');
    s = s.replace(/\*/g, ' \\cdot ');
    s = s.replace(/\^(\([^)]+\)|-?\d+(\.\d+)?)/g, (_, exp) => {
      const inner = exp.startsWith('(') && exp.endsWith(')') ? exp.slice(1, -1) : exp;
      return `^{${inner}}`;
    });
    return s;
  }

  function compileExpression(rawExpr) {
    if (!rawExpr || typeof rawExpr !== 'string' || !rawExpr.trim()) {
      throw new Error('Biểu thức f(x) không được để trống.');
    }

    let expr = rawExpr
      .trim()
      .replace(/π/g, 'pi')
      .replace(/√\s*\(([^()]+)\)/g, 'sqrt($1)')
      .replace(/√\s*([a-zA-Z0-9]+)/g, 'sqrt($1)');

    if (!/^[0-9a-zA-Z+\-*/^().,\s]+$/.test(expr)) {
      throw new Error('Biểu thức chứa ký tự không hợp lệ.');
    }

    expr = expr.replace(/,/g, '.');
    expr = expr.replace(/\^/g, '**');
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
      throw new Error('Cú pháp biểu thức không hợp lệ. Vui lòng kiểm tra lại.');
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

  function parseBoundInput(raw) {
    if (raw === undefined || raw === null) {
      throw new Error('Cận tích phân không được để trống.');
    }
    const orig = String(raw).trim();
    if (!orig) throw new Error('Cận tích phân không được để trống.');

    const norm = orig
      .replace(/π/g, 'pi')
      .replace(/√\s*\(([^()]+)\)/g, 'sqrt($1)')
      .replace(/√\s*([0-9.]+)/g, 'sqrt($1)')
      .replace(/,/g, '.');

    if (!/^[0-9a-zA-Z+\-*/^().\s]+$/.test(norm)) {
      throw new Error(`Cận "${orig}" chứa ký tự không hợp lệ.`);
    }

    const fn = compileExpression(norm);
    const val = fn(0);
    if (!Number.isFinite(val)) {
      throw new Error(`Không thể tính giá trị số của cận "${orig}".`);
    }

    const compact = norm.replace(/\s+/g, '');
    let latex;
    let label;

    const fracMatch = compact.match(/^(-?)(\d*)\*?pi\/(\d+)$/i);
    const mulPiMatch = compact.match(/^(-?)(\d*)\*?pi$/i);
    if (fracMatch) {
      const sign = fracMatch[1];
      const coeff = fracMatch[2] === '' || fracMatch[2] === '1' ? '' : fracMatch[2];
      const den = fracMatch[3];
      latex = `${sign}\\dfrac{${coeff}\\pi}{${den}}`;
      label = `${sign}${coeff}π/${den}`;
    } else if (mulPiMatch) {
      const sign = mulPiMatch[1];
      const coeff = mulPiMatch[2] === '' || mulPiMatch[2] === '1' ? '' : mulPiMatch[2];
      latex = `${sign}${coeff}\\pi`;
      label = `${sign}${coeff}π`;
    } else if (/^-?\d+(\.\d+)?$/.test(compact)) {
      latex = formatCleanNum(val);
      label = formatCleanViNum(val);
    } else {
      latex = exprToLatex(norm);
      label = orig.replace(/\bpi\b/gi, 'π');
    }

    return { value: val, latex, label, raw: orig };
  }

  function integrateSimpson(fn, a, b, n = 600) {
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

  function analyzeProblem(config) {
    const aParsed = parseBoundInput(config.aExpr !== undefined ? config.aExpr : config.a);
    const bParsed = parseBoundInput(config.bExpr !== undefined ? config.bExpr : config.b);
    const a = aParsed.value;
    const b = bParsed.value;

    if (!Number.isFinite(a) || !Number.isFinite(b) || a >= b) {
      throw new Error('Cận tích phân không hợp lệ: cần thỏa mãn a < b.');
    }

    const fn = compileExpression(config.expr);

    let maxAbsY = 0;
    const samples = 240;
    for (let i = 0; i <= samples; i++) {
      const x = a + ((b - a) * i) / samples;
      const y = fn(x);
      if (!Number.isFinite(y)) {
        throw new Error(`Hàm f(x) không xác định tại x ≈ ${formatCleanNum(x)}.`);
      }
      if (Math.abs(y) > maxAbsY) maxAbsY = Math.abs(y);
    }

    if (maxAbsY <= 1e-6) {
      throw new Error('Hàm số f(x) phải khác 0 trên đoạn [a; b].');
    }

    const sqFn = (x) => {
      const y = fn(x);
      return y * y;
    };

    const integralSq = integrateSimpson(sqFn, a, b, 600);
    if (!Number.isFinite(integralSq)) {
      throw new Error('Không thể tính tích phân trên đoạn [a; b].');
    }

    const volume = Math.PI * integralSq;
    const aL = aParsed.latex;
    const bL = bParsed.latex;
    const exprLatex = config.latexExpr || exprToLatex(config.expr);
    const sqExprLatex = config.sqLatexExpr || `\\left(${exprLatex}\\right)^2`;

    const exactLatex = recognizeRevolutionVolume(integralSq);
    const generalLatex = `V = \\pi \\int_{${aL}}^{${bL}} [f(x)]^2\\,dx`;
    const substitutedLatex = exactLatex
      ? `V = \\pi \\int_{${aL}}^{${bL}} ${sqExprLatex}\\,dx = ${exactLatex}`
      : `V = \\pi \\int_{${aL}}^{${bL}} ${sqExprLatex}\\,dx \\approx ${formatViNum(volume, 2)}`;

    const answerLatex = exactLatex
      ? `V = ${exactLatex} \\approx ${formatViNum(volume, 2)}`
      : `V \\approx ${formatViNum(volume, 2)}`;

    return {
      config: { ...config, aExpr: aParsed.raw, bExpr: bParsed.raw, a, b },
      fn,
      a,
      b,
      aLatex: aL,
      bLatex: bL,
      aLabel: aParsed.label,
      bLabel: bParsed.label,
      maxAbsY,
      integralSq,
      volume,
      exprLatex,
      generalLatex,
      substitutedLatex,
      answerLatex
    };
  }

  global.RevolveMathEngine = {
    PRESETS,
    formatViNum,
    formatCleanNum,
    formatCleanViNum,
    exprToLatex,
    parseBoundInput,
    compileExpression,
    analyzeProblem
  };
})(window);
