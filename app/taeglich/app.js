import * as L from "./logic.js";

const $ = (sel, root = document) => root.querySelector(sel);
const STORE = "taeglich.daten";
const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const MON = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const SHORTCUT = `shortcuts://run-shortcut?name=${encodeURIComponent("Garmin für Täglich")}`;
const WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const WEEKDAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n) => n.toLocaleString("de-DE", { maximumFractionDigits: 2 });
const pct = (x) => `${Math.round(x * 100)} %`;
const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;
const longDate = (key) => `${Number(key.slice(8))}. ${MONTHS[Number(key.slice(5, 7)) - 1]}`;
const shortDate = (key) => `${WD[L.weekday(key) - 1]}, ${Number(key.slice(8))}. ${MON[Number(key.slice(5, 7)) - 1]}`;
/** Liest "12,5" wie "12.5". Leer ergibt null, Unlesbares NaN. */
const parseNum = (text) => { const t = text.trim().replace(",", "."); return t === "" ? null : /^\d+(\.\d+)?$/.test(t) ? Math.round(Number(t) * 100) / 100 : NaN; };

// ---------- Speicher ----------

let today = L.keyOf(new Date());
let state = load();

function load() {
  let raw = null;
  try { raw = localStorage.getItem(STORE); } catch { /* Speicher gesperrt */ }
  if (raw === null) return L.initialState(today);
  try { return L.normalize(JSON.parse(raw)); } catch {
    // Unlesbaren Stand aufheben statt überschreiben.
    try { localStorage.setItem(`${STORE}.defekt`, raw); } catch { /* voll */ }
    return L.initialState(today);
  }
}

function save() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); return true; } catch { toast("Speichern hat nicht geklappt. Bitte sichere deine Daten."); return false; }
}

/** Ändert den Zustand, speichert und zeichnet neu. Mit undo erscheint ein Rückgängig-Knopf. */
function change(fn, undo) {
  const before = undo && JSON.stringify(state);
  fn();
  const saved = save();
  render();
  if (undo && saved) toast(undo, () => { state = JSON.parse(before); save(); render(); });
}

// ---------- Ansicht ----------

const ui = {
  tab: "today",
  day: today,
  cday: L.clampKey(today, L.FIRST_DAY, L.LAST_DAY),
  ex: "push",
  month: today.startsWith(String(L.YEAR)) ? Number(today.slice(5, 7)) - 1 : 0,
  cell: null,
  table: false,
};
let ringShown = 0;
const beforeFill = new Map(); // Zählerstand vor dem Antippen des Kreises

function render() {
  const focus = document.activeElement?.closest?.("[data-key]")?.dataset.key;
  const isToday = ui.tab === "today";
  $("#header").innerHTML = isToday ? headerToday() : headerChallenge();
  $("#main").innerHTML = isToday ? viewToday() : viewChallenge();
  for (const b of document.querySelectorAll(".dock button")) {
    if (b.dataset.tab === ui.tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  }
  const fill = $(".ring .fill");
  if (fill) requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.strokeDashoffset = fill.dataset.to; }));
  if (focus && !$("#sheet").open) document.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}

const header = (eyebrow, title, sub) => `
  <div class="grow"><p class="eyebrow">${eyebrow}</p><h1>${title}</h1><p class="sub">${sub}</p></div>
  <div class="tools">
    <button type="button" class="theme glass" data-act="theme" data-key="theme" role="switch" aria-label="Hellmodus" aria-checked="${document.documentElement.dataset.theme === "light"}">${icon("moon")}${icon("sun")}</button>
    <button type="button" class="round glass" data-act="settings" data-key="settings" aria-label="Einstellungen und Sicherung">${icon("sliders")}</button>
  </div>`;

function relative(key) {
  const diff = L.diffDays(today, key);
  const name = WEEKDAYS[L.weekday(key) - 1];
  const rel = { "-1": "Gestern", 0: "Heute", 1: "Morgen" }[diff];
  const year = key.slice(0, 4) === today.slice(0, 4) ? "" : ` ${key.slice(0, 4)}`;
  return (rel ? `${rel}, ${name}` : name) + year;
}

function navCard(kind, key, cells) {
  const [min, max] = kind === "challenge" ? [L.FIRST_DAY, L.LAST_DAY] : ["", "9999"];
  const back = key !== L.clampKey(today, min || today, kind === "challenge" ? max : today);
  return `<section class="card glass nav" aria-label="Tag wählen">
    <div class="row">
      <button type="button" class="round" data-act="shift" data-by="-1" data-key="prev" aria-label="Tag zurück" ${key <= min ? "disabled" : ""}>${icon("left")}</button>
      <button type="button" class="pill mid" data-act="calendar" data-kind="${kind}" data-key="cal" aria-label="Monatsübersicht öffnen">${icon("calendar")}${shortDate(key)}</button>
      ${back ? `<button type="button" class="pill" data-act="go-today" data-key="go-today">Heute</button>` : ""}
      <button type="button" class="round" data-act="shift" data-by="1" data-key="next" aria-label="Tag vor" ${key >= max ? "disabled" : ""}>${icon("right")}</button>
    </div>
    <div class="week">${cells}</div>
  </section>`;
}

function dayCell(key, kind, selected, top) {
  const { html, label } = kind === "challenge" ? challengeMarks(key) : dayMarks(key);
  const outside = kind === "challenge" && (key < L.FIRST_DAY || key > L.LAST_DAY);
  return `<button type="button" class="day" data-act="pick-day" data-kind="${kind}" data-day="${key}" data-key="d-${key}" aria-pressed="${key === selected}"
    ${key === today ? 'aria-current="date"' : ""} ${outside ? "disabled" : ""} aria-label="${shortDate(key)}${label ? `, ${label}` : ""}">
    ${top ? `<small>${top}</small>` : ""}<span class="n">${Number(key.slice(8))}</span><span class="marks">${html}</span></button>`;
}

const MARK = { ok: `<svg class="icon ok"><use href="#i-check"/></svg>`, no: `<svg class="icon no"><use href="#i-cross"/></svg>`, pa: `<svg class="icon pa"><use href="#i-pause"/></svg>`, open: "<i></i>" };

function dayMarks(key) {
  const info = L.dayInfo(state, key);
  if (info.paused) return { html: MARK.pa, label: "pausiert" };
  if (!info.total) return { html: "", label: "" };
  const label = `${info.done} von ${info.total} erledigt`;
  return { html: info.complete ? MARK.ok : key < today ? MARK.no : MARK.open, label };
}

function challengeMarks(key) {
  if (key < L.FIRST_DAY || key > L.LAST_DAY) return { html: "", label: "" };
  const names = { done: "erledigt", missed: "verpasst" };
  const html = [], label = [];
  for (const [ex, name] of Object.entries(L.EXERCISES)) {
    const status = state.challenge.log[ex][key];
    html.push({ done: MARK.ok, missed: MARK.no }[status] ?? (key <= today ? MARK.open : ""));
    label.push(`${name} ${names[status] ?? "offen"}`);
  }
  return { html: html.join(""), label: label.join(", ") };
}

function weekCells(key, kind) {
  const monday = L.addDays(key, 1 - L.weekday(key));
  return WD.map((name, i) => dayCell(L.addDays(monday, i), kind, key, name)).join("");
}

