# Tessera

A web block-puzzle game with accounts and a global leaderboard.
Drag pieces onto an 8×8 board, fill rows or columns to shatter them, and chain clears for combo multipliers.

Stack: plain HTML/CSS/JS (no build step) + **Supabase** (Auth + Postgres).

---

## 1 · Set up Supabase (≈5 min)

1. Create a project at <https://supabase.com/dashboard>.
2. **SQL Editor → New query** → paste all of `supabase/schema.sql` → **Run**.
3. **Project Settings → API**: copy the **Project URL** and the **anon / publishable key** into `js/config.js`.
   *Never* use the `service_role` / secret key in the browser.
4. **Authentication → URL Configuration**: set **Site URL** to where the game is hosted
   (for example `http://localhost:8080` while testing, then your real domain). Add the same URL under **Redirect URLs**.
   Confirmation and password-reset emails send people back here.
5. Recommended, under **Authentication → Providers → Email** / **Auth settings**:
   - Keep **Confirm email** ON.
   - Set **minimum password length** to 8.
   - Turn on **leaked password protection** if your plan has it.

## 2 · Run it locally

ES features and auth redirects need http(s), not `file://`:

```bash
cd tessera
python3 -m http.server 8080
# or: npx serve -l 8080
```

Open <http://localhost:8080>. If Supabase isn't configured yet, **Play as guest** still works.

## 3 · Deploy

It's a static site. Drag the folder into Vercel, Netlify or Cloudflare Pages (no build command, output = root).
Then update the Site URL in step 1.4.

---

## How the security works

| Concern | How it's handled |
|---|---|
| Password storage | Supabase Auth stores a **bcrypt hash**. The app never stores or logs passwords. |
| Password in transit | Sent only over **HTTPS/TLS** directly to Supabase Auth. |
| Sessions | A short-lived **signed JWT** that refreshes itself, sent with every request. |
| Data access | Postgres **Row Level Security**. The public anon key can only do what the policies allow. |
| Fake scores | There is no direct insert permission on `scores`. Scores go through `submit_score()`, which checks you're signed in, rejects impossible scores (max points per move is fixed), and rate-limits to one submission every 10 s. |
| Usernames | Validated by regex on both client and DB, unique without regard to case, and HTML-escaped on render (no XSS). |

> Honest note: any browser game can be cheated by a determined player, because the game runs on their machine.
> The server checks stop casual and obviously impossible submissions. Full anti-cheat would mean
> replaying every move on the server, which is a possible upgrade later.

---

## File map

```
index.html            all screens: auth, game, leaderboard, game-over
css/style.css         visual system (palette, type, motion)
js/config.js          ← your Supabase URL + anon key
js/backend.js         Supabase wrapper: auth, scores, leaderboard
js/pieces.js          piece shapes, auto-rotations, weighted random
js/game.js            engine, canvas renderer, drag & drop, particles
js/audio.js           synthesized sound effects (no audio files)
js/ui.js              forms, HUD, leaderboard sheet, modals, boot
supabase/schema.sql   tables, RLS policies, trigger, RPC functions
```

## Scoring

- **+1** per tile placed
- **Line bonus:** 1 line 20 · 2 lines 50 · 3 lines 90 · 4 lines 140 · 5 lines 200 · 6 lines 270
- **Combo:** clear again within 3 moves and the multiplier grows by ×0.5 each time (capped at ×5)
- **Spotless:** empty the entire board for **+300**
