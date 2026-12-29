/* Fills this browser with sample data, then opens the app.
   demo.html?tab=tasks|today|matrix|goals   (WARNING: replaces whatever data is there) */
(function () {
  "use strict";
  const S = window.Store;
  const H = 3600e3, t = Date.now();
  const s = S.blank();
  const add = (title, category, extra) => {
    const x = S.addTask(s, Object.assign({ title: title, category: category }, extra || {}), t - 30 * H);
    return x;
  };
  S.wake(s, t - 3 * H, t - 3.2 * H, "yes");
  S.setIntention(s.days[0], "Taxes filed and a real conversation with the kids");

  const a = add("File estimated tax payment (Q4)", "Finance USA", { due: S.dateKey(t), planned: true });
  const b = add("Review sprint plan with the team", "Work", { planned: true });
  const c = add("Weekly video call with family", "Family India", { planned: true });
  const d = add("Book dentist appointment", "Personal USA", { planned: true });
  const e = add("Transfer rent for the flat", "Finance India", { planned: true });
  const f = add("Morning walk, 30 minutes", "Personal USA", { planned: true });
  add("Renew Aadhaar address", "Personal India", { due: S.dateKey(t - 48 * H) });
  add("Plan kids' spring break", "Family USA");
  add("Update LinkedIn profile", "Work");
  add("Sort out old SIP folios", "Finance India");
  add("Clean garage", "Others");
  add("Fix the leaking kitchen tap", "Family USA");
  const g = add("Send invoice to client", "Work");
  S.setStatus(s, g.id, "done", t - 26 * H);
  S.setStatus(s, f.id, "done", t - 2.5 * H);
  S.setStatus(s, b.id, "doing", t - H);
  S.logWork(s, b.id, "Drafted the agenda; waiting on two estimates", t - 0.5 * H);
  S.setStatus(s, s.tasks[9].id, "hold", t);

  const quads = { [a.id]: "do", [b.id]: "do", [c.id]: "schedule", [d.id]: "schedule", [e.id]: "delegate" };
  Object.keys(quads).forEach(id => S.setQuadrant(s, id, quads[id]));
  S.setQuadrant(s, s.tasks[8].id, "schedule");
  S.setQuadrant(s, s.tasks[10].id, "eliminate");

  const goal = S.addGoal(s, { text: "I am fit, calm and full of energy every day", why: "To keep up with my kids for decades", cycle: 33 }, t - 9 * 24 * H);
  for (let i = 9; i >= 1; i--) {
    if (i === 4) continue;
    const k = S.dateKey(t - i * 24 * H);
    ["morning", "afternoon", "night"].forEach(sl => S.tap(s, goal.id, k, sl, S.SLOTS[sl] - 1));
  }
  const today = S.dateKey(t);
  S.tap(s, goal.id, today, "morning", 2);
  S.tap(s, goal.id, today, "afternoon", 1);
  S.addGoal(s, { text: "I own our home, free and clear", cycle: 45, target: "2030-12-31" }, t);

  S.save(localStorage, s);
  const tab = new URLSearchParams(location.search).get("tab") || "today";
  localStorage.setItem("eighteen.tab", tab);
  location.replace("../index.html");
})();
