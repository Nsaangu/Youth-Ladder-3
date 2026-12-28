// Makes a fresh set of push settings. Run:  npm install && npm run push:keys
// Copy the printed values into your host's environment settings (Vercel > Settings > Environment Variables)
// and the printed SQL into Supabase > SQL Editor. Keep the private values private.
const webpush = require('web-push');
const crypto = require('crypto');
const k = webpush.generateVAPIDKeys();
const secret = crypto.randomBytes(32).toString('hex');
console.log(`VAPID_PUBLIC_KEY=${k.publicKey}\nVAPID_PRIVATE_KEY=${k.privateKey}\nVAPID_SUBJECT=mailto:YOUR-EMAIL@example.com\nPUSH_SERVER_SECRET=${secret}\n`);
console.log(`-- paste in Supabase SQL Editor (after running forum-push.sql):\ninsert into public.push_config (key, value) values\n  ('server_secret', '${secret}'),\n  ('hook_url', 'https://YOUR-SITE.vercel.app/api/push/hook')\non conflict (key) do update set value = excluded.value;`);