// ---------- Heute ----------

function headerToday() {
  const info = L.dayInfo(state, ui.day);
  return header(relative(ui.day), longDate(ui.day), info.paused ? "Pausiert" : info.total ? `${info.done} von ${info.total} erledigt` : "Keine Aufgaben");
}

function viewToday() {
  const key = ui.day;
  const info = L.dayInfo(state, key);
  const streak = L.streak(state, today);
  const C = 2 * Math.PI * 47.5;
  const share = info.total ? info.done / info.total : 0;
  const from = C * (1 - ringShown);
  ringShown = share;
  const center = info.paused ? icon("pause") : info.total ? `${info.done}/${info.total}` : "0";
  return `
  <section class="card glass progress" aria-label="Fortschritt">
    <div class="row" style="gap:22px">
      <div class="ring" role="img" aria-label="${info.done} von ${info.total} erledigt">
        <svg viewBox="0 0 104 104"><circle cx="52" cy="52" r="47.5"/>
          ${share || from < C ? `<circle class="fill" cx="52" cy="52" r="47.5" stroke-dasharray="${C}" style="stroke-dashoffset:${from}${share ? "" : ";stroke-linecap:butt"}" data-to="${C * (1 - share)}"/>` : ""}</svg>
        <b>${center}</b>
      </div>
      <div class="grow">
        <p class="streak">${plural(streak, "Tag", "Tage")}</p>
        <p class="muted small">in Folge alles geschafft</p>
        <button type="button" class="pill" data-act="pause" data-key="pause" aria-pressed="${info.paused}">${info.paused ? "Pause beenden" : `${icon("pause")}Tag pausieren`}</button>
      </div>
    </div>
    ${info.paused ? `<p class="muted small" style="margin-top:14px">Dieser Tag zählt nicht für deinen Streak. Er bricht ihn auch nicht ab.</p>` : ""}
  </section>
  ${navCard("today", key, weekCells(key, "today"))}
  <div class="row between list-head">
    <h2>Aufgaben</h2>
    <div class="row" style="gap:8px">
      <button type="button" class="text-btn" data-act="manage" data-key="manage">Bearbeiten</button>
      <button type="button" class="round glass" data-act="new-task" data-key="new" aria-label="Neue Aufgabe">${icon("plus")}</button>
    </div>
  </div>
  ${info.list.map((t) => taskCard(t, key > today)).join("") || emptyList(key)}
  ${key > today && info.total ? `<p class="muted small" style="padding:14px 6px 0">Abhaken geht, sobald der Tag da ist.</p>` : ""}
  ${key <= today && L.garminTasks(state, key).length ? `<section class="card glass" aria-label="Garmin"><h2>Garmin</h2>
    <p class="muted small" style="margin-top:4px">Erst abrufen, dann zurück in die App und einfügen.</p>
    <div class="two" style="margin-top:14px"><a class="pill wide" href="${SHORTCUT}" data-key="garmin-run">Abrufen</a><button type="button" class="pill wide" data-act="garmin-paste" data-key="garmin-paste">Einfügen</button></div></section>` : ""}`;
}

function emptyList(key) {
  return `<div class="card glass empty"><p class="muted">${key < today ? "Für diesen Tag gab es keine Aufgaben." : "Für diesen Tag ist nichts geplant."}</p>
    <button type="button" class="pill" data-act="new-task">${icon("plus")}Aufgabe anlegen</button></div>`;
}

function taskCard(t, future) {
  const { rev, id } = t;
  const done = L.isDone(t);
  const count = rev.type === "count";
  const value = Number(t.value) || 0;
  return `<div class="task glass ${done ? "done" : ""}">
    <button type="button" class="toggle" data-act="toggle" data-id="${id}" data-key="t-${id}" role="checkbox" aria-checked="${done}" ${future ? "disabled" : ""}>
      <span class="circle">${icon("check")}</span>
      <span class="grow"><span class="name">${esc(rev.name)}</span>${rev.note ? `<span class="hint">${esc(rev.note)}</span>` : ""}</span>
    </button>
    ${count ? `<button type="button" class="count" data-act="count" data-id="${id}" data-key="c-${id}" ${future ? "disabled" : ""} aria-label="${esc(rev.name)}: ${fmt(value)}${rev.target ? ` von ${fmt(rev.target)}` : ""}, Zahl eingeben">${fmt(value)}${rev.target ? `<span> / ${fmt(rev.target)}</span>` : ""}</button>
      ${done && rev.target ? "" : `<button type="button" class="pill" data-act="add" data-id="${id}" data-key="a-${id}" ${future ? "disabled" : ""}>+${fmt(rev.step)}</button>`}` : ""}
    <button type="button" class="more" data-act="edit-task" data-id="${id}" data-key="m-${id}" aria-label="${esc(rev.name)} bearbeiten">${icon("more")}</button>
  </div>`;
}

// ---------- 2027 Challenge ----------

function headerChallenge() {
  const until = L.diffDays(today, L.FIRST_DAY);
  const n = L.diffDays(L.FIRST_DAY, ui.cday) + 1;
  const sub = until > 0 ? `Startet in ${plural(until, "Tag", "Tagen")}` : `Tag ${n} von 365`;
  return header("2027 Challenge", longDate(ui.cday), sub);
}

function viewChallenge() {
  const key = ui.cday;
  const open = L.openPastDays(state.challenge, today);
  const data = Object.fromEntries(Object.keys(L.EXERCISES).map((ex) => [ex, L.yearDays(state.challenge, ex)]));
  return `
  ${Object.keys(L.EXERCISES).map((ex) => exerciseCard(ex, key)).join("")}
  ${navCard("challenge", key, weekCells(key, "challenge"))}
  ${open.length ? `<button type="button" class="text-btn line" style="margin:8px 4px 0" data-act="pick-day" data-kind="challenge" data-day="${open[0]}">${plural(open.length, "Tag", "Tage")} ohne vollständigen Eintrag, jetzt nachtragen</button>` : ""}
  <div class="section row between"><h2>Gesamtfortschritt</h2><button type="button" class="text-btn" data-act="plan" data-key="plan">Steigerung ändern</button></div>
  ${Object.keys(L.EXERCISES).map((ex) => progressCard(ex, data[ex])).join("")}
  <div class="section"><h2 style="margin-bottom:14px">Monate und Verlauf</h2>
    <div class="seg" role="group" aria-label="Übung wählen">${Object.entries(L.EXERCISES).map(([ex, name]) => `<button type="button" data-act="ex" data-ex="${ex}" data-key="ex-${ex}" aria-pressed="${ui.ex === ex}">${name}</button>`).join("")}</div>
  </div>
  ${monthsCard(data[ui.ex])}
  ${rasterCard(data[ui.ex])}`;
}

const statusChip = (status) => status === "done" ? `<span class="chip good">${icon("check")}Erledigt</span>` : status === "missed" ? `<span class="chip bad">${icon("cross")}Verpasst</span>` : `<span class="chip">Offen</span>`;

