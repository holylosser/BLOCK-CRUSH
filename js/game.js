/* ───────────────────────────────────────────────────────────
 *  GAME ENGINE + RENDERER + INPUT
 *
 *  Why it never feels laggy:
 *   1. Every tile is pre-rendered ONCE into a small off-screen
 *      canvas (a "sprite"). Each frame just stamps sprites with
 *      drawImage — the cheapest operation a canvas has.
 *   2. The piece you drag is a separate element moved ONLY with
 *      CSS transform: translate3d(). That runs on the GPU
 *      compositor: no layout, no repaint, follows your finger
 *      at full refresh rate (60/90/120 Hz).
 *   3. One requestAnimationFrame loop drives all animation,
 *      timed by real timestamps (not frame counts), so slow
 *      devices skip frames instead of slowing down.
 *   4. Canvas resolution matches devicePixelRatio (capped at 2)
 *      → razor sharp on phones without wasting GPU memory.
 * ─────────────────────────────────────────────────────────── */
(function () {
  const N = 8;

  // Palette drawn from Lahore's kashi-kari tilework:
  // lapis, turquoise, saffron, terracotta, emerald, rose.
  const COLORS = [
    { base: "#2f5bea", hi: "#86a6ff", lo: "#162a85" },
    { base: "#14b3a4", hi: "#7cf2df", lo: "#0a615a" },
    { base: "#f2a93b", hi: "#ffdb8f", lo: "#a05d16" },
    { base: "#e0603a", hi: "#ffa386", lo: "#862c15" },
    { base: "#2fb86b", hi: "#8ef2b6", lo: "#155f36" },
    { base: "#d6457c", hi: "#ff98be", lo: "#781c41" },
  ];
  const GREY = { base: "#363b62", hi: "#5a6090", lo: "#1d2047" };
  const LINE_BONUS = [0, 20, 50, 90, 140, 200, 270];
  const COMBO_WINDOW = 3; // moves you get to clear again before the combo breaks

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const easeOutBack = (t) => { const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; };
  const easeInCubic = (t) => t * t * t;
  const vibrate = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (_) {} };

  /* ── Sprite factory ─────────────────────────────────────── */
  const sprites = new Map();

  function rr(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  function star8(g, cx, cy, R) {
    g.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8 - Math.PI / 2;
      const rad = i % 2 ? R * 0.5 : R;
      g.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
    }
    g.closePath();
  }

  function tileSprite(col, px) {
    const k = col.base + "|" + px;
    let c = sprites.get(k);
    if (c) return c;
    c = document.createElement("canvas");
    c.width = c.height = px;
    const g = c.getContext("2d");
    const pad = px * 0.05, s = px - pad * 2, r = px * 0.18;

    g.fillStyle = "rgba(0,0,0,.38)"; // contact shadow
    rr(g, pad, pad + px * 0.035, s, s - px * 0.02, r); g.fill();

    const body = g.createLinearGradient(pad, pad, pad + s, pad + s);
    body.addColorStop(0, col.hi); body.addColorStop(0.42, col.base); body.addColorStop(1, col.lo);
    g.fillStyle = body;
    rr(g, pad, pad, s, s - px * 0.03, r); g.fill();

    const gloss = g.createLinearGradient(0, pad, 0, pad + s * 0.5);
    gloss.addColorStop(0, "rgba(255,255,255,.38)"); gloss.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gloss;
    rr(g, pad + s * 0.09, pad + s * 0.06, s * 0.82, s * 0.4, r * 0.7); g.fill();

    star8(g, px / 2, px / 2 - px * 0.01, s * 0.25);
    g.fillStyle = "rgba(255,250,235,.2)"; g.fill();
    g.lineWidth = Math.max(1, px * 0.02); g.strokeStyle = "rgba(255,250,235,.5)"; g.stroke();

    g.lineWidth = Math.max(1, px * 0.018); g.strokeStyle = "rgba(255,255,255,.2)";
    rr(g, pad + 0.5, pad + 0.5, s - 1, s - px * 0.03 - 1, r); g.stroke();
    sprites.set(k, c);
    return c;
  }

  function slotSprite(px) {
    const k = "slot|" + px;
    let c = sprites.get(k);
    if (c) return c;
    c = document.createElement("canvas");
    c.width = c.height = px;
    const g = c.getContext("2d");
    const pad = px * 0.06, s = px - pad * 2;
    g.fillStyle = "rgba(4,6,24,.55)";
    rr(g, pad, pad, s, s, px * 0.16); g.fill();
    g.strokeStyle = "rgba(243,234,215,.05)"; g.lineWidth = 1; g.stroke();
    star8(g, px / 2, px / 2, s * 0.12);
    g.fillStyle = "rgba(243,234,215,.045)"; g.fill();
    sprites.set(k, c);
    return c;
  }

  function flashSprite(px) {
    const k = "flash|" + px;
    let c = sprites.get(k);
    if (c) return c;
    c = document.createElement("canvas");
    c.width = c.height = px;
    const g = c.getContext("2d");
    g.fillStyle = "#fff8e8";
    rr(g, px * 0.05, px * 0.05, px * 0.9, px * 0.9, px * 0.18); g.fill();
    sprites.set(k, c);
    return c;
  }

  function stamp(g, img, x, y, size, scale, alpha) {
    if (alpha <= 0 || scale <= 0) return;
    if (alpha !== 1) g.globalAlpha = alpha;
    if (scale === 1) g.drawImage(img, x, y, size, size);
    else {
      const s = size * scale, o = (size - s) / 2;
      g.drawImage(img, x + o, y + o, s, s);
    }
    if (alpha !== 1) g.globalAlpha = 1;
  }

  /* ── The game ────────────────────────────────────────────── */
  function createGame({ boardCanvas, boardWrap, fxCanvas, tray, on }) {
    const bctx = boardCanvas.getContext("2d");
    const fctx = fxCanvas.getContext("2d");
    const slots = [...tray.querySelectorAll(".slot")];
    const emit = (name, ...a) => on[name] && on[name](...a);

    let S = null, saveKey = null;
    let dpr = 1, cell = 0, cpx = 0, boardRect = null;
    let drag = null, ghost = null;
    const preview = new Set(); // cells that WOULD clear if you drop here
    const pops = new Map(); // cell → time placed
    let clearing = [], particles = [], greyStart = 0, shake = null, fxDirty = false, lastT = 0;

    const fresh = () => ({ grid: Array(64).fill(0), tray: [null, null, null], score: 0, lines: 0, moves: 0, streak: 0, since: COMBO_WINDOW, over: false });
    const shapeOf = (p) => Pieces.SHAPES[p.s];
    const newPiece = () => ({ s: Pieces.randomIndex(), c: (Math.random() * COLORS.length) | 0 });

    function fits(grid, p, r, c) {
      const sh = shapeOf(p);
      if (r < 0 || c < 0 || r + sh.h > N || c + sh.w > N) return false;
      for (const [dr, dc] of sh.cells) if (grid[(r + dr) * N + c + dc]) return false;
      return true;
    }
    function anyFit(grid, p) {
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (fits(grid, p, r, c)) return true;
      return false;
    }
    function fullLines(grid) {
      const rows = [], cols = [];
      for (let i = 0; i < N; i++) {
        let rf = true, cf = true;
        for (let k = 0; k < N; k++) {
          if (!grid[i * N + k]) rf = false;
          if (!grid[k * N + i]) cf = false;
        }
        if (rf) rows.push(i);
        if (cf) cols.push(i);
      }
      return { rows, cols };
    }
    function lineCells({ rows, cols }) {
      const set = new Set();
      rows.forEach((r) => { for (let k = 0; k < N; k++) set.add(r * N + k); });
      cols.forEach((c) => { for (let k = 0; k < N; k++) set.add(k * N + c); });
      return set;
    }

    // Deal 3 pieces. Fairness rule: re-deal (up to 30×) until at least
    // one piece can actually fit — you lose by strategy, not bad luck.
    function deal() {
      let set, tries = 0;
      do { set = [newPiece(), newPiece(), newPiece()]; } while (++tries < 30 && !set.some((p) => anyFit(S.grid, p)));
      S.tray = set;
      renderTray(true);
    }

    /* ── Placing a piece: the heart of the scoring ── */
    function place(i, r, c) {
      const p = S.tray[i], sh = shapeOf(p), now = performance.now();
      for (const [dr, dc] of sh.cells) {
        const idx = (r + dr) * N + c + dc;
        S.grid[idx] = p.c + 1;
        pops.set(idx, now);
      }
      S.tray[i] = null;
      S.moves++;
      let gained = sh.cells.length;

      const lines = fullLines(S.grid);
      const n = lines.rows.length + lines.cols.length;
      const cx = (c + sh.w / 2) * cell, cy = (r + sh.h / 2) * cell;

      if (n) {
        S.streak = S.since < COMBO_WINDOW ? S.streak + 1 : 1;
        S.since = 0;
        const mult = 1 + 0.5 * (Math.min(S.streak, 9) - 1);
        const bonus = Math.round(LINE_BONUS[Math.min(n, 6)] * mult);
        gained += bonus;
        S.lines += n;

        const or = r + sh.h / 2 - 0.5, oc = c + sh.w / 2 - 0.5;
        lineCells(lines).forEach((idx) => {
          const rr_ = (idx / N) | 0, cc = idx % N;
          clearing.push({ idx, color: S.grid[idx] - 1, start: now, delay: Math.hypot(rr_ - or, cc - oc) * 30, spawned: false });
          S.grid[idx] = 0;
          pops.delete(idx);
        });
        const spotless = S.grid.every((v) => v === 0);
        if (spotless) gained += 300;
        shake = { t: now, amp: Math.min(3 + n * 3, 14) };
        Sound.clear(n, S.streak);
        vibrate(n > 1 ? [15, 40, 25] : 15);
        emit("clear", { lines: n, streak: S.streak, mult, spotless, x: cx, y: cy });
      } else {
        S.since++;
        if (S.since >= COMBO_WINDOW) S.streak = 0;
        Sound.place();
        vibrate(8);
      }

      S.score += gained;
      emit("score", S.score, gained, { x: cx, y: cy });
      emit("combo", S.streak, COMBO_WINDOW - S.since);

      if (S.tray.every((x) => !x)) deal();
      else renderTray(false);

      if (!S.tray.some((q) => q && anyFit(S.grid, q))) gameOver();
      else save();
    }

    function gameOver() {
      S.over = true;
      save();
      greyStart = performance.now() + 350;
      setTimeout(() => Sound.over(), 250);
      vibrate([30, 60, 30]);
      setTimeout(() => emit("over", { score: S.score, lines: S.lines, moves: S.moves }), 1300);
    }

    /* ── Persistence: survive a refresh mid-game ── */
    function save() {
      if (!saveKey) return;
      try {
        if (S.over) localStorage.removeItem(saveKey);
        else localStorage.setItem(saveKey, JSON.stringify(S));
      } catch (_) {}
    }
    function validState(st) {
      return st && !st.over && Array.isArray(st.grid) && st.grid.length === 64 && Array.isArray(st.tray) &&
        st.tray.every((p) => p === null || (Pieces.SHAPES[p.s] && COLORS[p.c]));
    }
    function resetFx() {
      pops.clear(); clearing = []; particles = []; greyStart = 0; ghost = null; preview.clear(); fxDirty = true;
    }
    function newGame() {
      S = fresh();
      resetFx();
      deal();
      save();
      emit("score", 0, 0, null);
      emit("combo", 0, 0);
      emit("start", S);
    }
    function load(key) {
      saveKey = key;
      let st = null;
      try { st = JSON.parse(localStorage.getItem(key)); } catch (_) {}
      if (!validState(st)) return newGame();
      S = st;
      resetFx();
      if (S.tray.every((x) => !x)) deal(); else renderTray(true);
      emit("score", S.score, 0, null);
      emit("combo", S.streak, COMBO_WINDOW - S.since);
      emit("start", S);
      if (!S.tray.some((q) => q && anyFit(S.grid, q))) gameOver();
    }

    /* ── Tray ── */
    function trayCell() {
      const w = slots[0].clientWidth, h = slots[0].clientHeight;
      return Math.min(cell * 0.56, w / 5.4, h / 5.4);
    }
    function drawPiece(g, p, size, ox, oy) {
      const spr = tileSprite(COLORS[p.c], Math.max(4, Math.round(size)));
      for (const [r, c] of shapeOf(p).cells) g.drawImage(spr, ox + c * size, oy + r * size, size, size);
    }
    function renderTray(dealAnim) {
      if (!S) return;
      const tc = trayCell() * dpr;
      slots.forEach((slot, i) => {
        const cv = slot.querySelector("canvas");
        const w = Math.round(slot.clientWidth * dpr), h = Math.round(slot.clientHeight * dpr);
        if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
        const g = cv.getContext("2d");
        g.clearRect(0, 0, w, h);
        const p = S.tray[i];
        slot.classList.toggle("empty", !p);
        slot.classList.toggle("stuck", !!p && !anyFit(S.grid, p));
        slot.setAttribute("aria-label", p ? "Piece " + (i + 1) : "Empty");
        if (!p) return;
        const sh = shapeOf(p);
        drawPiece(g, p, tc, (w - sh.w * tc) / 2, (h - sh.h * tc) / 2);
        if (dealAnim) {
          slot.classList.remove("deal");
          void slot.offsetWidth; // restart CSS animation
          slot.style.setProperty("--d", i * 80 + "ms");
          slot.classList.add("deal");
        }
      });
    }

    /* ── Drag & drop (pointer events = mouse + touch + pen) ── */
    function onDown(e) {
      if (!S || S.over || drag || e.button > 0) return;
      const slot = e.currentTarget, i = +slot.dataset.i, p = S.tray[i];
      if (!p) return;
      e.preventDefault();
      Sound.unlock();
      boardRect = boardCanvas.getBoundingClientRect();
      cell = boardRect.width / N;

      const sh = shapeOf(p), w = sh.w * cell, h = sh.h * cell;
      const touch = e.pointerType !== "mouse";
      const el = document.createElement("div");
      el.className = "drag";
      const inner = document.createElement("canvas");
      inner.width = Math.round(w * dpr); inner.height = Math.round(h * dpr);
      inner.style.width = w + "px"; inner.style.height = h + "px";
      drawPiece(inner.getContext("2d"), p, cell * dpr, 0, 0);
      el.appendChild(inner);

      // On touch the piece floats ABOVE your finger so you can see where it goes.
      const gx = w / 2, gy = touch ? h + cell * 0.9 : h / 2;
      const startScale = trayCell() / cell;
      inner.style.transformOrigin = `${gx}px ${gy}px`;
      inner.style.transform = `scale(${startScale})`;
      document.body.appendChild(el);

      drag = { i, p, el, inner, w, h, gx, gy, slot, startScale, id: e.pointerId };
      slot.classList.add("lifting");
      move(e.clientX, e.clientY);
      requestAnimationFrame(() => { inner.style.transform = "scale(1)"; });

      window.addEventListener("pointermove", onMove, { passive: false });
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
      Sound.pick();
      vibrate(5);
    }

    function move(x, y) {
      const left = x - drag.gx, top = y - drag.gy;
      drag.el.style.transform = `translate3d(${left}px,${top}px,0)`;
      drag.overBoard = x > boardRect.left - cell && x < boardRect.right + cell && y < boardRect.bottom + cell * 2;
      const c = Math.round((left - boardRect.left) / cell);
      const r = Math.round((top - boardRect.top) / cell);
      if (fits(S.grid, drag.p, r, c)) {
        if (!ghost || ghost.r !== r || ghost.c !== c) {
          ghost = { p: drag.p, r, c };
          // Simulate the drop to light up the lines it would complete.
          const g2 = S.grid.slice();
          for (const [dr, dc] of shapeOf(drag.p).cells) g2[(r + dr) * N + c + dc] = 1;
          preview.clear();
          lineCells(fullLines(g2)).forEach((k) => preview.add(k));
        }
      } else if (ghost) { ghost = null; preview.clear(); }
    }

    function onMove(e) {
      if (!drag || e.pointerId !== drag.id) return;
      e.preventDefault();
      move(e.clientX, e.clientY);
    }

    function endListeners() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    }

    function onUp(e) {
      if (!drag || e.pointerId !== drag.id) return;
      endListeners();
      const d = drag;
      drag = null;
      if (ghost && e.type === "pointerup") {
        const { r, c } = ghost;
        ghost = null; preview.clear();
        d.el.remove();
        place(d.i, r, c);
        d.slot.classList.remove("lifting");
      } else {
        ghost = null; preview.clear();
        if (d.overBoard) Sound.invalid();
        // Glide back home.
        const sr = d.slot.getBoundingClientRect();
        d.inner.style.transformOrigin = "50% 50%";
        d.el.style.transition = "transform .24s cubic-bezier(.2,.8,.2,1)";
        d.inner.style.transform = `scale(${d.startScale})`;
        d.el.style.transform = `translate3d(${sr.left + sr.width / 2 - d.w / 2}px,${sr.top + sr.height / 2 - d.h / 2}px,0)`;
        setTimeout(() => { d.el.remove(); d.slot.classList.remove("lifting"); }, 240);
      }
    }
    slots.forEach((s) => s.addEventListener("pointerdown", onDown));

    /* ── Particles: tiles shatter into shards on clear ── */
    function burst(idx, colorIdx) {
      const col = COLORS[colorIdx] || GREY;
      const x0 = boardRect.left + ((idx % N) + 0.5) * cell;
      const y0 = boardRect.top + (((idx / N) | 0) + 0.5) * cell;
      const count = particles.length > 500 ? 3 : 8;
      for (let k = 0; k < count; k++) {
        const a = Math.random() * Math.PI * 2, sp = 80 + Math.random() * 260;
        particles.push({
          x: x0 + (Math.random() - 0.5) * cell * 0.5, y: y0 + (Math.random() - 0.5) * cell * 0.5,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 180,
          rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14,
          size: cell * (0.08 + Math.random() * 0.14),
          life: 0, max: 0.6 + Math.random() * 0.5,
          color: Math.random() < 0.3 ? col.hi : Math.random() < 0.15 ? "#fff6e0" : col.base,
        });
      }
    }

    /* ── Render loop ── */
    function drawBoard(now) {
      const g = bctx;
      g.clearRect(0, 0, boardCanvas.width, boardCanvas.height);
      const slot = slotSprite(cpx);
      const pulse = 0.5 + 0.5 * Math.sin(now / 110);
      const ghostCol = ghost ? COLORS[ghost.p.c] : null;

      for (let idx = 0; idx < 64; idx++) {
        const x = (idx % N) * cpx, y = ((idx / N) | 0) * cpx;
        g.drawImage(slot, x, y);
        const v = S.grid[idx];
        if (!v) continue;

        let scale = 1;
        const pt = pops.get(idx);
        if (pt !== undefined) {
          const t = (now - pt) / 260;
          if (t >= 1) pops.delete(idx);
          else scale = 0.72 + 0.28 * easeOutBack(clamp(t, 0, 1));
        }
        let col = preview.has(idx) ? ghostCol : COLORS[v - 1];
        stamp(g, tileSprite(col, cpx), x, y, cpx, scale, 1);

        if (greyStart) {
          const t = (now - greyStart - (((idx / N) | 0) * 70 + (idx % N) * 18)) / 260;
          if (t > 0) stamp(g, tileSprite(GREY, cpx), x, y, cpx, 1, clamp(t, 0, 1));
        }
        if (preview.has(idx)) stamp(g, flashSprite(cpx), x, y, cpx, 1, 0.12 + pulse * 0.16);
      }

      if (ghost) {
        const col = COLORS[ghost.p.c];
        for (const [dr, dc] of shapeOf(ghost.p).cells) {
          const idx = (ghost.r + dr) * N + ghost.c + dc;
          stamp(g, tileSprite(col, cpx), (idx % N) * cpx, ((idx / N) | 0) * cpx, cpx, 1, 0.38);
        }
      }

      if (clearing.length) {
        clearing = clearing.filter((it) => {
          const x = (it.idx % N) * cpx, y = ((it.idx / N) | 0) * cpx;
          const t = (now - it.start - it.delay) / 300;
          if (t < 0) { stamp(g, tileSprite(COLORS[it.color], cpx), x, y, cpx, 1, 1); return true; }
          if (!it.spawned) { it.spawned = true; burst(it.idx, it.color); }
          if (t >= 1) return false;
          stamp(g, tileSprite(COLORS[it.color], cpx), x, y, cpx, 1 + 0.25 * t, 1 - easeInCubic(t));
          stamp(g, flashSprite(cpx), x, y, cpx, 1 + 0.3 * t, (1 - t) * 0.9);
          return true;
        });
      }
    }

    function drawFx(now) {
      const dt = Math.min(0.033, (now - lastT) / 1000 || 0);
      lastT = now;
      if (!particles.length) {
        if (fxDirty) { fctx.clearRect(0, 0, innerWidth, innerHeight); fxDirty = false; }
        return;
      }
      fxDirty = true;
      fctx.clearRect(0, 0, innerWidth, innerHeight);
      particles = particles.filter((p) => {
        p.life += dt;
        if (p.life >= p.max) return false;
        p.vy += 900 * dt;
        p.vx *= 0.985;
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        const a = 1 - p.life / p.max;
        fctx.globalAlpha = a;
        fctx.fillStyle = p.color;
        fctx.save();
        fctx.translate(p.x, p.y);
        fctx.rotate(p.rot);
        fctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7);
        fctx.restore();
        return true;
      });
      fctx.globalAlpha = 1;
    }

    function applyShake(now) {
      if (!shake) return;
      const t = (now - shake.t) / 380;
      if (t >= 1) { boardWrap.style.transform = ""; shake = null; return; }
      const a = shake.amp * (1 - t) ** 2;
      boardWrap.style.transform = `translate3d(${Math.sin(now / 18) * a}px,${Math.cos(now / 23) * a * 0.7}px,0)`;
    }

    function frame(now) {
      requestAnimationFrame(frame);
      if (!S || !cpx) return;
      drawBoard(now);
      drawFx(now);
      applyShake(now);
    }

    /* ── Sizing ── */
    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      boardRect = boardCanvas.getBoundingClientRect();
      cell = boardRect.width / N;
      const next = Math.max(8, Math.round(cell * dpr));
      if (next !== cpx) { cpx = next; sprites.clear(); }
      boardCanvas.width = boardCanvas.height = cpx * N;
      fxCanvas.width = Math.round(innerWidth * dpr);
      fxCanvas.height = Math.round(innerHeight * dpr);
      fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderTray(false);
    }
    new ResizeObserver(resize).observe(boardWrap);
    window.addEventListener("resize", resize);
    requestAnimationFrame(frame);

    return {
      load, newGame, resize,
      get state() { return S; },
    };
  }

  window.TesseraGame = { create: createGame, COLORS };
})();
