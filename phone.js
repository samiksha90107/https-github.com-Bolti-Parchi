// Bolti Parchi — real phone calls through Twilio (optional). No npm packages.
// The app in the browser still runs every step of the call (greeting, notices, 1-2-3 choices,
// double confirmation, 108). This relay only carries it to a real phone:
//   browser -> /api/phone/say  : lines to speak, then "listen" or "hang up"
//   Twilio  -> /phone/twiml    : asks what to do next and brings the patient's key press or speech
//   browser <- /api/phone/events: "answered", "input", "ended" (long poll)
// Without TWILIO_* settings every phone route answers "phone: key not set" and the app works as before.
'use strict';
const crypto = require('crypto');

const env = process.env;
const API = () => (env.TWILIO_API_BASE || 'https://api.twilio.com').replace(/\/$/, '');
const real = (v) => !!v && !/^your[-_ ]/i.test(String(v).trim());
const cfg = () => ({ sid: (env.TWILIO_ACCOUNT_SID || '').trim(), token: (env.TWILIO_AUTH_TOKEN || '').trim(), from: (env.TWILIO_FROM || '').trim(), base: (env.PUBLIC_URL || '').trim().replace(/\/$/, '') });
const ready = () => { const c = cfg(); return real(c.sid) && real(c.token) && real(c.from); };
const allowList = () => (env.PHONE_ALLOW || '').split(',').map((x) => x.trim()).filter(Boolean);

// Voice and speech-recognition language for each call language. Odia has no phone voice yet:
// the app sends its English lines instead. Change a voice here if Twilio rejects it.
const VOICE = {
  hi: ['Polly.Aditi', 'hi-IN'], hing: ['Polly.Aditi', 'hi-IN'], en: ['Polly.Aditi', 'en-IN'],
  bn: ['Google.bn-IN-Standard-A', 'bn-IN'], ta: ['Google.ta-IN-Standard-A', 'ta-IN'], te: ['Google.te-IN-Standard-D', 'te-IN'],
  mr: ['Google.mr-IN-Standard-A', 'mr-IN'], gu: ['Google.gu-IN-Standard-C', 'gu-IN'], kn: ['Google.kn-IN-Standard-A', 'kn-IN'],
  ml: ['Google.ml-IN-Standard-A', 'ml-IN'], pa: ['Google.pa-IN-Standard-A', 'pa-IN'], ur: ['Google.ur-IN-Standard-A', 'ur-IN'],
};
const HEAR = { hi: 'hi-IN', hing: 'hi-IN', en: 'en-IN', bn: 'bn-IN', ta: 'ta-IN', te: 'te-IN', mr: 'mr-IN', gu: 'gu-IN', kn: 'kn-IN', ml: 'ml-IN', pa: 'pa-Guru-IN', ur: 'ur-IN', or: 'or-IN' };
const SPEAKS = Object.keys(VOICE);
const FINAL = ['completed', 'busy', 'no-answer', 'failed', 'canceled'];

const calls = new Map();
const recent = []; // start times, for a simple hourly limit
const esc = (t) => String(t).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const xml = (inner) => '<?xml version="1.0" encoding="UTF-8"?><Response>' + inner + '</Response>';
const isLocal = (host) => /^(localhost|127\.|0\.0\.0\.0|\[::1\]|::1)/i.test(host || '');

