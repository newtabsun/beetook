// Writes the public /privacy, /terms and /delete-account pages into the web build as plain HTML.
// They open without signing in and without JavaScript (Google Play reviewers and crawlers read them directly).
// The text comes from src/features/legal/legalContent.ts, the same file the app uses, so both always match.
// Usage (after `expo export`): node scripts/build-legal.mjs [outDir]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] ?? join(root, 'dist'));
const SUPPORT = 'support@beetook.com';

const source = readFileSync(join(root, 'src/features/legal/legalContent.ts'), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { LEGAL } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);

const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const text = (t) => esc(t).replaceAll(SUPPORT, `<a href="mailto:${SUPPORT}">${SUPPORT}</a>`);
const paras = (list = []) => list.map((p) => `<p>${text(p)}</p>`).join('\n');
const bullets = (list = []) => (list.length ? `<ul>\n${list.map((b) => `<li>${text(b)}</li>`).join('\n')}\n</ul>` : '');

const css = `
*{box-sizing:border-box}html{background:#000;color-scheme:dark}
body{margin:0;color:rgba(255,255,255,.8);font:16px/1.65 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
a{color:#FFA500}header{border-bottom:1px solid rgba(255,255,255,.12)}
.in{max-width:720px;margin:0 auto;padding:16px 20px}header .in{display:flex;justify-content:space-between;align-items:center}
.brand{color:#fff;font-size:20px;font-weight:800;text-decoration:none}.brand b{color:#FFA500}
h1{color:#fff;font-size:30px;line-height:1.2;margin:28px 0 8px;text-wrap:balance}.date{color:#FFA500;font-size:14px;font-weight:600;margin:0 0 24px}
h2{color:#fff;font-size:20px;line-height:1.3;margin:36px 0 8px}ul,ol{padding-left:22px}li{margin:8px 0}li::marker{color:#FFA500}
.glance{border:1px solid rgba(255,165,0,.4);background:rgba(255,165,0,.08);border-radius:14px;padding:16px 20px;margin:0 0 24px}
.glance h2{color:#FFA500;font-size:16px;margin:0}.note{font-size:14px;color:rgba(255,255,255,.6);margin:8px 0 0}
footer{border-top:1px solid rgba(255,255,255,.12);margin-top:48px}footer .in{display:flex;flex-wrap:wrap;gap:8px 20px;font-size:14px}`;

const LINKS = [['/privacy', 'Privacy Policy'], ['/terms', 'Terms of Service'], ['/delete-account', 'Delete your account']];
const page = (path, title, description, body) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Bee Took</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="https://www.beetook.com${path}">
<link rel="icon" href="/favicon.ico">
<style>${css}</style>
</head>
<body>
<header><div class="in"><a class="brand" href="/">Bee<b>Took</b></a><a href="/">Open the app</a></div></header>
<main class="in">
${body}
</main>
<footer><nav class="in">${LINKS.map(([h, l]) => `<a href="${h}">${l}</a>`).join('')}</nav></footer>
</body>
</html>
`;

const legal = (doc) => `<h1>${esc(doc.title)}</h1>
<p>${esc(doc.tagline)}</p>
<p class="date">Last updated: ${esc(doc.updated)}</p>
<section class="glance"><h2>The short version</h2>
${bullets(doc.highlights)}
<p class="note">This summary is only a guide. The full text below is what applies.</p></section>
${paras(doc.intro)}
${doc.sections.map((s, i) => `<section><h2>${i + 1}. ${esc(s.title)}</h2>\n${paras(s.paras)}\n${bullets(s.bullets)}</section>`).join('\n')}`;

const retention = LEGAL.privacy.sections.find((s) => s.title === 'Data retention');
if (!retention) throw new Error('Privacy Policy has no "Data retention" section');
const mail = `mailto:${SUPPORT}?subject=${encodeURIComponent('Delete my Bee Took account')}`;
const remove = `<h1>Delete your Bee Took account</h1>
<p>You can delete your Bee Took account and the data linked to it in the app, or ask us to do it if you no longer have the app.</p>
<section><h2>In the app or on the website</h2>
<ol><li>Log in to Bee Took and open <strong>Profile</strong>, then <strong>Menu</strong>.</li>
<li>Open <strong>Settings &amp; privacy</strong> and go to <strong>Danger zone</strong>.</li>
<li>Choose <strong>Remove account</strong>, type <strong>DELETE</strong> and confirm.</li></ol></section>
<section><h2>Without the app</h2>
<p>Send an email to <a href="${mail}">${SUPPORT}</a> from the address on your account, with the subject “Delete my Bee Took account” and your username. We may need to confirm that the account is yours first.</p></section>
<section><h2>What is deleted and what we keep</h2>
${paras(retention.paras)}
<p>Deleting an account is permanent. Unspent coins cannot be recovered. See the <a href="/privacy">Privacy Policy</a> for details.</p></section>`;

const files = {
  privacy: page('/privacy', LEGAL.privacy.title, LEGAL.privacy.tagline, legal(LEGAL.privacy)),
  terms: page('/terms', LEGAL.terms.title, LEGAL.terms.tagline, legal(LEGAL.terms)),
  'delete-account': page('/delete-account', 'Delete your account', 'How to delete your Bee Took account and data.', remove),
};
for (const [name, html] of Object.entries(files)) {
  mkdirSync(join(out, name), { recursive: true });
  writeFileSync(join(out, name, 'index.html'), html);
}
console.log(`Legal pages written to ${out}: ${Object.keys(files).map((n) => `/${n}`).join(', ')}`);
