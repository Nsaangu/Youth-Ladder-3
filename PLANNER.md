# Full goal planner mode (Gantt chart + milestone checks)

Where: **My Dock > Calendar** (card "🗺 Full Goal Planner") and **My Dock > Goals** (button "🗺 Full planner mode", which carries over the goal text you typed).

* Locked until you create the first planner goal. Then the Gantt chart appears in the calendar page.
* Templates: **Language course**, **Chinese HSK exam** (levels 1 to 6, suggested weeks per level, vocabulary checkpoints, mock exams, exam day) and **Blank goal**. Dates, phases and milestones can all be edited afterwards.
* Gantt chart: weeks or months zoom, "today" line, progress filled inside each bar, ◇ milestones (green when ticked, red outline when the date has passed). Tap a bar or diamond to open it. The same information is listed under the chart for screen readers and easy ticking.
* Milestone checks: tick them off; fireworks for a milestone, a finished phase and a finished plan.
* Milestones show as 🎯 on the calendar grid and in the selected-day card, and can be included in the .ics export.
* Privacy: plans are stored inside the encrypted dock (add-on key `planner`). No server or database change is needed.

Files: `dock-planner.js`, `dock-planner.css`; small hooks in `index.html`, `dock.js`, `dock-visuals.js`, `dock-calendar.js`.
Also changed for the Android app: `server.js` (CORS for the app), `app-logic.js` and `welcome.js` (confirmation link uses `window.YL_SITE_URL` when set).
