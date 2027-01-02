/**
 * math-engine.js
 * Pure frontend math engine for "Diện tích hình phẳng giữa hai đồ thị":
 * - 4 curated presets: (x^2 & x+2), (x^3-x & x), (-x^2+4 & x^2-2), (sqrt(x) & x/2)
 * - Automatic intersection finder for f(x) = g(x) (bisection + clean integer/fraction/sqrt snapping)
 * - Sub-interval dominance analysis (which curve lies on top)
 * - Exact fraction & k*sqrt(n) recognition for area S
 * - Automatic Vietnamese VN-Math LaTeX generation for Steps 1, 2, 3 (including \left[\begin{array}{l}...\end{array}\right.)
 */
(function (global) {
  'use strict';

  const PRESETS = {
    parabola_line: {
      id: 'parabola_line',
      name: '1. y = x² và y = x + 2 (Mặc định)',
      fExpr: 'x^2',
      gExpr: 'x + 2',
      fLatex: 'x^2',
      gLatex: 'x + 2',
      searchMin: -8,
      searchMax: 8
    },
    cubic_line: {
      id: 'cubic_line',
      name: '2. y = x³ - x và y = x',
      fExpr: 'x^3 - x',
      gExpr: 'x',
      fLatex: 'x^3 - x',
      gLatex: 'x',
      searchMin: -5,
      searchMax: 5
    },
    two_parabolas: {
      id: 'two_parabolas',
      name: '3. y = -x² + 4 và y = x² - 2',
      fExpr: '-x^2 + 4',
      gExpr: 'x^2 - 2',
      fLatex: '-x^2 + 4',
      gLatex: 'x^2 - 2',
      searchMin: -6,
      searchMax: 6
    },
    sqrt_line: {
      id: 'sqrt_line',
      name: '4. y = √x và y = x/2',
      fExpr: 'sqrt(x)',
      gExpr: 'x/2',
      fLatex: '\\sqrt{x}',
      gLatex: '\\dfrac{x}{2}',
      searchMin: 0,
      searchMax: 10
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
    if (Math.abs(val - Math.round(val)) < 5e-5) {
      return { num: Math.round(val), den: 1 };
    }
    for (let den = 2; den <= maxDen; den++) {
      const num = Math.round(val * den);
      if (Math.abs(val - num / den) < 5e-5) {
        const g = gcd(num, den);
        return { num: num / g, den: den / g };
      }
    }
    return null;
  }

  /**
   * Format a root or area nicely in LaTeX & plain Unicode (handles integers, fractions, and k*sqrt(2,3,5)).
   */
  function formatNiceSymbolic(val) {
    const frac = toNiceFraction(val, 40);
    if (frac) {
      if (frac.den === 1) {
        return { latex: String(frac.num), label: String(frac.num), exact: true };
      }
      return {
        latex: `\\dfrac{${frac.num}}{${frac.den}}`,
        label: `${frac.num}/${frac.den}`,
        exact: true
      };
    }

    const rads = [2, 3, 5, 6];
    for (let i = 0; i < rads.length; i++) {
      const r = rads[i];
      const rf = toNiceFraction(val / Math.sqrt(r), 16);
      if (rf && rf.num !== 0 && Math.abs(rf.num) <= 30) {
        const sign = rf.num < 0 ? '-' : '';
        const absN = Math.abs(rf.num);
        if (rf.den === 1) {
          const c = absN === 1 ? '' : String(absN);
          return { latex: `${sign}${c}\\sqrt{${r}}`, label: `${sign}${c}√${r}`, exact: true };
        }
        const numL = absN === 1 ? `\\sqrt{${r}}` : `${absN}\\sqrt{${r}}`;
        const numT = absN === 1 ? `√${r}` : `${absN}√${r}`;
        return {
          latex: `${sign}\\dfrac{${numL}}{${rf.den}}`,
          label: `${sign}${numT}/${rf.den}`,
          exact: true
        };
      }
    }

    const rounded = formatCleanNum(val);
    return { latex: rounded.replace('.', '{,}'), label: rounded.replace('.', ','), exact: false };
  }

  function exprToLatex(rawExpr) {
    let s = String(rawExpr || '').trim();
    if (!s) return '0';
    s = s.replace(/π/g, 'pi').replace(/√\s*\(([^()]+)\)/g, 'sqrt($1)').replace(/√\s*([a-zA-Z0-9]+)/g, 'sqrt($1)');
    s = s.replace(/,/g, '.');
    // Convert simple x/2 -> \dfrac{x}{2}
    s = s.replace(/^([a-zA-Z0-9]+)\s*\/\s*(\d+)$/, '\\dfrac{$1}{$2}');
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
      throw new Error('Biểu thức hàm số không được để trống.');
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
      if (typeof probe !== 'number') throw new Error();
    } catch (_) {
      throw new Error(`Cú pháp biểu thức "${rawExpr}" không hợp lệ.`);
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

  function bisectRoot(diffFn, lo, hi) {
    let a = lo;
    let b = hi;
    let fa = diffFn(a);
    for (let i = 0; i < 64; i++) {
      const m = 0.5 * (a + b);
      const fm = diffFn(m);
      if (!Number.isFinite(fm)) break;
      if (Math.abs(fm) < 1e-12 || b - a < 1e-11) return m;
      if ((fa > 0 && fm > 0) || (fa < 0 && fm < 0)) {
        a = m;
        fa = fm;
      } else {
        b = m;
      }
    }
    return 0.5 * (a + b);
  }

  function snapRoot(diffFn, r) {
    const candidates = [
      Math.round(r),
      Math.round(r * 2) / 2,
      Math.round(r * 4) / 4,
      Math.sqrt(2), -Math.sqrt(2),
      Math.sqrt(3), -Math.sqrt(3),
      Math.sqrt(5), -Math.sqrt(5),
      Math.PI, -Math.PI, Math.PI / 2, -Math.PI / 2
    ];
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (Math.abs(c - r) < 2e-3) {
        const v = diffFn(c);
        if (Number.isFinite(v) && Math.abs(v) < 1e-6) {
          return Math.abs(c) < 1e-9 ? 0 : c;
        }
      }
    }
    return Math.abs(r) < 1e-8 ? 0 : r;
  }

  function findIntersections(fFn, gFn, xMin, xMax) {
    const diff = (x) => {
      const fv = fFn(x);
      const gv = gFn(x);
      return Number.isFinite(fv) && Number.isFinite(gv) ? fv - gv : NaN;
    };

    const N = 4000;
    const dx = (xMax - xMin) / N;
    const raw = [];

    let prevX = xMin;
    let prevD = diff(prevX);

    if (Number.isFinite(prevD) && Math.abs(prevD) < 1e-7) {
      raw.push(prevX);
    }

    for (let i = 1; i <= N; i++) {
      const curX = xMin + i * dx;
      const curD = diff(curX);

      if (!Number.isFinite(curD)) {
        prevX = curX;
        prevD = curD;
        continue;
      }

      if (Math.abs(curD) < 1e-7) {
        raw.push(curX);
      } else if (Number.isFinite(prevD) && ((prevD > 0 && curD < 0) || (prevD < 0 && curD > 0))) {
        raw.push(bisectRoot(diff, prevX, curX));
      }

      prevX = curX;
      prevD = curD;
    }

    raw.sort((u, v) => u - v);
    const cleaned = [];
    for (let i = 0; i < raw.length; i++) {
      const r = snapRoot(diff, raw[i]);
      if (cleaned.length === 0 || Math.abs(r - cleaned[cleaned.length - 1]) > 2e-2) {
        cleaned.push(r);
      }
    }
    return cleaned;
  }

  /**
   * Sin-squared substituted Simpson's rule: x = a + (b-a)*sin^2(t), t in [0, pi/2].
   * Eliminates sqrt(x) endpoint singularities to full machine precision!
   */
  function integrateSimpson(fn, a, b, n = 400) {
    const steps = n % 2 === 0 ? n : n + 1;
    const tMax = Math.PI / 2;
    const dt = tMax / steps;
    const span = b - a;
    const evalIntegrand = (t) => {
      const s = Math.sin(t);
      const x = a + span * s * s;
      const y = fn(x);
      return Number.isFinite(y) ? y * span * Math.sin(2 * t) : 0;
    };
    let sum = evalIntegrand(0) + evalIntegrand(tMax);
    for (let i = 1; i < steps; i++) {
      const t = i * dt;
      sum += (i % 2 === 0 ? 2 : 4) * evalIntegrand(t);
    }
    return (sum * dt) / 3;
  }

  function wrapParenIfCompound(latex) {
    const trimmed = latex.trim();
    const hasInnerOp = /[+-]/.test(trimmed.replace(/^[-+]/, ''));
    return hasInnerOp ? `\\left(${trimmed}\\right)` : trimmed;
  }

  function analyzeProblem(config) {
    const fFn = compileExpression(config.fExpr);
    const gFn = compileExpression(config.gExpr);

    const searchMin = Number.isFinite(Number(config.searchMin)) ? Number(config.searchMin) : -10;
    const searchMax = Number.isFinite(Number(config.searchMax)) ? Number(config.searchMax) : 10;

    const rootVals = findIntersections(fFn, gFn, searchMin, searchMax);
    if (rootVals.length < 2) {
      throw new Error(
        'Hai đồ thị chưa có đủ 2 giao điểm trên khoảng khảo sát để tạo thành hình phẳng kín. Vui lòng kiểm tra lại f(x) và g(x).'
      );
    }

    const roots = rootVals.map((x) => {
      const sym = formatNiceSymbolic(x);
      return { x, y: fFn(x), latex: sym.latex, label: sym.label };
    });

    const a = roots[0].x;
    const b = roots[roots.length - 1].x;
    const fLatex = config.fLatex || exprToLatex(config.fExpr);
    const gLatex = config.gLatex || exprToLatex(config.gExpr);

    // Analyze each sub-interval between consecutive intersections
    const intervals = [];
    let totalArea = 0;

    for (let i = 0; i < roots.length - 1; i++) {
      const r0 = roots[i];
      const r1 = roots[i + 1];
      const mid = 0.5 * (r0.x + r1.x);
      const diffMid = fFn(mid) - gFn(mid);
      const topIsF = diffMid >= 0;

      const absDiff = (x) => Math.abs(fFn(x) - gFn(x));
      const segArea = integrateSimpson(absDiff, r0.x, r1.x, 500);
      totalArea += segArea;

      intervals.push({
        index: i,
        start: r0.x,
        end: r1.x,
        startLatex: r0.latex,
        endLatex: r1.latex,
        topIsF,
        area: segArea,
        compareLatex: topIsF ? `${fLatex} \\ge ${gLatex}` : `${gLatex} \\ge ${fLatex}`,
        diffLatex: topIsF
          ? `${wrapParenIfCompound(fLatex)} - ${wrapParenIfCompound(gLatex)}`
          : `${wrapParenIfCompound(gLatex)} - ${wrapParenIfCompound(fLatex)}`
      });
    }

    // Step 1 LaTeX: f(x) = g(x) <=> [ x = r1 \\ x = r2 ...
    const rootLines = roots.map((r) => `x = ${r.latex}`).join(' \\\\ ');
    const step1Latex = `${fLatex} = ${gLatex} \\iff \\left[\\begin{array}{l} ${rootLines} \\end{array}\\right.`;

    // Step 2 LaTeX: S = \int |f(x) - g(x)| dx = sum of positive integrals
    const aL = roots[0].latex;
    const bL = roots[roots.length - 1].latex;
    const absGeneralLatex = `S = \\int_{${aL}}^{${bL}} \\left|f(x) - g(x)\\right|\\,dx`;
    const integralTerms = intervals.map(
      (seg) => `\\int_{${seg.startLatex}}^{${seg.endLatex}} \\left[${seg.diffLatex}\\right]\\,dx`
    );
    const step2IntegralLatex = `S = ${integralTerms.join(' + ')}`;

    // Step 3 LaTeX: Area value
    const areaSym = formatNiceSymbolic(totalArea);
    const step3EvalLatex = areaSym.exact
      ? `S = ${integralTerms.join(' + ')} = ${areaSym.latex}`
      : `S = ${integralTerms.join(' + ')} \\approx ${formatViNum(totalArea, 2)}`;

    const answerLatex = areaSym.exact
      ? `S = ${areaSym.latex}`
      : `S \\approx ${formatViNum(totalArea, 2)}`;

    const badgeText = areaSym.exact ? areaSym.label : formatViNum(totalArea, 2);

    return {
      config: { ...config },
      fFn,
      gFn,
      fLatex,
      gLatex,
      a,
      b,
      roots,
      intervals,
      totalArea,
      areaBadgeText: badgeText,
      step1Latex,
      absGeneralLatex,
      step2IntegralLatex,
      step3EvalLatex,
      answerLatex
    };
  }

  global.TwoCurvesMathEngine = {
    PRESETS,
    formatViNum,
    formatCleanNum,
    exprToLatex,
    compileExpression,
    analyzeProblem
  };
})(window);
