# Eighteen

A personal planner with four tabs that share one task list:

1. **All tasks**: every task, grouped by your own categories. The defaults are Personal USA, Personal India, Family USA, Family India, Work, Finance India, Finance USA and Others. You can add, rename, recolour, reorder and delete categories with **✎ Edit categories** or in ⚙ settings. Deleting a category that still has tasks asks where to move them. Each task has a status: To do, In progress, On hold or Done. Marking a task Done records the date and time; moving it out of Done clears them. Tasks also have a due date, notes and a "work done" log.
2. **Next 18 hours**: starts each morning with one question: "If today were the last day of my life, would I want to do what I am about to do today?" (Steve Jobs, Stanford, 2005). You then plan the eighteen hours after waking, shown as three blocks of six hours. Pull tasks in from All tasks (`+ 18h`) and send them back (`↩`). Put them in order; the first three are the musts. Unfinished tasks carry over to the next day.
3. **Matrix**: the Eisenhower matrix. Sort open tasks into Do first, Schedule, Delegate or Eliminate, by dragging or with the buttons. Do-first tasks appear at the top when you add to the plan.
4. **3·6·9**: long-term goals written as affirmations. Write each one 3 times in the morning, 6 in the afternoon and 9 at night, for a cycle of 21, 33 or 45 days, and track your progress. The practice is a modern one, inspired by Nikola Tesla's interest in these numbers.

## Privacy

There is no server and no account. Data is kept in the browser's `localStorage` on this device only. The page's security policy has `connect-src 'none'`, so it cannot send data anywhere. Use **⚙ → Download backup** regularly. Clearing your browser data deletes everything.

## Run it

No build step.

```sh
python -m http.server 8092 --bind 127.0.0.1
# open http://127.0.0.1:8092/
```

Works offline once loaded (service worker). Installable as an app from the browser's address bar.

Data belongs to the origin (host and port). If you change the port, the app starts empty, so restore from a backup.

## Files

| Path | What |
|---|---|
| `index.html` | the shell: top bar, tabs, strict CSP |
| `assets/js/store.js` | data model, no DOM: tasks, planning, days, matrix, goals |
| `assets/js/app.js` | the interface, re-drawn from the store after each change |
| `assets/css/app.css` | styles; light and dark follow the system |
| `sw.js`, `manifest.webmanifest` | offline and install |

## Tests

Run these with the server above, on a **different port** from your real data. `ui.html` and `demo.html` replace the data on their port.

- `tests/store.html`: data model tests. The page title shows `PASS n/n`.
- `tests/ui.html`: clicks through the real app in a frame.
- `tests/demo.html?tab=tasks|today|matrix|goals`: loads sample data for screenshots.
- `tests/phone.html`: the app in a 390 px frame.

Headless example:

```sh
chrome --headless=new --dump-dom http://127.0.0.1:8099/tests/store.html
```

## Credits

Designed by Shailesh Dwivedi and built together with [Claude](https://claude.com/claude-code) (Anthropic's AI assistant) in Claude Code.

© Shailesh Dwivedi. All rights reserved.
