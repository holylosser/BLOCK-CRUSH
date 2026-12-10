/* ───────────────────────────────────────────────────────────
 *  BACKEND — thin wrapper around supabase-js.
 *
 *  Security model, in one breath:
 *   • Passwords go straight from the form to Supabase Auth over
 *     HTTPS (TLS-encrypted in transit). Supabase stores only a
 *     bcrypt hash. This app never sees or saves the password.
 *   • After login the browser holds a short-lived signed JWT
 *     that auto-refreshes. Every DB request carries it, and
 *     Postgres Row Level Security checks it.
 *   • Scores can only be written through the submit_score()
 *     function, which validates them on the server.
 * ─────────────────────────────────────────────────────────── */
(function () {
  const cfg = window.TESSERA_CONFIG || {};
  const isRecovery = /type=recovery/.test(location.hash);
  const configured = !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && window.supabase && location.protocol !== "file:");

  const sb = configured
    ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      })
    : null;

  const here = () => location.origin + location.pathname;

  // Turn raw API errors into something a player understands.
  function friendly(err) {
    const m = (err && (err.message || err.error_description || String(err))) || "Something went wrong";
    if (/invalid login credentials/i.test(m)) return "Email or password is incorrect.";
    if (/email not confirmed/i.test(m)) return "Confirm your email first — check your inbox.";
    if (/already registered|already been registered/i.test(m)) return "That email already has an account. Sign in instead.";
    if (/database error saving new user/i.test(m)) return "That username was just taken. Try another.";
    if (/password should be/i.test(m)) return m.replace(/\.$/, "") + ".";
    if (/rate limit|too many/i.test(m)) return "Too many attempts. Wait a minute and try again.";
    if (/failed to fetch|network/i.test(m)) return "Can't reach the server. Check your connection.";
    return m;
  }
  async function run(promise) {
    const { data, error } = await promise;
    if (error) throw new Error(friendly(error));
    return data;
  }

  window.Backend = {
    configured,
    isRecovery,
    friendly,

    async session() {
      if (!sb) return null;
      const { data } = await sb.auth.getSession();
      return data.session;
    },
    onAuth(cb) { if (sb) sb.auth.onAuthStateChange(cb); },

    usernameAvailable: (name) => run(sb.rpc("username_available", { p_name: name })),

    signUp: ({ email, password, username }) =>
      run(sb.auth.signUp({ email, password, options: { data: { username }, emailRedirectTo: here() } })),

    signIn: ({ email, password }) => run(sb.auth.signInWithPassword({ email, password })),

    signOut: () => (sb ? sb.auth.signOut() : Promise.resolve()),

    sendReset: (email) => run(sb.auth.resetPasswordForEmail(email, { redirectTo: here() })),

    updatePassword: (password) => run(sb.auth.updateUser({ password })),

    async profile(uid) {
      const rows = await run(sb.from("profiles").select("username").eq("id", uid).limit(1));
      return rows[0] || null;
    },

    async myBest() {
      const rows = await run(sb.from("scores").select("score").order("score", { ascending: false }).limit(1));
      return rows[0] ? rows[0].score : 0;
    },

    submitScore: (score, lines, moves) =>
      run(sb.rpc("submit_score", { p_score: score, p_lines: lines, p_moves: moves })),

    leaderboard: (period) => run(sb.rpc("get_leaderboard", { p_period: period, p_limit: 50 })),
  };
})();
