/* ───────────────────────────────────────────────────────────
 *  SOUND — every effect is synthesised live with Web Audio.
 *  No audio files to download → zero load time, tiny zip.
 *  Notes come from a pentatonic scale, so combos "climb"
 *  musically and never sound out of tune.
 * ─────────────────────────────────────────────────────────── */
(function () {
  let ctx = null, master = null;
  let muted = localStorage.getItem("tessera:muted") === "1";

  function ac() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.55;
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  function tone(freq, dur, { type = "sine", gain = 0.3, attack = 0.005, slide = 0, delay = 0 } = {}) {
    if (muted) return;
    const c = ac();
    if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  const PENTA = [0, 2, 4, 7, 9];
  function note(i) {
    const oct = Math.floor(i / 5);
    const deg = PENTA[((i % 5) + 5) % 5];
    return 392 * Math.pow(2, (oct * 12 + deg) / 12); // rooted on G4
  }

  window.Sound = {
    pick() { tone(700, 0.05, { type: "triangle", gain: 0.1 }); },
    place() {
      tone(190, 0.1, { gain: 0.35, slide: 0.55 });
      tone(1200, 0.03, { type: "square", gain: 0.025 });
    },
    invalid() { tone(160, 0.14, { type: "sawtooth", gain: 0.05, slide: 0.7 }); },
    clear(lines, combo) {
      const base = Math.min(combo, 8) * 2;
      for (let i = 0; i < lines + 2; i++)
        tone(note(base + i), 0.38, { type: "triangle", gain: 0.15, delay: i * 0.05 });
      tone(note(base + lines + 4), 0.7, { gain: 0.1, delay: (lines + 2) * 0.05 });
      tone(90, 0.25, { gain: 0.3, slide: 0.5 }); // the "thump"
    },
    best() { [0, 2, 4, 5, 7].forEach((d, i) => tone(note(8 + d), 0.32, { type: "triangle", gain: 0.13, delay: i * 0.08 })); },
    over() { [0, -2, -4, -7].forEach((d, i) => tone(note(6 + d), 0.55, { type: "triangle", gain: 0.13, delay: i * 0.17 })); },
    unlock() { ac(); },
    isMuted: () => muted,
    setMuted(v) { muted = v; localStorage.setItem("tessera:muted", v ? "1" : "0"); },
  };
})();
