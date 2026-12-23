const root = document.getElementById("app"), picker = document.getElementById("file");
// ---------- storage (IndexedDB key/value) ----------
const db = new Promise((ok, no) => {
  const r = indexedDB.open("examen", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kv");
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const tx = async (mode, fn) => { const d = await db; return new Promise((ok, no) => {
  const t = d.transaction("kv", mode), r = fn(t.objectStore("kv"));
  t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }); };
const load = k => tx("readonly", s => s.get(k)), save = (k, v) => tx("readwrite", s => s.put(v, k));

let pack, log = []; // log: one record per answer {id, q, choice, ok, t, mode}
const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, "0")).join("");
const last = () => { const m = new Map(); for (const e of log) m.set(e.q, e); return m; };
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ---------- view helpers ----------
function el(tag, props = {}, ...kids) { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k != null)); return n; }
function show(...nodes) { root.replaceChildren(...nodes.filter(Boolean)); scrollTo(0, 0); }
const btn = (text, onclick, className = "") => el("button", { onclick, className }, text);
const row = (a, b, onclick) => el("button", { onclick }, el("span", { className: "row" }, el("span", {}, a), el("span", { className: "num" }, b)));

function figure(name) {
  const f = pack.figures?.[name];
  return f?.src?.startsWith("data:image/") ? el("img", { src: f.src, alt: f.alt || "", className: "figure" }) : null;
}

// ---------- import and backup ----------
function validPack(p) {
  return p?.format === 1 && Array.isArray(p.topics) && Array.isArray(p.questions) && p.questions.length > 0 &&
    p.questions.every(q => q.id && q.q && Array.isArray(q.options) && q.options.length > 1 && Number.isInteger(q.answer) && q.options[q.answer] != null);
}
picker.onchange = async () => {
  const f = picker.files[0]; picker.value = ""; if (!f) return;
  let msg;
  try {
    const d = JSON.parse(await f.text());
    if (d.kind === "progress" && Array.isArray(d.log)) {
      const all = new Map(log.map(e => [e.id, e])), before = all.size;
      for (const e of d.log) if (e.id && e.q && e.t) all.set(e.id, e);
      const merged = [...all.values()].sort((a, b) => a.t - b.t);
      await save("log", merged); log = merged; msg = `Copia restaurada: ${log.length - before} respuestas nuevas.`;
    } else if (validPack(d)) {
      await save("pack", d); pack = d; msg = `Contenido importado: ${d.questions.length} preguntas.`;
      navigator.storage?.persist?.();
    } else msg = "Este archivo no es un paquete de preguntas ni una copia de progreso.";
  } catch { msg = "No se pudo importar el archivo. Comprueba que es el .json correcto."; }
  home(msg);
};
async function backup() {
  const f = new File([JSON.stringify({ kind: "progress", log })], `progreso-${new Date().toISOString().slice(0, 10)}.json`, { type: "application/json" });
  if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch {} return; }
  const a = el("a", { href: URL.createObjectURL(f), download: f.name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- screens ----------
function home(msg) {
  const note = msg && el("p", { className: "note", role: "status" }, msg);
  if (!pack) return show(el("h1", {}, "Prepara tu examen"), note,
    el("p", {}, "Importa el paquete de preguntas (pack.json) para empezar. Se guarda solo en este dispositivo."),
    btn("Importar preguntas", () => picker.click(), "main"));
  const seen = last();
  show(el("h1", {}, pack.exam?.name || "Examen"), note,
    el("p", { className: "soft" }, `${pack.questions.length} preguntas. ${log.length} respuestas registradas.`),
    el("h2", {}, "Repasar por tema"),
    ...pack.topics.map(t => { const qs = pack.questions.filter(q => q.topic === t.id);
      return row(`${t.id}. ${t.name}`, `${qs.filter(q => seen.get(q.id)?.ok).length}/${qs.length}`, () => topic(t)); }),
    el("p", { className: "soft" }, "Preguntas acertadas en el último intento."),
    el("h2", {}, "Datos"), btn("Importar preguntas o progreso", () => picker.click()), log.length ? btn("Guardar copia del progreso", backup) : null);
}
function topic(t) {
  const seen = last(), qs = pack.questions.filter(q => q.topic === t.id);
  const sets = [["Todas", qs], ["Sin ver", qs.filter(q => !seen.has(q.id))], ["Falladas", qs.filter(q => seen.get(q.id)?.ok === false)], ["Oficiales", qs.filter(q => q.origin === "official")]];
  show(btn("‹ Inicio", () => home(), "link"), el("h1", {}, t.name), el("p", { className: "soft" }, "Elige qué preguntas quieres repasar."),
    ...sets.map(([name, list]) => { const b = row(name, String(list.length), () => run(shuffle(list), t)); if (!list.length) { b.disabled = true; b.className = "off"; } return b; }));
}
function run(list, t, i = 0, results = []) {
  if (i >= list.length) return summary(list, t, results);
  const q = list[i], order = shuffle(q.options.map((_, k) => k)), foot = el("div");
  const buttons = order.map(k => btn(q.options[k], () => answer(k)));
  let done = false;
  async function answer(k) {
    if (done) return; done = true;
    const ok = k === q.answer, rec = { id: uid(), q: q.id, choice: k, ok, t: Date.now(), mode: "topic" };
    log.push(rec); results.push(ok);
    buttons.forEach((b, n) => { b.disabled = true; const o = order[n];
      if (o === q.answer) { b.className = "right"; b.append(el("span", { className: "mark" }, "Correcta")); }
      else if (o === k) { b.className = "wrong"; b.append(el("span", { className: "mark" }, "Tu respuesta")); } });
    const next = btn(i + 1 < list.length ? "Siguiente" : "Ver resultado", () => run(list, t, i + 1, results), "main");
    foot.append(el("div", { className: "why", role: "status" }, el("p", {}, el("strong", {}, ok ? "Correcto. " : "Incorrecto. "), q.why), figure(q.whyFigure),
      el("p", { className: "soft" }, `Temario ${t.id}, página ${q.page}: «${q.quote}»`)), next);
    next.focus({ preventScroll: true }); foot.scrollIntoView({ block: "nearest" });
    try { await save("log", log); } catch { foot.append(el("p", { className: "note", role: "alert" }, "No se pudo guardar esta respuesta en el dispositivo.")); }
  }
  show(el("div", { className: "row" }, btn("‹ Salir", () => topic(t), "link"), el("span", { className: "num" }, `${i + 1} de ${list.length}`)),
    el("p", { className: "soft" }, `${q.section || t.name}. ${q.origin === "official" ? "Pregunta oficial" : "Pregunta de práctica"}`),
    el("div", { className: "question" }, q.q), figure(q.figure), ...buttons, foot);
}
function summary(list, t, results) {
  const good = results.filter(Boolean).length, missed = list.filter((_, i) => !results[i]);
  show(el("h1", {}, "Resultado"), el("div", { className: "score" }, `${good}/${list.length}`),
    el("p", { className: "soft" }, missed.length ? "Repasa ahora las que has fallado." : "Todas correctas."),
    missed.length ? btn(`Repetir falladas (${missed.length})`, () => run(shuffle(missed), t), "main") : null, btn("Volver al tema", () => topic(t)));
}

try { pack = await load("pack"); log = (await load("log")) || []; home(); }
catch { show(el("h1", {}, "No se puede guardar en este dispositivo"), el("p", {}, "Abre la app fuera del modo privado de Safari e inténtalo de nuevo.")); }
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
