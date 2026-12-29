/* Eighteen: the interface. Draws each tab from the store and re-draws after every change. */
(function () {
  "use strict";

  const S = window.Store;
  const app = document.getElementById("app");
  const toastEl = document.getElementById("toast");
  const tabButtons = Array.from(document.querySelectorAll("[data-tab]"));

  let state = S.load(localStorage);
  let tab = localStorage.getItem("eighteen.tab") || "today";
  let lastPhase = null;
  const ui = {
    cat: "", status: "open", q: "",          // All tasks filters
    addCat: localStorage.getItem("eighteen.addCat") || "",   // last category used to add (id)
    editCats: false, deleting: null,         // category editor
    open: new Set(),                         // expanded task rows
    picker: false, pickCat: "",              // Next 18 hours: add-from-list panel
    editIntention: false, ending: false,
    matrixCat: "",
  };
  let refocus = null;

  const TABS = ["tasks", "today", "matrix", "goals", "settings"];
  if (TABS.indexOf(tab) < 0) tab = "today";

  /* ---------- small helpers ---------- */

  function now() { return Date.now(); }

  function h(tag, props) {
    const el = document.createElement(tag);
    for (const k in props || {}) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else if (k === "value") el.value = v;
      else if (k === "checked") el.checked = !!v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    append(el, Array.prototype.slice.call(arguments, 2));
    return el;
  }
  function append(el, kids) {
    kids.forEach(c => {
      if (c == null || c === false) return;
      if (Array.isArray(c)) append(el, c);
      else el.append(c.nodeType ? c : document.createTextNode(String(c)));
    });
  }
  const NS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs) {
    const el = document.createElementNS(NS, tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    Array.prototype.slice.call(arguments, 2).forEach(c => el.append(c.nodeType ? c : document.createTextNode(c)));
    return el;
  }

  function dur(ms) {
    const m = Math.max(0, Math.round(ms / 60000)), hh = Math.floor(m / 60), mm = m % 60;
    return hh ? hh + "h " + String(mm).padStart(2, "0") + "m" : mm + "m";
  }
  function clock(ms) { return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }
  function stamp(ms) {
    return new Date(ms).toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }
  function keyDate(key) { const p = key.split("-").map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function shortDate(key) { return keyDate(key).toLocaleDateString([], { day: "numeric", month: "short" }); }
  function longDate(key) { return keyDate(key).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" }); }
  function hhmm(ms) { const d = new Date(ms); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); }

  let toastTimer = 0;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
  }

  function commit() {
    try { S.save(localStorage, state); }
    catch (e) { toast("Couldn't save. Is this browser's storage full or blocked?"); }
    render();
  }

  // Runs a store change; a null result means it couldn't be done.
  function act(fn, failMsg) {
    return function (e) {
      if (e && e.preventDefault && e.type === "submit") e.preventDefault();
      if (fn(e) === null && failMsg) { toast(failMsg); return; }
      commit();
    };
  }

  function go(t) {
    tab = t;
    localStorage.setItem("eighteen.tab", t);
    render();
    window.scrollTo(0, 0);
  }
  tabButtons.forEach(b => b.addEventListener("click", () => go(b.dataset.tab)));

  /* ---------- labels ---------- */

  const Q = {
    do: { name: "Do first", sub: "Urgent and important", hint: "Do these today. Good candidates for your next 18 hours." },
    schedule: { name: "Schedule", sub: "Important, not urgent", hint: "Where real progress lives. Give each one a date." },
    delegate: { name: "Delegate", sub: "Urgent, not important", hint: "Can someone else do it, or can it be done quickly?" },
    eliminate: { name: "Eliminate", sub: "Neither urgent nor important", hint: "Drop these, or keep them for spare minutes." },
  };
  const QORDER = ["do", "schedule", "delegate", "eliminate"];
  const BLOCKS = [
    { n: "I", name: "Deep work", hint: "Your first three tasks, while your mind is fresh." },
    { n: "II", name: "Momentum", hint: "Keep moving down the list." },
    { n: "III", name: "Wrap up", hint: "Quick wins, then end the day." },
  ];
  const SLOT_NAME = { morning: "Morning", afternoon: "Afternoon", night: "Night" };
  const STATUS_RANK = { doing: 0, todo: 1, hold: 2, done: 3 };

  /* ---------- render ---------- */

  function render() {
    const t = now();
    // Forget filters that point at a category that no longer exists.
    ["cat", "pickCat", "matrixCat"].forEach(k => { if (ui[k] && !S.category(state, ui[k])) ui[k] = ""; });
    if (ui.deleting && !S.category(state, ui.deleting)) ui.deleting = null;
    const view = tab === "tasks" ? Tasks(t) : tab === "matrix" ? Matrix() : tab === "goals" ? Goals(t)
      : tab === "settings" ? Settings() : Today(t);
    app.replaceChildren(view);
    tabButtons.forEach(b => {
      const on = b.dataset.tab === tab;
      b.setAttribute("aria-selected", String(on));
      b.classList.toggle("on", on);
    });
    if (refocus) {
      const el = app.querySelector(refocus);
      refocus = null;
      if (el) {
        el.focus();
        if (el.setSelectionRange && el.type === "text") el.setSelectionRange(el.value.length, el.value.length);
      }
    }
  }

  /* ========== 1. All tasks ========== */

  function Tasks(t) {
    const counts = S.counts(state);
    const open = state.tasks.filter(x => x.status !== "done").length;
    const tasks = S.list(state, { category: ui.cat, status: ui.status, q: ui.q });
    const groups = state.categories.filter(c => !ui.cat || c.id === ui.cat)
      .map(c => ({ c: c, items: sortTasks(tasks.filter(x => x.category === c.id)) }))
      .filter(g => g.items.length);

    return h("section", { class: "page" },
      h("div", { class: "page-head" },
        h("h1", {}, "All tasks"),
        h("p", { class: "lede" }, plural(open, "open task") + " · " + (state.tasks.length - open) + " done")),
      AddTask(),
      h("div", { class: "filters" },
        h("div", { class: "chips", role: "group", "aria-label": "Category" },
          Chip("All", "", open),
          state.categories.map(c => Chip(c.name, c.id, counts[c.id].open)),
          h("button", {
            type: "button", class: "chip edit-cats" + (ui.editCats ? " on" : ""), "aria-expanded": String(ui.editCats),
            onclick: () => { ui.editCats = !ui.editCats; ui.deleting = null; render(); },
          }, ui.editCats ? "Done editing" : "✎ Edit categories")),
        ui.editCats ? CategoryEditor() : null,
        h("div", { class: "filter-row" },
          h("label", { class: "field-inline" }, "Show ",
            h("select", { onchange: e => { ui.status = e.target.value; render(); } },
              [["open", "Open"], ["", "Everything"]].concat(Object.keys(S.STATUSES).map(k => [k, S.STATUSES[k]]))
                .map(o => h("option", { value: o[0], selected: ui.status === o[0] }, o[1])))),
          h("input", {
            type: "search", class: "search", placeholder: "Search tasks and notes", value: ui.q, "data-focus": "search",
            "aria-label": "Search tasks",
            oninput: e => { ui.q = e.target.value; refocus = "[data-focus=search]"; render(); },
          }))),
      groups.length
        ? groups.map(g => h("section", { class: "group" },
            h("h2", { class: "group-head" }, h("span", { class: "cat-dot " + catClass(g.c.id) }), g.c.name,
              h("span", { class: "group-count" }, g.items.length)),
            h("ul", { class: "tasks" }, g.items.map(x => TaskRow(x, "tasks", t)))))
        : Empty(state.tasks.length ? "Nothing matches these filters." : "Your list is empty. Add your first task above."));
  }

  function Chip(label, value, n) {
    return h("button", {
      type: "button", class: "chip" + (ui.cat === value ? " on" : ""), "aria-pressed": String(ui.cat === value),
      onclick: () => { ui.cat = value; render(); },
    }, value ? h("span", { class: "cat-dot " + catClass(value) }) : null, label, n ? h("span", { class: "chip-n" }, n) : null);
  }

  /* ---------- categories ---------- */

  function catClass(id) { const c = S.category(state, id); return "c" + (c ? c.color : 0); }
  function CatTag(id) { return h("span", { class: "tag" }, h("span", { class: "cat-dot " + catClass(id) }), S.categoryName(state, id)); }
  function catOptions(selected, allLabel) {
    return [allLabel ? h("option", { value: "" }, allLabel) : null,
      state.categories.map(c => h("option", { value: c.id, selected: c.id === selected }, c.name))];
  }
  // The category new tasks go into: the one you used last, or the first.
  function defaultCat() { const c = S.resolve(state, ui.addCat); return c ? c.id : state.categories[0].id; }
  function rememberCat(id) { ui.addCat = id; localStorage.setItem("eighteen.addCat", id); }

  function CategoryEditor() {
    const name = h("input", { type: "text", maxlength: "40", placeholder: "New category, e.g. Health or Side project", "aria-label": "New category name", "data-focus": "new-cat", autocomplete: "off" });
    const last = state.categories.length - 1;
    return h("div", { class: "cat-editor card" },
      h("h2", {}, "Categories"),
      h("p", { class: "fine" }, "Rename, recolour, reorder or delete. Click a colour dot to change it. Renaming keeps every task in place."),
      h("ul", { class: "cat-list" }, state.categories.map((c, i) => {
        const n = S.usage(state, c.id);
        const row = h("li", { class: "cat-row" },
          h("button", {
            type: "button", class: "swatch cat-dot " + catClass(c.id), title: "Change colour", "aria-label": "Change colour of " + c.name,
            onclick: act(() => S.setCategoryColor(state, c.id, (c.color + 1) % S.COLORS)),
          }),
          h("input", {
            type: "text", maxlength: "40", value: c.name, "aria-label": "Name of category " + (i + 1),
            onchange: e => act(() => S.renameCategory(state, c.id, e.target.value), "That name is empty or already used.")(),
          }),
          h("span", { class: "cat-n" }, plural(n, "task")),
          h("button", { type: "button", class: "icon", "aria-label": "Move " + c.name + " up", disabled: i === 0, onclick: act(() => S.moveCategory(state, c.id, -1)) }, "↑"),
          h("button", { type: "button", class: "icon", "aria-label": "Move " + c.name + " down", disabled: i === last, onclick: act(() => S.moveCategory(state, c.id, 1)) }, "↓"),
          h("button", {
            type: "button", class: "icon danger", "aria-label": "Delete " + c.name, title: "Delete", disabled: last === 0,
            onclick: () => {
              if (n) { ui.deleting = c.id; render(); return; }
              if (confirm("Delete the category “" + c.name + "”?")) act(() => S.removeCategory(state, c.id))();
            },
          }, "✕"));
        if (ui.deleting !== c.id) return row;
        const target = h("select", { "aria-label": "Move its tasks to" },
          state.categories.filter(o => o.id !== c.id).map(o => h("option", { value: o.id }, o.name)));
        row.append(h("div", { class: "cat-delete" },
          "Move its " + plural(n, "task") + " to ", target,
          h("button", { type: "button", class: "btn small danger", onclick: act(() => S.removeCategory(state, c.id, target.value), "Couldn't delete that category.") }, "Delete " + c.name),
          h("button", { type: "button", class: "btn small", onclick: () => { ui.deleting = null; render(); } }, "Cancel")));
        return row;
      })),
      h("form", {
        class: "cat-add",
        onsubmit: act(() => { refocus = "[data-focus=new-cat]"; return S.addCategory(state, name.value, now()); }, "Type a new name (it can't match an existing one)."),
      }, name, h("button", { type: "submit", class: "btn primary" }, "Add category")));
  }

  function sortTasks(list) {
    return list.slice().sort((a, b) =>
      STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
      (a.status === "done" ? b.completedAt - a.completedAt : 0) ||
      (a.due || "9999").localeCompare(b.due || "9999") ||
      a.createdAt - b.createdAt);
  }

  function AddTask() {
    const title = h("input", { type: "text", maxlength: "200", placeholder: "What needs doing?", "aria-label": "New task", "data-focus": "add", autocomplete: "off" });
    const cat = h("select", { "aria-label": "Category", onchange: e => rememberCat(e.target.value) }, catOptions(ui.cat || defaultCat()));
    const due = h("input", { type: "date", "aria-label": "Due date (optional)", title: "Due date (optional)" });
    const plan = h("input", { type: "checkbox" });
    return h("form", {
      class: "add-task card",
      onsubmit: act(() => {
        const r = S.addTask(state, { title: title.value, category: cat.value, due: due.value, planned: plan.checked }, now());
        if (r) { refocus = "[data-focus=add]"; toast("Added to " + S.categoryName(state, r.category) + (r.planned ? " and your next 18 hours" : "")); }
        return r;
      }, "Type a task first."),
    },
      title,
      h("div", { class: "add-opts" }, cat, due,
        h("label", { class: "check-label" }, plan, "Next 18 hours"),
        h("button", { class: "btn primary", type: "submit" }, "Add")));
  }

  /* ---------- one task, used on several tabs ---------- */

  function TaskRow(task, where, t, extra) {
    const isOpen = ui.open.has(task.id);
    const q = S.quadrant(task);
    const day = S.active(state, t);
    const overdue = task.due && task.status !== "done" && task.due < S.dateKey(t);
    const done = task.status === "done";

    return h("li", { class: "task st-" + task.status + (isOpen ? " open" : "") },
      h("div", { class: "row" },
        extra && extra.lead,
        h("button", {
          type: "button", class: "check", "aria-pressed": String(done),
          "aria-label": done ? "Mark " + task.title + " not done" : "Mark " + task.title + " done",
          onclick: act(() => S.setStatus(state, task.id, done ? "todo" : "done", now())),
        }),
        h("div", { class: "main" },
          h("button", {
            type: "button", class: "title", "aria-expanded": String(isOpen),
            onclick: () => { isOpen ? ui.open.delete(task.id) : ui.open.add(task.id); render(); },
          }, task.title),
          h("div", { class: "meta" },
            where !== "tasks" ? CatTag(task.category) : null,
            where === "today" && S.carried(task, day) ? h("span", { class: "tag carried" }, "From " + shortDate(task.plannedOn)) : null,
            q ? h("span", { class: "tag q-" + q }, Q[q].name) : null,
            task.due && !done ? h("span", { class: "tag" + (overdue ? " overdue" : "") }, (overdue ? "Overdue · " : "Due ") + shortDate(task.due)) : null,
            done && task.completedAt ? h("span", { class: "tag done-at" }, "Completed " + stamp(task.completedAt)) : null,
            task.log.length ? h("span", { class: "tag" }, plural(task.log.length, "note")) : null)),
        h("select", {
          class: "status-select st-" + task.status, "aria-label": "Status of " + task.title,
          onchange: e => act(() => S.setStatus(state, task.id, e.target.value, now()))(),
        }, Object.keys(S.STATUSES).map(k => h("option", { value: k, selected: k === task.status }, S.STATUSES[k]))),
        where === "today" ? null : h("button", {
          type: "button", class: "plan-btn" + (task.planned ? " on" : ""), "aria-pressed": String(task.planned),
          title: task.planned ? "In your next 18 hours: click to take it out" : "Add to your next 18 hours",
          onclick: act(() => { const r = S.plan(state, task.id, !task.planned, now()); toast(task.planned ? "Added to your next 18 hours" : "Back in the list only"); return r; }),
        }, task.planned ? "✓ 18h" : "+ 18h"),
        extra && extra.tail),
      isOpen ? Detail(task) : null);
  }

  function Detail(task) {
    const logInput = h("input", { type: "text", maxlength: "500", placeholder: "What did you get done? (Enter to save)", "data-focus": "log-" + task.id, "aria-label": "Progress note" });
    return h("div", { class: "detail" },
      h("div", { class: "detail-grid" },
        h("label", {}, "Title",
          h("input", { type: "text", value: task.title, maxlength: "200", onchange: e => act(() => S.update(state, task.id, { title: e.target.value }), "A task needs a title.")() })),
        h("label", {}, "Category",
          h("select", { onchange: e => act(() => S.update(state, task.id, { category: e.target.value }))() },
            catOptions(task.category))),
        h("label", {}, "Due",
          h("input", { type: "date", value: task.due, onchange: e => act(() => S.update(state, task.id, { due: e.target.value }))() })),
        h("label", {}, "Matrix",
          h("select", { onchange: e => act(() => S.setQuadrant(state, task.id, e.target.value || null))() },
            h("option", { value: "", selected: !S.quadrant(task) }, "Not sorted"),
            QORDER.map(k => h("option", { value: k, selected: S.quadrant(task) === k }, Q[k].name + " · " + Q[k].sub))))),
      h("label", { class: "notes" }, "Notes",
        h("textarea", { rows: "2", value: task.notes, placeholder: "Details, links, phone numbers…", onchange: e => act(() => S.update(state, task.id, { notes: e.target.value }))() })),
      h("div", { class: "log" },
        h("h3", {}, "Work done"),
        task.log.length
          ? h("ol", {}, task.log.slice().reverse().map(l => h("li", {}, h("time", {}, stamp(l.at)), l.text)))
          : null,
        h("form", {
          onsubmit: act(() => { refocus = "[data-focus=log-" + task.id + "]"; return S.logWork(state, task.id, logInput.value, now()); }, "Write a note first."),
        }, logInput)),
      h("p", { class: "fine" },
        "Created " + stamp(task.createdAt),
        task.completedAt ? " · Completed " + stamp(task.completedAt) : "",
        " · ",
        h("button", {
          type: "button", class: "link danger",
          onclick: () => { if (confirm("Delete “" + task.title + "”? This can't be undone.")) { S.remove(state, task.id); ui.open.delete(task.id); commit(); } },
        }, "Delete task")));
  }

  function Empty(msg) { return h("p", { class: "empty" }, msg); }

  /* ========== 2. Next 18 hours ========== */

  function Today(t) {
    const ph = S.phase(state, t);
    lastPhase = ph;
    if (ph === "morning") return Morning(t);
    if (ph === "rest") return Rest(t);
    const day = S.active(state, t);
    return ui.ending ? EndDay(day, t) : Day(day, t);
  }

  function Morning(t) {
    const hr = new Date(t).getHours();
    const greet = hr < 5 ? "You're up early" : hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
    const noRun = S.noRun(state);
    const woke = h("input", { type: "time", value: hhmm(t), "aria-label": "When did you wake up?" });
    const start = answer => () => {
      S.wake(state, now(), wakeTime(woke.value, now()), answer);
      ui.editIntention = true;
      refocus = "[data-focus=intention]";
      commit();
    };
    const waiting = S.planned(state).filter(x => x.status !== "done").length;

    return h("section", { class: "page morning" },
      h("p", { class: "eyebrow" }, longDate(S.dateKey(t))),
      h("h1", { class: "big" }, greet + "."),
      h("p", { class: "lede" }, "Your next eighteen hours start when you're awake. Before you plan them, one question."),
      h("figure", { class: "mirror" },
        h("blockquote", {}, "“If today were the last day of my life, would I want to do what I am about to do today?”"),
        h("figcaption", {}, "Steve Jobs, Stanford commencement, 2005")),
      noRun >= 3 ? h("p", { class: "nudge" },
        "You've answered “no” " + noRun + " days in a row. Jobs said that when the answer is no for too many days in a row, something needs to change.") : null,
      h("div", { class: "answers" },
        h("button", { type: "button", class: "btn primary big-btn", onclick: start("yes") }, "Yes. Let's plan it"),
        h("button", { type: "button", class: "btn big-btn", onclick: start("no") }, "Not really. Plan anyway")),
      h("label", { class: "woke" }, "I woke up at ", woke),
      waiting ? h("p", { class: "fine" }, plural(waiting, "unfinished task") + " from your last plan will be waiting.") : null);
  }

  // "07:10" today, or yesterday if that time is still ahead of now.
  function wakeTime(v, t) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(v || "");
    if (!m) return t;
    const d = new Date(t);
    d.setHours(+m[1], +m[2], 0, 0);
    let w = d.getTime();
    if (w > t) w -= 864e5;
    return w;
  }

  function Day(day, t) {
    const w = S.windowInfo(day, t);
    const list = S.planned(state);
    const openList = list.filter(x => x.status !== "done");
    const doneList = list.filter(x => x.status === "done");

    return h("section", { class: "page today" },
      h("div", { class: "day-head card" },
        Ring(w),
        h("div", { class: "day-meta" },
          h("p", { class: "eyebrow" }, longDate(day.date) + " · woke " + clock(day.wokeAt)),
          Intention(day),
          Blocks(w))),
      h("div", { class: "section-head" },
        h("h2", {}, "Your plan"),
        h("p", { class: "fine" }, openList.length
          ? "Top to bottom, in the order you'll do them. The first three are your musts."
          : "Nothing planned yet. Pull tasks in from your list, or add new ones.")),
      openList.length ? h("ol", { class: "tasks plan" }, openList.map((x, i) => TaskRow(x, "today", t, {
        lead: h("span", { class: "rank" + (i < 3 ? " must" : "") }, i + 1),
        tail: h("span", { class: "order" },
          h("button", { type: "button", class: "icon", "aria-label": "Move up", disabled: i === 0, onclick: act(() => S.movePlanned(state, x.id, -1)) }, "↑"),
          h("button", { type: "button", class: "icon", "aria-label": "Move down", disabled: i === openList.length - 1, onclick: act(() => S.movePlanned(state, x.id, 1)) }, "↓"),
          h("button", { type: "button", class: "icon", title: "Back to All tasks only", "aria-label": "Take " + x.title + " out of the next 18 hours", onclick: act(() => S.plan(state, x.id, false, now())) }, "↩")),
      }))) : null,
      h("div", { class: "plan-tools" },
        QuickAdd(),
        h("button", { type: "button", class: "btn" + (ui.picker ? " on" : ""), "aria-expanded": String(ui.picker), onclick: () => { ui.picker = !ui.picker; render(); } },
          ui.picker ? "Close list" : "Add from All tasks")),
      ui.picker ? Picker() : null,
      doneList.length ? h("details", { class: "done-today", open: true },
        h("summary", {}, "Done in this plan (" + doneList.length + ")"),
        h("ul", { class: "tasks" }, doneList.map(x => TaskRow(x, "today", t)))) : null,
      h("div", { class: "end-row" },
        h("button", { type: "button", class: "btn", onclick: () => { ui.ending = true; render(); window.scrollTo(0, 0); } }, "End my day…")));
  }

  function QuickAdd() {
    const title = h("input", { type: "text", maxlength: "200", placeholder: "New task straight into today", "aria-label": "New task for the next 18 hours", "data-focus": "quick", autocomplete: "off" });
    const cat = h("select", { "aria-label": "Category", onchange: e => rememberCat(e.target.value) }, catOptions(defaultCat()));
    return h("form", {
      class: "quick-add",
      onsubmit: act(() => { refocus = "[data-focus=quick]"; return S.addTask(state, { title: title.value, category: cat.value, planned: true }, now()); }, "Type a task first."),
    }, title, cat, h("button", { type: "submit", class: "btn primary" }, "Add"));
  }

  function Picker() {
    const pool = state.tasks.filter(x => !x.planned && x.status !== "done" && (!ui.pickCat || x.category === ui.pickCat));
    const order = ["do", "schedule", null, "delegate", "eliminate"];
    const groups = order.map(k => ({ k: k, items: sortTasks(pool.filter(x => S.quadrant(x) === k)) })).filter(g => g.items.length);
    return h("div", { class: "picker card" },
      h("div", { class: "picker-head" },
        h("p", { class: "fine" }, "Open tasks not yet in today, “Do first” at the top."),
        h("select", { "aria-label": "Category", onchange: e => { ui.pickCat = e.target.value; render(); } },
          catOptions(ui.pickCat, "All categories"))),
      groups.length ? groups.map(g => h("div", { class: "pick-group" },
        h("h3", {}, g.k ? Q[g.k].name : "Not sorted in the matrix"),
        h("ul", {}, g.items.map(x => h("li", {},
          h("button", { type: "button", class: "pick", onclick: act(() => S.plan(state, x.id, true, now())) },
            h("span", { class: "plus" }, "+"), x.title,
            CatTag(x.category),
            x.due ? h("span", { class: "tag" }, "Due " + shortDate(x.due)) : null))))))
        : Empty("No open tasks left to add."));
  }

  function Intention(day) {
    if (ui.editIntention || !day.intention) {
      const input = h("input", { type: "text", maxlength: "160", value: day.intention, placeholder: "Today is a success if…", "data-focus": "intention", "aria-label": "Today's intention" });
      return h("form", {
        class: "intention-form",
        onsubmit: act(() => { S.setIntention(day, input.value); ui.editIntention = false; }),
      }, input, h("button", { type: "submit", class: "btn small" }, "Set"));
    }
    return h("button", { type: "button", class: "intention", title: "Change today's intention", onclick: () => { ui.editIntention = true; refocus = "[data-focus=intention]"; render(); } }, day.intention);
  }

  function Ring(w) {
    const r = 52, C = 2 * Math.PI * r;
    const over = w.remaining <= 0;
    const g = svg("svg", { viewBox: "0 0 120 120", class: "ring", role: "img", "aria-label": over ? "The 18 hours are over" : dur(w.remaining) + " left of 18 hours", "data-live": "ring" },
      svg("circle", { cx: 60, cy: 60, r: r, class: "ring-track" }),
      svg("circle", { cx: 60, cy: 60, r: r, class: "ring-fill", transform: "rotate(-90 60 60)", "stroke-dasharray": (C * w.fraction).toFixed(2) + " " + C.toFixed(2) }));
    [0, 120, 240].forEach(a => g.append(svg("line", { x1: 60, y1: 2, x2: 60, y2: 14, class: "ring-tick", transform: "rotate(" + a + " 60 60)" })));
    g.append(svg("text", { x: 60, y: over ? 62 : 60, class: "ring-big" }, over ? "18h done" : dur(w.remaining)));
    if (!over) g.append(svg("text", { x: 60, y: 76, class: "ring-small" }, "left of 18h"));
    return g;
  }

  function Blocks(w) {
    return h("ol", { class: "blocks", "data-live": "blocks" }, BLOCKS.map((b, i) => {
      const s = w.start + i * S.BLOCK;
      const st = w.block > i ? "past" : w.block === i ? "now" : "next";
      return h("li", { class: "block " + st },
        h("span", { class: "bn" }, b.n),
        h("span", { class: "bt" }, h("b", {}, b.name), " " + clock(s) + "–" + clock(s + S.BLOCK)),
        st === "now" ? h("span", { class: "bh" }, b.hint) : null);
    }));
  }

  function EndDay(day, t) {
    const list = S.planned(state);
    const done = list.filter(x => x.status === "done");
    const open = list.filter(x => x.status !== "done");
    const note = h("textarea", { rows: "3", placeholder: "What went well? What would you change tomorrow?", "aria-label": "Note for today" });
    return h("section", { class: "page" },
      h("p", { class: "eyebrow" }, longDate(day.date)),
      h("h1", {}, "End your day"),
      day.intention ? h("p", { class: "lede" }, "Your intention: “" + day.intention + "”") : null,
      h("div", { class: "stats" },
        Stat(done.length, "done from your plan"),
        Stat(open.length, "still open, kept for tomorrow"),
        Stat(dur(Math.min(t - day.wokeAt, S.WINDOW)), "since you woke")),
      done.length ? h("ul", { class: "plain" }, done.map(x => h("li", {}, "✓ " + x.title))) : null,
      h("label", { class: "notes" }, "Note for today", note),
      h("div", { class: "answers" },
        h("button", { type: "button", class: "btn primary", onclick: () => { S.endDay(state, day, now(), note.value); ui.ending = false; commit(); } }, "End day · rest well"),
        h("button", { type: "button", class: "btn", onclick: () => { ui.ending = false; render(); } }, "Back to today")));
  }

  function Rest(t) {
    const d = S.latestDay(state);
    const done = state.tasks.filter(x => x.completedAt && x.completedAt >= d.wokeAt && x.completedAt <= d.endedAt).length;
    return h("section", { class: "page morning" },
      h("p", { class: "eyebrow" }, longDate(d.date)),
      h("h1", { class: "big" }, "Day ended. Rest well."),
      h("p", { class: "lede" }, plural(done, "task") + " completed today. Tomorrow starts when you wake up."),
      d.note ? h("p", { class: "quote" }, "“" + d.note + "”") : null,
      h("button", { type: "button", class: "btn", onclick: act(() => S.reopen(d)) }, "Reopen today"));
  }

  function Stat(big, label) { return h("div", { class: "stat" }, h("b", {}, big), h("span", {}, label)); }

  /* ========== 3. Eisenhower matrix ========== */

  function Matrix() {
    const pool = state.tasks.filter(x => x.status !== "done" && (!ui.matrixCat || x.category === ui.matrixCat));
    const unsorted = sortTasks(pool.filter(x => !S.quadrant(x)));

    return h("section", { class: "page wide" },
      h("div", { class: "page-head" },
        h("h1", {}, "Eisenhower Matrix"),
        h("p", { class: "lede" }, "Sort open tasks by what is urgent and what is important. Drag a task between boxes, or use its menu."),
        h("select", { class: "head-select", "aria-label": "Category", onchange: e => { ui.matrixCat = e.target.value; render(); } },
          catOptions(ui.matrixCat, "All categories"))),
      unsorted.length ? h("div", { class: "tray card" },
        h("h2", {}, "To sort (" + unsorted.length + ")"),
        h("ul", {}, unsorted.map(x => h("li", { class: "m-item", draggable: "true", ondragstart: drag(x.id) },
          h("span", { class: "m-title" }, x.title),
          CatTag(x.category),
          h("span", { class: "sort-btns" }, QORDER.map(k =>
            h("button", { type: "button", class: "mini q-" + k, onclick: act(() => S.setQuadrant(state, x.id, k)) }, Q[k].name))))))) : null,
      h("div", { class: "axes" },
        h("span", { class: "axis-x" }, "Urgent ←→ Not urgent"),
        h("div", { class: "matrix" }, ["do", "schedule", "delegate", "eliminate"].map(k => Quadrant(k, sortTasks(pool.filter(x => S.quadrant(x) === k)))))));
  }

  function drag(id) { return e => { e.dataTransfer.setData("text/plain", id); e.dataTransfer.effectAllowed = "move"; }; }

  function Quadrant(k, items) {
    const box = h("section", {
      class: "quad q-" + k,
      ondragover: e => { e.preventDefault(); box.classList.add("over"); },
      ondragleave: () => box.classList.remove("over"),
      ondrop: e => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain"); if (id) act(() => S.setQuadrant(state, id, k))(); },
    },
      h("header", {}, h("h2", {}, Q[k].name), h("span", { class: "q-sub" }, Q[k].sub)),
      h("p", { class: "fine" }, Q[k].hint),
      items.length ? h("ul", {}, items.map(x => h("li", { class: "m-item", draggable: "true", ondragstart: drag(x.id) },
        h("span", { class: "m-title" }, x.title),
        h("span", { class: "m-row" },
          CatTag(x.category),
          x.due ? h("span", { class: "tag" }, "Due " + shortDate(x.due)) : null,
          h("button", {
            type: "button", class: "plan-btn small" + (x.planned ? " on" : ""), "aria-pressed": String(x.planned),
            onclick: act(() => S.plan(state, x.id, !x.planned, now())),
          }, x.planned ? "✓ 18h" : "+ 18h"),
          h("select", { class: "mini-select", "aria-label": "Move " + x.title, onchange: e => act(() => S.setQuadrant(state, x.id, e.target.value || null))() },
            QORDER.map(o => h("option", { value: o, selected: o === k }, Q[o].name)),
            h("option", { value: "" }, "Unsort"))))))
        : h("p", { class: "q-empty" }, "Nothing here")) ;
    return box;
  }

  /* ========== 4. 3·6·9 goals ========== */

  function Goals(t) {
    const active = state.goals.filter(g => !g.achievedAt);
    const achieved = state.goals.filter(g => g.achievedAt);
    return h("section", { class: "page" },
      h("div", { class: "page-head" },
        h("h1", {}, "3 · 6 · 9"),
        h("p", { class: "lede" }, "For the things you want in the long run. Write each goal as if it's already true. Then write it 3 times in the morning, 6 in the afternoon and 9 at night, every day for a full cycle."),
        h("p", { class: "fine" }, "Inspired by Nikola Tesla's fascination with the numbers 3, 6 and 9. The practice itself is a modern one.")),
      AddGoal(),
      active.length ? active.map(g => GoalCard(g, t)) : Empty("No goals yet. What do you want your life to look like?"),
      achieved.length ? h("details", { class: "achieved" },
        h("summary", {}, "Achieved (" + achieved.length + ")"),
        achieved.map(g => h("div", { class: "goal card done" },
          h("p", { class: "affirm" }, "✓ " + g.text),
          h("p", { class: "fine" }, "Achieved " + stamp(g.achievedAt) + " · ",
            h("button", { type: "button", class: "link", onclick: act(() => S.achieveGoal(state, g.id, false, now())) }, "Not yet, bring it back"))))) : null);
  }

  function AddGoal() {
    const text = h("input", { type: "text", maxlength: "240", placeholder: "I am… / I have… (present tense, as if it's already true)", "aria-label": "Your affirmation", autocomplete: "off" });
    const why = h("input", { type: "text", maxlength: "400", placeholder: "Why it matters (optional)", "aria-label": "Why it matters" });
    const target = h("input", { type: "date", "aria-label": "Target date (optional)", title: "Target date (optional)" });
    const cycle = h("select", { "aria-label": "Cycle length" }, S.CYCLES.map(n => h("option", { value: n, selected: n === 33 }, n + "-day cycle")));
    return h("form", {
      class: "add-goal card",
      onsubmit: act(() => S.addGoal(state, { text: text.value, why: why.value, target: target.value, cycle: cycle.value }, now()), "Write your affirmation first."),
    }, text, h("div", { class: "add-opts" }, why, target, cycle, h("button", { type: "submit", class: "btn primary" }, "Add goal")));
  }

  function GoalCard(g, t) {
    const key = S.dateKey(t);
    const today = S.goalDay(g, key);
    const now$ = S.slotAt(t);
    const p = S.progress(g, t);
    const write = h("input", { type: "text", maxlength: "240", placeholder: "Write it out, then press Enter", "data-focus": "write-" + g.id, "aria-label": "Write your affirmation", autocomplete: "off" });

    return h("article", { class: "goal card" },
      h("p", { class: "affirm" }, g.text),
      g.why ? h("p", { class: "why" }, g.why) : null,
      h("p", { class: "fine" },
        p.over ? "Cycle complete (" + g.cycle + " days)" : "Day " + p.day + " of " + g.cycle,
        " · " + plural(p.done, "full day"),
        p.streak ? " · " + p.streak + "-day streak" : "",
        g.target ? " · target " + shortDate(g.target) : ""),
      h("div", { class: "slots" }, Object.keys(S.SLOTS).map(slot => h("div", { class: "slot" + (slot === now$ ? " now" : "") },
        h("span", { class: "slot-name" }, SLOT_NAME[slot], h("small", {}, today[slot] + "/" + S.SLOTS[slot])),
        h("span", { class: "dots" }, Array.from({ length: S.SLOTS[slot] }, (_, i) => h("button", {
          type: "button", class: "dot" + (i < today[slot] ? " on" : ""), "aria-label": SLOT_NAME[slot] + " " + (i + 1),
          "aria-pressed": String(i < today[slot]),
          onclick: act(() => S.tap(state, g.id, key, slot, i)),
        })))))),
      h("form", {
        class: "write",
        onsubmit: act(() => {
          if (!write.value.trim()) return null;
          const slot = S.write(state, g.id, now());
          refocus = "[data-focus=write-" + g.id + "]";
          if (!slot) { toast("That's all " + S.SLOTS[now$] + " for the " + now$ + "."); return undefined; }
          return slot;
        }, "Write the affirmation first."),
      }, write),
      h("div", { class: "cells", "aria-label": "Cycle progress" }, p.cells.map(c => h("span", { class: "cell " + c.state, title: shortDate(c.key) + " · " + c.state }))),
      h("div", { class: "goal-actions" },
        h("button", { type: "button", class: "btn small primary", onclick: act(() => S.achieveGoal(state, g.id, true, now())) }, "Achieved ✓"),
        h("button", { type: "button", class: "btn small", onclick: () => { if (confirm("Start a fresh " + g.cycle + "-day cycle from today?")) act(() => S.restartGoal(state, g.id, now()))(); } }, "Restart cycle"),
        h("button", { type: "button", class: "link danger", onclick: () => { if (confirm("Delete this goal?")) act(() => S.removeGoal(state, g.id))(); } }, "Delete")));
  }

  /* ========== Settings ========== */

  function Settings() {
    const file = h("input", { type: "file", accept: "application/json,.json", class: "visually-hidden", id: "import-file", onchange: importFile });
    return h("section", { class: "page" },
      h("div", { class: "page-head" }, h("h1", {}, "Backup & settings")),
      h("div", { class: "card prose" },
        h("h2", {}, "Your data stays here"),
        h("p", {}, "Everything you enter is saved only in this browser, on this device. Nothing is sent anywhere; the page isn't even allowed to make network requests. Clearing your browser data erases it, so keep a backup."),
        h("div", { class: "answers" },
          h("button", { type: "button", class: "btn primary", onclick: exportFile }, "Download backup"),
          h("label", { class: "btn", for: "import-file" }, "Restore from backup"), file)),
      CategoryEditor(),
      h("div", { class: "card prose" },
        h("h2", {}, "How Eighteen works"),
        h("p", {}, h("b", {}, "All tasks"), " is your full list, grouped by the categories you choose. Marking a task Done stamps the date and time."),
        h("p", {}, h("b", {}, "Next 18 hours"), " starts when you wake. Pull in what matters, put it in order, do the first three before anything else. Unfinished tasks stay for the next day."),
        h("p", {}, h("b", {}, "Matrix"), " sorts tasks by urgent and important: do first, schedule, delegate, eliminate."),
        h("p", {}, h("b", {}, "3·6·9"), " keeps your long-term goals in front of you: written 3, 6 and 9 times a day.")),
      h("div", { class: "card prose" },
        h("h2", {}, "Start over"),
        h("p", {}, "Erase every task, day and goal from this browser."),
        h("button", {
          type: "button", class: "btn danger",
          onclick: () => { if (confirm("Erase everything? Download a backup first if you might want it.") && confirm("Really erase all of it?")) { state = S.blank(); commit(); toast("Erased."); } },
        }, "Erase everything")));
  }

  function exportFile() {
    const blob = new Blob([S.exportJSON(state)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = h("a", { href: url, download: "eighteen-backup-" + S.dateKey(now()) + ".json" });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function importFile(e) {
    const f = e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const s = S.importJSON(String(r.result));
        if (confirm("Replace everything here with this backup (" + s.tasks.length + " tasks, " + s.goals.length + " goals)?")) {
          state = s;
          commit();
          toast("Backup restored.");
        }
      } catch (err) { toast(err.message || "That file couldn't be read."); }
    };
    r.readAsText(f);
  }

  /* ---------- live clock ---------- */

  function typing() { const a = document.activeElement; return a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); }

  function tick() {
    if (tab !== "today") return;
    const t = now();
    if (S.phase(state, t) !== lastPhase) { if (!typing()) render(); return; }
    const day = S.active(state, t);
    if (!day || ui.ending) return;
    const w = S.windowInfo(day, t);
    [["ring", Ring(w)], ["blocks", Blocks(w)]].forEach(p => {
      const old = app.querySelector("[data-live=" + p[0] + "]");
      if (old) old.replaceWith(p[1]);
    });
  }
  setInterval(tick, 20000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { state = S.load(localStorage); if (!typing()) render(); } });

  // Another open tab of Eighteen changed the data.
  window.addEventListener("storage", e => { if (e.key === S.KEY) { state = S.load(localStorage); if (!typing()) render(); } });

  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  render();
})();
