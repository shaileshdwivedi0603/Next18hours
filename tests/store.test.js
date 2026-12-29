/* Tests for store.js. Open tests/store.html; the page title reads PASS n/n or FAIL. */
(function () {
  "use strict";
  const S = window.Store;
  const H = 3600e3;
  const results = [];

  function test(name, fn) {
    try { fn(); results.push("ok   " + name); }
    catch (e) { results.push("FAIL " + name + "\n     " + e.message); }
  }
  function eq(a, b, msg) {
    if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || "") + " expected " + JSON.stringify(b) + ", got " + JSON.stringify(a));
  }
  function ok(v, msg) { if (!v) throw new Error(msg || "expected truthy"); }
  function at(y, m, d, hh, mm) { return new Date(y, m - 1, d, hh || 0, mm || 0).getTime(); }
  function memStore() { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; }

  const T0 = at(2026, 12, 29, 7, 0);

  test("a new task is open, in its category, with no completion time", () => {
    const s = S.blank();
    const t = S.addTask(s, { title: "  Pay   property tax ", category: "Finance India" }, T0);
    eq(t.title, "Pay property tax");
    eq(S.categoryName(s, t.category), "Finance India");
    eq(t.status, "todo");
    eq(t.completedAt, null);
  });

  test("unknown category falls back to Others; empty title is refused", () => {
    const s = S.blank();
    eq(S.categoryName(s, S.addTask(s, { title: "x", category: "Mars" }, T0).category), "Others");
    eq(S.addTask(s, { title: "   " }, T0), null);
    eq(s.tasks.length, 1);
  });

  test("marking Done stamps the date and time; reopening clears it", () => {
    const s = S.blank();
    const t = S.addTask(s, { title: "Call bank", category: "Finance USA" }, T0);
    S.setStatus(s, t.id, "done", T0 + 2 * H);
    eq(t.completedAt, T0 + 2 * H);
    S.setStatus(s, t.id, "done", T0 + 5 * H);
    eq(t.completedAt, T0 + 2 * H, "already done keeps the first stamp");
    S.setStatus(s, t.id, "doing", T0 + 6 * H);
    eq(t.completedAt, null);
    eq(S.setStatus(s, t.id, "nonsense", T0), null);
  });

  test("list filters by category, open/status and search", () => {
    const s = S.blank();
    S.addTask(s, { title: "Renew passport", category: "Personal India" }, T0);
    const b = S.addTask(s, { title: "School forms", category: "Family USA" }, T0);
    S.addTask(s, { title: "Passport photos", category: "Family USA" }, T0);
    S.setStatus(s, b.id, "done", T0);
    const fam = S.byName(s, "Family USA").id;
    eq(S.list(s, { category: fam }).length, 2);
    eq(S.list(s, { status: "open" }).length, 2);
    eq(S.list(s, { status: "done" }).map(t => t.title), ["School forms"]);
    eq(S.list(s, { q: "passport" }).length, 2);
    eq(S.counts(s)[fam], { open: 1, done: 1 });
  });

  test("planning moves tasks into the next 18 hours, in order, and back", () => {
    const s = S.blank();
    const a = S.addTask(s, { title: "A" }, T0), b = S.addTask(s, { title: "B" }, T0), c = S.addTask(s, { title: "C", planned: true }, T0);
    S.plan(s, a.id, true, T0);
    S.plan(s, b.id, true, T0);
    eq(S.planned(s).map(t => t.title), ["C", "A", "B"]);
    S.movePlanned(s, b.id, -1);
    eq(S.planned(s).map(t => t.title), ["C", "B", "A"]);
    eq(S.movePlanned(s, c.id, -1), null, "can't move the first one up");
    S.plan(s, c.id, false, T0);
    eq(S.planned(s).map(t => t.title), ["B", "A"]);
    ok(S.find(s, c.id), "taking it out of today keeps it in All tasks");
  });

  test("done tasks sink to the bottom of the plan", () => {
    const s = S.blank();
    const a = S.addTask(s, { title: "A", planned: true }, T0);
    S.addTask(s, { title: "B", planned: true }, T0);
    S.setStatus(s, a.id, "done", T0);
    eq(S.planned(s).map(t => t.title), ["B", "A"]);
  });

  test("waking starts an 18-hour window in three blocks of six", () => {
    const s = S.blank();
    eq(S.phase(s, T0), "morning");
    const d = S.wake(s, T0, T0 - 0.5 * H, "yes");
    eq(S.phase(s, T0), "day");
    const w = S.windowInfo(d, T0 + 7 * H);
    eq(w.block, 1);
    eq(Math.round(w.remaining / H * 10) / 10, 10.5);
    eq(S.windowInfo(d, T0 + 20 * H).block, 3);
    eq(S.windowInfo(d, T0 + 20 * H).remaining, 0);
  });

  test("wake time can't be in the future or more than 12 hours back", () => {
    const s = S.blank();
    eq(S.wake(s, T0, T0 + H, "yes").wokeAt, T0);
    const s2 = S.blank();
    eq(S.wake(s2, T0, T0 - 20 * H, "yes").wokeAt, T0 - 12 * H);
  });

  test("ending the day rests until tomorrow; reopening brings it back", () => {
    const s = S.blank();
    const d = S.wake(s, T0, T0, "yes");
    S.endDay(s, d, T0 + 15 * H, "good day");
    eq(S.phase(s, T0 + 15 * H), "rest");
    eq(S.phase(s, at(2026, 12, 30, 6)), "morning");
    S.reopen(d);
    eq(S.phase(s, T0 + 16 * H), "day");
  });

  test("a day left open still counts after midnight, closes itself after 24h", () => {
    const s = S.blank();
    S.wake(s, T0, T0, "yes");
    eq(S.phase(s, at(2026, 12, 30, 1)), "day");
    eq(S.phase(s, T0 + 25 * H), "morning");
  });

  test("next morning: done tasks leave the plan, unfinished stay and show as carried", () => {
    const s = S.blank();
    S.wake(s, T0, T0, "yes");
    const a = S.addTask(s, { title: "done one", planned: true }, T0);
    const b = S.addTask(s, { title: "open one", planned: true }, T0);
    S.setStatus(s, a.id, "done", T0 + H);
    const next = at(2026, 12, 30, 6, 30);
    const d2 = S.wake(s, next, next, "no");
    eq(S.planned(s).map(t => t.title), ["open one"]);
    ok(S.carried(b, d2), "carried over");
    ok(S.find(s, a.id).completedAt, "done task keeps its stamp in All tasks");
    eq(s.days.length, 2);
    ok(s.days[0].endedAt, "the forgotten day got closed");
  });

  test("noRun counts the latest 'no' answers", () => {
    const s = S.blank();
    ["yes", "no", "no", "no"].forEach((a, i) => { const t = T0 + i * 24 * H; S.wake(s, t, t, a); });
    eq(S.noRun(s), 3);
  });

  test("matrix: quadrants follow urgent and important", () => {
    const s = S.blank();
    const t = S.addTask(s, { title: "x" }, T0);
    eq(S.quadrant(t), null);
    S.setQuadrant(s, t.id, "schedule");
    eq([t.urgent, t.important, S.quadrant(t)], [false, true, "schedule"]);
    S.setQuadrant(s, t.id, "delegate");
    eq(S.quadrant(t), "delegate");
    S.setQuadrant(s, t.id, null);
    eq(S.quadrant(t), null);
    eq(S.setQuadrant(s, t.id, "maybe"), null);
  });

  test("3·6·9: tapping fills marks, and a day is full at 3 + 6 + 9", () => {
    const s = S.blank();
    const g = S.addGoal(s, { text: "I am healthy and strong", cycle: 33 }, T0);
    const k = S.dateKey(T0);
    S.tap(s, g.id, k, "morning", 2);
    eq(S.goalDay(g, k).morning, 3);
    S.tap(s, g.id, k, "morning", 2);
    eq(S.goalDay(g, k).morning, 2, "tapping the last filled mark clears it");
    S.tap(s, g.id, k, "morning", 2);
    S.tap(s, g.id, k, "afternoon", 5);
    ok(!S.dayComplete(g, k));
    S.tap(s, g.id, k, "night", 8);
    ok(S.dayComplete(g, k));
    eq(S.tap(s, g.id, k, "night", 9), null, "only nine at night");
  });

  test("3·6·9: writing counts toward the current part of the day and stops at the limit", () => {
    const s = S.blank();
    const g = S.addGoal(s, { text: "I run a marathon" }, T0);
    eq(S.slotAt(at(2026, 12, 29, 9)), "morning");
    eq(S.slotAt(at(2026, 12, 29, 14)), "afternoon");
    eq(S.slotAt(at(2026, 12, 29, 21)), "night");
    for (let i = 0; i < 3; i++) eq(S.write(s, g.id, at(2026, 12, 29, 8)), "morning");
    eq(S.write(s, g.id, at(2026, 12, 29, 8)), null);
  });

  test("3·6·9: progress tracks the day of the cycle, full days and streak", () => {
    const s = S.blank();
    const g = S.addGoal(s, { text: "x", cycle: 21 }, T0);
    const fill = key => ["morning", "afternoon", "night"].forEach(sl => S.tap(s, g.id, key, sl, S.SLOTS[sl] - 1));
    fill("2026-12-29"); fill("2026-12-30"); fill("2026-12-31");
    S.tap(s, g.id, "2027-01-01", "morning", 0);
    const p = S.progress(g, at(2027, 1, 2, 10));
    eq(p.day, 5);
    eq(p.done, 3);
    eq(p.streak, 0, "Jan 1 was missed, and today isn't full yet");
    eq(p.cells.slice(0, 6).map(c => c.state), ["full", "full", "full", "part", "today", "future"]);
    eq(p.cells.length, 21);
    eq(S.progress(g, at(2026, 12, 31, 22)).streak, 3);
    eq(S.progress(g, at(2027, 1, 30, 9)).over, true);
  });

  test("save, load and backup round-trip; junk is refused", () => {
    const st = memStore();
    const s = S.blank();
    S.addTask(s, { title: "keep me", category: "Work" }, T0);
    S.addGoal(s, { text: "goal" }, T0);
    S.save(st, s);
    eq(S.load(st).tasks[0].title, "keep me");
    eq(S.importJSON(S.exportJSON(s)).goals.length, 1);
    let threw = false;
    try { S.importJSON('{"hello":1}'); } catch (e) { threw = true; }
    ok(threw, "bad backup throws");
    st.setItem(S.KEY, "{not json");
    eq(S.load(st).tasks.length, 0);
  });


  test("categories start with the eight defaults, in order", () => {
    const s = S.blank();
    eq(s.categories.map(c => c.name), S.DEFAULT_CATEGORIES);
  });

  test("add a category; names must be new and not empty", () => {
    const s = S.blank();
    const c = S.addCategory(s, "  Health  ", T0);
    eq(c.name, "Health");
    eq(s.categories.length, 9);
    eq(S.addCategory(s, "health", T0), null, "duplicate, ignoring case");
    eq(S.addCategory(s, "   ", T0), null);
    ok(c.color >= 0 && c.color < S.COLORS);
    eq(S.categoryName(s, S.addTask(s, { title: "Gym", category: c.id }, T0).category), "Health");
  });

  test("renaming a category keeps its tasks in it", () => {
    const s = S.blank();
    const t = S.addTask(s, { title: "x", category: "Work" }, T0);
    const work = S.byName(s, "Work");
    ok(S.renameCategory(s, work.id, "Office"));
    eq(S.categoryName(s, t.category), "Office");
    eq(S.renameCategory(s, work.id, "Others"), null, "can't take another category's name");
    eq(S.renameCategory(s, work.id, ""), null);
    ok(S.renameCategory(s, work.id, "office"), "changing only the case is fine");
  });

  test("recolour and reorder categories", () => {
    const s = S.blank();
    const first = s.categories[0];
    S.setCategoryColor(s, first.id, 11);
    eq(first.color, 11);
    eq(S.setCategoryColor(s, first.id, 12), null);
    S.moveCategory(s, first.id, 1);
    eq(s.categories[1].id, first.id);
    eq(S.moveCategory(s, s.categories[0].id, -1), null);
  });

  test("deleting a category moves its tasks where you say", () => {
    const s = S.blank();
    const t = S.addTask(s, { title: "x", category: "Finance India" }, T0);
    const fi = S.byName(s, "Finance India").id, fu = S.byName(s, "Finance USA").id;
    eq(S.removeCategory(s, fi), null, "tasks need somewhere to go");
    eq(S.removeCategory(s, fi, fi), null);
    ok(S.removeCategory(s, fi, fu));
    eq(t.category, fu);
    eq(S.byName(s, "Finance India"), null);
    ok(S.removeCategory(s, S.byName(s, "Work").id), "an empty category just goes");
  });

  test("the last category can't be deleted", () => {
    const s = S.blank();
    while (s.categories.length > 1) S.removeCategory(s, s.categories[0].id);
    eq(S.removeCategory(s, s.categories[0].id), null);
  });

  test("data saved before categories were editable is converted", () => {
    const old = { version: 2, tasks: [
      { id: "a", title: "one", category: "Work", status: "todo", notes: "", log: [] },
      { id: "b", title: "two", category: "Garden", status: "todo", notes: "", log: [] },
    ], days: [], goals: [] };
    const s = S.importJSON(JSON.stringify(old));
    eq(s.categories.length, 9, "the defaults plus Garden");
    eq(S.categoryName(s, s.tasks[0].category), "Work");
    eq(S.categoryName(s, s.tasks[1].category), "Garden");
  });

  test("a task pointing at a missing category lands in Others", () => {
    const s = S.blank();
    S.addTask(s, { title: "x", category: "Work" }, T0);
    s.tasks[0].category = "gone";
    S.normalize(s);
    eq(S.categoryName(s, s.tasks[0].category), "Others");
  });

  const fails = results.filter(r => r.indexOf("FAIL") === 0).length;
  document.title = fails ? "FAIL " + fails + "/" + results.length : "PASS " + results.length + "/" + results.length;
  document.getElementById("out").textContent = document.title + "\n\n" + results.join("\n");
})();
