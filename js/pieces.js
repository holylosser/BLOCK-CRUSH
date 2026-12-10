/* ───────────────────────────────────────────────────────────
 *  PIECES — we draw each base shape ONCE as ASCII art, then
 *  generate every rotation / mirror automatically and dedupe.
 *  `w` is how often a shape family appears (higher = common).
 *  The weight is split across its variants so families with
 *  many rotations don't flood the tray.
 * ─────────────────────────────────────────────────────────── */
(function () {
  const BASE = [
    { s: ["#"], w: 1.6 },
    { s: ["##"], w: 2.6, rot: true },
    { s: ["###"], w: 3, rot: true },
    { s: ["####"], w: 2, rot: true },
    { s: ["#####"], w: 1.1, rot: true },
    { s: ["##", "##"], w: 3 },
    { s: ["###", "###", "###"], w: 0.9 },
    { s: ["##", "#."], w: 2.6, rot: true },
    { s: ["###", "#..", "#.."], w: 1.3, rot: true },
    { s: ["###", ".#."], w: 1.8, rot: true },
    { s: ["##.", ".##"], w: 1.4, rot: true, flip: true },
    { s: ["###", "#.."], w: 2, rot: true, flip: true },
    { s: ["###", "###"], w: 1.1, rot: true },
  ];

  const parse = (rows) => {
    const out = [];
    rows.forEach((r, y) => [...r].forEach((ch, x) => ch === "#" && out.push([y, x])));
    return out;
  };
  const norm = (cells) => {
    const mr = Math.min(...cells.map((c) => c[0]));
    const mc = Math.min(...cells.map((c) => c[1]));
    return cells.map(([r, c]) => [r - mr, c - mc]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  };
  const rot = (cells) => norm(cells.map(([r, c]) => [c, -r]));
  const flip = (cells) => norm(cells.map(([r, c]) => [r, -c]));
  const key = (cells) => cells.map((c) => c.join(",")).join(";");

  const SHAPES = [];
  for (const b of BASE) {
    let forms = [norm(parse(b.s))];
    if (b.flip) forms.push(flip(forms[0]));
    if (b.rot) {
      const more = [];
      for (const f of forms) {
        let g = f;
        for (let i = 0; i < 3; i++) { g = rot(g); more.push(g); }
      }
      forms = forms.concat(more);
    }
    const seen = new Set();
    const uniq = forms.filter((f) => !seen.has(key(f)) && seen.add(key(f)));
    for (const cells of uniq) {
      SHAPES.push({
        cells,
        h: Math.max(...cells.map((c) => c[0])) + 1,
        w: Math.max(...cells.map((c) => c[1])) + 1,
        weight: b.w / uniq.length,
      });
    }
  }
  const TOTAL = SHAPES.reduce((a, s) => a + s.weight, 0);

  function randomIndex() {
    let r = Math.random() * TOTAL;
    for (let i = 0; i < SHAPES.length; i++) {
      r -= SHAPES[i].weight;
      if (r <= 0) return i;
    }
    return SHAPES.length - 1;
  }

  window.Pieces = { SHAPES, randomIndex };
})();