function exerciseCard(ex, key) {
  const name = L.EXERCISES[ex];
  const status = state.challenge.log[ex][key];
  const future = key > today;
  const btn = (value, cls, ic, text) => `<button type="button" class="mark ${cls}" data-act="mark" data-ex="${ex}" data-value="${value}" data-key="${ex}-${value}" aria-pressed="${status === value}" aria-label="${name} ${text}" ${future ? "disabled" : ""}>${icon(ic)}${text}</button>`;
  return `<section class="card glass ex" aria-label="${name}">
    <div class="row between"><h2>${name}</h2>${statusChip(status)}</div>
    <p class="big"><small>${key === today ? "Heute:" : `${shortDate(key)}:`}</small> ${fmt(L.targetOn(state.challenge.plans[ex], key))}</p>
    <div class="two">${btn("done", "yes", "check", "Erledigt")}${btn("missed", "nope", "cross", "Verpasst")}</div>
  </section>`;
}

function stackBar(s, name) {
  const seg = (v, cls) => (v > 0 ? `<i class="${cls}" style="flex:${v} 0 0"></i>` : "");
  return `<div class="bar" role="img" aria-label="${name}: ${fmt(s.done)} erledigt, ${fmt(s.missed)} verpasst, ${fmt(s.open)} offen von ${fmt(s.total)}">${seg(s.done, "f-done")}${seg(s.missed, "f-missed")}${seg(s.open, "") || (s.total ? "" : "<i style='flex:1'></i>")}</div>`;
}
const share = (s) => (s.total ? s.done / s.total : 0);
const sharePct = (s) => `${(share(s) * 100).toLocaleString("de-DE", { maximumFractionDigits: share(s) > 0 && share(s) < .1 ? 2 : 0 })} %`;
const stackLegend = (s) => `<div class="legend"><span><i class="key f-done"></i>Erledigt<b>${fmt(s.done)}</b></span><span><i class="key f-missed"></i>Verpasst<b>${fmt(s.missed)}</b></span><span><i class="key"></i>Noch offen<b>${fmt(s.open)}</b></span></div>`;

function progressCard(ex, days) {
  const name = L.EXERCISES[ex];
  const year = L.summarize(days);
  const m = Number(L.clampKey(today, L.FIRST_DAY, L.LAST_DAY).slice(5, 7)) - 1;
  const month = L.summarize(days.filter((d) => d.month === m));
  const missing = L.backlog(days, today);
  const started = today >= L.FIRST_DAY;
  return `<section class="card glass" aria-label="Fortschritt ${name}">
    <div class="row between"><h2>${name}</h2>${!started ? "" : missing ? `<span class="chip bad">${fmt(missing)} im Rückstand</span>` : `<span class="chip good">${icon("check")}Im Plan</span>`}</div>
    <div class="bar-head"><strong>Jahr 2027</strong><span class="muted small">${sharePct(year)} von ${fmt(year.total)}</span></div>
    ${stackBar(year, "Jahr")}${stackLegend(year)}
    <div class="bar-head"><strong>${MONTHS[m]}</strong><span class="muted small">${sharePct(month)} von ${fmt(month.total)}</span></div>
    ${stackBar(month, MONTHS[m])}${stackLegend(month)}
    <div class="bar-head"><strong>Verlauf, aufsummiert</strong></div>
    ${cumChart(ex, days, year)}
    <div class="stats">
      <div class="stat"><b>${year.rate === null ? "0 %" : pct(year.rate)}</b>Trefferquote</div>
      <div class="stat"><b>${plural(L.ticksSinceCross(days), "Tag", "Tage")}</b>Serie ohne Kreuz</div>
    </div>
  </section>`;
}

/** Runde Achsenschritte, höchstens vier. */
function ticks(max) {
  if (max <= 0) return [0, 1];
  const raw = max / 3, mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw && (s >= 10 || Number.isInteger(s))) ?? Math.ceil(raw));
  const out = [];
  for (let v = 0; v < max + step; v += step) out.push(v);
  return out;
}

const W = 318, LEFT = 46, RIGHT = 4, PLOT = W - LEFT - RIGHT;
const cumX = (i) => LEFT + (i / 364) * PLOT;
const grid = (axis, y) => axis.map((v) => `<line class="grid" x1="${LEFT}" x2="${W - RIGHT}" y1="${y(v)}" y2="${y(v)}"/><text x="${LEFT - 7}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`).join("");

function cumulate(days) {
  let soll = 0, ist = 0;
  return days.map((d) => ({ key: d.key, soll: (soll += d.target), ist: (ist += d.status === "done" ? d.target : 0) }));
}

