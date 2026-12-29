/* Eighteen: the data model. Everything stays in this browser (localStorage).
   There is no DOM code here, so tests can drive it with a fake clock and fake storage.

   One list of tasks feeds every tab:
     All tasks       every task, by category, with status and completion time
     Next 18 hours   tasks with planned = true, in the order you set
     Matrix          tasks placed by urgent / important (Eisenhower)
   3·6·9 goals are kept separately in s.goals. */
(function (root) {
  "use strict";

  const KEY = "eighteen.v2";
  const H = 3600e3;
  const WINDOW = 18 * H;      // the day you plan: eighteen hours from waking
  const BLOCK = 6 * H;        // three blocks of six
  const OPEN_FOR = 24 * H;    // a day you forget to end stays open this long
  const MAX_EARLY = 12 * H;   // "I woke at…" can go back at most this far

  // Starting categories. You can add, rename, recolour, reorder and delete them.
  const DEFAULT_CATEGORIES = ["Personal USA", "Personal India", "Family USA", "Family India",
    "Work", "Finance India", "Finance USA", "Others"];
  const COLORS = 12;   // colour classes c0…c11 in app.css
  const STATUSES = { todo: "To do", doing: "In progress", hold: "On hold", done: "Done" };
  const QUADRANTS = {
    do: { urgent: true, important: true },
    schedule: { urgent: false, important: true },
    delegate: { urgent: true, important: false },
    eliminate: { urgent: false, important: false },
  };
  const SLOTS = { morning: 3, afternoon: 6, night: 9 };   // writings per part of the day
  const CYCLES = [21, 33, 45];

  /* ---------- storage ---------- */

  function blank() {
    return {
      version: 2,
      categories: DEFAULT_CATEGORIES.map((name, i) => ({ id: "cat" + i, name: name, color: i })),
      tasks: [], days: [], goals: [],
    };
  }

  function valid(s) {
    return !!s && s.version === 2 && Array.isArray(s.tasks) && Array.isArray(s.days) && Array.isArray(s.goals) &&
      (s.categories === undefined || Array.isArray(s.categories)) &&
      s.tasks.every(t => t && typeof t.id === "string" && typeof t.title === "string");
  }

  // Brings older saved data up to date and makes sure every task points at a real category.
  function normalize(s) {
    if (!Array.isArray(s.categories)) {
      // The first version kept the category name on each task.
      s.categories = blank().categories;
      s.tasks.forEach(t => {
        const c = byName(s, t.category) || (clean(t.category) && addCategory(s, t.category, 0));
        if (c) t.category = c.id;
      });
    }
    s.categories = s.categories.filter(c => c && typeof c.id === "string" && clean(c.name));
    if (!s.categories.length) s.categories = blank().categories;
    s.tasks.forEach(t => { if (!category(s, t.category)) t.category = fallback(s).id; });
    return s;
  }

  function load(storage) {
    try {
      const s = JSON.parse(storage.getItem(KEY));
      if (valid(s)) return normalize(s);
    } catch (e) { /* start fresh */ }
    return blank();
  }

  function save(storage, s) { storage.setItem(KEY, JSON.stringify(s)); }

  function exportJSON(s) { return JSON.stringify(s, null, 2); }
  function importJSON(text) {
    const s = JSON.parse(text);
    if (!valid(s)) throw new Error("This file is not an Eighteen backup.");
    return normalize(s);
  }

  /* ---------- helpers ---------- */

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function dateKey(ms) {
    const d = new Date(ms);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function isDate(v) { return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v); }
  function dayNumber(key) { const p = key.split("-").map(Number); return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 864e5); }
  function addDays(key, n) {
    const d = new Date((dayNumber(key) + n) * 864e5);
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  }
  function clean(text, max) { return String(text == null ? "" : text).replace(/\s+/g, " ").trim().slice(0, max || 200); }
  function flag(v) { return v === true || v === false ? v : null; }

  let seq = 0;
  function uid(now) { return now.toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 6); }

  /* ---------- categories ---------- */

  function category(s, id) { return s.categories.find(c => c.id === id) || null; }
  function byName(s, name) {
    const n = clean(name, 40).toLowerCase();
    return n ? s.categories.find(c => c.name.toLowerCase() === n) || null : null;
  }
  // Accepts a category id or a category name.
  function resolve(s, v) { return category(s, v) || byName(s, v); }
  // Where a task goes when its category is unknown: "Others" if it exists, else the last one.
  function fallback(s) { return byName(s, "Others") || s.categories[s.categories.length - 1]; }
  function categoryName(s, id) { const c = category(s, id); return c ? c.name : ""; }
  function usage(s, id) { return s.tasks.filter(t => t.category === id).length; }

  function addCategory(s, name, now) {
    const n = clean(name, 40);
    if (!n || byName(s, n)) return null;
    const taken = s.categories.map(c => c.color);
    let color = 0;
    while (color < COLORS && taken.indexOf(color) >= 0) color++;
    const c = { id: "cat" + uid(now || Date.now()), name: n, color: color < COLORS ? color : s.categories.length % COLORS };
    s.categories.push(c);
    return c;
  }

  function renameCategory(s, id, name) {
    const c = category(s, id), n = clean(name, 40);
    if (!c || !n) return null;
    const other = byName(s, n);
    if (other && other.id !== id) return null;
    c.name = n;
    return c;
  }

  function setCategoryColor(s, id, color) {
    const c = category(s, id);
    if (!c || !(color >= 0 && color < COLORS)) return null;
    c.color = Math.floor(color);
    return c;
  }

  function moveCategory(s, id, dir) {
    const i = s.categories.findIndex(c => c.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= s.categories.length) return null;
    const c = s.categories[i];
    s.categories[i] = s.categories[j];
    s.categories[j] = c;
    return c;
  }

  // Deletes a category. If tasks still use it, they move to `moveTo`.
  function removeCategory(s, id, moveTo) {
    const i = s.categories.findIndex(c => c.id === id);
    if (i < 0 || s.categories.length <= 1) return null;
    if (usage(s, id)) {
      if (!category(s, moveTo) || moveTo === id) return null;
      s.tasks.forEach(t => { if (t.category === id) t.category = moveTo; });
    }
    s.categories.splice(i, 1);
    return true;
  }

  /* ---------- tasks ---------- */

  function find(s, id) { return s.tasks.find(t => t.id === id) || null; }

  function addTask(s, f, now) {
    const title = clean(f.title);
    if (!title) return null;
    const t = {
      id: uid(now), title: title,
      category: (resolve(s, f.category) || fallback(s)).id,
      status: "todo", notes: "", due: isDate(f.due) ? f.due : "",
      urgent: flag(f.urgent), important: flag(f.important),
      createdAt: now, completedAt: null,
      planned: false, planOrder: 0, plannedOn: null,
      log: [],
    };
    s.tasks.push(t);
    if (f.planned) plan(s, t.id, true, now);
    return t;
  }

  // Marking a task Done stamps the date and time; leaving Done clears it.
  function setStatus(s, id, status, now) {
    const t = find(s, id);
    if (!t || !STATUSES[status]) return null;
    if (t.status === status) return t;
    t.status = status;
    t.completedAt = status === "done" ? now : null;
    return t;
  }

  function update(s, id, patch) {
    const t = find(s, id);
    if (!t) return null;
    if ("title" in patch) { if (!clean(patch.title)) return null; t.title = clean(patch.title); }
    if ("category" in patch) { const c = resolve(s, patch.category); if (!c) return null; t.category = c.id; }
    if ("due" in patch) t.due = isDate(patch.due) ? patch.due : "";
    if ("notes" in patch) t.notes = String(patch.notes || "").slice(0, 4000);
    return t;
  }

  function remove(s, id) {
    const i = s.tasks.findIndex(t => t.id === id);
    if (i < 0) return false;
    s.tasks.splice(i, 1);
    return true;
  }

  function logWork(s, id, text, now) {
    const t = find(s, id);
    if (!t || !clean(text, 500)) return null;
    t.log.push({ at: now, text: clean(text, 500) });
    return t;
  }

  function list(s, opts) {
    opts = opts || {};
    const q = clean(opts.q).toLowerCase();
    return s.tasks.filter(t =>
      (!opts.category || t.category === opts.category) &&
      (!opts.status || (opts.status === "open" ? t.status !== "done" : t.status === opts.status)) &&
      (!q || t.title.toLowerCase().indexOf(q) >= 0 || t.notes.toLowerCase().indexOf(q) >= 0));
  }

  function counts(s) {
    const c = {};
    s.categories.forEach(k => { c[k.id] = { open: 0, done: 0 }; });
    s.tasks.forEach(t => { if (c[t.category]) c[t.category][t.status === "done" ? "done" : "open"]++; });
    return c;
  }

  /* ---------- the next 18 hours ---------- */

  function plan(s, id, on, now) {
    const t = find(s, id);
    if (!t) return null;
    if (on && !t.planned) {
      t.planOrder = s.tasks.reduce((m, o) => (o.planned ? Math.max(m, o.planOrder) : m), 0) + 1;
      t.plannedOn = dateKey(now);
    }
    t.planned = !!on;
    return t;
  }

  // Open tasks first in your order, finished ones underneath.
  function planned(s) {
    return s.tasks.filter(t => t.planned)
      .sort((a, b) => (a.status === "done") - (b.status === "done") || a.planOrder - b.planOrder);
  }

  function movePlanned(s, id, dir) {
    const open = planned(s).filter(t => t.status !== "done");
    const i = open.findIndex(t => t.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= open.length) return null;
    const o = open[i].planOrder;
    open[i].planOrder = open[j].planOrder;
    open[j].planOrder = o;
    return open[i];
  }

  function latestDay(s) { return s.days[s.days.length - 1] || null; }

  function active(s, now) {
    const d = latestDay(s);
    return d && !d.endedAt && now - d.wokeAt < OPEN_FOR ? d : null;
  }

  // What the Next 18 hours tab shows: "morning", "day" or "rest".
  function phase(s, now) {
    if (active(s, now)) return "day";
    const d = latestDay(s);
    return d && d.endedAt && d.date === dateKey(now) ? "rest" : "morning";
  }

  function wake(s, now, wokeAt, mirror) {
    wokeAt = Math.max(Math.min(wokeAt || now, now), now - MAX_EARLY);
    const prev = latestDay(s);
    if (prev && !prev.endedAt) prev.endedAt = Math.min(now, prev.wokeAt + WINDOW);
    // Finished work leaves the 18-hour list; unfinished work stays and shows as carried over.
    s.tasks.forEach(t => { if (t.planned && t.status === "done") t.planned = false; });
    const key = dateKey(wokeAt);
    let d = s.days.find(x => x.date === key);
    if (d) { d.endedAt = null; return d; }
    d = { date: key, wokeAt: wokeAt, mirror: mirror === "no" ? "no" : "yes", intention: "", endedAt: null, note: "" };
    s.days.push(d);
    s.days.sort((a, b) => a.wokeAt - b.wokeAt);
    return d;
  }

  function endDay(s, day, now, note) {
    day.endedAt = now;
    day.note = clean(note, 500);
    return day;
  }

  function reopen(day) { day.endedAt = null; return day; }
  function setIntention(day, text) { day.intention = clean(text, 160); }
  function carried(t, day) { return !!(t.plannedOn && day && t.plannedOn < day.date); }

  function windowInfo(day, now) {
    const start = day.wokeAt;
    const elapsed = Math.max(0, now - start);
    return {
      start: start, end: start + WINDOW, elapsed: elapsed,
      remaining: Math.max(0, start + WINDOW - now),
      fraction: Math.min(1, elapsed / WINDOW),
      block: Math.min(3, Math.floor(elapsed / BLOCK)),   // 0, 1, 2, or 3 once the window is over
    };
  }

  // Latest days in a row answered "no" at the morning mirror.
  function noRun(s) {
    let n = 0;
    for (let i = s.days.length - 1; i >= 0 && s.days[i].mirror === "no"; i--) n++;
    return n;
  }

  /* ---------- Eisenhower matrix ---------- */

  function quadrant(t) {
    if (t.urgent === null || t.important === null || t.urgent === undefined || t.important === undefined) return null;
    return t.important ? (t.urgent ? "do" : "schedule") : (t.urgent ? "delegate" : "eliminate");
  }

  function setQuadrant(s, id, q) {
    const t = find(s, id);
    if (!t) return null;
    if (q === null) { t.urgent = null; t.important = null; return t; }
    if (!QUADRANTS[q]) return null;
    t.urgent = QUADRANTS[q].urgent;
    t.important = QUADRANTS[q].important;
    return t;
  }

  /* ---------- 3·6·9 goals ---------- */

  function addGoal(s, f, now) {
    const text = clean(f.text, 240);
    if (!text) return null;
    const g = {
      id: uid(now), text: text, why: clean(f.why, 400),
      cycle: CYCLES.indexOf(+f.cycle) >= 0 ? +f.cycle : 33,
      startDate: dateKey(now), target: isDate(f.target) ? f.target : "",
      log: {}, createdAt: now, achievedAt: null,
    };
    s.goals.push(g);
    return g;
  }

  function goal(s, id) { return s.goals.find(g => g.id === id) || null; }
  function slotAt(now) { const h = new Date(now).getHours(); return h < 12 ? "morning" : h < 17 ? "afternoon" : "night"; }
  function goalDay(g, key) { return g.log[key] || { morning: 0, afternoon: 0, night: 0 }; }
  function dayComplete(g, key) { const d = goalDay(g, key); return Object.keys(SLOTS).every(k => d[k] >= SLOTS[k]); }

  // Tapping mark i fills up to it; tapping the last filled mark clears it.
  function tap(s, id, key, slot, i) {
    const g = goal(s, id);
    if (!g || !SLOTS[slot] || i < 0 || i >= SLOTS[slot]) return null;
    const d = Object.assign({}, goalDay(g, key));
    d[slot] = d[slot] === i + 1 ? i : i + 1;
    g.log[key] = d;
    return g;
  }

  // One written affirmation counts toward the current part of the day.
  function write(s, id, now) {
    const g = goal(s, id);
    if (!g) return null;
    const key = dateKey(now), slot = slotAt(now);
    const d = Object.assign({}, goalDay(g, key));
    if (d[slot] >= SLOTS[slot]) return null;
    d[slot]++;
    g.log[key] = d;
    return slot;
  }

  function progress(g, now) {
    const today = dateKey(now);
    const dayN = dayNumber(today) - dayNumber(g.startDate) + 1;   // today is day N of the cycle
    const cells = [];
    let done = 0;
    for (let i = 0; i < g.cycle; i++) {
      const key = addDays(g.startDate, i);
      const d = goalDay(g, key);
      const full = dayComplete(g, key);
      if (full) done++;
      const some = d.morning + d.afternoon + d.night > 0;
      cells.push({ key: key, state: key > today ? "future" : full ? "full" : key === today ? "today" : some ? "part" : "miss" });
    }
    let streak = 0;
    for (let k = dayComplete(g, today) ? today : addDays(today, -1); k >= g.startDate && dayComplete(g, k); k = addDays(k, -1)) streak++;
    return { day: Math.max(1, Math.min(dayN, g.cycle)), over: dayN > g.cycle, done: done, streak: streak, cells: cells };
  }

  function restartGoal(s, id, now) {
    const g = goal(s, id);
    if (!g) return null;
    g.startDate = dateKey(now);
    g.log = {};
    return g;
  }

  function achieveGoal(s, id, on, now) {
    const g = goal(s, id);
    if (!g) return null;
    g.achievedAt = on ? now : null;
    return g;
  }

  function removeGoal(s, id) {
    const i = s.goals.findIndex(g => g.id === id);
    if (i < 0) return false;
    s.goals.splice(i, 1);
    return true;
  }

  root.Store = {
    KEY, WINDOW, BLOCK, DEFAULT_CATEGORIES, COLORS, STATUSES, QUADRANTS, SLOTS, CYCLES,
    blank, valid, normalize, load, save, exportJSON, importJSON, dateKey, addDays,
    category, byName, resolve, categoryName, usage, addCategory, renameCategory, setCategoryColor, moveCategory, removeCategory,
    find, addTask, setStatus, update, remove, logWork, list, counts,
    plan, planned, movePlanned, latestDay, active, phase, wake, endDay, reopen, setIntention, carried, windowInfo, noRun,
    quadrant, setQuadrant,
    addGoal, goal, slotAt, goalDay, dayComplete, tap, write, progress, restartGoal, achieveGoal, removeGoal,
  };
})(typeof window !== "undefined" ? window : globalThis);
