// Reine Rechenlogik ohne Oberfläche, getestet in tests/taeglich.test.mjs.
// Tage sind überall Texte der Form "2027-01-31" in der Zeitzone des Geräts.

export const YEAR = 2027;
export const FIRST_DAY = `${YEAR}-01-01`;
export const LAST_DAY = `${YEAR}-12-31`;
export const EXERCISES = { push: "Liegestütze", pull: "Klimmzüge" };
export const LIMITS = { start: [0, 1000], step: [0, 100], every: [1, 365] };

const pad = (n) => String(n).padStart(2, "0");
export const keyOf = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const parts = (key) => key.split("-").map(Number);
// Mittags, damit die Umstellung auf Sommerzeit keinen Tag verschiebt.
export const dateOf = (key) => { const [y, m, d] = parts(key); return new Date(y, m - 1, d, 12); };
export const addDays = (key, n) => { const [y, m, d] = parts(key); return keyOf(new Date(y, m - 1, d + n, 12)); };
const serial = (key) => { const [y, m, d] = parts(key); return Date.UTC(y, m - 1, d) / 86400000; };
export const diffDays = (from, to) => serial(to) - serial(from);
/** 1 = Montag bis 7 = Sonntag */
export const weekday = (key) => dateOf(key).getDay() || 7;
export const daysInMonth = (year, month) => new Date(year, month + 1, 0, 12).getDate();
export const isKey = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && keyOf(dateOf(v)) === v;
export const clampKey = (key, min, max) => (key < min ? min : key > max ? max : key);

// ---------- Startzustand ----------

