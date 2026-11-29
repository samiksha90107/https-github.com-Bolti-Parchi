// Inline React, htm, styles and app scripts into one self-contained HTML file.
const fs = require('fs');
const r = (p) => fs.readFileSync(__dirname + '/' + p, 'utf8');
// Libraries come from node_modules (npm install); the older lib/ folder is used if present.
const lib = (p) => { for (const base of ['node_modules/', 'lib/node_modules/']) { if (fs.existsSync(__dirname + '/' + base + p)) return r(base + p); } throw new Error('Missing ' + p + ' — run: npm install'); };
const safe = (js) => js.replace(/<\/script/gi, '<\\/script');
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Bolti Parchi</title>
<meta name="description" content="Voice calls that tell patients which medicine to take, in their own language, identified by raised dots on the packet.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600;700&family=Mukta:wght@400;600;700;800&family=Noto+Sans+Tamil:wght@400;700&family=Noto+Sans+Telugu:wght@400;700&family=Noto+Sans+Kannada:wght@400;700&family=Noto+Sans+Malayalam:wght@400;700&family=Noto+Sans+Gujarati:wght@400;700&family=Noto+Sans+Gurmukhi:wght@400;700&family=Noto+Sans+Oriya:wght@400;700&family=Noto+Nastaliq+Urdu:wght@400;700&display=swap" rel="stylesheet">
<style>
${r('src/styles.css')}
</style>
</head>
<body>
<div id="root"><p style="padding:24px;font:18px system-ui">Loading Bolti Parchi…</p></div>
<script>/* React 18.3.1 (MIT) */
${safe(lib('react/umd/react.production.min.js'))}</script>
<script>/* ReactDOM 18.3.1 (MIT) */
${safe(lib('react-dom/umd/react-dom.production.min.js'))}</script>
<script>/* htm 3.1.1 (Apache-2.0) */
${safe(lib('htm/dist/htm.umd.js'))}</script>
<script>
${safe(r('src/logic.js'))}
</script>
<script>
${safe(r('src/langs.js'))}
</script>
<script>
${safe(r('src/engine.js'))}
</script>
<script>
${safe(r('src/app.js'))}
</script>
</body>
</html>
`;
fs.mkdirSync(__dirname + '/dist', { recursive: true });
fs.writeFileSync(__dirname + '/dist/index.html', html);
fs.writeFileSync(__dirname + '/index.html', html); // same page at the top level, for static hosts
console.log('dist/index.html', (html.length / 1024).toFixed(0) + ' KB');
