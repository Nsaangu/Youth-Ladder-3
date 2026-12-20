# Sign-up emails: Supabase setup (one-time, about 5 minutes)

The site now uses a **confirmation link**, with no codes to type. The link opens the new
**/welcome** page. For it to land there, Supabase needs three small settings. The code can't
change these for you, because they live in your Supabase dashboard.

## 1. Tell Supabase where your site lives
Supabase dashboard → **Authentication → URL Configuration**

| Setting | Value |
|---|---|
| **Site URL** | `https://youth-ladder-3.vercel.app` |
| **Redirect URLs** (add each) | `https://youth-ladder-3.vercel.app/welcome` and, for testing on your computer, `http://localhost:3000/welcome` |

If Site URL still says `http://localhost:3000` (the Supabase default), links in real emails point at
a page that doesn't exist. This is the usual cause of "the link goes nowhere".

## 2. Use the friendly email
Supabase dashboard → **Authentication → Emails → Templates → Confirm signup**
- Subject: `Confirm your email: welcome to Youth Ladder 🎉`
- Body: paste the contents of `email-templates/confirm-signup.html`

## 3. Make sure confirmation is on
Supabase dashboard → **Authentication → Sign In / Providers → Email** → keep **Confirm email** switched on.

## If emails are slow, late or limited
Supabase's built-in sender is meant for testing: it allows only a few emails per hour and is often
delayed or sent to spam. When real members start joining, plug in your own free SMTP sender:
Supabase → **Project Settings → Authentication → SMTP Settings**, using a free plan from
Brevo, Resend or similar. Nothing in the site's code needs to change.

## Quick test
1. Sign up with a fresh email address on the live site.
2. The window says **Check your email**. Open the message and tap **Confirm my email**.
3. You land on **/welcome**, already signed in. Tap **Enter Youth Ladder**.

If you see "This link has expired", the page offers **Send me a new link**. Some email apps open links
automatically to scan them, which uses the single-use link up. If that happens a lot for your members,
use the "token link" style instead: in the template replace `{{ .ConfirmationURL }}` with
`{{ .SiteURL }}/welcome?token_hash={{ .TokenHash }}&type=signup`. The welcome page then asks for
one tap ("Confirm my email"), which scanners can't do.
