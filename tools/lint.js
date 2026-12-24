// Syntax-checks every script of the site (run with: npm run lint)
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const files = ['server.js', 'api/index.js', 'tailwind.config.js'];
for (const f of fs.readdirSync(path.join(root, 'public'))) if (f.endsWith('.js')) files.push('public/' + f);
let bad = 0;
for (const f of files) {
  try { execFileSync(process.execPath, ['--check', path.join(root, f)], { stdio: 'pipe' }); }
  catch (e) { bad++; console.error('SYNTAX ERROR in ' + f + '\n' + String(e.stderr || e.message)); }
}
console.log(bad ? `${bad} file(s) have errors` : `${files.length} files OK`);
process.exit(bad ? 1 : 0);