function cumChart(ex, days, year) {
  const H = 178, TOP = 10, BOTTOM = 24;
  const sums = cumulate(days);
  const axis = ticks(year.total), max = axis[axis.length - 1];
  const y = (v) => TOP + (1 - v / max) * (H - TOP - BOTTOM);
  const path = (list, f) => list.map((d, i) => `${i ? "L" : "M"}${cumX(i).toFixed(1)} ${y(d[f]).toFixed(1)}`).join("");
  const past = sums.filter((d) => d.key <= today);
  const end = past.length - 1;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" data-scrub="cum" data-ex="${ex}" role="img" aria-label="Aufsummiert: Soll am Jahresende ${fmt(year.total)}, bisher erledigt ${fmt(year.done)}">
    ${grid(axis, y)}
    ${[0, 3, 6, 9].map((m) => `<text x="${cumX(L.diffDays(L.FIRST_DAY, `2027-${String(m + 1).padStart(2, "0")}-01`))}" y="${H - 6}">${MON[m]}</text>`).join("")}<text x="${W - RIGHT}" y="${H - 6}" text-anchor="end">Dez</text>
    <path class="soll" d="${path(sums, "soll")}"/>
    ${past.length ? `<path class="wash" d="${path(past, "ist")}L${cumX(end)} ${y(0)}L${LEFT} ${y(0)}Z"/><path class="ist" d="${path(past, "ist")}"/><circle class="dot" cx="${cumX(end)}" cy="${y(past[end].ist)}" r="5"/>` : ""}
    <line class="cross" y1="${TOP}" y2="${H - BOTTOM}"/>
  </svg>
  <div class="keys"><span><i class="key line f-done"></i>Erledigt</span><span><i class="key dash"></i>Soll</span></div>
  <p class="readout" id="read-${ex}" aria-live="polite">${cumText(sums[Math.max(end, 0)])}</p>`;
}
const cumText = (d) => `<b>${shortDate(d.key)}</b>: ${d.key <= today ? `<b>${fmt(d.ist)}</b> erledigt, ` : ""}Soll <b>${fmt(d.soll)}</b>`;

/** Rechteck mit runden Ecken oben, unten gerade. */
const column = (x, y, w, h, cls, fill = "") => { const r = Math.min(4, h); return `<path class="${cls}" ${fill} d="M${x} ${y + h}V${y + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${y + h}Z"/>`; };

function monthsCard(days) {
  const H = 196, TOP = 10, BOTTOM = 26, band = PLOT / 12, bw = 15;
  const sums = MONTHS.map((_, m) => L.summarize(days.filter((d) => d.month === m)));
  const axis = ticks(Math.max(...sums.map((s) => s.total))), max = axis[axis.length - 1];
  const scale = (H - TOP - BOTTOM) / max;
  const y = (v) => H - BOTTOM - v * scale;
  const sel = sums[ui.month];
  const bars = sums.map((s, m) => {
    const x = LEFT + band * m + (band - bw) / 2;
    const segs = [[s.done, `style="fill:var(--good)"`], [s.missed, `style="fill:url(#hatch)"`], [s.open, `style="fill:var(--track)"`]].filter(([v]) => v > 0);
    let base = H - BOTTOM, out = "";
    segs.forEach(([v, fill], i) => {
      const last = i === segs.length - 1;
      const h = Math.max(2, v * scale - (last ? 0 : 2));
      out += last ? column(x, base - h, bw, h, "", fill) : `<rect ${fill} x="${x}" y="${base - h}" width="${bw}" height="${h}"/>`;
      base -= h + 2;
    });
    return out;
  }).join("");
  return `<section class="card glass" aria-label="Monatsübersicht">
    <div class="row between"><h2>Monate</h2><span class="muted small">Wiederholungen</span></div>
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="group" aria-label="Balken je Monat">
      ${grid(axis, y)}
      ${sums.map((s, m) => `<rect class="month-hit" data-act="month" data-month="${m}" data-key="mo-${m}" tabindex="0" role="button" aria-pressed="${ui.month === m}" aria-label="${MONTHS[m]}: ${fmt(s.done)} von ${fmt(s.total)}" x="${LEFT + band * m}" y="0" width="${band}" height="${H}" rx="8"/>`).join("")}
      <g pointer-events="none">${bars}${MON.map((n, m) => `<text x="${LEFT + band * (m + .5)}" y="${H - 8}" text-anchor="middle" style="font-size:10px${ui.month === m ? ";fill:var(--ink);font-weight:700" : ""}">${n}</text>`).join("")}</g>
    </svg>
    <div aria-live="polite">
      <div class="bar-head"><strong>${MONTHS[ui.month]}</strong><span class="muted small">Soll ${fmt(sel.total)}</span></div>
      <div style="margin-top:8px">${stackLegend(sel)}</div>
      <p class="row" style="margin-top:14px;gap:8px"><span class="chip good">${icon("check")}${plural(sel.ticks, "Haken", "Haken")}</span><span class="chip bad">${icon("cross")}${plural(sel.crosses, "Kreuz", "Kreuze")}</span></p>
    </div>
    <details id="month-table" ${ui.table ? "open" : ""}><summary>Alle Monate als Tabelle${icon("down")}</summary><table>
      <thead><tr><th scope="col">Monat</th><th scope="col">Erledigt</th><th scope="col">Verpasst</th><th scope="col">Soll</th></tr></thead>
      <tbody>${sums.map((s, m) => `<tr><th scope="row">${MON[m]}</th><td>${fmt(s.done)}</td><td>${fmt(s.missed)}</td><td>${fmt(s.total)}</td></tr>`).join("")}</tbody></table></details>
  </section>`;
}

const CELL = 9.3, RLEFT = 29;
function rasterCard(days) {
  const pos = (key) => [RLEFT + (Number(key.slice(8)) - 1) * CELL, 16 + (Number(key.slice(5, 7)) - 1) * (CELL + 3)];
  const sel = ui.cell ?? ui.cday;
  const size = CELL - 1.8;
  const cells = days.map(({ key, status }) => {
    const [x, y] = pos(key);
    if (!status && key <= today) return `<rect class="c-open" x="${x + .5}" y="${y + .5}" width="${size - 1}" height="${size - 1}" rx="2"/>`;
    return `<rect class="c-${status ?? "future"}" x="${x}" y="${y}" width="${size}" height="${size}" rx="2"/>`
      + (status === "missed" ? `<path class="c-x" d="M${x + 2} ${y + 2}l${size - 4} ${size - 4}m0 ${4 - size}l${4 - size} ${size - 4}"/>` : "");
  }).join("");
  const [sx, sy] = pos(sel);
  const d = days[L.diffDays(L.FIRST_DAY, sel)];
  return `<section class="card glass" aria-label="Alle Tage 2027">
    <h2>Alle Tage 2027</h2>
    <svg class="chart raster" viewBox="0 0 ${W} 164" data-raster role="img" aria-label="Ein Kästchen je Tag, eine Zeile je Monat">
      ${[1, 10, 20, 31].map((n) => `<text x="${RLEFT + (n - .5) * CELL - 1}" y="9" text-anchor="middle" style="font-size:10px">${n}</text>`).join("")}
      ${MON.map((n, m) => `<text x="0" y="${16 + m * (CELL + 3) + 7.5}" style="font-size:10.5px">${n}</text>`).join("")}
      ${cells}<rect class="c-sel" x="${sx - 1.6}" y="${sy - 1.6}" width="${size + 3.2}" height="${size + 3.2}" rx="3"/>
    </svg>
    <div class="keys" style="margin-top:12px"><span><i class="key f-done"></i>Haken</span><span><i class="key f-missed"></i>Kreuz</span><span><i class="key" style="background:none;border:1.5px solid var(--ink-2)"></i>Ohne Eintrag</span><span><i class="key" style="opacity:.6"></i>Kommt noch</span></div>
    <div class="row between" style="margin-top:14px" aria-live="polite"><span class="grow"><b>${shortDate(sel)}</b><br><span class="muted small">Soll ${fmt(d.target)}, ${{ done: "erledigt", missed: "verpasst" }[d.status] ?? "offen"}</span></span>
      <button type="button" class="pill" data-act="pick-day" data-kind="challenge" data-day="${sel}" data-top="1" data-key="cell-open">Tag öffnen</button></div>
  </section>`;
}

// ---------- Blätter ----------

const sheet = $("#sheet");
let draft = null;

function openSheet(title, body) {
  sheet.innerHTML = `<div class="row between"><h2 id="sheet-title" tabindex="-1">${title}</h2><button type="button" class="round" style="background:var(--glass-2)" data-act="close" aria-label="Schließen">${icon("cross")}</button></div>${body}`;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
  $("#sheet-title").focus({ preventScroll: true });
}
const closeSheet = () => sheet.open && sheet.close();

function calendarSheet(kind, year, month) {
  const selected = kind === "challenge" ? ui.cday : ui.day;
  const first = `${year}-${String(month + 1).padStart(2, "0")}-01`;
  const n = L.daysInMonth(year, month);
  const locked = (m) => kind === "challenge" && (m < 0 || m > 11);
  const keys = Array.from({ length: n }, (_, i) => L.addDays(first, i));
  let note;
  if (kind === "challenge") {
    const count = (ex, st) => keys.filter((k) => state.challenge.log[ex][k] === st).length;
    note = Object.entries(L.EXERCISES).map(([ex, name]) => `${name}: ${count(ex, "done")} Haken, ${plural(count(ex, "missed"), "Kreuz", "Kreuze")}`).join("<br>");
  } else {
    note = `${plural(keys.filter((k) => { const i = L.dayInfo(state, k); return i.complete && !i.paused; }).length, "Tag", "Tage")} alles geschafft`;
  }
  const nav = (by, ic, label) => `<button type="button" class="round" data-act="cal-month" data-kind="${kind}" data-y="${year}" data-m="${month + by}" aria-label="${label}" ${locked(month + by) ? "disabled" : ""}>${icon(ic)}</button>`;
  openSheet("Monatsübersicht", `
    <div class="row between" style="margin-top:12px">${nav(-1, "left", "Monat zurück")}<strong>${MONTHS[month]} ${year}</strong>${nav(1, "right", "Monat vor")}</div>
    <div class="cal">${WD.map((w) => `<span class="wd">${w}</span>`).join("")}${"<span></span>".repeat(L.weekday(first) - 1)}${keys.map((k) => dayCell(k, kind, selected)).join("")}</div>
    <p class="muted small" style="margin-top:14px">${note}</p>`);
}

function repeatText(rev) {
  const r = rev.repeat;
  return r.kind === "once" ? `Einmalig am ${longDate(r.date)}` : r.kind === "weekdays" ? r.days.map((d) => WD[d - 1]).join(", ") : "Täglich";
}

function manageSheet() {
  const list = L.activeTasks(state, today);
  openSheet("Aufgaben bearbeiten", `<div style="margin-top:16px">${list.map((t, i) => {
    const rev = L.latest(t);
    return `<div class="item"><button type="button" class="open" data-act="edit-task" data-id="${t.id}">${esc(rev.name)}<small>${repeatText(rev)}</small></button>
      <button type="button" class="round" data-act="move" data-id="${t.id}" data-by="-1" aria-label="${esc(rev.name)} nach oben" ${i ? "" : "disabled"}>${icon("up")}</button>
      <button type="button" class="round" data-act="move" data-id="${t.id}" data-by="1" aria-label="${esc(rev.name)} nach unten" ${i < list.length - 1 ? "" : "disabled"}>${icon("down")}</button></div>`;
  }).join("") || `<p class="muted">Noch keine Aufgaben.</p>`}</div>
  <div class="actions"><button type="button" class="pill wide" data-act="new-task">${icon("plus")}Neue Aufgabe</button></div>
  ${archiveList()}`);
}

function archiveList() {
  const list = L.archivedTasks(state);
  return list.length ? `<h3>Archiv</h3><div style="margin-top:8px">${list.map((t) => `<div class="item"><span class="grow">${esc(L.latest(t).name)}</span><button type="button" class="pill" data-act="restore" data-id="${t.id}">Zurückholen</button></div>`).join("")}</div>` : "";
}

const seg = (field, value, options) => `<div class="seg" role="group">${options.map(([v, label]) => `<button type="button" data-act="draft" data-field="${field}" data-value="${v}" aria-pressed="${value === v}">${label}</button>`).join("")}</div>`;

function taskSheet(id) {
  const task = id && state.tasks.find((t) => t.id === id);
  const rev = task ? L.latest(task) : null;
  draft = {
    id, type: rev?.type ?? "check", kind: rev?.repeat.kind ?? "daily",
    days: rev?.repeat.days ?? [1, 2, 3, 4, 5],
    name: rev?.name ?? "", note: rev?.note ?? "",
    target: rev?.target ? fmtInput(rev.target) : "", step: fmtInput(rev && rev.type === "count" ? rev.step : 10),
    garmin: rev?.garmin?.kind ?? "", min: rev?.garmin?.min ? fmtInput(rev.garmin.min) : "",
    date: rev?.repeat.date ?? (ui.tab === "today" ? ui.day : today),
  };
  drawTaskSheet();
}
const fmtInput = (n) => String(n).replace(".", ",");

function drawTaskSheet() {
  const d = draft;
  openSheet(d.id ? "Aufgabe bearbeiten" : "Neue Aufgabe", `<form data-form="task" novalidate>
    <label class="field"><span>Name</span><input name="name" maxlength="60" value="${esc(d.name)}" placeholder="z. B. Wasser trinken" autocomplete="off" enterkeyhint="done"></label>
    <label class="field"><span>Ziel oder Notiz (optional)</span><input name="note" maxlength="80" value="${esc(d.note)}" placeholder="z. B. Gläser" autocomplete="off" enterkeyhint="done"></label>
    <div class="field"><span>Typ</span>${seg("type", d.type, [["check", "Checkbox"], ["count", "Zähler"]])}</div>
    ${d.type === "count" ? `<div class="cols">
      <label class="field"><span>Zielzahl (optional)</span><input name="target" inputmode="decimal" value="${esc(d.target)}" placeholder="z. B. 50" autocomplete="off"></label>
      <label class="field"><span>Knopf zählt +</span><input name="step" inputmode="decimal" value="${esc(d.step)}" autocomplete="off"></label></div>` : ""}
    <div class="field"><span>Automatisch aus Garmin</span>${seg("garmin", d.garmin, [["", "Aus"], ...Object.entries(L.GARMIN).map(([k, g]) => [k, g.label])])}</div>
    ${d.garmin && d.type === "check" ? `<label class="field"><span>Abhaken ab (${L.GARMIN[d.garmin].unit})</span><input name="min" inputmode="decimal" value="${esc(d.min)}" placeholder="z. B. ${{ steps: "10000", km: "5", kcal: "400" }[d.garmin]}" autocomplete="off"></label>` : ""}
    <div class="field"><span>Wiederholung</span>${seg("kind", d.kind, [["daily", "Täglich"], ["weekdays", "Wochentage"], ["once", "Einmalig"]])}</div>
    ${d.kind === "weekdays" ? `<div class="days">${WD.map((w, i) => `<button type="button" data-act="draft-day" data-day="${i + 1}" aria-pressed="${d.days.includes(i + 1)}" aria-label="${WEEKDAYS[i]}">${w}</button>`).join("")}</div>` : ""}
    ${d.kind === "once" ? `<label class="field"><span>Datum</span><input type="date" name="date" value="${esc(d.date)}"></label>` : ""}
    <p class="error" role="alert"></p>
    <div class="actions"><button type="submit" class="pill wide solid">${d.id ? "Sichern" : "Anlegen"}</button>
    ${d.id ? `<div class="two" style="margin:0"><button type="button" class="pill wide" data-act="archive" data-id="${d.id}">Archivieren</button><button type="button" class="pill wide danger" data-act="delete" data-id="${d.id}">Löschen</button></div>
    <p class="muted small">Änderungen gelten ab heute. Vergangene Tage behalten die alten Einträge.</p>` : ""}</div></form>`);
}

const keepDraft = () => { for (const input of sheet.querySelectorAll("form input[name]")) draft[input.name] = input.value; };
const fail = (text) => { $(".error", sheet).textContent = text; $(".error", sheet).scrollIntoView({ block: "nearest" }); };

function submitTask() {
  keepDraft();
  const d = draft, name = d.name.trim();
  if (!name) return fail("Bitte gib einen Namen ein.");
  let target = null, step = 1;
  if (d.type === "count") {
    target = parseNum(d.target); step = parseNum(d.step);
    if (target !== null && !(target > 0 && target <= 1e6)) return fail("Die Zielzahl muss größer als 0 sein.");
    if (!(step > 0 && step <= 1e6)) return fail("Der Knopf muss mindestens 0,01 zählen.");
  }
  let garmin = d.garmin ? { kind: d.garmin } : null;
  if (garmin && d.type === "check") {
    garmin.min = parseNum(d.min);
    if (!(garmin.min > 0 && garmin.min <= 1e6)) return fail("Ab welchem Garmin-Wert soll abgehakt werden?");
  }
  let repeat = { kind: "daily" };
  if (d.kind === "weekdays") {
    if (!d.days.length) return fail("Wähle mindestens einen Wochentag.");
    repeat = d.days.length === 7 ? repeat : { kind: "weekdays", days: [...d.days].sort() };
  }
  if (d.kind === "once") {
    if (!L.isKey(d.date)) return fail("Bitte wähle ein Datum.");
    const old = d.id && L.latest(state.tasks.find((t) => t.id === d.id)).repeat.date;
    if (d.id && d.date < today && d.date !== old) return fail("Das neue Datum darf nicht in der Vergangenheit liegen.");
    repeat = { kind: "once", date: d.date };
  }
  const fields = { name, note: d.note.trim(), type: d.type, target, step, repeat, ...(garmin && { garmin }) };
  closeSheet();
  change(() => (d.id ? L.editTask(state, d.id, fields, today) : L.addTask(state, fields, today)));
  const visible = L.tasksOn(state, ui.day).some((t) => t.rev.name === name);
  if (!d.id && !visible) toast(repeat.kind === "once" ? `Angelegt für den ${longDate(repeat.date)}` : "Angelegt, an diesem Tag nicht dran");
}

function countSheet(id) {
  const t = L.tasksOn(state, ui.day).find((x) => x.id === id);
  draft = { id };
  openSheet(esc(t.rev.name), `<form data-form="count" novalidate>
    <label class="field"><span>Stand am ${longDate(ui.day)}${t.rev.target ? `, Ziel ${fmt(t.rev.target)}` : ""}</span><input class="num" name="value" inputmode="decimal" value="${t.value ? fmtInput(Number(t.value)) : ""}" placeholder="0" autocomplete="off"></label>
    <div class="two"><button type="button" class="pill wide" data-act="nudge" data-by="${-t.rev.step}">−${fmt(t.rev.step)}</button><button type="button" class="pill wide" data-act="nudge" data-by="${t.rev.step}">+${fmt(t.rev.step)}</button></div>
    <p class="error" role="alert"></p>
    <div class="actions"><button type="submit" class="pill wide solid">Sichern</button></div></form>`);
}

function submitCount() {
  const value = parseNum($("[name=value]", sheet).value) ?? 0;
  if (!(value >= 0 && value <= 1e6)) return fail("Bitte gib eine Zahl ein.");
  closeSheet();
  change(() => L.setValue(state, ui.day, draft.id, value));
}

// Steigerung der Challenge

const planFrom = () => (draft.scope === "today" ? today : L.FIRST_DAY);

function planSheet() {
  const mid = today > L.FIRST_DAY && today <= L.LAST_DAY;
  draft = { scope: mid ? "today" : "year", mid };
  fillPlanDraft();
  drawPlanSheet();
}

function fillPlanDraft() {
  for (const ex of Object.keys(L.EXERCISES)) {
    const plans = state.challenge.plans[ex];
    const p = draft.scope === "today" ? plans[plans.length - 1] : plans[0];
    draft[`${ex}-start`] = fmtInput(draft.scope === "today" ? L.targetOn(plans, today) : p.start);
    draft[`${ex}-step`] = fmtInput(p.step);
    draft[`${ex}-every`] = String(p.every);
  }
}

function drawPlanSheet() {
  const input = (ex, f, label) => `<label class="field"><span>${label}</span><input name="${ex}-${f}" inputmode="${f === "every" ? "numeric" : "decimal"}" value="${esc(draft[`${ex}-${f}`])}" autocomplete="off"></label>`;
  openSheet("Steigerung ändern", `<form data-form="plan" novalidate>
    ${draft.mid ? `<div class="field"><span>Gilt ab</span>${seg("scope", draft.scope, [["today", "Heute"], ["year", "1. Januar"]])}</div>
      <p class="muted small" style="margin-top:10px">${draft.scope === "today" ? "Bisherige Tage behalten ihr Soll." : "Rechnet das ganze Jahr neu, auch schon abgehakte Tage."}</p>` : ""}
    ${Object.entries(L.EXERCISES).map(([ex, name]) => `<h3>${name}</h3><div class="cols">${input(ex, "start", "Startwert")}${input(ex, "step", "Schritt +")}${input(ex, "every", "alle … Tage")}</div><p class="muted small" style="margin-top:10px" id="pre-${ex}"></p>`).join("")}
    <p class="error" role="alert"></p>
    <div class="actions"><button type="submit" class="pill wide solid">Sichern</button></div></form>`);
  previewPlan();
}

function readPlan(ex) {
  const plan = { start: parseNum(draft[`${ex}-start`]), step: parseNum(draft[`${ex}-step`]), every: parseNum(draft[`${ex}-every`]) };
  const ok = Object.entries(L.LIMITS).every(([f, [min, max]]) => plan[f] !== null && plan[f] >= min && plan[f] <= max) && Number.isInteger(plan.every);
  return ok ? plan : null;
}

function previewPlan() {
  for (const ex of Object.keys(L.EXERCISES)) {
    const plan = readPlan(ex);
    let text = "Bitte alle drei Felder mit gültigen Zahlen füllen.";
    if (plan) {
      const copy = { plans: { [ex]: [...state.challenge.plans[ex]] }, log: { [ex]: {} } };
      L.setPlan(copy, ex, plan, planFrom());
      const days = L.yearDays(copy, ex);
      const at = L.diffDays(L.FIRST_DAY, planFrom());
      text = `So geht es los: ${days.slice(at, at + 8).map((d) => fmt(d.target)).join(", ")}<br>Am 31. Dezember: ${fmt(days[364].target)}. Jahr gesamt: ${fmt(L.summarize(days).total)}.`;
    }
    $(`#pre-${ex}`).innerHTML = text;
  }
}