function origin(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const proto = String(req.headers['x-forwarded-proto'] || (req.socket && req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim();
  return { host, url: proto + '://' + host };
}
function push(s, ev) { ev.n = s.events.length + 1; s.events.push(ev); s.waiters.splice(0).forEach((f) => f()); }
function finish(s, status) {
  if (s.ended) return;
  s.ended = true; push(s, { type: 'ended', status: status || 'completed' });
  if (s.held) answer(s, xml('<Hangup/>'));
  setTimeout(() => calls.delete(s.id), 10 * 60 * 1000);
}
function answer(s, body) {
  const r = s.held; if (!r) return;
  s.held = null; clearTimeout(s.heldTimer);
  r.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8', 'Cache-Control': 'no-store' }); r.end(body);
}
function sayXml(x) { const v = VOICE[x.lang] || VOICE.en; return '<Say voice="' + v[0] + '" language="' + v[1] + '">' + esc(x.text) + '</Say>'; }
function build(s, f) {
  const says = (f.says || []).filter((x) => x && x.text).slice(0, 12).map(sayXml).join('');
  if (f.then !== 'gather') return xml(says + '<Hangup/>');
  const hints = f.hints ? ' hints="' + esc(String(f.hints).slice(0, 900)) + '"' : '';
  return xml('<Gather input="' + (f.keypad ? 'dtmf' : 'dtmf speech') + '" numDigits="1" timeout="5" speechTimeout="2" language="' + (HEAR[s.lang] || 'en-IN') +
    '" action="' + esc(s.base + '/phone/twiml/' + s.id) + '" method="POST" actionOnEmptyResult="true"' + hints + '>' + says + '</Gather>');
}
function validSig(req, s, params) {
  const sig = String(req.headers['x-twilio-signature'] || ''); if (!sig) return false;
  const data = s.base + req.url + Object.keys(params).sort().map((k) => k + params[k]).join('');
  const want = crypto.createHmac('sha1', cfg().token).update(Buffer.from(data, 'utf8')).digest('base64');
  const a = Buffer.from(sig), b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function readBody(req, max) {
  return new Promise((ok, bad) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > max) { bad(new Error('too large')); req.destroy(); } }); req.on('end', () => ok(b)); req.on('error', bad); });
}
const sendJson = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };

