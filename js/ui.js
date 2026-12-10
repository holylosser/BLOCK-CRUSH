/* ───────────────────────────────────────────────────────────
 *  UI — screens, auth forms, HUD, leaderboard, game-over.
 *  Glues Backend (data) and TesseraGame (gameplay) together.
 * ─────────────────────────────────────────────────────────── */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const B = window.Backend;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString("en-US");

  let user = null;          // supabase user or null (guest)
  let name = "Guest";
  let best = 0, bestAtStart = 0, celebratedBest = false;
  let game = null;

  /* ── Screens & toast ── */
  function show(id) { $$(".screen").forEach((s) => s.toggleAttribute("data-active", s.id === id)); }
  let toastT;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("on");
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove("on"), 2800);
  }

  /* ── Hero mosaic (auth screen) ── */
  (function mosaic() {
    const C = window.TesseraGame.COLORS;
    const pattern = [0, 1, -1, 2, 3, 0, 4, -1, -1, 5, 1, 3, 2, -1, 0, 4];
    $("#mosaic").innerHTML = pattern
      .map((c, i) => (c < 0 ? `<i class="e" style="--i:${i}"></i>` : `<i style="--i:${(i % 4) + ((i / 4) | 0)};--c:${C[c].base};--hi:${C[c].hi};--lo:${C[c].lo}"></i>`))
      .join("");
  })();

  /* ═════════════ AUTH ═════════════ */
  const authScreen = $("#screen-auth");
  const form = $("#form-auth");
  const msg = $("#auth-msg");
  let mode = "signin";

  function setMsg(el, text, kind = "error") { el.textContent = text || ""; el.dataset.kind = kind; }

  function setMode(m) {
    mode = m;
    authScreen.dataset.mode = m;
    $("#auth-submit span").textContent = m === "signin" ? "Sign in" : "Create account";
    form.password.autocomplete = m === "signin" ? "current-password" : "new-password";
    $$(".tabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === m));
    setMsg(msg, "");
  }
  $$(".tabs button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.tab)));

  $(".pw-eye").addEventListener("click", (e) => {
    const inp = form.password, showing = inp.type === "text";
    inp.type = showing ? "password" : "text";
    e.currentTarget.textContent = showing ? "Show" : "Hide";
  });

  // Password strength: length + character variety, 0–4.
  function strength(pw) {
    let s = 0;
    if (pw.length >= 8) s++;
    if (pw.length >= 12) s++;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
    if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
    if (pw.length < 8) s = Math.min(s, 1);
    return s;
  }
  const PW_WORDS = ["Too short", "Weak", "Okay", "Strong", "Excellent"];
  form.password.addEventListener("input", () => {
    if (mode !== "signup") return;
    const s = form.password.value ? strength(form.password.value) : -1;
    $(".meter").dataset.s = s;
    $("#pw-hint").textContent = s < 0 ? "" : PW_WORDS[s];
  });

  // Live username availability check (debounced so we don't spam the server).
  const UNAME = /^[A-Za-z0-9_]{3,16}$/;
  let unameTimer, unameOk = false;
  form.username.addEventListener("input", () => {
    const v = form.username.value.trim(), hint = $("#uname-hint");
    unameOk = false;
    clearTimeout(unameTimer);
    if (!v) { hint.textContent = ""; return; }
    if (!UNAME.test(v)) { hint.textContent = "3–16 letters, numbers or _"; hint.dataset.kind = "bad"; return; }
    if (!B.configured) { hint.textContent = ""; unameOk = true; return; }
    hint.textContent = "Checking…"; hint.dataset.kind = "";
    unameTimer = setTimeout(async () => {
      try {
        unameOk = await B.usernameAvailable(v);
        if (form.username.value.trim() !== v) return;
        hint.textContent = unameOk ? "✓ Available" : "Taken";
        hint.dataset.kind = unameOk ? "ok" : "bad";
      } catch (_) { hint.textContent = ""; unameOk = true; }
    }, 380);
  });

  function busy(btn, on) { btn.disabled = on; btn.classList.toggle("loading", on); }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!B.configured) return setMsg(msg, "Supabase isn't configured yet — see js/config.js. Try guest mode.");
    const email = form.email.value.trim(), password = form.password.value, username = form.username.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setMsg(msg, "Enter a valid email.");

    if (mode === "signup") {
      if (!UNAME.test(username)) return setMsg(msg, "Username: 3–16 letters, numbers or _.");
      if (password.length < 8) return setMsg(msg, "Password must be at least 8 characters.");
      if (strength(password) < 2) return setMsg(msg, "Make the password stronger — mix cases, numbers, symbols.");
    } else if (!password) return setMsg(msg, "Enter your password.");

    const btn = $("#auth-submit");
    busy(btn, true);
    setMsg(msg, "");
    try {
      if (mode === "signup") {
        if (!(await B.usernameAvailable(username))) throw new Error("That username is taken.");
        const data = await B.signUp({ email, password, username });
        if (data.session) await enterGame(data.session.user);
        else {
          setMode("signin");
          setMsg(msg, "Account created. Check your inbox to confirm, then sign in.", "ok");
        }
      } else {
        const data = await B.signIn({ email, password });
        await enterGame(data.user);
      }
      form.password.value = "";
    } catch (err) {
      setMsg(msg, err.message);
      form.classList.remove("shake"); void form.offsetWidth; form.classList.add("shake");
    } finally { busy(btn, false); }
  });

  $("#forgot").addEventListener("click", async () => {
    if (!B.configured) return setMsg(msg, "Supabase isn't configured yet.");
    const email = form.email.value.trim();
    if (!email) return setMsg(msg, "Type your email above first, then tap “Forgot password”.");
    try { await B.sendReset(email); setMsg(msg, "Reset link sent — check your inbox.", "ok"); }
    catch (err) { setMsg(msg, err.message); }
  });

  $("#form-reset").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.currentTarget, pw = f.password.value, m = $("#reset-msg");
    if (pw.length < 8 || strength(pw) < 2) return setMsg(m, "Use 8+ characters with mixed cases, numbers or symbols.");
    const btn = f.querySelector("button");
    busy(btn, true);
    try {
      await B.updatePassword(pw);
      history.replaceState(null, "", location.pathname);
      toast("Password updated");
      const s = await B.session();
      if (s) await enterGame(s.user);
    } catch (err) { setMsg(m, err.message); }
    finally { busy(btn, false); }
  });

  function showReset() {
    $("#auth-main").hidden = true;
    $("#form-reset").hidden = false;
    show("screen-auth");
  }

  $("#guest").addEventListener("click", () => enterGame(null));

  /* ═════════════ GAME / HUD ═════════════ */
  const scoreEl = $("#score"), bestEl = $("#best");
  let shown = 0, from = 0, target = 0, t0 = 0, ticking = false;

  function tickScore(now) {
    const t = Math.min(1, (now - t0) / 480);
    shown = Math.round(from + (target - from) * (1 - (1 - t) ** 3));
    scoreEl.textContent = fmt(shown);
    if (t < 1) requestAnimationFrame(tickScore);
    else ticking = false;
  }
  function setScore(v, instant) {
    if (instant) { shown = target = v; scoreEl.textContent = fmt(v); return; }
    from = shown; target = v; t0 = performance.now();
    scoreEl.classList.remove("bump"); void scoreEl.offsetWidth; scoreEl.classList.add("bump");
    if (!ticking) { ticking = true; requestAnimationFrame(tickScore); }
  }

  const popLayer = $("#popups");
  function popup(html, x, y, cls = "pop") {
    const el = document.createElement("div");
    el.className = cls;
    el.innerHTML = html;
    if (x != null) { el.style.left = x + "px"; el.style.top = y + "px"; }
    popLayer.appendChild(el);
    el.addEventListener("animationend", () => el.remove(), { once: true });
  }

  const PRAISE = ["", "Nice", "Great!", "Brilliant!", "Shahkar!", "Legendary!", "Unreal!"];

  const bestKey = () => "tessera:best:" + (user ? user.id : "guest");
  const saveKey = () => "tessera:save:" + (user ? user.id : "guest");

  function initGame() {
    game = window.TesseraGame.create({
      boardCanvas: $("#board"),
      boardWrap: $("#board-wrap"),
      fxCanvas: $("#fx"),
      tray: $("#tray"),
      on: {
        start() {
          bestAtStart = best;
          celebratedBest = false;
        },
        score(total, gained, at) {
          if (!gained) { setScore(total, true); return; }
          setScore(total);
          if (at) popup("+" + gained, at.x, at.y);
          $("#hint-first").classList.add("gone");
          if (total > best) {
            best = total;
            bestEl.textContent = fmt(best);
            localStorage.setItem(bestKey(), best);
            if (bestAtStart > 0 && !celebratedBest) {
              celebratedBest = true;
              Sound.best();
              bestEl.parentElement.classList.add("glow");
              toast("★ New personal best!");
            }
          }
        },
        clear({ lines, streak, mult, spotless }) {
          const word = spotless ? "Spotless!" : PRAISE[Math.min(lines, 6)];
          const sub = [];
          if (lines > 1) sub.push(lines + " lines");
          if (streak > 1) sub.push("combo ×" + mult);
          if (spotless) sub.push("+300 board clear");
          if (word || sub.length) popup(`<b>${word || "Clear"}</b>${sub.length ? `<span>${sub.join(" · ")}</span>` : ""}`, null, null, "praise");
        },
        combo(streak, left) {
          const c = $("#combo");
          c.classList.toggle("on", streak > 1);
          if (streak > 1) {
            $("#combo-x").textContent = "×" + (1 + 0.5 * (Math.min(streak, 9) - 1));
            c.classList.remove("pulse"); void c.offsetWidth; c.classList.add("pulse");
          }
          $$(".pips i").forEach((p, i) => p.classList.toggle("lit", i < left));
        },
        over: onGameOver,
      },
    });
  }

  async function enterGame(u) {
    user = u;
    name = u ? (u.user_metadata && u.user_metadata.username) || "Player" : "Guest";
    best = +localStorage.getItem(bestKey()) || 0;
    $("#player").textContent = name;
    $("#m-auth").textContent = u ? "Sign out" : "Sign in / Create account";
    bestEl.textContent = fmt(best);
    bestEl.parentElement.classList.remove("glow");
    show("screen-game");
    if (!game) initGame();
    requestAnimationFrame(() => { game.resize(); game.load(saveKey()); });

    if (u) {
      // Server truth wins over local cache.
      try {
        const [p, b] = await Promise.all([B.profile(u.id), B.myBest()]);
        if (p) { name = p.username; $("#player").textContent = name; }
        if (b > best) { best = bestAtStart = b; bestEl.textContent = fmt(b); localStorage.setItem(bestKey(), b); }
      } catch (_) {}
    }
  }

  /* HUD buttons */
  const soundBtn = $("#btn-sound");
  const syncSound = () => soundBtn.classList.toggle("muted", Sound.isMuted());
  syncSound();
  soundBtn.addEventListener("click", () => { Sound.setMuted(!Sound.isMuted()); syncSound(); if (!Sound.isMuted()) Sound.pick(); });

  const menu = $("#menu"), menuBtn = $("#btn-menu");
  const closeMenu = () => { menu.classList.remove("on"); menuBtn.setAttribute("aria-expanded", "false"); };
  menuBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const on = !menu.classList.contains("on");
    menu.classList.toggle("on", on);
    menuBtn.setAttribute("aria-expanded", on);
  });
  document.addEventListener("click", closeMenu);
  $("#m-new").addEventListener("click", () => { closeMenu(); game.newGame(); });
  $("#m-auth").addEventListener("click", async () => {
    closeMenu();
    if (user) { await B.signOut(); toast("Signed out"); }
    user = null;
    $("#auth-main").hidden = false;
    $("#form-reset").hidden = true;
    show("screen-auth");
  });

  /* ═════════════ GAME OVER ═════════════ */
  const modal = $("#modal-over");
  function openModal(el) { el.classList.add("on"); el.setAttribute("aria-hidden", "false"); }
  function closeModal(el) { el.classList.remove("on"); el.setAttribute("aria-hidden", "true"); }

  async function onGameOver({ score, lines, moves }) {
    const isBest = score > bestAtStart && score > 0;
    $("#st-lines").textContent = fmt(lines);
    $("#st-moves").textContent = fmt(moves);
    $("#st-rank").textContent = "—";
    $("#newbest").hidden = !isBest;
    const status = $("#save-status");
    openModal(modal);

    // Count-up for drama.
    const fin = $("#final"), start = performance.now();
    (function up(now) {
      const t = Math.min(1, (now - start) / 900);
      fin.textContent = fmt(Math.round(score * (1 - (1 - t) ** 4)));
      if (t < 1) requestAnimationFrame(up);
    })(start);

    if (!user || !B.configured) {
      status.innerHTML = B.configured ? 'Playing as guest — <button class="link" id="go-auth">sign in</button> to rank on the leaderboard.' : "Connect Supabase to save scores to the leaderboard.";
      const go = $("#go-auth");
      if (go) go.onclick = () => { closeModal(modal); $("#m-auth").click(); };
      return;
    }
    if (score <= 0) { status.textContent = ""; return; }
    status.textContent = "Posting to leaderboard…";
    try {
      const res = await B.submitScore(score, lines, moves);
      $("#st-rank").textContent = "#" + fmt(res.rank);
      status.textContent = isBest ? "Saved — that's your new best." : `Saved. Your best is ${fmt(res.best)}.`;
    } catch (err) {
      status.textContent = "Couldn't save score: " + err.message;
    }
  }
  $("#again").addEventListener("click", () => { closeModal(modal); bestEl.parentElement.classList.remove("glow"); game.newGame(); });
  $("#over-lb").addEventListener("click", () => openLB("all"));

  /* ═════════════ LEADERBOARD ═════════════ */
  const sheet = $("#sheet-lb"), list = $("#lb-list"), empty = $("#lb-empty");
  let lbPeriod = "all", lbReq = 0;

  async function openLB(period) {
    lbPeriod = period || lbPeriod;
    sheet.classList.add("on");
    sheet.setAttribute("aria-hidden", "false");
    const tabs = $$("#lb-tabs button");
    tabs.forEach((b, i) => {
      const on = b.dataset.p === lbPeriod;
      b.classList.toggle("on", on);
      if (on) $("#lb-tabs").style.setProperty("--x", i);
    });
    empty.hidden = true;
    if (!B.configured) {
      list.innerHTML = "";
      empty.hidden = false;
      empty.textContent = "The leaderboard needs Supabase. Add your keys to js/config.js (see README).";
      return;
    }
    list.innerHTML = Array.from({ length: 8 }, (_, i) => `<li class="lb-row skel" style="--i:${i}"><span></span><span></span><span></span></li>`).join("");
    const req = ++lbReq;
    try {
      const rows = await B.leaderboard(lbPeriod);
      if (req !== lbReq) return;
      if (!rows.length) {
        list.innerHTML = "";
        empty.hidden = false;
        empty.textContent = "No scores yet. Be the first name up here.";
        return;
      }
      list.innerHTML = rows
        .map((r, i) => `<li class="lb-row${r.is_me ? " me" : ""}${r.rank <= 3 ? " top t" + r.rank : ""}" style="--i:${i}">
            <span class="rk">${r.rank}</span>
            <span class="nm">${esc(r.username)}${r.is_me ? ' <em>you</em>' : ""}</span>
            <span class="sc">${fmt(r.score)}</span></li>`)
        .join("");
    } catch (err) {
      if (req !== lbReq) return;
      list.innerHTML = "";
      empty.hidden = false;
      empty.textContent = "Couldn't load the leaderboard. " + err.message;
    }
  }
  function closeLB() { sheet.classList.remove("on"); sheet.setAttribute("aria-hidden", "true"); }

  $("#btn-lb").addEventListener("click", () => openLB());
  $$("#lb-tabs button").forEach((b) => b.addEventListener("click", () => openLB(b.dataset.p)));
  $$("[data-close]", sheet).forEach((b) => b.addEventListener("click", closeLB));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeLB(); closeMenu(); } });

  /* ═════════════ BOOT ═════════════ */
  (async function boot() {
    setMode("signin");
    if (!B.configured) {
      $("#config-warn").hidden = false;
      show("screen-auth");
      return;
    }
    B.onAuth((event) => { if (event === "PASSWORD_RECOVERY") showReset(); });
    if (B.isRecovery) { showReset(); return; }
    const s = await B.session();
    if (s) enterGame(s.user);
    else show("screen-auth");
  })();
})();
