"use strict";

const TITLES = { deutschland: "Deutschland", europa: "Europa", usa: "USA", asien: "Asien", news: "News" };
const CATEGORIES = { politik: "Politik", wirtschaft: "Wirtschaft", maerkte: "Märkte & Aktien" };
const NEWS_FILTERS = { ueberblick: "Überblick", politik: "Politik", wirtschaft: "Wirtschaft", maerkte: "Märkte" };
const OVERVIEW = { politik: 3, wirtschaft: 3, maerkte: 2 }; // wichtigste Themen je Rubrik
const KINDS = { stocks: "Aktien", etfs: "ETFs" };
const REGIONS = { dach: "DACH", europa: "Europa", usa: "USA", asien: "Asien" };
const TIMEZONE = "Europe/Berlin";
const REFRESH_AFTER_MS = 2 * 60 * 1000;

const $ = (selector) => document.querySelector(selector);
const content = $("#content");
const sheet = $("#sheet");
const loaded = {};   // Tab -> { data, at }
let current = null;
let newsFilter = "ueberblick";
let kind = "stocks";

/* ---------- Helfer ---------- */

const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* privater Modus */ } },
  remove(key) { try { localStorage.removeItem(key); } catch { /* privater Modus */ } },
};

// Texte aus den JSON-Dateien landen immer als Text im Dokument, nie als HTML.
function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter((child) => child != null));
  return node;
}

function svg(tag, attributes = {}, ...children) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

const percentFormat = new Intl.NumberFormat("de-DE", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});
const percent = (value) => percentFormat.format(value) + "\u00a0%";

function money(value, currency) {
  const options = { style: "currency", currency };
  if (value < 1) options.maximumFractionDigits = 4;
  return new Intl.NumberFormat("de-DE", options).format(value);
}

const dateTime = (value) => new Intl.DateTimeFormat("de-DE", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: TIMEZONE,
}).format(new Date(value));

const day = (value, withYear) => new Intl.DateTimeFormat("de-DE", {
  day: "numeric", month: "short", year: withYear ? "numeric" : undefined, timeZone: "UTC",
}).format(new Date(value + "T12:00:00Z")).replaceAll(" ", "\u00a0");

// Handelstag, falls der Kurs nicht von heute ist (Feiertag, Wochenende, vor Handelsbeginn).
function olderDay(stock) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE }).format(new Date());
  const tradingDay = stock.history.at(-1)[0];
  return tradingDay < today ? ` · ${day(tradingDay)}` : "";
}

function ago(value) {
  const minutes = Math.round((Date.now() - new Date(value)) / 60000);
  if (minutes < 1) return "gerade eben";
  if (minutes < 60) return `vor ${minutes} Min.`;
  if (minutes < 24 * 60) return `vor ${Math.round(minutes / 60)} Std.`;
  return dateTime(value);
}

function bigEuro(value) {
  const [divisor, unit] = value >= 999.5e9 ? [1e12, "Bio."] : value >= 999.5e6 ? [1e9, "Mrd."] : [1e6, "Mio."];
  const scaled = value / divisor;
  const digits = scaled < 10 ? 1 : 0;
  return `${scaled.toLocaleString("de-DE", { maximumFractionDigits: digits })} ${unit} €`;
}

const trendOf = (history) => (history.at(-1)[1] / history[0][1] - 1) * 100;
const direction = (value) => (value < 0 ? "down" : "up");

function badge(change) {
  return el("span", `badge ${direction(change)}`, percent(change));
}

/* ---------- Diagramme ---------- */

let gradientId = 0;

function plot(history, { width, height, top, bottom, left = 0, right = 0 }) {
  const values = history.map((point) => point[1]);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || 1;
  const x = (i) => left + (i / (history.length - 1)) * (width - left - right);
  const y = (value) => (high === low ? height / 2 : top + ((high - value) / span) * (height - top - bottom));
  const line = values.map((value, i) => `${i ? "L" : "M"}${x(i).toFixed(2)} ${y(value).toFixed(2)}`).join("");
  return { x, y, low, high, line };
}

function areaAndLine(p, count, base) {
  const id = `g${++gradientId}`;
  return [
    svg("linearGradient", { id, x1: 0, y1: 0, x2: 0, y2: 1 },
      svg("stop", { offset: "0", "stop-opacity": "0.26" }),
      svg("stop", { offset: "1", "stop-opacity": "0" })),
    svg("path", { d: `${p.line}L${p.x(count - 1)} ${base}L${p.x(0)} ${base}Z`, fill: `url(#${id})` }),
    svg("path", { d: p.line, class: "line" }),
  ];
}