function submitPlan() {
  keepDraft();
  const plans = Object.keys(L.EXERCISES).map((ex) => [ex, readPlan(ex)]);
  if (plans.some(([, p]) => !p)) return fail("Startwert 0 bis 1.000, Schritt 0 bis 100, Abstand 1 bis 365 ganze Tage.");
  const from = planFrom();
  closeSheet();
  change(() => plans.forEach(([ex, p]) => L.setPlan(state.challenge, ex, p, from)), "Steigerung geändert");
}

// Einstellungen und Sicherung

const savedTheme = () => { try { return localStorage.getItem("taeglich.theme"); } catch { return null; } };

function settingsSheet() {
  openSheet("Einstellungen", `
    <h3>Aussehen</h3><div style="margin-top:10px">${`<div class="seg" role="group">${[["", "Automatisch"], ["light", "Hell"], ["dark", "Dunkel"]].map(([v, l]) => `<button type="button" data-act="set-theme" data-value="${v}" aria-pressed="${(savedTheme() ?? "") === v}">${l}</button>`).join("")}</div>`}</div>
    <h3>Garmin</h3>
    <p class="muted small" style="margin-top:6px">Schritte, Kilometer und Kalorien deiner Uhr können Aufgaben abhaken.</p>
    <div class="actions" style="margin-top:14px"><button type="button" class="pill wide" data-act="garmin-help">So richtest du es ein</button></div>
    <h3>Sicherung</h3>
    <p class="muted small" style="margin-top:6px">Deine Daten liegen nur auf diesem Gerät. Die Datei enthält Abhakliste und Challenge. ${state.lastExport ? `Zuletzt gesichert am ${longDate(state.lastExport)} ${state.lastExport.slice(0, 4)}.` : "Bisher nicht gesichert."}</p>
    <div class="actions" style="margin-top:14px"><button type="button" class="pill wide solid" data-act="export">Daten sichern</button><button type="button" class="pill wide" data-act="import">Sicherung einlesen</button></div>
    <p class="error" role="alert"></p>`);
}

