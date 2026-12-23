// Pure logic: no DOM, no storage.
const HOUR = 3600e3, DAY = 24 * HOUR;
export const GAPS = [0, 20 * HOUR, 4 * DAY - 4 * HOUR]; // wait after the wrong answer, 1st and 2nd correct one
export const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export const merge = (...lists) => [...new Map(lists.flat().filter(e => e?.id && e.t).map(e => [e.id, e])).values()].sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
export const last = log => new Map(log.map(e => [e.q, e]));

// A failed question comes back until it is answered right three times, each when due.
export function mistakes(log) {
  const m = new Map();
  for (const e of log) {
    const x = m.get(e.q);
    if (!e.ok) m.set(e.q, { level: 0, due: e.t, fails: (x?.fails || 0) + 1 });
    else if (x && e.t >= x.due) { x.level++; if (x.level >= GAPS.length) m.delete(e.q); else x.due = e.t + GAPS[x.level]; }
  }
  return m;
}
// Same number of questions per topic; the remainder goes to random topics.
export function pickExam(questions, topics, n) {
  const pools = shuffle(topics).map(t => shuffle(questions.filter(q => q.topic === t.id))), out = [];
  while (out.length < n && pools.some(p => p.length)) for (const p of pools) if (p.length && out.length < n) out.push(p.pop());
  return shuffle(out);
}
export function grade(items, byId, rules) {
  const r = { right: 0, wrong: 0, blank: 0, topics: {} };
  for (const { q, choice } of items) {
    const x = byId.get(q), k = choice == null ? "blank" : choice === x.answer ? "right" : "wrong", t = r.topics[x.topic] ||= [0, 0];
    r[k]++; t[1]++; if (k === "right") t[0]++;
  }
  r.n = items.length;
  r.score = Math.round((r.right * rules.right + r.wrong * rules.wrong + r.blank * rules.blank) * 100) / 100;
  r.pass = Math.round(rules.pass * items.length / rules.questions * 100) / 100;
  return r;
}
// Sections with open mistakes, worst first, each with its key points.
export function weakSections(pack, open) {
  const w = new Map();
  for (const q of pack.questions) if (open.has(q.id)) {
    const k = q.topic + "|" + q.section, x = w.get(k) || { topic: q.topic, section: q.section, count: 0, weight: 0 };
    x.count++; x.weight += 1 + (open.get(q.id).fails - 1) / 2; w.set(k, x);
  }
  return [...w.values()].map(x => ({ ...x, points: (pack.keypoints || []).filter(p => p.topic === x.topic && p.section === x.section) }))
    .filter(x => x.points.length).sort((a, b) => b.weight - a.weight);
}