function sparkline(history) {
  const size = { width: 300, height: 60, top: 3, bottom: 3 };
  const p = plot(history, size);
  return svg("svg", {
    class: `chart spark ${direction(trendOf(history))}`, viewBox: "0 0 300 60",
    preserveAspectRatio: "none", "aria-hidden": "true",
  }, ...areaAndLine(p, history.length, 60));
}

function bigChart(stock, readout, width) {
  const { history, currency } = stock;
  const height = 220;
  const p = plot(history, { width, height, top: 26, bottom: 46, left: 1, right: 6 });
  const last = history.length - 1;
  const base = height - 26;

  const cross = svg("line", { class: "cross", y1: 20, y2: base, visibility: "hidden" });
  const dot = svg("circle", { class: "dot", r: 5 });
  const label = (x, y, text, anchor = "start") => {
    const node = svg("text", { x, y, "text-anchor": anchor });
    node.textContent = text;
    return node;
  };
  const chart = svg("svg", {
    class: `chart big ${direction(trendOf(history))}`, viewBox: `0 0 ${width} ${height}`,
    role: "slider", tabindex: "0", "aria-label": "Kursverlauf, 30 Tage",
    "aria-valuemin": 0, "aria-valuemax": last,
  },
  svg("line", { class: "grid", x1: 0, x2: width, y1: p.y(p.high), y2: p.y(p.high) }),
  svg("line", { class: "grid", x1: 0, x2: width, y1: p.y(p.low), y2: p.y(p.low) }),
  ...areaAndLine(p, history.length, base),
  label(0, p.y(p.high) - 9, `Hoch ${money(p.high, currency)}`),
  label(0, p.y(p.low) + 17, `Tief ${money(p.low, currency)}`),
  label(0, height - 4, day(history[0][0])),
  label(width, height - 4, day(history[last][0]), "end"),
  cross, dot);

  let index = last;
  function select(i, active = true) {
    index = Math.max(0, Math.min(last, i));
    const [date, value] = history[index];
    for (const name of ["x1", "x2"]) cross.setAttribute(name, p.x(index));
    cross.setAttribute("visibility", active ? "visible" : "hidden");
    dot.setAttribute("cx", p.x(index));
    dot.setAttribute("cy", p.y(value));
    readout.replaceChildren(el("b", "", money(value, currency)), ` am ${day(date, true)}`);
    chart.setAttribute("aria-valuenow", index);
    chart.setAttribute("aria-valuetext", readout.textContent);
  }
  const follow = (event) => {
    const box = chart.getBoundingClientRect();
    select(Math.round(((event.clientX - box.left) / box.width) * last));
  };
  const release = () => select(last, false);
  chart.addEventListener("pointerdown", follow);
  chart.addEventListener("pointermove", follow);
  for (const name of ["pointerup", "pointercancel", "pointerleave", "blur"]) chart.addEventListener(name, release);
  chart.addEventListener("keydown", (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    select(index + step);
  });
  release();
  return chart;
}

/* ---------- Ansichten ---------- */

function stockCard(stock, etf) {
  const trend = trendOf(stock.history);
  const card = el("button", "card glass",
    el("div", "row",
      el("div", "", el("div", "name", etf ? stock.name.replace(/ UCITS\b.*$/, "") : stock.name), el("div", "ticker", `${stock.symbol} · ${stock.exchange}${olderDay(stock)}`)),
      el("div", "", el("div", "price", money(stock.price, stock.currency)), badge(stock.change))),
    stock.business ? el("p", "business", stock.business) : null,
    sparkline(stock.history),
    el("div", "range", el("span", "", "30 Tage"), el("span", "", percent(trend))));
  card.type = "button";
  card.setAttribute("aria-haspopup", "dialog");
  card.addEventListener("click", () => openSheet(stock, etf));
  return el("li", "", card);
}

function newsCard(item) {
  const headline = el("div", "headline", item.title);
  headline.lang = item.lang || "de";
  const tags = [CATEGORIES[item.category], REGIONS[item.region]].filter(Boolean);
  const others = item.others ? ` und ${item.others} weitere` : "";
  const card = el("a", "card glass",
    el("div", "tags", ...tags.map((tag) => el("span", "tag", tag))), headline,
    item.summary ? el("p", "summary", item.summary) : null,
    el("div", "source", `${item.source}${others} · ${ago(item.published)}${item.lang === "en" ? " · Englisch" : ""}`));
  card.href = /^https?:\/\//.test(item.url) ? item.url : "#";
  card.target = "_blank";
  card.rel = "noopener noreferrer";
  return el("li", "", card);
}