async function twilio(path, params) {
  const c = cfg();
  const r = await fetch(API() + '/2010-04-01/Accounts/' + encodeURIComponent(c.sid) + path, {
    method: 'POST', body: params,
    headers: { Authorization: 'Basic ' + Buffer.from(c.sid + ':' + c.token).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j && j.message) || 'Twilio answered ' + r.status);
  return j;
}

function health() {
  if (!ready()) return { ready: false, message: 'phone: key not set' };
  return { ready: true, message: 'phone ready', from: cfg().from, speaks: SPEAKS };
}

// Returns true when it handled the request.
async function handle(req, res, url) {
  const p = url.pathname;
  if (!p.startsWith('/api/phone/') && !p.startsWith('/phone/')) return false;
  try {
    // ----- from the browser -----
    if (req.method === 'POST' && p === '/api/phone/call') {
      if (!ready()) return sendJson(res, 503, { error: 'phone: key not set', hint: 'Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM to .env (see README).' }), true;
      const b = JSON.parse((await readBody(req, 4000)) || '{}');
      const to = String(b.to || '').replace(/[\s()-]/g, '');
      if (!/^\+[1-9]\d{7,14}$/.test(to)) return sendJson(res, 400, { error: 'Phone number must look like +919876543210' }), true;
      const allow = allowList();
      if (allow.length && !allow.includes(to)) return sendJson(res, 403, { error: to + ' is not in PHONE_ALLOW' }), true;
      const now = Date.now(); while (recent.length && now - recent[0] > 3600e3) recent.shift();
      if (recent.length >= 30) return sendJson(res, 429, { error: 'Too many calls this hour' }), true;
      const o = origin(req); const base = cfg().base || o.url;
      if (!cfg().base && isLocal(o.host) && !env.TWILIO_API_BASE) return sendJson(res, 400, { error: 'Twilio cannot reach localhost. Open the app through its public https address (README: “Real phone calls”), or set PUBLIC_URL.' }), true;
      const s = { id: crypto.randomBytes(12).toString('hex'), to, lang: HEAR[b.lang] ? b.lang : 'hi', kind: b.kind === 'alert' ? 'alert' : 'dose', base, events: [], waiters: [], flush: null, held: null, last: null, answered: false, ended: false };
      calls.set(s.id, s); recent.push(now);
      const q = new URLSearchParams({ To: to, From: cfg().from, Url: base + '/phone/twiml/' + s.id, Method: 'POST', StatusCallback: base + '/phone/status/' + s.id, StatusCallbackMethod: 'POST', Timeout: '30' });
      ['initiated', 'ringing', 'answered', 'completed'].forEach((e) => q.append('StatusCallbackEvent', e));
      try { s.sid = (await twilio('/Calls.json', q)).sid; } catch (e) { calls.delete(s.id); return sendJson(res, 502, { error: String(e.message || e) }), true; }
      console.log('Phone: calling ' + to.slice(0, -4).replace(/\d/g, '•') + to.slice(-4) + ' (' + s.kind + ', ' + s.lang + ')');
      return sendJson(res, 200, { id: s.id }), true;
    }
    let m = p.match(/^\/api\/phone\/events\/([a-f0-9]{24})$/);
    if (req.method === 'GET' && m) {
      const s = calls.get(m[1]); if (!s) return sendJson(res, 404, { error: 'no such call', ended: true }), true;
      const after = parseInt(url.searchParams.get('after') || '0', 10) || 0;
      const reply = () => sendJson(res, 200, { events: s.events.filter((e) => e.n > after), ended: s.ended });
      if (s.events.length > after || s.ended) return reply(), true;
      let done = false; const go = () => { if (!done) { done = true; clearTimeout(t); reply(); } };
      const t = setTimeout(go, 20000); s.waiters.push(go); req.on('close', () => { done = true; clearTimeout(t); });
      return true;
    }
    m = p.match(/^\/api\/phone\/say\/([a-f0-9]{24})$/);
    if (req.method === 'POST' && m) {
      const s = calls.get(m[1]); if (!s || s.ended) return sendJson(res, 410, { error: 'call has ended' }), true;
      const f = JSON.parse((await readBody(req, 20000)) || '{}');
      s.flush = { says: Array.isArray(f.says) ? f.says : [], then: f.then === 'gather' ? 'gather' : 'hangup', keypad: !!f.keypad, hints: f.hints || '' };
      if (s.held) { const body = build(s, s.flush); if (s.flush.then === 'gather') s.last = body; s.flush = null; answer(s, body); }
      return sendJson(res, 200, { ok: true }), true;
    }
    m = p.match(/^\/api\/phone\/end\/([a-f0-9]{24})$/);
    if (req.method === 'POST' && m) {
      const s = calls.get(m[1]); if (!s) return sendJson(res, 200, { ok: true }), true;
      if (s.held) answer(s, xml('<Hangup/>'));
      else if (s.sid && !s.ended) twilio('/Calls/' + s.sid + '.json', new URLSearchParams({ Status: s.answered ? 'completed' : 'canceled' })).catch(() => {});
      return sendJson(res, 200, { ok: true }), true;
    }
    // ----- from Twilio -----
    m = p.match(/^\/phone\/(twiml|status)\/([a-f0-9]{24})$/);
    if (req.method === 'POST' && m) {
      const s = calls.get(m[2]);
      const params = Object.fromEntries(new URLSearchParams(await readBody(req, 20000)));
      if (!s) { res.writeHead(200, { 'Content-Type': 'text/xml' }); res.end(xml('<Hangup/>')); return true; }
      if (!validSig(req, s, params)) { console.log('Phone: Twilio signature did not match. Check PUBLIC_URL / the address you opened the app on.'); res.writeHead(403); res.end(); return true; }
      if (m[1] === 'status') {
        const st = String(params.CallStatus || '');
        if (st === 'ringing') push(s, { type: 'ringing' });
        if (FINAL.includes(st)) finish(s, st);
        res.writeHead(204); res.end(); return true;
      }
      if (s.ended) { res.writeHead(200, { 'Content-Type': 'text/xml' }); res.end(xml('<Hangup/>')); return true; }
      if (url.searchParams.get('w') !== '1') {
        const digits = String(params.Digits || ''); const speech = String(params.SpeechResult || '').trim();
        if (!s.answered) { s.answered = true; s.flush = null; push(s, { type: 'answered' }); }
        else if (digits === '9' && s.last) { res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' }); res.end(s.last); return true; }
        else { s.flush = null; const conf = parseFloat(params.Confidence); push(s, { type: 'input', digits, speech, conf: conf > 0 ? conf : null }); }
      }
      if (s.held) answer(s, xml('<Pause length="1"/>'));
      s.held = res;
      if (s.flush) { const body = build(s, s.flush); if (s.flush.then === 'gather') s.last = body; s.flush = null; answer(s, body); return true; }
      // The app answers within a moment; if it doesn't, keep the line open and ask Twilio to come back.
      s.heldTimer = setTimeout(() => answer(s, xml('<Pause length="1"/><Redirect method="POST">' + esc(s.base + '/phone/twiml/' + s.id + '?w=1') + '</Redirect>')), 9000);
      return true;
    }
    sendJson(res, 404, { error: 'not found' }); return true;
  } catch (e) {
    if (!res.headersSent) sendJson(res, 500, { error: String(e.message || e) });
    return true;
  }
}

module.exports = { handle, health, ready, VOICE, HEAR, _calls: calls };
