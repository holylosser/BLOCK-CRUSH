/*
 * Runs on Vercel at build time. Static sites can't read environment
 * variables in the browser, so this writes them into js/config.js.
 *
 * Reads ONLY the public URL + anon/publishable key. It never touches
 * service_role / secret keys, so nothing private ends up in the browser.
 */
const fs = require("fs");
const path = require("path");

const pick = (...names) => {
  for (const n of names) if (process.env[n] && process.env[n].trim()) return process.env[n].trim();
  return "";
};

const url = pick("SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "VITE_SUPABASE_URL");
const key = pick(
  "SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "VITE_SUPABASE_ANON_KEY",
  "SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"
);

if (!url || !key) {
  console.warn("[build-config] SUPABASE_URL / SUPABASE_ANON_KEY not set; keeping js/config.js as is.");
  process.exit(0);
}
if (/service_role|sb_secret_/.test(key) || /"role"\s*:\s*"service_role"/.test(Buffer.from(key.split(".")[1] || "", "base64").toString())) {
  console.error("[build-config] Refusing: that is a SERVICE ROLE / secret key. Use the anon or publishable key.");
  process.exit(1);
}

const out = `window.TESSERA_CONFIG = ${JSON.stringify({ SUPABASE_URL: url, SUPABASE_ANON_KEY: key }, null, 2)};\n`;
fs.writeFileSync(path.join(__dirname, "..", "js", "config.js"), out);
console.log("[build-config] js/config.js written for " + url);