// Auswahlleiste. `onSelect` bekommt den gewählten Schlüssel.
function chipBar(label, options, selected, onSelect) {
  const bar = el("div", "chips", ...Object.entries(options).map(([key, text]) => {
    const chip = el("button", "chip glass", text);
    chip.type = "button";
    chip.setAttribute("aria-pressed", String(key === selected));
    chip.addEventListener("click", () => {
      for (const other of bar.children) other.setAttribute("aria-pressed", String(other === chip));
      chip.scrollIntoView({ inline: "center", block: "nearest" });
      onSelect(key);
    });
    return chip;
  }));
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", label);
  return bar;
}

function newsView(items) {
  const list = el("div");
  const inCategory = (key) => items.filter((item) => (item.category || "maerkte") === key);
  const fill = () => {
    const shown = newsFilter === "ueberblick"
      ? Object.entries(OVERVIEW).flatMap(([key, count]) => inCategory(key).slice(0, count))
      : inCategory(newsFilter);
    list.replaceChildren(shown.length
      ? el("ul", "list", ...shown.map(newsCard))
      : notice("Keine Meldungen", "In dieser Rubrik gibt es gerade nichts Neues."));
  };
  fill();
  return [chipBar("Rubrik", NEWS_FILTERS, newsFilter, (key) => { newsFilter = key; fill(); }), list];
}

function marketView(data) {
  const list = el("div");
  const fill = () => {
    const etf = kind === "etfs";
    const entries = data[kind] || [];
    if (!entries.length) {
      list.replaceChildren(notice("Keine Gewinner", etf
        ? "Im Moment liegt hier kein ETF im Plus, der groß genug für die Liste ist."
        : "Im Moment liegt hier keine Aktie im Plus, die groß genug für die Liste ist."));
      return;
    }
    const rules = etf ? data.etfFilter : data.filter;
    list.replaceChildren(
      el("ul", "list", ...entries.map((entry) => stockCard(entry, etf))),
      el("p", "footnote", (etf
        ? `Nur ETFs ab ${bigEuro(rules.minMarketCapEur)} Fondsvolumen, ohne gehebelte und gegenläufige Produkte. `
        : `Nur Aktien ab ${rules.minPriceEur} € Kurs und ${bigEuro(rules.minMarketCapEur)} Marktwert. `)
        + "Daten von Yahoo Finance, teils verzögert. Keine Anlageberatung."));
  };
  fill();
  return [chipBar("Art", KINDS, kind, (key) => { kind = key; fill(); }), list];
}

function openSheet(stock, etf) {
  const close = el("button", "close");
  close.type = "button";
  close.setAttribute("aria-label", "Schließen");
  close.append(svg("svg", { class: "icon" }, svg("use", { href: "#i-close" })));
  close.addEventListener("click", () => sheet.close());

  const name = el("h2", "", stock.name);
  name.id = "sheet-name";
  const readout = el("p", "readout");
  const holder = el("div");

  const about = el("div", "about");
  if (stock.about) {
    const text = el("p", "", stock.about);
    text.lang = stock.aboutLang;
    const english = stock.aboutLang === "en" ? ", englisch" : "";
    const source = el(stock.aboutUrl ? "a" : "span", "", `${stock.aboutSource}${english}`);
    if (/^https:\/\//.test(stock.aboutUrl || "")) {
      source.href = stock.aboutUrl;
      source.target = "_blank";
      source.rel = "noopener noreferrer";
    }
    about.append(text, el("p", "about-source", "Quelle: ", source));
  }

  if (stock.holdings) {
    about.append(
      el("h3", "", "Größte Positionen"),
      el("dl", "facts holdings", ...stock.holdings.map(([company, share]) =>
        el("div", "", el("dt", "", company), el("dd", "", `${share.toLocaleString("de-DE")}\u00a0%`)))));
  }

  const facts = el("dl", "facts");
  const fact = (term, value) => facts.append(el("div", "", el("dt", "", term), el("dd", "", value)));
  fact("Veränderung 30 Tage", percent(trendOf(stock.history)));
  fact(etf ? "Fondsvolumen" : "Marktwert", bigEuro(stock.marketCapEur));
  if (stock.volume) fact(etf ? "Gehandelte Anteile" : "Gehandelte Aktien", stock.volume.toLocaleString("de-DE"));
  if (stock.country) fact("Firmensitz", stock.country);
  fact("Börse", stock.exchange);
  fact("Kurs vom", dateTime(stock.quoteTime));

  const table = el("table", "", ...stock.history.toReversed().map(([date, value]) => {
    const head = el("th", "", day(date, true));
    head.scope = "row";
    return el("tr", "", head, el("td", "", money(value, stock.currency)));
  }));

  sheet.replaceChildren(...[
    el("div", "row", el("div", "", name, el("p", "ticker", stock.symbol)), close),
    el("div", "hero", el("strong", "", money(stock.price, stock.currency)), badge(stock.change)),
    // Der Kurztext sagt dasselbe wie die Zeile auf der Karte, nur genauer.
    stock.business && !stock.about ? el("p", "business", stock.business) : null,
    about, readout, holder, facts,
    el("details", "", el("summary", "", "Alle Tageskurse"), table)].filter(Boolean));
  sheet.showModal();
  sheet.scrollTop = 0;
  holder.append(bigChart(stock, readout, Math.max(200, holder.clientWidth)));
}

