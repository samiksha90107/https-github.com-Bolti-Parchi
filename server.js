// Bolti Parchi — tiny server with no dependencies.
// Serves the app on PORT (default 3000). Optional: set ANTHROPIC_API_KEY to let the app use Claude
// for reading dictation and understanding unusual replies. Optional: set TWILIO_* to ring real phones
// (phone.js). Without keys the app still works fully and reports "key not set".
const http = require('http');
const fs = require('fs');
const path = require('path');

// Read .env if present (optional; the app must start without it).
try {
  fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/).forEach((line) => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  });
} catch (e) { /* no .env file: fine */ }

const phone = require('./phone');
const PORT = parseInt(process.env.PORT || '3000', 10);
const KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const HAS_KEY = KEY !== '' && !/^your[-_ ]/i.test(KEY);
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5';
const PAGE = [path.join(__dirname, 'dist', 'index.html'), path.join(__dirname, 'index.html')].find((p) => fs.existsSync(p));

function send(res, code, type, body) {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}
const json = (res, code, obj) => send(res, code, 'application/json; charset=utf-8', JSON.stringify(obj));

async function askClaude(prompt) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: MODEL, max_tokens: 700, messages: [{ role: 'user', content: prompt }] }),
  });
  if (!r.ok) throw new Error('AI service returned ' + r.status);
  const j = await r.json();
  return (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (await phone.handle(req, res, url)) return;
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    if (!PAGE) return send(res, 500, 'text/plain; charset=utf-8', 'index.html not found. Run: npm run build');
    return send(res, 200, 'text/html; charset=utf-8', fs.readFileSync(PAGE));
  }
  if (req.method === 'GET' && url.pathname === '/api/health') return json(res, 200, { ok: true, llm: HAS_KEY, model: HAS_KEY ? MODEL : null, message: HAS_KEY ? 'AI key set' : 'key not set', phone: phone.health() });
  if (req.method === 'POST' && url.pathname === '/api/llm') {
    if (!HAS_KEY) return json(res, 503, { error: 'key not set', hint: 'Add ANTHROPIC_API_KEY to .env to turn on AI reading. The app works without it.' });
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 20000) req.destroy(); });
    req.on('end', async () => {
      try {
        const { prompt } = JSON.parse(body || '{}');
        if (typeof prompt !== 'string' || !prompt.trim()) return json(res, 400, { error: 'prompt missing' });
        json(res, 200, { text: await askClaude(prompt.slice(0, 8000)) });
      } catch (e) { json(res, 502, { error: String(e.message || e) }); }
    });
    return;
  }
  send(res, 404, 'text/plain; charset=utf-8', 'Not found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Bolti Parchi running at http://localhost:${PORT}`);
  console.log(HAS_KEY ? `AI reading on (model ${MODEL})` : 'AI key not set — using built-in rules (the app works fully without it)');
  console.log(phone.ready() ? 'Real phone calls on (Twilio)' : 'Phone: key not set — calls play in the browser (add TWILIO_* to ring a real phone)');
});