export function initialState(today) {
  const task = (name, extra = {}) => ({
    id: newId(),
    revs: [{ from: today, name, note: "", type: "check", target: null, step: 1, repeat: { kind: "daily" }, ...extra }],
  });
  return {
    app: "taeglich",
    version: 1,
    tasks: [
      task("Liegestütze"),
      task("Klimmzüge"),
      task("Hausaufgaben"),
      task("Schule"),
      task("Sport"),
      task("Gelesen", { note: "Seiten", type: "count", target: 20, step: 10 }),
    ],
    days: {},
    challenge: {
      plans: {
        push: [{ from: FIRST_DAY, start: 1, step: 1, every: 1 }],
        pull: [{ from: FIRST_DAY, start: 1, step: 1, every: 1 }],
      },
      log: { push: {}, pull: {} },
    },
    lastExport: null,
  };
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ---------- Aufgaben ----------
// Jede Änderung legt eine Fassung mit Startdatum an. Frühere Tage lesen weiter
// die Fassung, die damals galt, deshalb bleibt der Verlauf beim Umbenennen,
// Archivieren und Löschen stehen.

export function revOn(task, key) {
  let found = null;
  for (const rev of task.revs) if (rev.from <= key) found = rev;
  return found;
}

export const latest = (task) => task.revs[task.revs.length - 1];

export function tasksOn(state, key) {
  const list = [];
  for (const task of state.tasks) {
    const rev = revOn(task, key);
    if (!rev || rev.off) continue;
    const { kind, days, date } = rev.repeat;
    if (kind === "once" ? date !== key : kind === "weekdays" && !days.includes(weekday(key))) continue;
    list.push({ id: task.id, rev, value: state.days[key]?.values?.[task.id] });
  }
  return list;
}

export function isDone({ rev, value }) {
  if (rev.type === "check") return Boolean(value);
  return Number(value) > 0 && Number(value) >= (rev.target ?? 0);
}

export function dayInfo(state, key) {
  const list = tasksOn(state, key);
  const done = list.filter(isDone).length;
  return { list, done, total: list.length, complete: list.length > 0 && done === list.length, paused: Boolean(state.days[key]?.paused) };
}

function dayEntry(state, key) {
  return (state.days[key] ??= { values: {} });
}

export function setValue(state, key, id, value) {
  const entry = dayEntry(state, key);
  if (value) entry.values[id] = value; else delete entry.values[id];
}

export function setPaused(state, key, paused) {
  const entry = dayEntry(state, key);
  if (paused) entry.paused = true; else delete entry.paused;
}

/** Neue Fassung ab heute. Gab es heute schon eine, wird sie ersetzt. */
function pushRev(task, rev, today) {
  task.revs = task.revs.filter((r) => r.from < today);
  task.revs.push({ ...rev, from: today });
}

export function addTask(state, fields, today) {
  const past = fields.repeat.kind === "once" && fields.repeat.date < today;
  const task = { id: newId(), revs: [{ ...fields, from: past ? fields.repeat.date : today }] };
  state.tasks.push(task);
  return task;
}

export function editTask(state, id, fields, today) {
  const task = state.tasks.find((t) => t.id === id);
  const old = latest(task);
  // Eine einmalige Aufgabe von früher hat nur diesen einen Tag, also direkt ändern.
  if (old.repeat.kind === "once" && old.repeat.date < today && fields.repeat.kind === "once" && fields.repeat.date === old.repeat.date) {
    const wasDone = isDone({ rev: old, value: state.days[old.repeat.date]?.values?.[id] });
    task.revs[task.revs.length - 1] = { ...fields, from: old.from };
    if (old.type !== fields.type) setValue(state, old.repeat.date, id, wasDone && (fields.type === "check" || fields.target || 1));
    return;
  }
  const value = state.days[today]?.values?.[id];
  if (value !== undefined && old.type !== fields.type) {
    setValue(state, today, id, isDone({ rev: old, value }) && (fields.type === "check" || fields.target || 1));
  }
  pushRev(task, fields, today);
}

export function archiveTask(state, id, today, { deleted = false } = {}) {
  const task = state.tasks.find((t) => t.id === id);
  pushRev(task, { ...latest(task), off: true }, today);
  if (deleted) task.deleted = true;
}

export function restoreTask(state, id, today) {
  const task = state.tasks.find((t) => t.id === id);
  const { off, ...rev } = latest(task);
  if (rev.repeat.kind === "once" && rev.repeat.date < today) rev.repeat = { kind: "once", date: today };
  pushRev(task, rev, today);
}

export const activeTasks = (state, today) => state.tasks.filter((t) => {
  const rev = latest(t);
  return !rev.off && !(rev.repeat.kind === "once" && rev.repeat.date < today);
});
export const archivedTasks = (state) => state.tasks.filter((t) => latest(t).off && !t.deleted);

export function moveTask(state, id, direction, today) {
  const visible = activeTasks(state, today);
  const other = visible[visible.findIndex((t) => t.id === id) + direction];
  if (!other) return;
  const a = state.tasks.findIndex((t) => t.id === id);
  const b = state.tasks.indexOf(other);
  [state.tasks[a], state.tasks[b]] = [state.tasks[b], state.tasks[a]];
}

/** Tage in Folge alles geschafft. Pausierte und aufgabenfreie Tage zählen nicht
 *  mit und unterbrechen nicht. Der laufende Tag unterbricht erst, wenn er vorbei ist. */
export function streak(state, today) {
  const first = state.tasks.reduce((min, t) => (t.revs[0].from < min ? t.revs[0].from : min), today);
  let count = 0;
  for (let key = today; key >= first; key = addDays(key, -1)) {
    const info = dayInfo(state, key);
    if (info.paused || info.total === 0) continue;
    if (info.complete) count += 1;
    else if (key !== today) break;
  }
  return count;
}

// ---------- Garmin ----------
// Garmin Connect schreibt in Apple Health, ein Kurzbefehl kopiert die Tageswerte
// als Text in die Zwischenablage. Hier wird dieser Text gelesen und eingetragen.

export const GARMIN = {
  steps: { label: "Schritte", unit: "Schritte", words: "schritte|steps", whole: true, max: 200000 },
  km: { label: "km", unit: "km", words: "kilometer|km|distanz", whole: false, max: 1000 },
  kcal: { label: "kcal", unit: "kcal", words: "kalorien|kcal|aktivitätsenergie", whole: true, max: 20000 },
};
const MONTH_NAMES = ["januar", "februar", "märz", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "dezember"];

function readDate(text) {
  const key = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  let m = text.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return key(m[1], m[2], m[3]);
  m = text.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (m) return key(m[3], m[2], m[1]);
  m = text.match(/(\d{1,2})\. ?([a-zä]+) (\d{4})/);
  return m ? key(m[3], MONTH_NAMES.indexOf(m[2]) + 1, m[1]) : null;
}

function readNumber(text, { whole, max }) {
  const grouped = Number(text.replace(/[.,]/g, ""));
  // "8.432" Schritte sind achttausend, "6.234" km dagegen gut sechs.
  if (whole && /^\d{1,3}([.,]\d{3})+$/.test(text) && grouped <= max) return grouped;
  const n = Number(text.replace(",", "."));
  return whole ? Math.round(n) : Math.round(n * 100) / 100;
}

/** Liest den Text des Kurzbefehls. Ergibt { date, values } oder wirft mit einer Meldung für die Oberfläche. */
export function parseGarmin(text, today) {
  const t = String(text).normalize("NFC").toLowerCase().replace(/[\u00a0\u202f]/g, " ");
  const values = {};
  for (const [kind, g] of Object.entries(GARMIN)) {
    const m = t.match(new RegExp(`^[ \\t]*(?:${g.words})[ \\t]*:?[ \\t]*(\\d[\\d.,]*)`, "m"));
    if (!m) continue;
    const n = readNumber(m[1], g);
    if (n >= 0 && n <= g.max) values[kind] = n;
  }
  if (!Object.keys(values).length) throw new Error("In der Zwischenablage stehen keine Garmin-Werte. Starte zuerst den Kurzbefehl.");
  const date = readDate(t);
  if (!isKey(date)) throw new Error("Im Text fehlt das Datum. Ergänze es im Kurzbefehl.");
  if (date > today) throw new Error("Das Datum im Text liegt in der Zukunft.");
  return { date, values };
}

export const garminTasks = (state, key) => tasksOn(state, key).filter((t) => t.rev.garmin);

/** Trägt die Werte ein und gibt die Zahl der Aufgaben mit passendem Wert zurück.
 *  Senkt nie einen Stand und nimmt nie einen Haken weg. */
export function applyGarmin(state, { date, values }) {
  let count = 0;
  for (const { id, rev, value } of garminTasks(state, date)) {
    const n = values[rev.garmin.kind];
    if (n === undefined) continue;
    count += 1;
    if (rev.type === "count") setValue(state, date, id, Math.max(Number(value) || 0, n));
    else if (n >= rev.garmin.min) setValue(state, date, id, true);
  }
  return count;
}

// ---------- 2027 Challenge ----------

export function targetOn(plans, key) {
  let plan = plans[0];
  for (const p of plans) if (p.from <= key) plan = p;
  const steps = Math.floor(diffDays(plan.from, key) / plan.every);
  // Der kleine Zuschlag fängt Rundungsfehler ab, etwa bei 0,1 mal 30.
  return Math.floor(plan.start + plan.step * steps + 1e-9);
}

/** Alle 365 Tage einer Übung mit Soll und Stand ("done", "missed" oder undefined). */
export function yearDays(challenge, ex) {
  const days = [];
  for (let key = FIRST_DAY; key <= LAST_DAY; key = addDays(key, 1)) {
    days.push({ key, month: Number(key.slice(5, 7)) - 1, target: targetOn(challenge.plans[ex], key), status: challenge.log[ex][key] });
  }
  return days;
}

export function summarize(days) {
  const s = { total: 0, done: 0, missed: 0, ticks: 0, crosses: 0 };
  for (const day of days) {
    s.total += day.target;
    if (day.status === "done") { s.done += day.target; s.ticks += 1; }
    if (day.status === "missed") { s.missed += day.target; s.crosses += 1; }
  }
  s.open = s.total - s.done - s.missed;
  s.rate = s.ticks + s.crosses ? s.ticks / (s.ticks + s.crosses) : null;
  return s;
}

/** Haken seit dem letzten Kreuz. Tage ohne Eintrag zählen nicht mit. */
export function ticksSinceCross(days) {
  let count = 0;
  for (const day of days) {
    if (day.status === "done") count += 1;
    if (day.status === "missed") count = 0;
  }
  return count;
}

/** Wie viele Wiederholungen fehlen zum Soll bis heute? Heute zählt erst mit Eintrag. */
export function backlog(days, today) {
  let missing = 0;
  for (const day of days) {
    if (day.key > today || (day.key === today && !day.status)) break;
    if (day.status !== "done") missing += day.target;
  }
  return missing;
}

export function openPastDays(challenge, today) {
  const open = [];
  for (let key = FIRST_DAY; key < today && key <= LAST_DAY; key = addDays(key, 1)) {
    if (!challenge.log.push[key] || !challenge.log.pull[key]) open.push(key);
  }
  return open;
}

/** from = 1. Januar ersetzt den ganzen Plan, ein späterer Tag lässt frühere Solls stehen. */
export function setPlan(challenge, ex, plan, from) {
  challenge.plans[ex] = challenge.plans[ex].filter((p) => p.from < from);
  challenge.plans[ex].push({ ...plan, from });
}

// ---------- Sicherung ----------

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v, [min, max], fallback) => (typeof v === "number" && v >= min && v <= max ? v : fallback);
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const byFrom = (a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0);