sheet.addEventListener("click", (event) => {
  if (event.target === sheet) sheet.close(); // Tipp neben die Ansicht
});

function notice(title, text, withRetry) {
  const box = el("div", "notice glass", el("p", "", title), el("p", "muted", text));
  if (withRetry) {
    const button = el("button", "", "Erneut laden");
    button.type = "button";
    button.addEventListener("click", () => load(current, true));
    box.append(button);
  }
  return box;
}

function render(tab) {
  const { data } = loaded[tab];
  $("#updated").textContent = `${navigator.onLine ? "Stand" : "Offline, Stand"}: ${dateTime(data.updated)}`;

  if (tab === "news") {
    content.replaceChildren(...newsView(data.items));
    return;
  }
  content.replaceChildren(...marketView(data));
}

async function load(tab, force) {
  const known = loaded[tab];
  if (known) render(tab);
  if (known && !force && Date.now() - known.at < REFRESH_AFTER_MS) return;
  if (!known) {
    $("#updated").textContent = "Wird geladen";
    content.replaceChildren(el("div", "list", ...[1, 2, 3].map(() => el("div", "card glass skeleton"))));
  }
  try {
    const response = await fetch(`data/${tab}.json`, { cache: "no-cache" });
    if (response.status === 404) throw new Error("missing");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const changed = !known || known.data.updated !== data.updated;
    loaded[tab] = { data, at: Date.now() };
    if (tab === current && changed) render(tab);
  } catch (error) {
    if (tab !== current || known) return; // alter Stand bleibt sichtbar
    const missing = error.message === "missing";
    $("#updated").textContent = missing ? "Noch keine Daten" : "Nicht geladen";
    content.replaceChildren(missing
      ? notice("Hier fehlen noch Daten", "Der erste Abruf auf GitHub muss einmal erfolgreich durchlaufen.", true)
      : notice("Die Daten ließen sich nicht laden", "Prüfe deine Internetverbindung.", true));
  }
}

function show(tab) {
  const same = tab === current;
  current = tab;
  store.set("tab", tab);
  $("#title").textContent = TITLES[tab];
  for (const button of document.querySelectorAll("[data-tab]")) {
    if (button.dataset.tab === tab) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  scrollTo({ top: 0, behavior: same ? "smooth" : "instant" });
  load(tab, same); // erneuter Tipp auf den aktiven Tab lädt neu
}

$(".dock").addEventListener("click", (event) => {
  const button = event.target.closest("[data-tab]");
  if (button) show(button.dataset.tab);
});

/* ---------- Hell und dunkel ---------- */

const systemLight = matchMedia("(prefers-color-scheme: light)");

function applyTheme() {
  const saved = store.get("theme");
  const light = saved ? saved === "light" : systemLight.matches;
  document.documentElement.dataset.theme = light ? "light" : "dark";
  $('meta[name="theme-color"]').content = light ? "#F4F4F5" : "#09090B";
  $("#theme").setAttribute("aria-checked", String(light));
}

$("#theme").addEventListener("click", () => {
  const light = document.documentElement.dataset.theme !== "light";
  // Entspricht die Wahl dem System, folgt die App wieder der iPhone-Einstellung.
  if (light === systemLight.matches) store.remove("theme");
  else store.set("theme", light ? "light" : "dark");
  applyTheme();
});
systemLight.addEventListener("change", applyTheme);

/* ---------- Start ---------- */

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) load(current);
});
addEventListener("online", () => load(current, true));

applyTheme();
const savedTab = store.get("tab");
show(Object.hasOwn(TITLES, savedTab ?? "") ? savedTab : "deutschland");

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