// Garmin

function garminHelp() {
  openSheet("Garmin einrichten", `<ol class="steps">
    <li>In Garmin Connect die Verbindung zu Apple Health einschalten und Schritte, Distanz und Aktivitätsenergie erlauben.</li>
    <li>In der App Kurzbefehle einen neuen Kurzbefehl mit genau diesem Namen anlegen: <b>Garmin für Täglich</b></li>
    <li>Die Aktion zum Suchen von Health-Messungen hinzufügen (nach „Health“ suchen). Typ: Schritte. Filter: Startdatum ist heute, Quelle ist Connect. Ohne den Filter für die Quelle zählt das iPhone seine eigenen Schritte dazu.</li>
    <li>Darunter „Statistik berechnen“ mit „Summe“.</li>
    <li>Beides wiederholen für „Strecke Gehen und Laufen“ in km und für „Aktivitätsenergie“ in kcal. Was du nicht brauchst, lässt du weg.</li>
    <li>Die Aktion „Text“ hinzufügen. Die Wörter tippst du, Datum und Summen setzt du als Variablen ein:
      <pre>Datum [Aktuelles Datum]\nSchritte [Summe]\nKilometer [Summe]\nKalorien [Summe]</pre></li>
    <li>Zum Schluss „In Zwischenablage kopieren“.</li>
    <li>Hier in der App eine Aufgabe bearbeiten und unter „Automatisch aus Garmin“ einen Wert wählen. Danach stehen unter der Liste die Knöpfe „Abrufen“ und „Einfügen“.</li></ol>
    <p class="muted small" style="margin-top:16px">Die Namen der Aktionen können je nach iOS-Version etwas anders lauten. Die Werte bleiben auf deinem iPhone.</p>`);
}

