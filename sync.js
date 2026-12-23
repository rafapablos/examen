// Sync through a private GitHub repository. Each device writes only its own file and reads the others with the same name, so nothing is overwritten and people do not mix.
const API = "https://api.github.com";
const b64 = s => { const b = new TextEncoder().encode(s); let o = ""; for (let i = 0; i < b.length; i += 32768) o += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(o); };
const lost = () => Object.assign(new Error("Sin conexión. Se sincronizará más tarde."), { retry: true });
async function call(cfg, path, opt = {}) {
  let r;
  try { r = await fetch(`${API}/repos/${cfg.repo}${path}`, { cache: "no-store", ...opt, headers: { Authorization: `Bearer ${cfg.token}`, Accept: "application/vnd.github+json", ...opt.headers } }); }
  catch { throw lost(); }
  if (r.ok || opt.allow?.includes(r.status)) return r;
  throw Object.assign(new Error(r.status === 401 ? "El código no es válido o ha caducado." : r.status === 404 || r.status === 403 ? "El código no da acceso a ese repositorio." : `GitHub respondió con el error ${r.status}.`), { retry: r.status >= 500 });
}
// Reads JSON, trying again when the connection drops, also halfway through the answer.
async function get(cfg, path, opt = {}, limit = 60000) {
  for (let i = 1; ; i++) try {
    const r = await call(cfg, path, { ...opt, ...(limit && { signal: AbortSignal.timeout?.(limit) }) });
    try { return await r.json(); } catch { throw lost(); }
  } catch (e) { if (!e.retry || i === 4) throw e; await new Promise(ok => setTimeout(ok, 1000 * i)); }
}
const raw = (cfg, name, limit) => get(cfg, `/contents/${name}`, { headers: { Accept: "application/vnd.github.raw+json" } }, limit);
export async function check(cfg) {
  if (!(await get(cfg, "")).private) throw new Error("Ese repositorio es público. Usa uno privado.");
}
// File names: progress-WHO-DEVICE.json, or progress-DEVICE.json while no name is set.
// Returns what other devices have, and pushes this device's data. `local()` gives the current data.
export async function sync(cfg, local, apply) {
  const group = cfg.who ? `progress-${cfg.who}-` : "progress-", own = `${group}${cfg.device}.json`, res = await call(cfg, "/contents/", { allow: [404] });
  if (res.status === 404) await check(cfg); // an empty repository also answers 404
  const files = res.ok ? await res.json().catch(() => { throw lost(); }) : [], seen = cfg.v === 2 ? { ...cfg.seen } : {}; // before v2, resets in other files were ignored: read them again
  for (const f of files) if (f.name.startsWith(group) && /^[a-f0-9]+\.json$/.test(f.name.slice(group.length)) && (f.name !== own || cfg.pushed == null) && seen[f.name] !== f.sha) {
    await apply(await raw(cfg, f.name)); seen[f.name] = f.sha;
  }
  const { log, exams, resets } = local(), size = [log.length, exams.length, resets.length, resets.filter(r => r.off).length].join(":"), mine = files.find(f => f.name === own);
  if ((!mine || cfg.pushed !== size) && (log.length || resets.length))
    await call(cfg, `/contents/${own}`, { method: "PUT", body: JSON.stringify({ message: "Sync", content: b64(JSON.stringify({ kind: "progress", log, exams, resets })), ...(mine && { sha: mine.sha }) }) });
  const pack = files.find(f => f.name === "pack.json")?.sha;
  const names = [...new Set(files.map(f => f.name.match(/^progress-([a-z0-9]+)-[a-f0-9]+\.json$/)?.[1]).filter(Boolean))].sort();
  return { v: 2, names, seen, pushed: size, at: Date.now(), packRemote: pack, packParts: files.find(f => pack && f.name === `pack-${pack.slice(0, 12)}`)?.name };
}
// The pack is also stored in small parts. Finished parts are kept in `store`, so a broken download continues where it stopped.
export async function downloadPack(cfg, store, progress) {
  try {
    if (!cfg.packParts) return await raw(cfg, "pack.json", 0);
    const list = (await get(cfg, `/contents/${cfg.packParts}`)).sort((a, b) => a.name < b.name ? -1 : 1), parts = []; let next = 0, done = 0;
    await Promise.all([0, 1, 2].map(async () => {
      while (next < list.length) {
        const i = next++, f = list[i];
        if (!(parts[i] = await store.get(f.sha))) await store.put(f.sha, parts[i] = await raw(cfg, `${cfg.packParts}/${f.name}`));
        progress(++done, list.length);
      }
    }));
    return { ...parts[0], figures: Object.assign({}, ...parts.map(p => p.figures)) };
  } catch (e) { throw e.retry ? new Error("La descarga se ha cortado. Vuelve a pulsar el botón: seguirá donde se quedó.") : e; }
}
