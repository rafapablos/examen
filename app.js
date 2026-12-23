import { shuffle, merge, mergeResets, wipes, keep, topicTests, mixedTest, last, mistakes, pickExam, grade, weakSections } from "./core.js";
import { sync, check, downloadPack } from "./sync.js";
const root = document.getElementById("app"), picker = document.getElementById("file");
// ---------- storage (IndexedDB key/value) ----------
const db = new Promise((ok, no) => {
  const r = indexedDB.open("examen", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kv");
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const tx = async (mode, fn) => { const d = await db; return new Promise((ok, no) => {
  const t = d.transaction("kv", mode), r = fn(t.objectStore("kv"));
  t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error); }); };
const load = k => tx("readonly", s => s.get(k));
const save = o => tx("readwrite", s => { for (const [k, v] of Object.entries(o)) v == null ? s.delete(k) : s.put(v, k); });

// log: one record per answer {id, q, choice, ok, t, mode, exam?}. choice null = left blank.
let pack, log = [], exams = [], resets = [], exam, cfg, byId = new Map(), tick;
const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, "0")).join("");
const setPack = p => { pack = p; byId = new Map(p.questions.map(q => [q.id, q])); log = keep(log, resets, topicOf); if (exam && !exam.items.every(i => byId.has(i.q))) { exam = null; save({ exam: null }); } };
const topicOf = e => byId.get(e.q)?.topic;
const topicName = id => pack.topics.find(t => t.id === id)?.name || "";
const openMistakes = () => new Map([...mistakes(log)].filter(([q]) => byId.has(q)));
const num = x => x.toLocaleString("es-ES", { maximumFractionDigits: 2 });
const pct = (a, b) => b ? Math.round(100 * a / b) + " %" : "–";
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---------- view helpers ----------
function el(tag, props = {}, ...kids) { const n = Object.assign(document.createElement(tag), props); n.append(...kids.flat(Infinity).filter(k => k != null && k !== false)); return n; }
function show(...nodes) { clearInterval(tick); root.replaceChildren(...nodes.flat(Infinity).filter(Boolean)); scrollTo(0, 0); }
const btn = (text, onclick, className = "") => el("button", { onclick, className }, text);
const row = (a, b, onclick) => { const n = el("button", { onclick }, el("span", { className: "row" }, el("span", {}, a), el("span", { className: "num" }, b))); if (!onclick) { n.disabled = true; n.className = "off"; } return n; };
const back = (text, go) => btn("‹ " + text, go, "link");
const soft = text => el("p", { className: "soft" }, text);
const h2 = text => el("h2", {}, text);
function figure(name) {
  const f = pack.figures?.[name];
  return f?.src?.startsWith("data:image/") ? el("img", { src: f.src, alt: f.alt || "", className: "figure" }) : null;
}
const explain = q => [el("p", {}, q.why), figure(q.whyFigure), soft(`Temario ${q.topic}, página ${q.page}: «${q.quote}»`)];