function cleanRepeat(raw) {
  const r = obj(raw);
  if (r.kind === "once" && isKey(r.date)) return { kind: "once", date: r.date };
  if (r.kind === "weekdays" && Array.isArray(r.days)) {
    const days = [1, 2, 3, 4, 5, 6, 7].filter((d) => r.days.includes(d));
    if (days.length) return { kind: "weekdays", days };
  }
  return { kind: "daily" };
}

function cleanGarmin(raw, type) {
  const { kind, min } = obj(raw);
  if (!Object.hasOwn(GARMIN, String(kind))) return {};
  if (type === "count") return { garmin: { kind } };
  return num(min, [0.01, 1e6], null) ? { garmin: { kind, min } } : {};
}

/** Prüft eingelesene Daten und baut daraus einen sauberen Zustand. Wirft bei fremden Dateien. */
export function normalize(raw) {
  if (obj(raw).app !== "taeglich" || !Array.isArray(raw.tasks) || !raw.challenge) throw new Error("Das ist keine Sicherung dieser App.");
  if (raw.version !== 1) throw new Error("Die Sicherung stammt aus einer neueren Version der App.");

  const ids = new Set();
  const tasks = [];
  for (const t of raw.tasks) {
    const id = obj(t).id;
    if (typeof id !== "string" || !/^[a-z0-9]{1,40}$/.test(id) || ids.has(id) || !Array.isArray(t.revs)) continue;
    const revs = t.revs.filter((r) => isKey(obj(r).from) && str(r.name, 60)).map((r) => ({
      from: r.from,
      name: str(r.name, 60),
      note: str(r.note, 80),
      type: r.type === "count" ? "count" : "check",
      target: num(r.target, [0.01, 1e6], null),
      step: num(r.step, [0.01, 1e6], 1),
      repeat: cleanRepeat(r.repeat),
      ...cleanGarmin(r.garmin, r.type),
      ...(r.off ? { off: true } : {}),
    })).sort(byFrom);
    if (!revs.length) continue;
    ids.add(id);
    tasks.push({ id, revs, ...(t.deleted ? { deleted: true } : {}) });
  }

  const days = {};
  for (const [key, d] of Object.entries(obj(raw.days))) {
    if (!isKey(key)) continue;
    const values = {};
    for (const [id, v] of Object.entries(obj(obj(d).values))) {
      if (ids.has(id) && (v === true || num(v, [0.01, 1e6], null))) values[id] = v;
    }
    days[key] = { values, ...(obj(d).paused ? { paused: true } : {}) };
  }

  const challenge = { plans: {}, log: {} };
  for (const ex of Object.keys(EXERCISES)) {
    const plans = (Array.isArray(obj(raw.challenge.plans)[ex]) ? raw.challenge.plans[ex] : [])
      .filter((p) => isKey(obj(p).from) && p.from >= FIRST_DAY && p.from <= LAST_DAY)
      .map((p) => ({ from: p.from, start: num(p.start, LIMITS.start, 1), step: num(p.step, LIMITS.step, 1), every: Math.round(num(p.every, LIMITS.every, 1)) }))
      .sort(byFrom);
    if (plans[0]?.from !== FIRST_DAY) plans.unshift({ from: FIRST_DAY, start: 1, step: 1, every: 1 });
    challenge.plans[ex] = plans;
    challenge.log[ex] = Object.fromEntries(Object.entries(obj(obj(raw.challenge.log)[ex]))
      .filter(([k, v]) => isKey(k) && k >= FIRST_DAY && k <= LAST_DAY && (v === "done" || v === "missed")));
  }
  return { app: "taeglich", version: 1, tasks, days, challenge, lastExport: isKey(raw.lastExport) ? raw.lastExport : null };
}
