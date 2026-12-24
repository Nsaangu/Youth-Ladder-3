# Mobile money send charges, and posts that go live with a moderator alert

## 📲 Mobile money send charges (Airtel, MTN, Zamtel)
**Developer:** Developer tab > "Mobile money send charges". For each network type the rows of its charge table:
"Up to K50 → charge K0.50", "Up to K200 → charge K1.50", ..., and one last row "Above K..." for everything bigger.
A charge is a fixed amount (K) or a percentage of the amount sent (%). Add a note about where the rates came from, press **Save charges**.
"Try an amount" shows what each network would charge before you save. Rates are saved with the other developer settings (`site_config`, key `momo_send_fees`; needs `forum-beta.sql`, which you already have).

**People:** My Money > "📲 I sent mobile money": type how much was sent, tap the network (it remembers the last one), optionally say what it was for.
The charge is looked up and saved as a second entry ("Airtel Money send charge", under Mobile Money Fees), so the fee insights keep working.
If a network has no table yet, the person can type the charge themselves or leave it empty.

Notes: rates change, so keep the table up to date (the screen shows the date you last saved it). A copy is kept on each device so it still works offline.
Cash-out (withdrawal) charges are not included; this is for sending.

## 📝 Posts go live straight away; moderators get an alert
Run `forum-mod-alerts.sql` once in Supabase (it is also in the Developer SQL list).
* Posting (Community, and "Share a win" in the Dock) now publishes immediately through `create_post`, limited to 12 posts an hour per person.
* Every new post creates an alert with its full text for moderators, admins and developers. It appears in their 🔔 list (and as a pop-up / device alert while the app is open). The author stays anonymous in the alert.
* **Remove post** in the alert (two taps) sets the post to "rejected", the same as rejecting it from the old queue.
* Posts that mention things like self-harm or abuse are flagged 🚩 "may need care" so they can be seen first. It is a simple word filter, not a judgement; moderators still read the post.
* Until the SQL is installed, posting keeps the old behaviour (waits in the review queue), so nothing breaks.
* Comments still follow their own setting ("Moderator review before comments show" in the Developer controls).
* Moderators only see alerts while the site or app is open (no push when the app is fully closed).