// ---------- import and backup ----------
function validPack(p) {
  return p?.format === 1 && Array.isArray(p.topics) && Array.isArray(p.questions) && p.questions.length > 0 &&
    p.questions.every(q => q.id && q.q && Array.isArray(q.options) && q.options.length > 1 && Number.isInteger(q.answer) && q.options[q.answer] != null);
}
async function addProgress(d) {
  const before = log.length;
  resets = mergeResets(resets, d.resets || []); log = keep(merge(log, d.log || []), resets, topicOf); exams = keep(merge(exams, d.exams || []), resets);
  await save({ log, exams, resets }); return log.length - before;
}
// A backup the user picks wins over an earlier reset.
const restore = d => addProgress({ log: d.log, exams: d.exams, resets: resets.filter(r => d.log.some(e => wipes(r, e.t, topicOf(e))) || (d.exams || []).some(e => wipes(r, e.t))).map(r => ({ ...r, off: true })) });
picker.onchange = async () => {
  const f = picker.files[0]; picker.value = ""; if (!f) return;
  let msg;
  try {
    const d = JSON.parse(await f.text());
    if (d.kind === "progress" && Array.isArray(d.log)) msg = `Copia restaurada: ${await restore(d)} respuestas nuevas.`, autoSync();
    else if (validPack(d)) { await save({ pack: d }); setPack(d); msg = `Contenido importado: ${d.questions.length} preguntas.`; navigator.storage?.persist?.(); }
    else msg = "Este archivo no es un paquete de preguntas ni una copia de progreso.";
  } catch { msg = "No se pudo importar el archivo. Comprueba que es el .json correcto."; }
  home(msg);
};
async function backup() {
  const f = new File([JSON.stringify({ kind: "progress", log, exams })], `progreso-${new Date().toISOString().slice(0, 10)}.json`, { type: "application/json" });
  if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch {} return; }
  const a = el("a", { href: URL.createObjectURL(f), download: f.name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- home and topics ----------
function home(msg) {
  const note = msg && el("p", { className: "note", role: "status" }, msg);
  if (!pack) return show(el("h1", {}, "Prepara tu examen"), note,
    el("p", {}, "Importa el paquete de preguntas (pack.json) para empezar. Se guarda solo en este dispositivo."),
    btn("Importar preguntas", () => picker.click(), "main"), cfg?.packRemote ? btn("Descargar preguntas de mi repositorio", getPack) : null, row("Sincronización", cfg ? "Activada" : "", syncView));
  const seen = last(log), open = openMistakes(), now = Date.now(), due = [...open.values()].filter(x => x.due <= now).length;
  show(el("h1", {}, pack.exam?.name || "Examen"), note,
    soft(`${pack.questions.length} preguntas. ${log.length} respuestas registradas.`),
    cfg?.packRemote && cfg.packRemote !== cfg.packLocal ? btn("Hay preguntas nuevas: descargar", getPack) : null,
    exam ? btn("Continuar el simulacro", () => examView(), "main") : null,
    row("Simulacro de examen", exams.length ? plural(exams.length, "hecho", "hechos") : "", examSetup),
    row("Repasar fallos", `${due} para hoy`, mistakesView),
    row("Lo más importante", "", pointsView), row("Estadísticas", "", statsView),
    h2("Repasar por tema"),
    pack.topics.map(t => { const qs = pack.questions.filter(q => q.topic === t.id);
      return row(`${t.id}. ${t.name}`, `${qs.filter(q => seen.get(q.id)?.ok).length}/${qs.length}`, () => topic(t)); }),
    soft("Preguntas acertadas en el último intento."),
    h2("Datos"), row("Sincronización", cfg ? (cfg.error ? "Revisar" : cfg.name || "Pon tu nombre") : "", syncView), btn("Importar preguntas o progreso", () => picker.click()), log.length ? btn("Guardar copia del progreso", backup) : null);
}
function topic(t) {
  const seen = last(log), qs = pack.questions.filter(q => q.topic === t.id), tests = topicTests(qs), ctx = { mode: "topic", back: () => topic(t), label: "Volver al tema" };
  const failed = qs.filter(q => seen.get(q.id)?.ok === false), official = qs.filter(q => q.origin === "official");
  const start = i => run(shuffle(tests[i]), { ...ctx, next: i + 1 < tests.length ? () => start(i + 1) : null });
  const pages = l => l[0].page === l.at(-1).page ? `página ${l[0].page}` : `páginas ${l[0].page}-${l.at(-1).page}`;
  show(back("Inicio", () => home()), el("h1", {}, t.name), 
    btn(`Test mixto de ${Math.min(12, qs.length)} preguntas`, () => run(mixedTest(qs, last(log)), ctx), "main"), soft("Primero salen las que no has visto y luego las falladas."),
    failed.length ? row("Repasar falladas", String(failed.length), () => run(shuffle(failed).slice(0, 15), ctx)) : null,
    official.length ? row("Oficiales", String(official.length), () => run(shuffle(official).slice(0, 15), ctx)) : null,
    row("Lo más importante", String((pack.keypoints || []).filter(p => p.topic === t.id).length), () => topicPoints(t, () => topic(t))),
    h2("Tests del tema"), soft("Siguen el orden del temario. Aciertos en el último intento."),
    tests.map((l, i) => row(`Test ${i + 1}, ${pages(l)}`, l.some(q => seen.has(q.id)) ? `${l.filter(q => seen.get(q.id)?.ok).length}/${l.length}` : `${l.length} sin ver`, () => start(i))),
    qs.some(q => seen.has(q.id)) ? btn("Reiniciar este tema", () => resetView(t, () => topic(t)), "link") : null);
}

// ---------- practice with instant feedback ----------
function run(list, ctx, i = 0, results = []) {
  if (i >= list.length) return summary(list, ctx, results);
  const q = list[i], order = shuffle(q.options.map((_, k) => k)), foot = el("div");
  const buttons = order.map(k => btn(q.options[k], () => answer(k)));
  let done = false;
  async function answer(k) {
    if (done) return; done = true;
    const ok = k === q.answer;
    log.push({ id: uid(), q: q.id, choice: k, ok, t: Date.now(), mode: ctx.mode }); results.push(ok);
    buttons.forEach((b, n) => { b.disabled = true; markOption(b, order[n], k, q); });
    const next = btn(i + 1 < list.length ? "Siguiente" : "Ver resultado", () => run(list, ctx, i + 1, results), "main");
    foot.append(el("div", { className: "why", role: "status" }, el("strong", {}, ok ? "Correcto." : "Incorrecto."), explain(q)), next);
    next.focus({ preventScroll: true }); foot.scrollIntoView({ block: "nearest" });
    try { await save({ log }); } catch { foot.append(el("p", { className: "note", role: "alert" }, "No se pudo guardar esta respuesta en el dispositivo.")); }
  }
  show(el("div", { className: "row" }, back("Salir", () => { autoSync(); ctx.back(); }), el("span", { className: "num" }, `${i + 1} de ${list.length}`)),
    soft(`${ctx.mode === "mistakes" ? topicName(q.topic) + ". " : ""}${q.section || ""}. ${q.origin === "official" ? "Pregunta oficial" : "Pregunta de práctica"}`),
    el("div", { className: "question" }, q.q), figure(q.figure), buttons, foot);
}
function markOption(b, option, choice, q) {
  if (option === q.answer) { b.className = "right"; b.append(el("span", { className: "mark" }, "Correcta")); }
  else if (option === choice) { b.className = "wrong"; b.append(el("span", { className: "mark" }, "Tu respuesta")); }
}
function summary(list, ctx, results) {
  const good = results.filter(Boolean).length, missed = list.filter((_, i) => !results[i]); autoSync();
  show(el("h1", {}, "Resultado"), el("div", { className: "score" }, `${good}/${list.length}`),
    soft(missed.length ? "Repasa ahora las que has fallado." : "Todas correctas."),
    missed.length ? btn(`Repetir falladas (${missed.length})`, () => run(shuffle(missed), ctx), "main") : null, ctx.next ? btn("Siguiente test", ctx.next, missed.length ? "" : "main") : null, btn(ctx.label, ctx.back));
}

// ---------- mistakes ----------
function mistakesView() {
  const open = openMistakes(), now = Date.now(), ctx = { mode: "mistakes", back: mistakesView, label: "Volver a los fallos" };
  const ids = [...open.keys()], due = ids.filter(id => open.get(id).due <= now).sort((a, b) => open.get(b).fails - open.get(a).fails).map(id => byId.get(id)), next = Math.min(...ids.map(id => open.get(id).due).filter(t => t > now));
  show(back("Inicio", () => home()), el("h1", {}, "Repasar fallos"),
    el("p", {}, "Cada pregunta fallada vuelve hasta que la aciertas tres veces: ahora, al día siguiente y unos cuatro días después."),
    due.length ? btn(`Repasar ${plural(due.length, "pregunta", "preguntas")}`, () => run(due, ctx), "main") : el("p", { className: "note" }, ids.length ? `Nada pendiente por ahora. La próxima vuelve el ${new Date(next).toLocaleString("es-ES", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}.` : "No tienes fallos pendientes."),
    ids.length ? [h2("Fallos abiertos por tema"), pack.topics.map(t => { const l = ids.map(id => byId.get(id)).filter(q => q.topic === t.id); return l.length ? row(`${t.id}. ${t.name}`, String(l.length), () => run(shuffle(l), ctx)) : null; })] : null);
}

// ---------- key points ----------
const pointList = points => el("ul", { className: "points" }, points.map(p => el("li", {}, p.text, el("span", { className: "soft" }, ` (p. ${p.page})`))));
function pointsView() {
  const open = openMistakes(), weak = weakSections(pack, open).slice(0, 8);
  const hard = [...open].filter(([, x]) => x.fails > 1).sort((a, b) => b[1].fails - a[1].fails).slice(0, 10);
  show(back("Inicio", () => home()), el("h1", {}, "Lo más importante"),
    weak.length ? [h2("Según tus fallos"), weak.map(s => el("section", {}, el("h3", {}, s.section), soft(`${topicName(s.topic)}. ${plural(s.count, "fallo abierto", "fallos abiertos")}.`), pointList(s.points)))] : el("p", { className: "note" }, "Cuando falles preguntas, aquí verás primero lo que más te conviene repasar."),
    hard.length ? [h2("Las que más se te resisten"), hard.map(([id, x]) => { const q = byId.get(id); return el("section", {}, el("h3", {}, q.q), figure(q.figure), el("p", {}, el("strong", {}, q.options[q.answer]), ". ", q.why), soft(`Fallada ${x.fails} veces.`)); })] : null,
    h2("Por tema"), pack.topics.map(t => row(`${t.id}. ${t.name}`, String((pack.keypoints || []).filter(p => p.topic === t.id).length), () => topicPoints(t, pointsView))));
}
function topicPoints(t, go) {
  const by = Map.groupBy ? Map.groupBy((pack.keypoints || []).filter(p => p.topic === t.id), p => p.section) : (pack.keypoints || []).filter(p => p.topic === t.id).reduce((m, p) => m.set(p.section, [...(m.get(p.section) || []), p]), new Map());
  show(back("Volver", go), el("h1", {}, t.name), [...by].map(([s, l]) => el("section", {}, el("h3", {}, s), pointList(l))));
}

// ---------- exam simulation ----------
const RULES = () => ({ questions: 50, minutes: 50, right: 1, wrong: -0.33, blank: 0, pass: 25, ...pack.exam });
function examSetup() {
  const r = RULES(), n = Math.min(r.questions, pack.questions.length);
  const time = el("select", { id: "time" }, [[r.minutes, `${r.minutes} minutos`], [40, "40 minutos"], [60, "60 minutos"], [90, "90 minutos"], [0, "Sin límite"]].map(([v, t]) => el("option", { value: v }, t)));
  show(back("Inicio", () => home()), el("h1", {}, "Simulacro de examen"),
    el("p", {}, `${n} preguntas repartidas por igual entre los temas. Acierto: ${num(r.right)}. Error: ${num(r.wrong)}. En blanco: ${num(r.blank)}. Para aprobar: ${num(r.pass)} puntos.`),
    r.rulesNote ? soft(r.rulesNote) : null,
    el("label", { htmlFor: "time" }, "Tiempo"), time,
    btn(exam ? "Empezar otro y descartar el actual" : "Empezar", async () => {
      const m = Number(time.value), start = Date.now();
      exam = { id: uid(), start, end: m ? start + m * 60000 : null, at: 0, items: pickExam(pack.questions, pack.topics, n).map(q => ({ q: q.id, order: shuffle(q.options.map((_, k) => k)), choice: null })) };
      await save({ exam }); examView();
    }, exam ? "" : "main"),
    exam ? btn("Continuar el simulacro", () => examView(), "main") : null,
    exams.length ? [h2("Anteriores"), [...exams].reverse().map(examRow)] : null);
}
const examRow = x => row(new Date(x.t).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" }), `${num(x.score)} ${x.score >= x.pass ? "Aprobado" : "Suspenso"}`, () => examResult(x));
const clock = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
function timer() {
  if (!exam.end) return el("span", { className: "num" }, "Sin límite");
  const n = el("span", { className: "num", role: "timer" });
  const step = () => { const left = exam.end - Date.now(); n.textContent = clock(left); if (left <= 0) finishExam(); };
  n.textContent = clock(exam.end - Date.now()); queueMicrotask(() => { clearInterval(tick); tick = setInterval(step, 500); });
  return n;
}
function examView(i = exam.at) {
  if (exam.end && Date.now() >= exam.end) return finishExam();
  exam.at = i;
  const it = exam.items[i], q = byId.get(it.q), n = exam.items.length, go = k => { save({ exam }); examView(k); };
  const buttons = it.order.map(k => btn(q.options[k], () => { it.choice = it.choice === k ? null : k; paint(); save({ exam }); }));
  const paint = () => buttons.forEach((b, x) => { const on = it.choice === it.order[x]; b.className = on ? "picked" : ""; b.setAttribute("aria-pressed", on); });
  paint();
  show(el("div", { className: "row" }, back("Pausar", () => { save({ exam }); home(exam.end ? "El tiempo del simulacro sigue corriendo." : ""); }), timer()),
    soft(`Pregunta ${i + 1} de ${n}`), el("div", { className: "question" }, q.q), figure(q.figure), buttons,
    soft("Toca otra vez tu respuesta para dejarla en blanco."),
    el("div", { className: "pair" }, Object.assign(btn("Anterior", () => go(i - 1)), { disabled: !i }), i + 1 < n ? btn("Siguiente", () => go(i + 1), "main") : btn("Revisar", examGrid, "main")),
    btn("Ver todas y terminar", examGrid, "link"));
}
function examGrid() {
  const blank = exam.items.filter(x => x.choice == null).length;
  show(el("div", { className: "row" }, back("Volver", () => examView()), timer()), el("h1", {}, "Tus respuestas"),
    soft(blank ? `${plural(blank, "pregunta", "preguntas")} en blanco (con borde discontinuo).` : "Has respondido todas."),
    el("div", { className: "grid" }, exam.items.map((x, k) => { const b = btn(String(k + 1), () => examView(k), x.choice == null ? "blank" : "picked"); b.setAttribute("aria-label", `Pregunta ${k + 1}, ${x.choice == null ? "en blanco" : "respondida"}`); return b; })),
    btn("Terminar y corregir", finishExam, "main"));
}
async function finishExam() {
  clearInterval(tick); if (!exam) return;
  const x = exam, t = Math.min(Date.now(), x.end || Infinity); exam = null;
  const answers = x.items.map((it, i) => ({ id: `${x.id}-${String(i).padStart(3, "0")}`, q: it.q, choice: it.choice, ok: it.choice === byId.get(it.q).answer, t, mode: "exam", exam: x.id }));
  const res = { id: x.id, t, secs: Math.round((t - x.start) / 1000), ...grade(x.items, byId, RULES()) };
  log = merge(log, answers); exams = merge(exams, [res]);
  let msg; try { await save({ log, exams, exam: null }); } catch { msg = "No se pudo guardar el resultado en el dispositivo."; }
  examResult(res, msg); autoSync();
}
function examResult(x, msg) {
  const a = log.filter(e => e.exam === x.id && byId.has(e.q)), missed = a.filter(e => !e.ok);
  show(back("Inicio", () => home()), el("h1", {}, x.score >= x.pass ? "Aprobado" : "Suspenso"), msg ? el("p", { className: "note", role: "alert" }, msg) : null,
    el("div", { className: "score" }, num(x.score)), soft(`Mínimo para aprobar: ${num(x.pass)}. Duración: ${clock(x.secs * 1000)}.`),
    el("p", {}, `${plural(x.right, "acierto", "aciertos")}, ${plural(x.wrong, "error", "errores")} y ${x.blank} en blanco.`),
    h2("Aciertos por tema"), bars(Object.entries(x.topics).map(([id, [r, n]]) => [`${id}. ${topicName(+id)}`, r, n, `${r}/${n}`])),
    missed.length ? [h2("Errores y preguntas en blanco"), missed.map(e => { const q = byId.get(e.q); return el("details", {}, el("summary", {}, q.q), figure(q.figure),
      el("p", {}, e.choice == null ? "En blanco." : `Tu respuesta: ${q.options[e.choice]}`), el("p", {}, el("strong", {}, `Correcta: ${q.options[q.answer]}`)), explain(q)); })] : null);
}

// ---------- stats ----------
const bars = rows => el("div", { className: "bars" }, rows.map(([name, a, b, label]) => { const f = el("span", { className: "fill" }); f.style.width = (b ? 100 * a / b : 0) + "%"; return el("div", {}, el("div", { className: "row" }, el("span", {}, name), el("span", { className: "num" }, label)), el("div", { className: "track" }, f)); }));
const tile = (value, label) => el("div", { className: "tile" }, el("strong", {}, value), el("span", { className: "soft" }, label));
function svg(tag, attrs, ...kids) { const n = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; }
function examChart(list) {
  const W = 340, H = 170, L = 30, R = 12, T = 12, B = 14, max = 50, min = Math.min(0, ...list.map(x => 50 * x.score / x.n));
  const X = i => list.length > 1 ? L + 6 + i * (W - L - R - 12) / (list.length - 1) : (L + W - R) / 2, Y = v => T + (max - v) * (H - T - B) / (max - min), val = x => 50 * x.score / x.n;
  const tip = el("p", { className: "soft", role: "status" }, "Toca un punto para ver su nota."), g = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": "Notas de los simulacros sobre 50 puntos" });
  for (const v of [0, 25, 50]) g.append(svg("line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), class: v === 25 ? "pass" : "gridline" }), svg("text", { x: L - 6, y: Y(v) + 4, "text-anchor": "end" }, String(v)));
  g.append(svg("text", { x: W - R, y: Y(25) - 5, "text-anchor": "end" }, "Aprobado"), svg("polyline", { points: list.map((x, i) => `${X(i)},${Y(val(x))}`).join(" "), class: "line" }));
  list.forEach((x, i) => { const hit = svg("circle", { cx: X(i), cy: Y(val(x)), r: 14, class: "hit" }), say = () => tip.textContent = `${new Date(x.t).toLocaleDateString("es-ES")}: ${num(x.score)} puntos`; hit.onclick = hit.onpointerenter = say; g.append(svg("circle", { cx: X(i), cy: Y(val(x)), r: 4.5, class: "dot" }), hit); });
  return [g, tip];
}
function statsView() {
  const seen = last(log), known = pack.questions.filter(q => seen.has(q.id)), answered = log.filter(e => e.choice != null), now = Date.now(), week = 7 * 864e5;
  const acc = l => pct(l.filter(e => e.ok).length, l.length), a = answered.filter(e => e.t > now - week), b = answered.filter(e => e.t <= now - week && e.t > now - 2 * week);
  const days = new Set(log.map(e => new Date(e.t).toDateString())); let streak = 0; const d = new Date(); if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1); while (days.has(d.toDateString())) { streak++; d.setDate(d.getDate() - 1); }
  show(back("Inicio", () => home()), el("h1", {}, "Estadísticas"),
    !log.length ? el("p", { className: "note" }, "Responde algunas preguntas y aquí verás tu progreso.") : [
    el("div", { className: "tiles" }, tile(acc(answered), "aciertos en total"), tile(pct(known.length, pack.questions.length), "del temario visto"), tile(String(openMistakes().size), "fallos abiertos"), tile(plural(streak, "día", "días"), "seguidos estudiando")),
    h2("Tendencia"), el("p", {}, `Últimos 7 días: ${plural(a.length, "respuesta", "respuestas")}, ${acc(a)} de aciertos.` + (b.length ? ` Los 7 anteriores: ${plural(b.length, "respuesta", "respuestas")}, ${acc(b)}.` : "")),
    exams.length ? [h2("Simulacros"), examChart(exams.slice(-20)), [...exams].reverse().slice(0, 5).map(examRow)] : null,
    h2("Aciertos por tema"), soft("Último intento de cada pregunta vista."),
    bars(pack.topics.map(t => { const qs = known.filter(q => q.topic === t.id), r = qs.filter(q => seen.get(q.id).ok).length, all = pack.questions.filter(q => q.topic === t.id).length; return [`${t.id}. ${t.name}`, r, qs.length, `${pct(r, qs.length)}, vistas ${qs.length}/${all}`]; })),
    btn("Reiniciar todo el progreso", () => resetView(null, statsView), "link")]);
}

// ---------- reset ----------
function resetView(t, go) {
  const count = t ? log.filter(e => topicOf(e) === t.id).length : log.length;
  show(back("Cancelar", go), el("h1", {}, t ? "Reiniciar este tema" : "Reiniciar todo el progreso"),
    el("p", {}, t ? `Se borrarán ${plural(count, "respuesta", "respuestas")} de «${t.name}», con sus fallos y estadísticas. Las notas de los simulacros se conservan.`
      : `Se borrarán ${plural(count, "respuesta", "respuestas")}, los fallos, las estadísticas y ${plural(exams.length, "simulacro", "simulacros")}. Las preguntas se conservan.`),
    cfg ? el("p", {}, "También se borrará en tus otros dispositivos cuando se sincronicen.") : null,
    soft("Para poder recuperarlo, guarda antes una copia."), btn("Guardar copia del progreso", backup),
    btn("Borrar progreso", async () => {
      const r = [...resets, { id: uid(), t: Date.now(), topic: t?.id ?? null }], next = { resets: r, log: keep(log, r, topicOf), exams: keep(exams, r), exam: t ? exam : null };
      try { await save(next); } catch { return home("No se pudo borrar el progreso. Inténtalo de nuevo."); }
      ({ resets, log, exams, exam } = next); autoSync(); home(t ? `Progreso borrado: ${t.name}.` : "Progreso borrado.");
    }, "danger"));
}

// ---------- sync ----------
let running, again;
// Waits until everything up to now is synced, also when a sync was already going on.
function autoSync() {
  again = true;
  return running ||= (async () => { while (again) { again = false; await syncOnce(); } running = null; })();
}
async function syncOnce() {
  if (!cfg) return;
  const c = cfg, same = () => { if (cfg !== c) throw new Error("La configuración ha cambiado."); }; // never mix data after a change of name
  let patch; try { patch = { ...await sync(c, () => { same(); return { log, exams, resets }; }, d => { same(); return addProgress(d); }), error: null }; } catch (e) { patch = { error: e.message || "No se pudo sincronizar." }; }
  if (cfg === c) { cfg = { ...c, ...patch }; await save({ cfg }).catch(() => {}); }
}
async function getPack() {
  const state = el("p", { className: "soft", role: "status" }, "Puede tardar un poco. No cierres la app.");
  show(el("h1", {}, "Descargando preguntas"), state);
  const store = { get: k => load("part:" + k), put: (k, v) => save({ ["part:" + k]: v }) };
  try { const sha = cfg.packRemote, p = await downloadPack(cfg, store, (n, all) => state.textContent = `${n} de ${all} partes. No cierres la app.`); if (!validPack(p)) throw new Error("El archivo de preguntas no es válido."); cfg = { ...cfg, packLocal: sha }; await save({ pack: p, cfg }); await tx("readwrite", s => s.delete(IDBKeyRange.bound("part:", "part:~"))); setPack(p); home(`Contenido actualizado: ${p.questions.length} preguntas.`); }
  catch (e) { home(e.message || "No se pudieron descargar las preguntas."); }
}
const slug = name => (name || "").normalize("NFD").replace(/[^a-z0-9]/gi, "").toLowerCase(); // "José Luis" and "jose luis" are the same name
const field = (id, label, props) => [el("label", { htmlFor: id }, label), el("input", { id, autocomplete: "off", ...props })];
const keepBox = () => log.length || exams.length ? el("label", { className: "check" }, el("input", { id: "keep", type: "checkbox", checked: true }), "Añadir a este nombre el progreso que hay en este dispositivo. Si lo desmarcas, se quitará de aquí.") : null;
const nameHelp = () => soft("Solo se comparte el progreso entre dispositivos con el mismo nombre." + (cfg?.names?.length ? ` En uso: ${cfg.names.join(", ")}.` : ""));
// Starts syncing with `c`. Without `keepData`, this device takes only what is stored under that name.
async function start(c, keepData, msg) {
  c.who = slug(c.name);
  const next = { cfg: c, device: c.device, ...(!keepData && { log: [], exams: [], resets: [], exam: null }) };
  cfg = c; if (!keepData) { log = []; exams = []; resets = []; exam = null; }
  await save(next); await autoSync(); syncView(cfg?.error ? "" : msg);
}
async function rename(e) {
  e.preventDefault(); const name = document.getElementById("name").value.trim(), keepData = document.getElementById("keep")?.checked ?? true;
  if (!slug(name)) return syncView("Escribe un nombre con letras o números.");
  if (slug(name) === slug(cfg.name)) { cfg = { ...cfg, name }; await save({ cfg }); return syncView("Nombre guardado."); }
  await autoSync(); if (!cfg) return;
  if (cfg.error && !keepData) return syncView("No se ha cambiado el nombre: primero hay que guardar tu progreso y no hay conexión.");
  await start({ ...cfg, name, seen: {}, pushed: null }, keepData, `Sincronizando como ${name}.`);
}
function syncView(msg) {
  const note = typeof msg === "string" ? el("p", { className: "note", role: "status" }, msg) : null;
  if (cfg) return show(back("Inicio", () => home()), el("h1", {}, "Sincronización"), note,
    el("p", {}, `Repositorio: ${cfg.repo}`), cfg.name ? el("p", {}, `Nombre: ${cfg.name}`) : el("p", { className: "note" }, "Pon tu nombre para no mezclar tu progreso con el de otras personas."), soft(cfg.error || (cfg.at ? `Última vez: ${new Date(cfg.at).toLocaleString("es-ES")}` : "Todavía no se ha sincronizado.")),
    btn("Sincronizar ahora", async () => { await autoSync(); syncView(cfg?.error ? "" : "Sincronizado."); }, "main"),
    el("form", { onsubmit: rename }, field("name", cfg.name ? "Cambiar de nombre" : "Tu nombre", { value: cfg.name || "" }), nameHelp(), keepBox(), el("button", {}, "Guardar nombre")),
    btn("Desactivar en este dispositivo", async () => { const { device } = cfg; cfg = null; await save({ cfg: null, device }); syncView("Desactivada. Tu progreso sigue en este dispositivo."); }));
  const repo = el("input", { id: "repo", placeholder: "usuario/repositorio", autocapitalize: "none", autocomplete: "off", spellcheck: false }), token = el("input", { id: "token", type: "password", autocomplete: "off" });
  show(back("Inicio", () => home()), el("h1", {}, "Sincronización"), note,
    el("p", {}, "Comparte tu progreso entre dispositivos con un repositorio privado de GitHub. Usa el mismo repositorio, código y nombre en cada uno."),
    el("form", { onsubmit: async e => {
      e.preventDefault(); const c = { repo: repo.value.trim().replace(/^https:\/\/github\.com\//, "").replace(/(\.git)?\/?$/, ""), token: token.value.trim(), name: document.getElementById("name").value.trim(), device: await load("device") || uid(), seen: {} };
      if (!/^[\w.-]+\/[\w.-]+$/.test(c.repo) || !c.token) return syncView("Escribe el repositorio como usuario/repositorio y pega el código.");
      if (!slug(c.name)) return syncView("Escribe tu nombre con letras o números.");
      const keepData = document.getElementById("keep")?.checked ?? true;
      try { await check(c); } catch (x) { return syncView(x.message); }
      await start(c, keepData, "Sincronización activada.");
    } }, el("label", { htmlFor: "repo" }, "Repositorio privado"), repo, el("label", { htmlFor: "token" }, "Código de acceso (token de GitHub)"), token, field("name", "Tu nombre"), nameHelp(), keepBox(), el("button", { className: "main" }, "Activar")));
}

try {
  let p; [p, log, exams, resets, exam, cfg] = await Promise.all(["pack", "log", "exams", "resets", "exam", "cfg"].map(load)); log ||= []; exams ||= []; resets ||= [];
  if (p) setPack(p); home();
  if (cfg) { const first = root.firstChild; autoSync().then(() => { if (root.firstChild === first) home(); }); }
  document.addEventListener("visibilitychange", () => { if (document.hidden) autoSync(); });
} catch (e) { console.error(e); show(el("h1", {}, "No se puede guardar en este dispositivo"), el("p", {}, "Abre la app fuera del modo privado de Safari e inténtalo de nuevo.")); }
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