function garminSheet() {
  openSheet("Garmin-Werte einfügen", `<form data-form="garmin" novalidate>
    <label class="field"><span>Text aus dem Kurzbefehl</span><textarea name="text" rows="5" autocomplete="off"></textarea></label>
    <p class="error" role="alert"></p>
    <div class="actions"><button type="submit" class="pill wide solid">Übernehmen</button><button type="button" class="pill wide" data-act="garmin-help">Anleitung</button></div></form>`);
}

async function pasteGarmin() {
  let text;
  // Das iPhone fragt hier mit einer kleinen „Einsetzen“-Blase nach.
  try { text = await navigator.clipboard.readText(); } catch { return garminSheet(); }
  try { takeGarmin(text); } catch (error) { garminSheet(); fail(error.message); }
}

function takeGarmin(text) {
  const data = L.parseGarmin(text, today);
  if (!L.garminTasks(state, data.date).some((t) => data.values[t.rev.garmin.kind] !== undefined)) {
    throw new Error(`Am ${longDate(data.date)} passt keine Aufgabe zu diesen Werten.`);
  }
  closeSheet();
  ui.day = data.date;
  const list = Object.entries(data.values).map(([kind, n]) => `${fmt(n)} ${L.GARMIN[kind].unit}`).join(", ");
  change(() => L.applyGarmin(state, data), list);
}

function submitGarmin() {
  try { takeGarmin($("[name=text]", sheet).value); } catch (error) { fail(error.message); }
}

