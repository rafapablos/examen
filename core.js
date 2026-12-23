// Pure logic: no DOM, no storage.
const HOUR = 3600e3, DAY = 24 * HOUR;
export const GAPS = [0, 20 * HOUR, 4 * DAY - 4 * HOUR]; // wait after the wrong answer, 1st and 2nd correct one
export const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export const merge = (...lists) => [...new Map(lists.flat().filter(e => e?.id && e.t).map(e => [e.id, e])).values()].sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
// A reset is {id, t, topic?, off?}: it removes what was answered up to t, on every device. off = undone by restoring a backup.
export const mergeResets = (...lists) => { const m = new Map(); for (const r of lists.flat()) if (r?.id && r.t) m.set(r.id, { ...r, ...((r.off || m.get(r.id)?.off) && { off: true }) }); return [...m.values()]; };
export const wipes = (r, t, topic) => !r.off && t <= r.t && (r.topic == null || r.topic === topic);
export const keep = (list, resets, topicOf = () => null) => list.filter(e => !resets.some(r => wipes(r, e.t, topicOf(e))));
// A topic split into fixed tests of 10 to 15 questions, in syllabus order.
export function topicTests(questions) {
  const l = [...questions].sort((a, b) => a.page - b.page || (a.id < b.id ? -1 : 1)), k = Math.ceil(l.length / 13);
  return Array.from({ length: k }, (_, i) => l.slice(Math.floor(i * l.length / k), Math.floor((i + 1) * l.length / k)));
}
// Mixed test: unseen questions first, then the ones last answered wrong, then the rest.
export function mixedTest(questions, seen, n = 12) {
  const rank = q => !seen.has(q.id) ? 0 : seen.get(q.id).ok ? 2 : 1;
  return shuffle(shuffle(questions).sort((a, b) => rank(a) - rank(b)).slice(0, n));
}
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
// Same number of questions per topic; the remainder goes to random topics. Table drills (codes, acronyms) are at most a quarter of each pool.
export function pickExam(questions, topics, n) {
  const pools = shuffle(topics).map(t => {
    const all = questions.filter(q => q.topic === t.id), main = all.filter(q => !q.drill), drill = shuffle(all.filter(q => q.drill));
    return shuffle([...main, ...drill.slice(0, main.length ? Math.ceil(main.length / 3) : drill.length)]);
  }), out = [];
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
