// Youth Ladder Zambia: service worker. Its ONLY jobs are to show push notifications and to open the site when one is tapped.
// It does not cache anything and does not touch network requests, so updates and the private Dock are never affected.
// Messages arrive end-to-end encrypted and are generic: a category, never private content.
"use strict";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const GAME = { turn: "🎲 Your turn", join: "🎲 Someone joined your game", over: "🎲 Your game has finished" };
const NOTE = { hype: "🙌 Someone hyped your post", encourage: "🌸 Someone encouraged your post", hype_comment: "🙌 Someone hyped your comment", encourage_comment: "🌸 Someone encouraged your comment", care: "💛 Someone sent you care", strength: "💪 Someone sent you strength", relate: "🤝 Someone relates to your post", comment: "💬 New comment on your post" };
function compose(d) {
  const open = "Open Youth Ladder to see it.";
  switch (d.c) {
    case "games": return { title: GAME[d.s] || "🎲 Game update", body: open };
    case "cheers": return { title: NOTE[d.s] || "🙌 A cheer for you", body: d.t ? "Post: “" + d.t + "”" : open };
    case "updates": return { title: "📣 " + (d.t || "News from the developers"), body: "Open Youth Ladder to read it." };
    case "mod": return { title: d.f ? "🚩 A new post may need care" : "📝 New post to review", body: "Open Youth Ladder to look." };
    default: return { title: "New notification", body: "Open Youth Ladder." };   // discreet mode
  }
}

self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = {}; }
  const n = compose(d && typeof d === "object" ? d : {});
  event.waitUntil(self.registration.showNotification(n.title, {
    body: n.body, tag: "yl-" + (d.c || "any") + (d.p ? "-" + d.p : ""), renotify: true,
    icon: "/icon-192.png", badge: "/icon-192.png", data: { c: d.c || "any" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) { if ("focus" in c) { await c.focus(); try { c.postMessage({ yl: "notification-click", c: event.notification.data && event.notification.data.c }); } catch { /* ignore */ } return; } }
    if (self.clients.openWindow) await self.clients.openWindow("/?notif=1");
  })());
});