async function exportData() {
  const name = `taeglich-sicherung-${today}.json`;
  const data = JSON.stringify({ ...state, lastExport: today }, null, 1);
  const file = new File([data], name, { type: "application/json" });
  const touch = matchMedia("(pointer: coarse)").matches;
  let shared = false;
  // Auf dem iPhone öffnet das Teilen-Menü den Weg zu „In Dateien sichern“.
  if (touch && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); shared = true; } catch (error) { if (error.name === "AbortError") return; }
  }
  if (!shared) {
    const url = URL.createObjectURL(file);
    Object.assign(document.createElement("a"), { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  state.lastExport = today;
  if (save()) { closeSheet(); toast("Daten gesichert"); }
}

let incoming = null;
async function importData(file) {
  try { incoming = L.normalize(JSON.parse(await file.text())); } catch (error) {
    return fail(error instanceof SyntaxError ? "Die Datei lässt sich nicht lesen." : error.message);
  }
  const marks = Object.values(incoming.challenge.log).reduce((n, log) => n + Object.keys(log).length, 0);
  openSheet("Sicherung einlesen", `<p style="margin-top:14px">Die Datei enthält ${plural(L.activeTasks(incoming, today).length, "Aufgabe", "Aufgaben")}, ${plural(Object.keys(incoming.days).length, "Tag", "Tage")} Verlauf und ${plural(marks, "Challenge-Eintrag", "Challenge-Einträge")}.</p>
    <p class="muted" style="margin-top:8px">Alles, was gerade in der App steht, wird ersetzt.</p>
    <div class="actions"><button type="button" class="pill wide solid" data-act="import-ok">Ersetzen</button><button type="button" class="pill wide" data-act="close">Abbrechen</button></div>`);
}

// ---------- Hinweis ----------

let toastTimer = 0, toastUndo = null;
function toast(text, undo) {
  const el = $("#toast");
  clearTimeout(toastTimer);
  toastUndo = undo ?? null;
  el.innerHTML = `<span>${esc(text)}</span>${undo ? `<button type="button" class="pill" data-act="undo">Rückgängig</button>` : ""}`;
  el.hidden = false;
  toastTimer = setTimeout(hideToast, undo ? 7000 : 3500);
}
const hideToast = () => { $("#toast").hidden = true; toastUndo = null; };

// ---------- Bedienung ----------

const taskOfDay = (id) => L.tasksOn(state, ui.day).find((t) => t.id === id);

const actions = {
  tab({ tab }) { if (ui.tab !== tab) { ui.tab = tab; ringShown = 0; hideToast(); render(); } scrollTo(0, 0); },
  theme() { setTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light"); render(); },
  "set-theme"({ value }) { setTheme(value); render(); settingsSheet(); },
  settings: settingsSheet,
  close: closeSheet,
  undo() { const fn = toastUndo; hideToast(); fn?.(); },
  shift({ by }) { shiftDay(Number(by)); },
  "go-today"() { if (ui.tab === "today") ui.day = today; else { ui.cday = L.clampKey(today, L.FIRST_DAY, L.LAST_DAY); ui.cell = null; } render(); },
  "pick-day"({ kind, day, top }) {
    if (kind === "challenge") { ui.cday = day; ui.cell = null; } else ui.day = day;
    closeSheet(); render();
    if (top) scrollTo({ top: 0, behavior: "smooth" });
  },
  calendar({ kind }) { const key = kind === "challenge" ? ui.cday : ui.day; calendarSheet(kind, Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1); },
  "cal-month"({ kind, y, m }) { const d = new Date(Number(y), Number(m), 1, 12); calendarSheet(kind, d.getFullYear(), d.getMonth()); },

  pause() { const paused = L.dayInfo(state, ui.day).paused; change(() => L.setPaused(state, ui.day, !paused)); },
  toggle({ id }) {
    const t = taskOfDay(id);
    const done = L.isDone(t);
    if (t.rev.type === "count" && !t.rev.target) return countSheet(id);
    let next = !done;
    if (t.rev.type === "count") {
      const k = `${ui.day}/${id}`;
      if (done) { next = beforeFill.get(k) ?? 0; beforeFill.delete(k); } else { beforeFill.set(k, Number(t.value) || 0); next = t.rev.target; }
    }
    change(() => L.setValue(state, ui.day, id, next));
  },
  add({ id }) { const t = taskOfDay(id); beforeFill.delete(`${ui.day}/${id}`); change(() => L.setValue(state, ui.day, id, Math.min(1e6, Math.round(((Number(t.value) || 0) + t.rev.step) * 100) / 100))); },
  count({ id }) { beforeFill.delete(`${ui.day}/${id}`); countSheet(id); },
  nudge({ by }) { const input = $("[name=value]", sheet); const n = Math.max(0, Math.round(((parseNum(input.value) || 0) + Number(by)) * 100) / 100); input.value = fmtInput(n); },

  manage: manageSheet,
  move({ id, by }) { change(() => L.moveTask(state, id, Number(by), today)); const pos = sheet.scrollTop; manageSheet(); sheet.scrollTop = pos; },
  "new-task"() { taskSheet(null); },
  "edit-task"({ id }) { const t = state.tasks.find((x) => x.id === id); if (L.latest(t).off) toast("Diese Aufgabe gibt es nur noch im Verlauf."); else taskSheet(id); },
  draft({ field, value }) {
    keepDraft(); draft[field] = value;
    if (field === "scope") { fillPlanDraft(); drawPlanSheet(); } else redraw(drawTaskSheet);
  },
  "draft-day"({ day }) { keepDraft(); const d = Number(day); draft.days = draft.days.includes(d) ? draft.days.filter((x) => x !== d) : [...draft.days, d]; redraw(drawTaskSheet); },
  archive({ id }) { closeSheet(); change(() => L.archiveTask(state, id, today), "Archiviert"); },
  delete({ id }) { closeSheet(); change(() => L.archiveTask(state, id, today, { deleted: true }), "Gelöscht, Verlauf bleibt"); },
  restore({ id }) { change(() => L.restoreTask(state, id, today)); manageSheet(); },

  mark({ ex, value }) { const log = state.challenge.log[ex]; change(() => { if (log[ui.cday] === value) delete log[ui.cday]; else log[ui.cday] = value; }); },
  ex({ ex }) { ui.ex = ex; render(); },
  month({ month }) { ui.month = Number(month); render(); },
  plan: planSheet,

  "garmin-help": garminHelp,
  "garmin-paste": pasteGarmin,

  export: exportData,
  import() { $("#import-file").click(); },
  "import-ok"() { closeSheet(); change(() => { state = incoming; }, "Sicherung eingelesen"); },
};

function redraw(draw) { const pos = sheet.scrollTop; draw(); sheet.scrollTop = pos; }

function shiftDay(by) {
  if (ui.tab === "today") ui.day = L.addDays(ui.day, by);
  else { ui.cday = L.clampKey(L.addDays(ui.cday, by), L.FIRST_DAY, L.LAST_DAY); ui.cell = null; }
  render();
}

function setTheme(value) {
  try { if (value) localStorage.setItem("taeglich.theme", value); else localStorage.removeItem("taeglich.theme"); } catch { /* gilt dann nicht dauerhaft */ }
  window.applyTheme();
}

document.addEventListener("click", (event) => {
  if (event.target === sheet) return closeSheet(); // Tippen neben das Blatt
  const raster = event.target.closest("[data-raster]");
  if (raster) return pickCell(raster, event);
  const el = event.target.closest("[data-act]");
  if (!el || el.disabled) return;
  actions[el.dataset.act](el.dataset);
});
document.addEventListener("keydown", (event) => {
  const el = event.target.closest?.(".month-hit");
  if (el && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); actions.month(el.dataset); }
});
document.addEventListener("submit", (event) => {
  event.preventDefault();
  ({ task: submitTask, count: submitCount, plan: submitPlan, garmin: submitGarmin })[event.target.dataset.form]?.();
});
sheet.addEventListener("input", () => { if ($("[data-form=plan]", sheet)) { keepDraft(); previewPlan(); } });
document.addEventListener("toggle", (event) => { if (event.target.id === "month-table") ui.table = event.target.open; }, true);
$("#import-file").addEventListener("change", (event) => { const [file] = event.target.files; event.target.value = ""; if (file) importData(file); });

const svgPoint = (svg, event) => { const r = svg.getBoundingClientRect(); const k = W / r.width; return [(event.clientX - r.left) * k, (event.clientY - r.top) * k]; };

function pickCell(svg, event) {
  const [x, y] = svgPoint(svg, event);
  const month = Math.max(0, Math.min(11, Math.floor((y - 14.5) / (CELL + 3))));
  const day = Math.max(1, Math.min(L.daysInMonth(L.YEAR, month), Math.floor((x - RLEFT) / CELL) + 1));
  ui.cell = L.keyOf(new Date(L.YEAR, month, day, 12));
  render();
}

// Finger oder Maus über der Verlaufskurve zeigt den Stand am jeweiligen Tag.
function scrub(event) {
  const svg = event.target.closest?.("[data-scrub]");
  if (!svg) return;
  const i = Math.max(0, Math.min(364, Math.round(((svgPoint(svg, event)[0] - LEFT) / PLOT) * 364)));
  const ex = svg.dataset.ex;
  const line = $(".cross", svg);
  line.setAttribute("x1", cumX(i)); line.setAttribute("x2", cumX(i)); line.style.visibility = "visible";
  $(`#read-${ex}`).innerHTML = cumText(cumulate(L.yearDays(state.challenge, ex))[i]);
}
document.addEventListener("pointerdown", scrub);
document.addEventListener("pointermove", scrub);

// ---------- Tageswechsel, Tastatur, Start ----------

function checkDay() {
  const now = L.keyOf(new Date());
  if (now === today) return;
  const old = today;
  today = now;
  if (ui.day === old) ui.day = today;
  if (ui.cday === L.clampKey(old, L.FIRST_DAY, L.LAST_DAY)) { ui.cday = L.clampKey(today, L.FIRST_DAY, L.LAST_DAY); ui.cell = null; }
  if (today.startsWith(String(L.YEAR)) && today.slice(5, 7) !== old.slice(5, 7)) ui.month = Number(today.slice(5, 7)) - 1;
  render();
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkDay(); });
addEventListener("pageshow", checkDay);
setInterval(checkDay, 15000);

// Zweites Fenster mit derselben App: dessen Stand übernehmen.
addEventListener("storage", (event) => { if (event.key === STORE && event.newValue) { state = load(); render(); } });
matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => { window.applyTheme(); render(); });

// Die iPhone-Tastatur verdeckt fest positionierte Blätter, deshalb rückt das Blatt darüber.
const vv = window.visualViewport;
if (vv) {
  const fit = () => {
    const zoomed = vv.scale > 1.01;
    sheet.style.setProperty("--kb", zoomed ? "0px" : `${Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))}px`);
    sheet.style.setProperty("--vh", zoomed ? "100dvh" : `${Math.round(vv.height)}px`);
  };
  vv.addEventListener("resize", fit);
  vv.addEventListener("scroll", fit);
}

save();
render();
navigator.storage?.persist?.().catch(() => {});
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
