// Sync through a private GitHub repository. Each device writes only its own file and reads the others, so nothing is overwritten.
const API = "https://api.github.com";
const b64 = s => { const b = new TextEncoder().encode(s); let o = ""; for (let i = 0; i < b.length; i += 32768) o += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(o); };
async function call(cfg, path, opt = {}) {
  let r;
  try { r = await fetch(`${API}/repos/${cfg.repo}${path}`, { cache: "no-store", ...opt, headers: { Authorization: `Bearer ${cfg.token}`, Accept: "application/vnd.github+json", ...opt.headers } }); }
  catch { throw new Error("Sin conexión. Se sincronizará más tarde."); }
  if (r.ok || opt.allow?.includes(r.status)) return r;
  throw new Error(r.status === 401 ? "El código no es válido o ha caducado." : r.status === 404 || r.status === 403 ? "El código no da acceso a ese repositorio." : `GitHub respondió con el error ${r.status}.`);
}
const raw = (cfg, name) => call(cfg, `/contents/${name}`, { headers: { Accept: "application/vnd.github.raw+json" } });
export async function check(cfg) {
  if (!(await (await call(cfg, "")).json()).private) throw new Error("Ese repositorio es público. Usa uno privado.");
}
// Returns what other devices have, and pushes this device's data. `local()` gives the current data.
export async function sync(cfg, local, apply) {
  const own = `progress-${cfg.device}.json`, res = await call(cfg, "/contents/", { allow: [404] });
  if (res.status === 404) await check(cfg); // an empty repository also answers 404
  const files = res.ok ? await res.json() : [], seen = cfg.v === 2 ? { ...cfg.seen } : {}; // before v2, resets in other files were ignored: read them again
  for (const f of files) if (/^progress-[a-f0-9]+\.json$/.test(f.name) && f.name !== own && seen[f.name] !== f.sha) {
    await apply(await (await raw(cfg, f.name)).json()); seen[f.name] = f.sha;
  }
  const { log, exams, resets } = local(), size = [log.length, exams.length, resets.length, resets.filter(r => r.off).length].join(":"), mine = files.find(f => f.name === own);
  if ((!mine || cfg.pushed !== size) && (log.length || resets.length))
    await call(cfg, `/contents/${own}`, { method: "PUT", body: JSON.stringify({ message: "Sync", content: b64(JSON.stringify({ kind: "progress", log, exams, resets })), ...(mine && { sha: mine.sha }) }) });
  return { v: 2, seen, pushed: size, at: Date.now(), packRemote: files.find(f => f.name === "pack.json")?.sha };
}
export const downloadPack = async cfg => (await raw(cfg, "pack.json")).json();
