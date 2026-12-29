/* Clicks through the real app in a frame. Open tests/ui.html; the title reads PASS n/n or FAIL.
   WARNING: erases Eighteen data on this origin (host and port), so don't run it where you keep real data. */
(function () {
  "use strict";
  const log = [];
  const f = document.getElementById("f");
  localStorage.clear();
  localStorage.setItem("eighteen.tab", "today");
  f.src = "../index.html";
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const check = (name, cond) => log.push((cond ? "ok   " : "FAIL ") + name);

  f.onload = async () => {
    const d = f.contentDocument, w = f.contentWindow;
    w.confirm = () => true;   // headless Chrome would dismiss the dialog
    const one = s => d.querySelector(s);
    const all = s => Array.from(d.querySelectorAll(s));
    const btn = text => all("button").find(b => b.textContent.trim().indexOf(text) === 0);
    const submit = form => form.dispatchEvent(new w.Event("submit", { cancelable: true, bubbles: true }));
    const change = (el, v) => { el.value = v; el.dispatchEvent(new w.Event("change", { bubbles: true })); };
    const tab = name => all("[data-tab=" + name + "]")[0].click();
    const rowNamed = name => all(".task").find(li => li.querySelector(".title").textContent === name);
    try {
      check("morning screen shows the mirror question", !!one(".mirror"));
      btn("Yes").click(); await wait(20);
      check("waking opens the day with the ring", !!one(".ring"));
      one("[data-focus=intention]").value = "Ship Eighteen";
      submit(one(".intention-form")); await wait(20);
      check("intention is set", !!one(".intention") && one(".intention").textContent === "Ship Eighteen");

      one("[data-focus=quick]").value = "Quick one";
      submit(one(".quick-add")); await wait(20);
      check("quick add lands in the plan", all(".plan .title").some(x => x.textContent === "Quick one"));

      tab("tasks"); await wait(20);
      one("[data-focus=add]").value = "Pay electricity bill";
      const pick = (sel, text) => { sel.value = Array.from(sel.options).find(o => o.textContent === text).value; };
      pick(one(".add-task select"), "Finance India");
      submit(one(".add-task")); await wait(20);
      check("task added under Finance India", all(".group-head").some(g => g.textContent.indexOf("Finance India") >= 0));
      change(rowNamed("Pay electricity bill").querySelector(".status-select"), "done"); await wait(20);
      change(one(".filter-row select"), ""); await wait(20);
      const doneRow = rowNamed("Pay electricity bill");
      check("Done stamps the completion date and time",
        !!doneRow && !!doneRow.querySelector(".done-at") && /Completed .*\d{1,2}:\d{2}/.test(doneRow.querySelector(".done-at").textContent));
      change(doneRow.querySelector(".status-select"), "todo"); await wait(20);
      check("reopening clears the stamp", !rowNamed("Pay electricity bill").querySelector(".done-at"));
      rowNamed("Pay electricity bill").querySelector(".plan-btn").click(); await wait(20);

      btn("✎ Edit categories").click(); await wait(20);
      one("[data-focus=new-cat]").value = "Health";
      submit(one(".cat-add")); await wait(20);
      check("new category appears as a filter chip", all(".chip").some(c => c.textContent.indexOf("Health") === 0));
      const fiRow = all(".cat-row").find(r => r.querySelector("input").value === "Finance India");
      change(fiRow.querySelector("input"), "Money India"); await wait(20);
      check("renaming a category carries its tasks", all(".group-head").some(g => g.textContent.indexOf("Money India") >= 0));
      const usaRow = all(".cat-row").find(r => r.querySelector("input").value === "Family India");
      usaRow.querySelector(".icon.danger").click(); await wait(20);
      check("an empty category deletes without asking where to move tasks", !all(".cat-row input").some(i => i.value === "Family India") && !one(".cat-delete"));
      const moneyRow = all(".cat-row").find(r => r.querySelector("input").value === "Money India");
      moneyRow.querySelector(".icon.danger").click(); await wait(20);
      check("deleting a category with tasks asks where they go", !!one(".cat-delete select"));
      btn("Cancel").click(); await wait(20);

      tab("today"); await wait(20);
      const order = () => all(".plan .title").map(x => x.textContent);
      check("+18h moves it into the plan", order().indexOf("Pay electricity bill") >= 0);
      all(".plan .task")[1].querySelector("[aria-label='Move up']").click(); await wait(20);
      check("reordering works", order()[0] === "Pay electricity bill");

      tab("matrix"); await wait(20);
      const item = all(".tray .m-item")[0];
      const name = item.querySelector(".m-title").textContent;
      item.querySelector(".mini.q-do").click(); await wait(20);
      check("sorting into Do first", all(".quad.q-do .m-title").some(x => x.textContent === name));

      tab("goals"); await wait(20);
      one(".add-goal input").value = "I am calm and focused";
      submit(one(".add-goal")); await wait(20);
      check("goal added", !!one(".goal .affirm"));
      all(".slot")[2].querySelectorAll(".dot")[8].click(); await wait(20);
      check("tapping the 9th night mark fills nine", all(".slot")[2].querySelectorAll(".dot.on").length === 9);
      one(".write input").value = "I am calm and focused";
      submit(one(".write")); await wait(20);
      check("writing it counts once", all(".dot.on").length === 10);

      tab("today"); await wait(20);
      btn("End my day").click(); await wait(20);
      btn("End day").click(); await wait(20);
      check("ending the day shows rest", /Rest well/.test(d.body.textContent));
      check("data was saved", JSON.parse(localStorage.getItem("eighteen.v2")).tasks.length === 2);
    } catch (e) { log.push("FAIL threw: " + e.message); }
    const fails = log.filter(l => l.indexOf("FAIL") === 0).length;
    document.title = (fails ? "FAIL " + fails : "PASS " + log.length) + "/" + log.length;
    document.getElementById("out").textContent = document.title + "\n" + log.join("\n");
    localStorage.clear();
  };
})();
