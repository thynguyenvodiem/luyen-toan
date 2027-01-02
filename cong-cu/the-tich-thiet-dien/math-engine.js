/**
 * math-engine.js
 * Pure frontend math engine for "Thể tích vật thể khi biết diện tích thiết diện S(x)":
 * - Supports symbolic bounds like pi, pi/2, 2*pi, sqrt(2), e, fractions, and decimals
 * - 6 curated textbook presets including sqrt(x) + 1 and sin(x) + 1 on [0; pi]
 * - Safe expression parser & evaluator for S(x)
 * - High-precision Simpson integration + exact rational / (p + q*pi) recognition
 */
(function (global) {
  'use strict';

  const PRESETS = {
    linear_cone: {
      id: 'linear_cone',
      name: '1. S(x) = 6 - 2x trên đoạn [0; 3]',
      expr: '6 - 2*x',
      latexExpr: '6 - 2x',
      aExpr: '0',
      bExpr: '3',
      shape: 'circle',
      defaultX: 1.86
    },
    cubic_poly: {
      id: 'cubic_poly',
      name: '2. S(x) = 3x² + 1 trên đoạn [0; 2]',
      expr: '3*x^2 + 1',
      latexExpr: '3x^2 + 1',
      aExpr: '0',
      bExpr: '2',
      shape: 'circle',
      defaultX: 1.25
    },
    parabola_arch: {
      id: 'parabola_arch',
      name: '3. S(x) = 4x - x² trên đoạn [0; 4]',
      expr: '4*x - x^2',
      latexExpr: '4x - x^2',
      aExpr: '0',
      bExpr: '4',
      shape: 'circle',
      defaultX: 2.25
    },
    sqrt_curve: {
      id: 'sqrt_curve',
      name: '4. S(x) = √x + 1 trên đoạn [0; 4]',
      expr: 'sqrt(x) + 1',
      latexExpr: '\\sqrt{x} + 1',
      aExpr: '0',
      bExpr: '4',
      shape: 'circle',
      defaultX: 2.10
    },
    sin_wave: {
      id: 'sin_wave',
      name: '5. S(x) = sin x + 1 trên đoạn [0; π]',
      expr: 'sin(x) + 1',
      latexExpr: '\\sin x + 1',
      aExpr: '0',
      bExpr: 'pi',
      shape: 'circle',
      defaultX: 1.95
    },
    square_slice: {
      id: 'square_slice',
      name: '6. S(x) = x² trên [0; 2] (Thiết diện hình vuông)',
      expr: 'x^2',
      latexExpr: 'x^2',
      aExpr: '0',
      bExpr: '2',
      shape: 'square',
      defaultX: 1.35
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

  function toNiceFraction(val) {
    if (!Number.isFinite(val)) return null;
    if (Math.abs(val - Math.round(val)) < 1e-6) {
      return { num: Math.round(val), den: 1 };
    }
    for (let den = 2; den <= 60; den++) {
      const num = Math.round(val * den);
      if (Math.abs(val - num / den) < 1e-6) {
        const g = gcd(num, den);
        return { num: num / g, den: den / g };
      }
    }
    return null;
  }

  /**
   * Recognize clean exact forms like p/q, k*pi/q, or a + b*pi.
   */
  function recognizeExactVolume(val) {
    const frac = toNiceFraction(val);
    if (frac) {
      if (frac.den === 1) return { latex: String(frac.num), isExactInt: true };
      return { latex: `\\dfrac{${frac.num}}{${frac.den}}`, isExactInt: false };
    }

    // Check pure multiple of pi: (p/q) * pi
    const piFrac = toNiceFraction(val / Math.PI);
    if (piFrac && Math.abs(piFrac.num) <= 40 && piFrac.den <= 12) {
      if (piFrac.den === 1) {
        const coeff = piFrac.num === 1 ? '' : piFrac.num === -1 ? '-' : String(piFrac.num);
        return { latex: `${coeff}\\pi`, isExactInt: false };
      }
      const numStr = piFrac.num === 1 ? '\\pi' : `${piFrac.num}\\pi`;
      return { latex: `\\dfrac{${numStr}}{${piFrac.den}}`, isExactInt: false };
    }

    // Check simple linear combination: c + m*pi (e.g. 2 + pi)
    for (let m = -6; m <= 6; m++) {
      if (m === 0) continue;
      const rem = val - m * Math.PI;
      const remFrac = toNiceFraction(rem);
      if (remFrac && Math.abs(remFrac.num) <= 30 && remFrac.den <= 6) {
        const cStr = remFrac.den === 1 ? String(remFrac.num) : `\\dfrac{${remFrac.num}}{${remFrac.den}}`;
        const absM = Math.abs(m) === 1 ? '' : String(Math.abs(m));
        const sign = m > 0 ? '+' : '-';
        if (remFrac.num === 0) return { latex: `${m < 0 ? '-' : ''}${absM}\\pi`, isExactInt: false };
        return { latex: `${cStr} ${sign} ${absM}\\pi`, isExactInt: false };
      }
    }

    return null;
  }

  /**
   * Convert a user math expression string into clean LaTeX.
   */
  function exprToLatex(rawExpr) {
    let s = String(rawExpr || '').trim();
    if (!s) return 'S(x)';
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

  /**
   * Parse a symbolic bound input like "0", "3", "pi", "π", "pi/2", "2*pi", "sqrt(2)", "-1.5".
   * Returns { value, latex, label } where label is nice Unicode for canvas display (e.g. "π", "π/2").
   */
  function parseBoundInput(raw) {
    if (raw === undefined || raw === null) {
      throw new Error('Cận tích phân không được để trống.');
    }
    const orig = String(raw).trim();
    if (!orig) throw new Error('Cận tích phân không được để trống.');

    // Normalize π and √
    let norm = orig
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

    // Build nice LaTeX and short canvas Unicode label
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

  /**
   * Safely compile a user expression string into f(x).
   */
  function compileExpression(rawExpr) {
    if (!rawExpr || typeof rawExpr !== 'string' || !rawExpr.trim()) {
      throw new Error('Biểu thức S(x) không được để trống.');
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

    // Implicit multiplication: 2x -> 2*x, 2pi -> 2*pi, (x+1)(x-2) -> (x+1)*(x-2)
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

    const aL = aParsed.latex;
    const bL = bParsed.latex;
    const exprLatex = config.latexExpr || exprToLatex(config.expr);
    const needsParens = /[+-]/.test(exprLatex.replace(/^[-+]/, ''));
    const integrandLatex = needsParens ? `\\left(${exprLatex}\\right)` : exprLatex;

    const exact = recognizeExactVolume(volume);
    let substitutedLatex;
    let answerLatex;

    if (exact && exact.isExactInt) {
      substitutedLatex = `V = \\int_{${aL}}^{${bL}} ${integrandLatex}\\,dx = ${exact.latex}`;
      answerLatex = `V = ${exact.latex}`;
    } else if (exact) {
      substitutedLatex = `V = \\int_{${aL}}^{${bL}} ${integrandLatex}\\,dx = ${exact.latex}`;
      answerLatex = `V = ${exact.latex} \\approx ${formatViNum(volume, 2)}`;
    } else {
      const approx = formatViNum(volume, 3);
      substitutedLatex = `V = \\int_{${aL}}^{${bL}} ${integrandLatex}\\,dx \\approx ${approx}`;
      answerLatex = `V \\approx ${approx}`;
    }

    const generalLatex = `V = \\int_{${aL}}^{${bL}} S(x)\\,dx`;

    return {
      config: { ...config, aExpr: aParsed.raw, bExpr: bParsed.raw, a, b },
      fn,
      a,
      b,
      aLatex: aL,
      bLatex: bL,
      aLabel: aParsed.label,
      bLabel: bParsed.label,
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
    parseBoundInput,
    compileExpression,
    analyzeProblem
  };
})(window);
