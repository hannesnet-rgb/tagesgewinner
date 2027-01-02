// node --test tests/taeglich.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Als Daten-URL geladen, weil app/ kein package.json mit "type": "module" hat.
const source = readFileSync(new URL("../app/taeglich/logic.js", import.meta.url), "utf8");
const L = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));

const fields = (o = {}) => ({ name: "A", note: "", type: "check", target: null, step: 1, repeat: { kind: "daily" }, ...o });
const empty = (today) => ({ ...L.initialState(today), tasks: [] });

test("Tage folgen der Gerätezeit, auch über die Zeitumstellung", () => {
  assert.equal(L.keyOf(new Date(2027, 0, 1, 0, 5)), "2027-01-01");
  assert.equal(L.keyOf(new Date(2027, 0, 1, 23, 55)), "2027-01-01");
  assert.equal(L.addDays("2027-03-28", 1), "2027-03-29");
  assert.equal(L.addDays("2027-10-31", 1), "2027-11-01");
  assert.equal(L.diffDays("2027-01-01", "2027-12-31"), 364);
  assert.equal(L.weekday("2027-01-01"), 5);
});

test("Soll steigt täglich um eins", () => {
  const days = L.yearDays(L.initialState("2027-01-01").challenge, "push");
  assert.equal(days.length, 365);
  assert.deepEqual([days[0].target, days[1].target, days[364].target], [1, 2, 365]);
  assert.equal(L.summarize(days).total, 66795);
});

test("Eigener Rhythmus und Bruchteile als Schritt", () => {
  const at = (plan, key) => L.targetOn([{ from: L.FIRST_DAY, ...plan }], key);
  assert.equal(at({ start: 1, step: 1, every: 7 }, "2027-01-07"), 1);
  assert.equal(at({ start: 1, step: 1, every: 7 }, "2027-01-08"), 2);
  assert.equal(at({ start: 0, step: 0.1, every: 1 }, "2027-01-31"), 3);
});

test("Plan ab einem späteren Tag lässt frühere Solls stehen", () => {
  const c = L.initialState("2027-01-01").challenge;
  L.setPlan(c, "pull", { start: 10, step: 1, every: 7 }, "2027-01-11");
  assert.equal(L.targetOn(c.plans.pull, "2027-01-10"), 10);
  assert.equal(L.targetOn(c.plans.pull, "2027-01-17"), 10);
  assert.equal(L.targetOn(c.plans.pull, "2027-01-18"), 11);
  L.setPlan(c, "pull", { start: 1, step: 1, every: 1 }, L.FIRST_DAY);
  assert.equal(c.plans.pull.length, 1);
});

test("Kennzahlen der Challenge", () => {
  const c = L.initialState("2027-01-01").challenge;
  c.log.push = { "2027-01-01": "done", "2027-01-02": "missed", "2027-01-04": "done" };
  const days = L.yearDays(c, "push");
  const s = L.summarize(days);
  assert.deepEqual([s.done, s.missed, s.ticks, s.crosses], [5, 2, 2, 1]);
  assert.equal(s.done + s.missed + s.open, s.total);
  assert.equal(L.ticksSinceCross(days), 1);
  assert.equal(L.backlog(days, "2027-01-05"), 5);
  assert.deepEqual(L.openPastDays(c, "2027-01-03"), ["2027-01-01", "2027-01-02"]);
});

test("Umbenennen und Löschen ändern frühere Tage nicht", () => {
  const s = empty("2027-01-01");
  const t = L.addTask(s, fields({ name: "Alt" }), "2027-01-01");
  L.setValue(s, "2027-01-01", t.id, true);
  L.editTask(s, t.id, fields({ name: "Neu" }), "2027-01-03");
  L.archiveTask(s, t.id, "2027-01-05", { deleted: true });
  assert.equal(L.tasksOn(s, "2027-01-01")[0].rev.name, "Alt");
  assert.equal(L.dayInfo(s, "2027-01-01").complete, true);
  assert.equal(L.tasksOn(s, "2027-01-04")[0].rev.name, "Neu");
  assert.equal(L.tasksOn(s, "2027-01-05").length, 0);
  assert.equal(L.archivedTasks(s).length, 0);
});

test("Archivieren und am selben Tag wiederherstellen", () => {
  const s = empty("2027-01-01");
  const t = L.addTask(s, fields(), "2027-01-01");
  L.archiveTask(s, t.id, "2027-01-01");
  assert.equal(L.archivedTasks(s).length, 1);
  L.restoreTask(s, t.id, "2027-01-01");
  assert.equal(L.tasksOn(s, "2027-01-01").length, 1);
});

test("Wochentage, einmalige und nachgetragene Aufgaben", () => {
  const s = empty("2027-01-01");
  L.addTask(s, fields({ repeat: { kind: "weekdays", days: [1, 5] } }), "2027-01-01");
  L.addTask(s, fields({ repeat: { kind: "once", date: "2027-01-02" } }), "2027-01-01");
  L.addTask(s, fields({ repeat: { kind: "once", date: "2026-12-30" } }), "2027-01-01");
  const n = (k) => L.tasksOn(s, k).length;
  assert.deepEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04"].map(n), [1, 0, 1, 1, 0, 1]);
});

