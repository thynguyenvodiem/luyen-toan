/**
 * geometry-engine.js
 * Pure frontend 3D spatial geometry engine for "Góc giữa đường thẳng và mặt phẳng":
 * - 6 classic Vietnamese Grade 11 presets (pyramid, regular pyramid, cube, side plane, perp side plane)
 * - Dynamic edge a & height h expression parser (supports a, a*sqrt(3), a/2, 2*a, sqrt(2), etc.)
 * - Exact LaTeX generation for Đề, Bước 1 (Hình chiếu), Bước 2 (Gọi tên góc), Bước 3 (Tính góc & Đáp số)
 */
(function (global) {
  'use strict';

  const PRESETS = {
    sd_base: {
      id: 'sd_base',
      name: '1. Chóp S.ABCD (SA ⊥ đáy) — góc (SD, (ABCD))',
      aVal: 1,
      hExpr: 'a',
      defaultYaw: -0.64,
      defaultPitch: 0.34
    },
    sc_base: {
      id: 'sc_base',
      name: '2. Chóp S.ABCD (SA ⊥ đáy) — góc (SC, (ABCD))',
      aVal: 1,
      hExpr: 'a*sqrt(2)',
      defaultYaw: -0.58,
      defaultPitch: 0.34
    },
    reg_pyramid: {
      id: 'reg_pyramid',
      name: '3. Chóp tứ giác đều S.ABCD — góc (SA, (ABCD))',
      aVal: 1,
      hExpr: 'a/2',
      defaultYaw: -0.62,
      defaultPitch: 0.34
    },
    cube_diag: {
      id: 'cube_diag',
      name: '4. Lập phương ABCD.A\'B\'C\'D\' — góc (A\'C, (ABCD))',
      aVal: 1,
      hExpr: 'a',
      defaultYaw: -0.56,
      defaultPitch: 0.32
    },
    sc_sab: {
      id: 'sc_sab',
      name: '5. Chóp S.ABCD (SA ⊥ đáy) — góc (SC, (SAB))',
      aVal: 1,
      hExpr: 'a',
      defaultYaw: -0.45,
      defaultPitch: 0.30
    },
    side_perp_base: {
      id: 'side_perp_base',
      name: '6. Mặt bên (SAB) ⊥ đáy — góc (SC, (ABCD))',
      aVal: 1,
      hExpr: 'a*sqrt(3)/2',
      defaultYaw: -0.58,
      defaultPitch: 0.34
    }
  };

  function formatViNum(val, decimals = 2) {
    if (!Number.isFinite(val)) return '0';
    const cleaned = Math.abs(val) < 1e-9 ? 0 : val;
    return cleaned.toFixed(decimals).replace('.', ',');
  }

  function formatDegMin(deg) {
    const whole = Math.floor(deg + 1e-7);
    const remMin = Math.round((deg - whole) * 60);
    if (remMin === 0 || Math.abs(deg - Math.round(deg)) < 1e-4) {
      return `${Math.round(deg)}^\\circ`;
    }
    if (remMin === 60) return `${whole + 1}^\\circ`;
    return `${whole}^\\circ ${remMin}'`;
  }

  /**
   * Parse height expression like "a", "a*sqrt(3)", "2*a", "a/2", "a*sqrt(3)/2", "1.5".
   * Returns { value (numeric given aVal), ratioToA (h/a), latex }.
   */
  function parseHeightExpr(rawExpr, aVal) {
    const orig = String(rawExpr || '').trim();
    if (!orig) throw new Error('Chiều cao h không được để trống.');

    let norm = orig
      .replace(/√\s*\(([^()]+)\)/g, 'sqrt($1)')
      .replace(/√\s*([a-zA-Z0-9]+)/g, 'sqrt($1)')
      .replace(/,/g, '.');

    if (!/^[0-9a-zA-Z+\-*/^().\s]+$/.test(norm)) {
      throw new Error('Biểu thức chiều cao h chứa ký tự không hợp lệ.');
    }

    norm = norm.replace(/\^/g, '**');
    norm = norm.replace(/(\d)\s*(?=[a-zA-Z(])/g, '$1*');
    norm = norm.replace(/\)\s*(?=[0-9a-zA-Z(])/g, ')*');
    norm = norm.replace(/\ba\s*(?=[a-zA-Z(])/g, 'a*');

    const allowed = ['sqrt', 'pow'];
    const unknown = [];
    const transformed = norm.replace(/\b([a-zA-Z_][a-zA-Z0-9_]*)\b/g, (m) => {
      const l = m.toLowerCase();
      if (l === 'a') return 'a';
      if (allowed.includes(l)) return 'Math.' + l;
      unknown.push(m);
      return m;
    });
    if (unknown.length > 0) {
      throw new Error(`Không nhận diện được ký hiệu: ${unknown.join(', ')}.`);
    }

    let fn;
    try {
      // eslint-disable-next-line no-new-func
      fn = new Function('a', `"use strict"; return (${transformed});`);
    } catch (_) {
      throw new Error('Cú pháp chiều cao h không hợp lệ.');
    }

    const val = fn(aVal);
    if (!Number.isFinite(val) || val <= 1e-4) {
      throw new Error('Chiều cao h phải là số dương.');
    }

    // Build nice LaTeX for h
    let latex = orig
      .replace(/√\s*\(([^()]+)\)/g, '\\sqrt{$1}')
      .replace(/√\s*([0-9]+)/g, '\\sqrt{$1}')
      .replace(/\bsqrt\s*\(([^()]+)\)/gi, '\\sqrt{$1}')
      .replace(/\*/g, '');
    const fracM = latex.replace(/\s+/g, '').match(/^([^/]+)\/(\d+)$/);
    if (fracM) {
      latex = `\\dfrac{${fracM[1]}}{${fracM[2]}}`;
    }

    return { value: val, ratioToA: val / aVal, latex };
  }

  function recognizeExactTanAndAngle(tanVal) {
    const specials = [
      { v: 1 / Math.sqrt(3), tanL: '\\dfrac{\\sqrt{3}}{3}', degL: '30^\\circ', exact: true },
      { v: 1, tanL: '1', degL: '45^\\circ', exact: true },
      { v: Math.sqrt(3), tanL: '\\sqrt{3}', degL: '60^\\circ', exact: true },
      { v: 1 / Math.sqrt(2), tanL: '\\dfrac{\\sqrt{2}}{2}', degL: null, exact: false },
      { v: Math.sqrt(2), tanL: '\\sqrt{2}', degL: null, exact: false },
      { v: Math.sqrt(3) / Math.sqrt(5), tanL: '\\dfrac{\\sqrt{15}}{5}', degL: null, exact: false },
      { v: 2 / Math.sqrt(5), tanL: '\\dfrac{2\\sqrt{5}}{5}', degL: null, exact: false },
      { v: 0.5, tanL: '\\dfrac{1}{2}', degL: null, exact: false },
      { v: 2, tanL: '2', degL: null, exact: false }
    ];

    const deg = (Math.atan(tanVal) * 180) / Math.PI;
    for (let i = 0; i < specials.length; i++) {
      if (Math.abs(tanVal - specials[i].v) < 1e-4) {
        const sp = specials[i];
        return {
          tanLatex: sp.tanL,
          deg,
          angleLatex: sp.exact ? `= ${sp.degL}` : `= \\arctan\\left(${sp.tanL}\\right) \\approx ${formatDegMin(deg)}`,
          shortBadge: sp.exact ? sp.degL.replace('^\\circ', '°') : `≈ ${formatViNum(deg, 1)}°`,
          exact: sp.exact
        };
      }
    }

    const tanStr = formatViNum(tanVal, 3).replace(',', '{,}');
    return {
      tanLatex: tanStr,
      deg,
      angleLatex: `\\approx ${formatDegMin(deg)}`,
      shortBadge: `≈ ${formatViNum(deg, 1)}°`,
      exact: false
    };
  }

  /**
   * Build full 3D geometry model & step-by-step LaTeX solution for the chosen preset and (a, h).
   */
  function buildGeometry(config) {
    const id = config.id || 'sd_base';
    const aNum = Number(config.aVal);
    if (!Number.isFinite(aNum) || aNum <= 0) {
      throw new Error('Cạnh đáy a phải là số dương.');
    }

    const hParsed = parseHeightExpr(config.hExpr || 'a', aNum);
    const a = 2.0; // normalized 3D base edge for crisp framing
    const h = Math.max(0.55, Math.min(3.8, hParsed.ratioToA * a));
    const half = a / 2;

    // Numeric real-world ratio for exact trigonometry
    const realA = aNum;
    const realH = hParsed.value;
    const aText = aNum === 1 ? 'a' : `${aNum}a`;
    const hText = hParsed.latex;

    let vertices = {};
    let faces = []; // ordered counter-clockwise outward normals for auto hidden-edge culling
    let extraEdges = [];
    let targetPlane = [];
    let lineName = '';
    let planeName = '';
    let pTop = '';
    let hFoot = '';
    let qInt = '';
    let problemHtml = '';
    let step1Html = '';
    let step2Html = '';
    let tanVal = 1;
    let tanRatioFormula = '';
    let triangleName = '';

    // Helper: base square centered at (0, 0, 0) in Oxy horizontal plane, +z is vertical up!
    const baseVerts = {
      A: { x: -half, y: -half, z: 0 },
      B: { x: half, y: -half, z: 0 },
      C: { x: half, y: half, z: 0 },
      D: { x: -half, y: half, z: 0 }
    };

    if (id === 'sd_base' || id === 'sc_base' || id === 'sc_sab') {
      vertices = {
        ...baseVerts,
        S: { x: -half, y: -half, z: h }
      };
      faces = [
        ['A', 'D', 'C', 'B'], // bottom (-z)
        ['S', 'A', 'B'],      // front-left
        ['S', 'B', 'C'],      // right
        ['S', 'C', 'D'],      // back-right
        ['S', 'D', 'A']       // left
      ];

      if (id === 'sd_base') {
        targetPlane = ['A', 'B', 'C', 'D'];
        lineName = 'SD';
        planeName = '(ABCD)';
        pTop = 'S'; hFoot = 'A'; qInt = 'D';
        triangleName = 'SAD';
        tanVal = realH / realA;
        tanRatioFormula = `\\dfrac{SA}{AD} = \\dfrac{${hText}}{${aText}}`;
        problemHtml = `Cho hình chóp $S.ABCD$ có đáy $ABCD$ là hình vuông cạnh $${aText}$, cạnh bên $SA \\perp (ABCD)$ và $SA = ${hText}$. Tính góc giữa đường thẳng $SD$ và mặt phẳng $(ABCD)$.`;
        step1Html = `Ta có $SA \\perp (ABCD)$ nên $A$ là hình chiếu vuông góc của $S$ lên $(ABCD)$, còn $D \\in (ABCD)$.<br/>Suy ra hình chiếu vuông góc của $SD$ lên $(ABCD)$ là $AD$.`;
        step2Html = `Góc giữa đường thẳng $SD$ và mặt phẳng $(ABCD)$ là góc giữa $SD$ và hình chiếu $AD$:`;
      } else if (id === 'sc_base') {
        targetPlane = ['A', 'B', 'C', 'D'];
        lineName = 'SC';
        planeName = '(ABCD)';
        pTop = 'S'; hFoot = 'A'; qInt = 'C';
        triangleName = 'SAC';
        tanVal = realH / (realA * Math.SQRT2);
        tanRatioFormula = `\\dfrac{SA}{AC} = \\dfrac{${hText}}{${aText}\\sqrt{2}}`;
        problemHtml = `Cho hình chóp $S.ABCD$ có đáy $ABCD$ là hình vuông cạnh $${aText}$, cạnh bên $SA \\perp (ABCD)$ và $SA = ${hText}$. Tính góc giữa đường thẳng $SC$ và mặt phẳng $(ABCD)$.`;
        step1Html = `Ta có $SA \\perp (ABCD)$ nên $A$ là hình chiếu vuông góc của $S$ lên $(ABCD)$, còn $C \\in (ABCD)$.<br/>Suy ra hình chiếu vuông góc của $SC$ lên $(ABCD)$ là $AC$.`;
        step2Html = `Góc giữa đường thẳng $SC$ và mặt phẳng $(ABCD)$ là góc giữa $SC$ và hình chiếu $AC$:`;
      } else {
        // sc_sab
        targetPlane = ['S', 'A', 'B'];
        lineName = 'SC';
        planeName = '(SAB)';
        pTop = 'C'; hFoot = 'B'; qInt = 'S';
        triangleName = 'CBS';
        const sb = Math.hypot(realH, realA);
        tanVal = realA / sb;
        tanRatioFormula = `\\dfrac{CB}{SB} = \\dfrac{${aText}}{\\sqrt{SA^2 + AB^2}}`;
        problemHtml = `Cho hình chóp $S.ABCD$ có đáy $ABCD$ là hình vuông cạnh $${aText}$, cạnh bên $SA \\perp (ABCD)$ và $SA = ${hText}$. Tính góc giữa đường thẳng $SC$ và mặt bên $(SAB)$.`;
        step1Html = `Ta có $CB \\perp AB$ (đáy hình vuông) và $CB \\perp SA$ (do $SA \\perp (ABCD)$) $\\Rightarrow CB \\perp (SAB)$.<br/>Suy ra $B$ là hình chiếu của $C$ lên $(SAB)$, nên hình chiếu của $SC$ lên $(SAB)$ là $SB$.`;
        step2Html = `Góc giữa đường thẳng $SC$ và mặt phẳng $(SAB)$ là góc giữa $SC$ và hình chiếu $SB$:`;
      }
    } else if (id === 'reg_pyramid') {
      vertices = {
        ...baseVerts,
        O: { x: 0, y: 0, z: 0 },
        S: { x: 0, y: 0, z: h }
      };
      faces = [
        ['A', 'D', 'C', 'B'],
        ['S', 'A', 'B'],
        ['S', 'B', 'C'],
        ['S', 'C', 'D'],
        ['S', 'D', 'A']
      ];
      extraEdges = [['A', 'C'], ['B', 'D']];
      targetPlane = ['A', 'B', 'C', 'D'];
      lineName = 'SA';
      planeName = '(ABCD)';
      pTop = 'S'; hFoot = 'O'; qInt = 'A';
      triangleName = 'SOA';
      tanVal = realH / ((realA * Math.SQRT2) / 2);
      tanRatioFormula = `\\dfrac{SO}{OA} = \\dfrac{${hText}}{\\frac{${aText}\\sqrt{2}}{2}}`;
      problemHtml = `Cho hình chóp tứ giác đều $S.ABCD$ có cạnh đáy bằng $${aText}$, đường cao $SO = ${hText}$ ($O$ là tâm đáy). Tính góc giữa cạnh bên $SA$ và mặt phẳng đáy $(ABCD)$.`;
      step1Html = `Vì $S.ABCD$ là chóp tứ giác đều nên $SO \\perp (ABCD)$ tại tâm $O$ của đáy.<br/>Suy ra $O$ là hình chiếu của $S$ lên $(ABCD)$, nên hình chiếu của $SA$ lên $(ABCD)$ là $OA$.`;
      step2Html = `Góc giữa cạnh bên $SA$ và mặt phẳng đáy $(ABCD)$ là góc giữa $SA$ và hình chiếu $OA$:`;
    } else if (id === 'cube_diag') {
      vertices = {
        ...baseVerts,
        "A'": { x: -half, y: -half, z: h },
        "B'": { x: half, y: -half, z: h },
        "C'": { x: half, y: half, z: h },
        "D'": { x: -half, y: half, z: h }
      };
      faces = [
        ['A', 'D', 'C', 'B'],
        ["A'", "B'", "C'", "D'"],
        ['A', 'B', "B'", "A'"],
        ['B', 'C', "C'", "B'"],
        ['C', 'D', "D'", "C'"],
        ['D', 'A', "A'", "D'"]
      ];
      targetPlane = ['A', 'B', 'C', 'D'];
      lineName = "A'C";
      planeName = '(ABCD)';
      pTop = "A'"; hFoot = 'A'; qInt = 'C';
      triangleName = "A'AC";
      tanVal = realH / (realA * Math.SQRT2);
      tanRatioFormula = `\\dfrac{A'A}{AC} = \\dfrac{${hText}}{${aText}\\sqrt{2}}`;
      problemHtml = `Cho hình lập phương $ABCD.A'B'C'D'$ cạnh $${aText}$ (chiều cao $AA' = ${hText}$). Tính góc giữa đường chéo $A'C$ và mặt phẳng đáy $(ABCD)$.`;
      step1Html = `Ta có $A'A \\perp (ABCD)$ nên $A$ là hình chiếu vuông góc của $A'$ lên $(ABCD)$, còn $C \\in (ABCD)$.<br/>Suy ra hình chiếu vuông góc của $A'C$ lên $(ABCD)$ là $AC$.`;
      step2Html = `Góc giữa đường chéo $A'C$ và mặt phẳng $(ABCD)$ là góc giữa $A'C$ và hình chiếu $AC$:`;
    } else if (id === 'side_perp_base') {
      vertices = {
        ...baseVerts,
        H: { x: 0, y: -half, z: 0 },
        S: { x: 0, y: -half, z: h }
      };
      faces = [
        ['A', 'D', 'C', 'B'],
        ['S', 'A', 'B'],
        ['S', 'B', 'C'],
        ['S', 'C', 'D'],
        ['S', 'D', 'A']
      ];
      targetPlane = ['A', 'B', 'C', 'D'];
      lineName = 'SC';
      planeName = '(ABCD)';
      pTop = 'S'; hFoot = 'H'; qInt = 'C';
      triangleName = 'SHC';
      const hc = Math.hypot(realA / 2, realA);
      tanVal = realH / hc;
      tanRatioFormula = `\\dfrac{SH}{HC} = \\dfrac{${hText}}{\\frac{${aText}\\sqrt{5}}{2}}`;
      problemHtml = `Cho hình chóp $S.ABCD$ có đáy $ABCD$ là hình vuông cạnh $${aText}$, $\\triangle SAB$ cân tại $S$, mặt bên $(SAB) \\perp (ABCD)$ và đường cao $SH = ${hText}$ ($H$ là trung điểm $AB$). Tính góc giữa $SC$ và $(ABCD)$.`;
      step1Html = `Vì $\\triangle SAB$ cân tại $S$ và $(SAB) \\perp (ABCD)$ theo giao tuyến $AB$ nên $SH \\perp (ABCD)$.<br/>Suy ra $H$ là hình chiếu của $S$ lên $(ABCD)$, nên hình chiếu của $SC$ lên $(ABCD)$ là $HC$.`;
      step2Html = `Góc giữa đường thẳng $SC$ và mặt phẳng $(ABCD)$ là góc giữa $SC$ và hình chiếu $HC$:`;
    }

    const angleInfo = recognizeExactTanAndAngle(tanVal);
    const angleNameLatex = `\\varphi = \\widehat{${pTop}${qInt}${hFoot}}`;
    const step2FormulaLatex = `\\left(${lineName},\\,${planeName}\\right) = \\left(${lineName},\\,${qInt}${hFoot}\\right) = ${angleNameLatex}`;
    const step3TanLatex = `\\tan\\varphi = ${tanRatioFormula} = ${angleInfo.tanLatex}`;
    const answerLatex = `\\varphi ${angleInfo.angleLatex}`;

    return {
      config: { ...config, id, aVal: aNum },
      vertices,
      faces,
      extraEdges,
      targetPlane,
      lineName,
      planeName,
      pTop,
      hFoot,
      qInt,
      triangleName,
      problemHtml,
      step1Html,
      step2Html,
      step2FormulaLatex,
      step3TanLatex,
      answerLatex,
      angleBadge: angleInfo.shortBadge
    };
  }

  global.AngleGeometryEngine = {
    PRESETS,
    formatViNum,
    buildGeometry
  };
})(window);