test("Streak: Pause und heutiger Tag unterbrechen nicht, ein verpasster Tag schon", () => {
  const s = empty("2027-01-01");
  const t = L.addTask(s, fields(), "2027-01-01");
  for (const d of ["2027-01-02", "2027-01-03", "2027-01-05"]) L.setValue(s, d, t.id, true);
  assert.equal(L.streak(s, "2027-01-06"), 1);
  L.setPaused(s, "2027-01-04", true);
  assert.equal(L.streak(s, "2027-01-06"), 3);
  L.setValue(s, "2027-01-06", t.id, true);
  assert.equal(L.streak(s, "2027-01-06"), 4);
});

test("Zähler gilt ab dem Ziel als erledigt, Typwechsel behält den Stand", () => {
  const s = empty("2027-01-01");
  const t = L.addTask(s, fields({ type: "count", target: 20, step: 10 }), "2027-01-01");
  L.setValue(s, "2027-01-01", t.id, 10);
  assert.equal(L.dayInfo(s, "2027-01-01").complete, false);
  L.setValue(s, "2027-01-01", t.id, 20);
  assert.equal(L.dayInfo(s, "2027-01-01").complete, true);
  L.editTask(s, t.id, fields(), "2027-01-01");
  assert.equal(s.days["2027-01-01"].values[t.id], true);
});

test("Sortieren überspringt archivierte Aufgaben", () => {
  const s = empty("2027-01-01");
  const [a, b, c] = ["a", "b", "c"].map((name) => L.addTask(s, fields({ name }), "2027-01-01"));
  L.archiveTask(s, b.id, "2027-01-01");
  L.moveTask(s, c.id, -1, "2027-01-01");
  assert.deepEqual(L.activeTasks(s, "2027-01-01").map((t) => t.id), [c.id, a.id]);
});

test("Sicherung übersteht den Rundlauf, fremde und kaputte Daten nicht", () => {
  const s = L.initialState("2027-01-01");
  L.setValue(s, "2027-01-01", s.tasks[0].id, true);
  L.setValue(s, "2027-01-01", s.tasks[5].id, 12.5);
  L.setPaused(s, "2027-01-02", true);
  s.challenge.log.pull["2027-01-01"] = "done";
  const copy = JSON.parse(JSON.stringify(s));
  assert.deepEqual(L.normalize(copy), s);
  assert.throws(() => L.normalize({ foo: 1 }));
  assert.throws(() => L.normalize([]));
  copy.tasks.push({ id: '"><img>', revs: [] }, null);
  copy.days["2027-02-31"] = { values: {} };
  copy.challenge.log.pull["2027-01-02"] = "x";
  assert.deepEqual(L.normalize(copy), s);
});

test("Garmin-Text: Datumsformen, Tausenderpunkte und Kommazahlen", () => {
  const today = "2027-01-02";
  const values = { steps: 8432, km: 6.23, kcal: 540 };
  for (const text of [
    "Datum 2027-01-02T14:05:00+01:00\nSchritte 8432\nKilometer 6.2345\nKalorien 540",
    "Datum 02.01.2027, 14:05\nSchritte: 8.432\nKilometer: 6,2345\nKalorien: 540,1",
    "Datum 2. Januar 2027 um 14:05\r\nSchritte 8,432\r\nKilometer 6,234 km\r\nKalorien 540.123 kcal",
  ]) assert.deepEqual(L.parseGarmin(text, today), { date: today, values });
  assert.throws(() => L.parseGarmin("Einkaufsliste", today), /keine Garmin-Werte/);
  assert.throws(() => L.parseGarmin("Datum\nSchritte 5", today), /Datum/);
  assert.throws(() => L.parseGarmin("Datum 2027-01-03\nSchritte 5", today), /Zukunft/);
  // Leere Summe darf nicht die Zahl der nächsten Zeile nehmen.
  assert.deepEqual(L.parseGarmin("Datum 2027-01-02\nSchritte \nKalorien 30", today).values, { kcal: 30 });
});

test("Garmin-Werte haken ab, senken aber nichts", () => {
  const day = "2027-01-02", s = empty(day);
  const check = L.addTask(s, fields({ garmin: { kind: "kcal", min: 400 } }), day);
  const count = L.addTask(s, fields({ type: "count", target: 10000, garmin: { kind: "steps" } }), day);
  const other = L.addTask(s, fields(), day);
  const put = (values) => L.applyGarmin(s, { date: day, values });
  assert.equal(put({ kcal: 399, steps: 9000 }), 2);
  assert.deepEqual(s.days[day].values, { [count.id]: 9000 });
  put({ kcal: 400, steps: 10001 });
  put({ kcal: 10, steps: 50 });
  assert.deepEqual(s.days[day].values, { [check.id]: true, [count.id]: 10001 });
  assert.equal(s.days[day].values[other.id], undefined);
  assert.deepEqual(L.normalize(JSON.parse(JSON.stringify(s))), s);
  s.tasks[0].revs[0].garmin = { kind: "toString", min: 1 };
  assert.equal(L.normalize(s).tasks[0].revs[0].garmin, undefined);
});
