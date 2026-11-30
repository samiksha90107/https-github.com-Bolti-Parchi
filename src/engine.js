/* Bolti Parchi — store, speech adapters, LLM adapter and the call engine. */
(function () {
  'use strict';
  const LANGS = BP.LANGS;
  const VERSION = 6;
  const CHECK = [
    { k: 'dictate', label: 'Doctor dictates' }, { k: 'verify', label: 'Doctor verifies' }, { k: 'dots', label: 'Pharmacist assigns dots' },
    { k: 'dose', label: 'Dose-time call' }, { k: 'stop', label: 'Stop call' }, { k: 'question', label: 'Patient asks a question' }, { k: 'missed', label: 'Missed-dose alert' },
  ];

  // ---------- Demo data ----------
  function seedMeds(pid) {
    return [
      { id: pid + '_aml', pid, name: 'Amlodipine', strength: 5, unit: 'mg', dose: 1, times: ['morning'], food: 'any', days: 30, dotPattern: 1, active: true, verified: true, startDay: -10, notice: null, pending: null },
      { id: pid + '_amx', pid, name: 'Amoxicillin', strength: 500, unit: 'mg', dose: 1, times: ['morning', 'night'], food: 'after', days: 5, dotPattern: 3, active: true, verified: true, startDay: -3, notice: null, pending: null },
    ];
  }
  function seedLogs(pid, misses, seq) {
    const out = [];
    for (let d = -6; d <= -1; d++) for (const slot of ['morning', 'night']) for (const [k, times, start] of [['aml', ['morning'], -10], ['amx', ['morning', 'night'], -3]]) {
      if (!times.includes(slot) || d < start) continue;
      out.push({ id: 'h' + pid + seq, pid, medId: pid + '_' + k, day: d, slot, status: misses.includes(d + ':' + slot + ':' + k) ? 'Missed' : 'Taken', via: 'voice', at: { day: d, min: BP.SLOT_MIN[slot] + 3 }, seq: ++seq });
    }
    return out;
  }
  function freshUI() { return { call: null, cg: null, qcall: null, toast: null, parse: {}, caps: 0, sound: null }; }
  function seed() {
    const nm = (key, base) => { const o = Object.assign({}, base); for (const [c, v] of Object.entries(BP.NAMES || {})) o[c] = v[key]; return o; };
    const patients = [
      { id: 'shanti', name: 'Shanti', names: nm('shanti', { hi: 'शांति', bn: 'শান্তি', hing: 'Shanti', en: 'Shanti' }), age: 64, gender: 'f', lang: 'hi',
        caregiver: { name: 'Ramesh', relation: 'Son', lang: 'hi' }, asha: { name: 'Sunita Devi', relation: 'ASHA worker', lang: 'hi' } },
      { id: 'sujata', name: 'Sujata', names: nm('sujata', { hi: 'सुजाता', bn: 'সুজাতা', hing: 'Sujata', en: 'Sujata' }), age: 58, gender: 'f', lang: 'bn',
        caregiver: { name: 'Rina', relation: 'Daughter', lang: 'bn' }, asha: { name: 'Mousumi Das', relation: 'ASHA worker', lang: 'bn' } },
    ];
    return {
      v: VERSION, pid: 'shanti', patients, clocks: { shanti: { day: 0, min: 475 }, sujata: { day: 0, min: 475 } },
      meds: [...seedMeds('shanti'), ...seedMeds('sujata')], drafts: {},
      logs: [...seedLogs('shanti', ['-5:morning:aml', '-2:night:amx'], 0), ...seedLogs('sujata', ['-4:morning:aml', '-3:night:amx', '-1:morning:amx'], 100)],
      recalls: [], questions: [], alerts: [], syn: JSON.parse(JSON.stringify(BP.DEFAULT_SYN)), synSuggest: [], seq: 1000,
      demo: { noisy: false, keypad: false, gloss: true, mute: false, done: {}, started: {}, finished: {} }, log: [], ui: freshUI(),
    };
  }

  // ---------- Store ----------
  const KEY = 'bolti-parchi:v' + VERSION;
  let S = null; const subs = new Set();
  try { const raw = localStorage.getItem(KEY); const s = raw && JSON.parse(raw); if (s && s.v === VERSION) { s.ui = freshUI(); S = s; } } catch (e) { /* storage unavailable */ }
  if (!S) S = seed();
  function save() { try { const { ui, ...rest } = S; localStorage.setItem(KEY, JSON.stringify(rest)); } catch (e) { /* ignore */ } }
  function commit(fn) { const n = structuredClone(S); fn(n); S = n; save(); subs.forEach((f) => f()); }
  const get = () => S;
  const pat = (s, id) => s.patients.find((p) => p.id === (id || s.pid)) || s.patients[0];
  const nameIn = (p, L) => (p.names && p.names[L]) || p.name;
  const medsOf = (s, pid) => s.meds.filter((m) => m.pid === pid);
  function addLog(n, pid, text, kind) { n.log.unshift({ id: BP.uid('ev'), pid, at: { ...(n.clocks[pid] || { day: 0, min: 0 }) }, text, kind: kind || '' }); n.log = n.log.slice(0, 120); }
  function tick(n, pid, k, pre) {
    const d = n.demo.done[pid] || (n.demo.done[pid] = {});
    if (d[k]) return; d[k] = pre ? 'pre' : true;
    if (!n.demo.started[pid]) n.demo.started[pid] = Date.now();
    if (CHECK.every((c) => d[c.k]) && !n.demo.finished[pid]) n.demo.finished[pid] = Date.now() - n.demo.started[pid];
  }
  let toastT = null;
  function toast(text) { commit((n) => { n.ui.toast = { text, id: Date.now() }; }); clearTimeout(toastT); toastT = setTimeout(() => commit((n) => { n.ui.toast = null; }), 3400); }
  const bump = () => commit((n) => { n.ui.caps = Date.now(); });
  function reset() { const keepCaps = S.ui.caps; S = seed(); S.ui.caps = keepCaps; save(); Engine.call = null; Engine.cgQueue = []; Voice.stop(); Ring.stop(); subs.forEach((f) => f()); }

  // ---------- Page capabilities (Claude artifact runtime). Null when opened elsewhere. ----------
  const cap = (name) => { try { return window.claude && typeof window.claude.use === 'function' ? Promise.resolve(window.claude.use(name)).catch(() => null) : Promise.resolve(null); } catch (e) { return Promise.resolve(null); } };

  // ---------- Ring tone ----------
  const Ring = {
    ctx: null, timer: null,
    unlock() { try { if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)(); if (this.ctx.state === 'suspended') this.ctx.resume(); } catch (e) { this.ctx = null; } },
    burst(t0, len) {
      const c = this.ctx; const g = c.createGain(); g.connect(c.destination); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.08, t0 + 0.02); g.gain.setValueAtTime(0.08, t0 + len - 0.03); g.gain.linearRampToValueAtTime(0, t0 + len);
      [400, 450].forEach((f) => { const o = c.createOscillator(); o.frequency.value = f; o.connect(g); o.start(t0); o.stop(t0 + len); });
    },
    start() { this.stop(); if (S.demo.mute || !this.ctx) return; const ring = () => { try { const t = this.ctx.currentTime; this.burst(t, 0.4); this.burst(t + 0.6, 0.4); } catch (e) { /* ignore */ } }; ring(); this.timer = setInterval(ring, 3000); },
    stop() { clearInterval(this.timer); this.timer = null; },
    beep() { try { if (this.ctx && !S.demo.mute) this.burst(this.ctx.currentTime + 0.02, 0.3); } catch (e) { /* ignore */ } },
  };

  // ---------- Speaking: device voice for the language, else Claude voice, else on-screen text ----------
  const Voice = {
    voices: [], tts: null, speaking: false, tok: 0, cur: null, failed: {}, last: null, lastErr: '',
    init() {
      try {
        if ('speechSynthesis' in window) {
          const ld = () => { this.voices = window.speechSynthesis.getVoices() || []; if (S) bump(); };
          ld(); window.speechSynthesis.onvoiceschanged = ld;
        }
      } catch (e) { /* no speech synthesis */ }
    },
    // Human-sounding voices first: Edge's "Online (Natural)" neural voices, then other online/Google voices.
    rank(v) { const n = (v && v.name) || ''; return /natural|neural/i.test(n) ? 0 : /online/i.test(n) ? 1 : /google/i.test(n) ? 2 : 3; },
    list(L) {
      const norm = (x) => String(x.lang || '').replace('_', '-').toLowerCase(); const v = this.voices;
      const tag = (L === 'doctor' ? 'en-IN' : LANGS[L].tts).toLowerCase();
      let m = v.filter((x) => norm(x) === tag);
      if (!m.length && (L === 'en' || L === 'hing' || L === 'doctor')) { m = v.filter((x) => norm(x).startsWith('en-in')); if (!m.length) m = v.filter((x) => norm(x).startsWith('en')); }
      if (!m.length) m = v.filter((x) => norm(x).startsWith(tag.slice(0, 2)));
      return m.slice().sort((a, b) => this.rank(a) - this.rank(b));
    },
    pick(L) {
      const list = this.list(L); const want = S && S.demo && S.demo.voiceName && S.demo.voiceName[L];
      return (want && list.find((x) => x.name === want)) || list[0] || null;
    },
    // Voices to try, in order. A voice that fails once is skipped for that language until the next sound check.
    order(L) {
      const pref = S.demo.voice || 'auto';
      const dev = this.pick(L) && !this.failed['device:' + L] ? 'device' : null;
      const cl = this.tts && !this.failed['claude:' + L] ? 'claude' : null;
      return (pref === 'claude' ? [cl, dev] : pref === 'device' ? [dev] : [dev, cl]).filter(Boolean);
    },
    engine(L) { if (S.demo.mute) return 'muted'; return this.order(L)[0] || 'text'; },
    describe(L) {
      const e = this.engine(L);
      if (e === 'device') { const v = this.pick(L); return (this.rank(v) === 0 ? 'Natural voice · ' : 'Device voice · ') + v.name + (this.tts ? ' (Claude voice as backup)' : ''); }
      if (e === 'claude') return 'Claude voice';
      if (e === 'muted') return 'Muted (text only)';
      return 'No voice for this language here — text only';
    },
    tryDevice(text, L, o) {
      return new Promise((res) => {
        let started = false, done = false, t1 = null, t2 = null; const v = this.pick(L);
        const end = (r) => { if (done) return; done = true; clearTimeout(t1); clearTimeout(t2); if (this.cur === stopper) this.cur = null; res(r); };
        const stopper = () => { try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ } end('stopped'); };
        this.cur = stopper;
        let u;
        try { u = new SpeechSynthesisUtterance(text); u.voice = v; u.lang = v.lang; u.rate = o.rate || 0.92; u.volume = 1; } catch (e) { this.lastErr = 'device voice unavailable'; end('fail'); return; }
        u.onstart = () => { started = true; };
        u.onend = () => { if (!started) this.lastErr = 'device voice ended without speaking'; end(started ? 'ok' : 'fail'); };
        u.onerror = (e) => { const er = e && e.error; if (er === 'interrupted' || er === 'canceled') end('stopped'); else { this.lastErr = 'device voice error: ' + (er || 'unknown'); end('fail'); } };
        try { window.speechSynthesis.cancel(); window.speechSynthesis.resume(); } catch (e) { /* ignore */ }
        setTimeout(() => { if (!done) { try { window.speechSynthesis.speak(u); } catch (e) { this.lastErr = 'device voice blocked'; end('fail'); } } }, 80);
        t1 = setTimeout(() => { if (!started && !done) { this.lastErr = 'device voice did not start'; try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ } end('fail'); } }, 4000);
        t2 = setTimeout(() => end('ok'), Math.min(40000, 4000 + text.length * 160));
      });
    },
    tryClaude(text, L, o) {
      return new Promise((res) => {
        let done = false, t = null;
        const end = (r) => { if (done) return; done = true; clearTimeout(t); if (this.cur === stopper) this.cur = null; res(r); };
        const stopper = () => { try { this.tts && this.tts.stop(); } catch (e) { /* ignore */ } end('stopped'); };
        this.cur = stopper;
        const lang = L === 'doctor' ? 'en' : L === 'hing' ? 'hi' : LANGS[L].tts.slice(0, 2);
        t = setTimeout(() => end('ok'), Math.min(45000, 6000 + text.length * 170));
        Promise.resolve().then(() => this.tts.speak(text, { language: lang, rate: o.rate || 0.92 })).then(() => end('ok'), (e) => {
          const code = e && e.code;
          if (code === 'viewer_stopped') { end('stopped'); return; }
          if (code === 'not_granted') { this.tts = null; bump(); }
          this.lastErr = 'Claude voice: ' + (code || 'error'); end('fail');
        });
      });
    },
    async speak(text, L, o) {
      o = o || {}; this.stop(); const tok = ++this.tok; this.speaking = true;
      let used = 'text';
      if (!S.demo.mute) {
        for (const eng of this.order(L)) {
          const r = eng === 'device' ? await this.tryDevice(text, L, o) : await this.tryClaude(text, L, o);
          if (tok !== this.tok) return;
          if (r === 'ok') { used = eng; break; }
          if (r === 'stopped') { this.done(tok); return; }
          this.failed[eng + ':' + L] = true; bump();
        }
      }
      this.last = { L, engine: S.demo.mute ? 'muted' : used, voice: used === 'device' ? (this.pick(L) || {}).name : '', err: used === 'text' ? this.lastErr : '' };
      if (used === 'text') await this.sleep(Math.min(5200, 500 + text.length * (S.demo.mute ? 28 : 42)));
      this.done(tok);
    },
    sleep(ms) { return new Promise((r) => { const t = setTimeout(() => { if (this.cur === c) this.cur = null; r(); }, ms); const c = () => { clearTimeout(t); r(); }; this.cur = c; }); },
    done(tok) { if (tok === this.tok) { this.speaking = false; this.cur = null; } },
    stop() {
      this.tok++; this.speaking = false;
      const c = this.cur; this.cur = null; if (c) c();
      try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    },
    // Beep first (proves the speakers work), then a real line in the patient's language.
    async check(L) {
      this.failed = {}; this.lastErr = ''; Ring.unlock(); Ring.beep();
      const P = pat(S); const name = nameIn(P, L);
      commit((n) => { n.ui.sound = { L, state: 'playing' }; });
      await new Promise((r) => setTimeout(r, 450));
      await this.speak(BP.say(L, 'greet', { name, g: P.gender }) + ' ' + BP.say(L, 'take', { n: 2, dose: 1 }), L);
      const last = this.last || {};
      commit((n) => { n.ui.sound = { L, state: 'done', engine: last.engine, voice: last.voice, err: last.err, voices: this.voices.length, tts: !!this.tts, ring: !!Ring.ctx }; });
    },
  };

  // ---------- Listening: Claude dictation in the artifact, Web Speech API elsewhere ----------
  const Ears = {
    dict: null, SR: window.SpeechRecognition || window.webkitSpeechRecognition || null, blocked: false, active: null, stopImpl: null, cb: {},
    mode() { if (this.dict) return 'claude'; if (this.SR && !this.blocked) return 'web'; return 'none'; },
    describe() { const m = this.mode(); return m === 'claude' ? 'Claude dictation' : m === 'web' ? 'Web Speech API (hi-IN · bn-IN · en-IN)' : 'No microphone here — use the keypad or the voice simulator'; },
    attach(d) {
      this.dict = d;
      try { d.onPartial((x) => this.cb.partial && this.cb.partial(x)); d.onFinal((x) => this.cb.final && this.cb.final(x)); d.onState((x) => this.cb.state && this.cb.state(x)); } catch (e) { this.dict = null; }
    },
    // Call straight from a click: nothing is awaited before start().
    listen(tag, o) {
      o = o || {}; this.stop();
      return new Promise((resolve) => {
        const silenceMs = o.silenceMs || 5000, endMs = o.endSilenceMs || 1200;
        let finalText = '', conf = null, timer = null, done = false;
        const finish = (extra) => { if (done) return; done = true; clearTimeout(timer); this.active = null; this.cb = {}; const t = finalText.trim(); resolve(extra || (t ? { text: t, conf: conf || 0.85 } : { silence: true })); };
        const arm = (ms) => { clearTimeout(timer); timer = setTimeout(() => this.stop(), ms); };
        this.active = { finish };
        if (this.dict) {
          const d = this.dict;
          this.cb = {
            partial: ({ text }) => { if (done) return; o.onPartial && o.onPartial((finalText + ' ' + text).trim()); arm(silenceMs); },
            final: ({ text }) => { if (done) return; finalText += ' ' + text; o.onPartial && o.onPartial(finalText.trim()); arm(o.continuous ? 2600 : endMs); },
            state: ({ state }) => { if (state === 'idle') setTimeout(() => finish(), 50); },
          };
          this.stopImpl = () => { Promise.resolve().then(() => d.stop()).catch(() => {}).then(() => finish()); };
          Promise.resolve(d.start()).catch((e) => {
            const code = e && e.code;
            if (code === 'not_granted') this.dict = null;
            finish({ error: code === 'not_granted' ? 'Microphone not allowed. Use the buttons or the voice simulator.' : 'The microphone did not start. Tap again.' });
          });
          arm(silenceMs);
        } else if (this.SR && !this.blocked) {
          let r;
          try { r = new this.SR(); } catch (e) { finish({ error: 'Speech recognition is unavailable.' }); return; }
          r.lang = tag; r.interimResults = true; r.continuous = !!o.continuous; r.maxAlternatives = 1;
          r.onresult = (e) => {
            let interim = '';
            for (let i = e.resultIndex; i < e.results.length; i++) { const res = e.results[i]; if (res.isFinal) { finalText += ' ' + res[0].transcript; conf = res[0].confidence || conf; } else interim += res[0].transcript; }
            o.onPartial && o.onPartial((finalText + ' ' + interim).trim());
            arm(finalText ? (o.continuous ? 2600 : 400) : silenceMs);
          };
          r.onerror = (e) => {
            if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { this.blocked = true; bump(); finish({ error: 'The microphone is blocked here. Use the buttons or the voice simulator.' }); }
            else if (e.error === 'no-speech') finish({ silence: true });
            else if (e.error === 'network') finish({ error: 'Speech service unreachable (needs internet).' });
          };
          r.onend = () => finish();
          this.stopImpl = () => { try { r.stop(); } catch (e) { finish(); } };
          try { r.start(); arm(silenceMs); } catch (e) { finish({ error: 'The microphone did not start.' }); }
        } else finish({ error: 'No speech recognition in this browser. Use the buttons or the voice simulator.' });
      });
    },
    stop() { if (this.active) { if (this.stopImpl) this.stopImpl(); else this.active.finish(); } },
  };

  // ---------- LLM: extracts and classifies only. Patients only ever hear fixed, verified templates. ----------
  function parseJSON(t) { const s = String(t || ''); const a = s.search(/[[{]/); const b = Math.max(s.lastIndexOf(']'), s.lastIndexOf('}')); if (a < 0 || b < a) return null; try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; } }
  const numOrNull = (v) => { const n = typeof v === 'string' ? parseFloat(v) : v; return typeof n === 'number' && isFinite(n) && n > 0 ? n : null; };
  const LLM = {
    s: null, off: false, last: '', server: false, keyMissing: false,
    ok() { return (!!this.s || this.server) && !this.off; },
    describe() { if (this.s && !this.off) return 'Claude (LLM) after the answer lists; fixed sentences speak'; if (this.server) return 'Claude via this server (API key set)'; if (this.keyMissing) return 'AI key not set — using built-in rules (add ANTHROPIC_API_KEY to .env to turn on AI)'; return 'Built-in rules and answer lists'; },
    async ask(prompt, ms) {
      if (!this.ok()) return null;
      if (!this.s && this.server) {
        const ac = new AbortController(); const to = setTimeout(() => ac.abort(), ms || 12000);
        try {
          const r = await fetch('api/llm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt }), signal: ac.signal });
          if (r.status === 503) { this.server = false; this.keyMissing = true; bump(); return null; }
          if (!r.ok) return null;
          const j = await r.json(); return parseJSON(j.text);
        } catch (e) { return null; } finally { clearTimeout(to); }
      }
      const ac = new AbortController(); const to = setTimeout(() => ac.abort(), ms || 12000);
      try {
        if (typeof this.s.json === 'function') {
          try { const v = await this.s.json(prompt, { modelTier: 'quick', signal: ac.signal }); if (v != null) return typeof v === 'string' ? parseJSON(v) : v; } catch (e) { if (e && e.code === 'not_granted') throw e; }
        }
        const r = await this.s(prompt, { modelTier: 'quick', signal: ac.signal });
        return parseJSON(r && r.text);
      } catch (e) {
        if (e && e.code === 'not_granted') { this.off = true; bump(); }
        return null;
      } finally { clearTimeout(to); }
    },
    async rx(text) {
      const v = await this.ask(
        'Convert a doctor\'s dictated prescription (English or Hinglish, fast, from speech-to-text in a noisy clinic) into JSON. ' +
        'Return ONLY a JSON array. Each item: {"name": medicine name EXACTLY as heard, do not correct spelling, "strength": number or null, "unit": "mg"|"mcg"|"g"|"ml"|"unit", ' +
        '"dose": tablets per time as a number (0.5 for half) or null if not said, "times": array of "morning"|"afternoon"|"evening"|"night", "food": "before"|"after"|"any", "days": number or null}. ' +
        'Hints: subah=morning, dopahar=afternoon, shaam=evening, raat=night, khane ke baad=after food, khane se pehle or khali pet=before food, ek goli=1 tablet, aadhi=0.5, din=days, hafta=7 days, mahina=30 days, ' +
        '1-0-1=morning and night, BD=morning and night, TDS=morning, afternoon and night, OD=morning. Never invent a value that was not said; use null.\nDictation: ' + JSON.stringify(text), 15000);
      const arr = Array.isArray(v) ? v : v && Array.isArray(v.rows) ? v.rows : null;
      if (!arr) return null;
      return arr.map((o) => ({
        id: BP.uid('rx'), raw: String(o.name || '').trim(), name: String(o.name || '').trim(), strength: numOrNull(o.strength),
        unit: ['mg', 'mcg', 'g', 'ml', 'unit'].includes(o.unit) ? o.unit : 'mg', dose: numOrNull(o.dose),
        times: BP.SLOTS.filter((x) => Array.isArray(o.times) && o.times.includes(x)), food: ['before', 'after'].includes(o.food) ? o.food : 'any', days: numOrNull(o.days),
      })).filter((r) => r.name);
    },
    async intent(text, ctx, L) {
      const q = { dose: ['"Have you taken the tablet?"', ['TAKEN', 'LATER', 'NOT_TAKEN']], yesno: ['a yes/no question', ['YES', 'NO']], notice: ['"This tablet is now stopped. Did you understand?"', ['UNDERSTOOD', 'NOT_UNDERSTOOD']] }[ctx];
      const v = await this.ask('An elderly patient answered a medicine reminder phone call. Their language is ' + ((LANGS[L] || {}).name || 'an Indian language') + '; they may mix in Hindi or English words and have a regional accent; the text comes from speech recognition. ' +
        'The call asked ' + q[0] + '. Classify the reply by meaning, not exact words. Return ONLY JSON {"intent": one of ' + JSON.stringify([...q[1], 'EMERGENCY', 'UNCLEAR']) + ', "confidence": 0 to 1}. ' +
        'EMERGENCY means chest pain, breathlessness, fainting or similar. Use UNCLEAR when unsure.\nReply: ' + JSON.stringify(text), 9000);
      if (!v || typeof v.intent !== 'string') return null;
      const it = v.intent.toUpperCase(); const c = Number(v.confidence) || 0;
      if (it === 'EMERGENCY' && c >= 0.6) return { intent: 'EMERGENCY', phrase: text, llm: true, conf: c };
      if (!q[1].includes(it) || it === 'NOT_UNDERSTOOD' || c < 0.7) return null;
      return { intent: it, phrase: text, llm: true, conf: c };
    },
    async question(text) {
      const v = await this.ask('A patient asked a question about their medicines, in an Indian language, English or a mix. CLASSIFY ONLY, never answer. Return ONLY JSON {"type": "time"|"dots"|"today"|"other", "slot": "morning"|"afternoon"|"evening"|"night"|null, "dots": 1-6 or null}. ' +
        '"time" = which or how many tablets at a time of day. "dots" = when or how to take the tablet marked with N dots. "today" = the whole day\'s schedule. ' +
        'Anything about symptoms, side effects, whether to take, skip, double or combine, food, alcohol or anything else = "other".\nQuestion: ' + JSON.stringify(text), 9000);
      if (!v || !['time', 'dots', 'today', 'other'].includes(v.type)) return null;
      if (v.type === 'time' && !BP.SLOTS.includes(v.slot)) return null;
      if (v.type === 'dots' && !(v.dots >= 1 && v.dots <= 6)) return null;
      return { type: v.type, slot: v.slot, dots: v.dots | 0 };
    },
  };

  // ---------- Real phone (optional): server.js + phone.js carry the call to Twilio ----------
  // The call steps below stay the same. Lines go to the phone instead of the speakers, and the
  // patient's key presses or speech come back as normal input.
  const PHONE_TTS = ['hi', 'hing', 'en', 'bn', 'ta', 'te', 'mr', 'gu', 'kn', 'ml', 'pa', 'ur'];
  const normPhone = (v) => {
    let d = String(v || '').replace(/[^\d+]/g, '');
    if (/^\d{10}$/.test(d)) d = '+91' + d; else if (/^0\d{10}$/.test(d)) d = '+91' + d.slice(1); else if (/^91\d{10}$/.test(d)) d = '+' + d;
    return /^\+[1-9]\d{7,14}$/.test(d) ? d : '';
  };
  const hintsFor = (L, ctx) => {
    const want = Object.keys(BP.CONTEXT[ctx] || BP.CONTEXT.dose).concat('EMERGENCY'); const out = [];
    for (const lang of BP.langsFor(L)) for (const k of want) ((S.syn[lang] || {})[k] || []).forEach((x) => out.push(x));
    return Array.from(new Set(out)).slice(0, 60).join(', ');
  };
  const Phone = {
    ready: false, msg: 'phone: key not set',
    async start(to, L, kind, onEvent) {
      const r = await fetch('api/phone/call', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ to, lang: L, kind }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'error ' + r.status);
      const sess = { id: j.id, after: 0, says: [], closed: false };
      (async () => {
        let fails = 0;
        while (!sess.closed) {
          let res;
          try { res = await (await fetch('api/phone/events/' + sess.id + '?after=' + sess.after)).json(); fails = 0; } catch (e) { if (++fails > 20) res = { ended: true, events: [{ n: sess.after + 1, type: 'ended', status: 'lost' }] }; else { await new Promise((ok) => setTimeout(ok, 1000)); continue; } }
          for (const ev of res.events || []) { sess.after = Math.max(sess.after, ev.n); try { onEvent(ev); } catch (e) { console.error(e); } }
          if (res.ended || res.error) { if (res.error && !(res.events || []).some((e) => e.type === 'ended')) onEvent({ type: 'ended', status: 'gone' }); sess.closed = true; }
        }
      })();
      return sess;
    },
    say(sess, line, L) { const ok = PHONE_TTS.includes(L); sess.says.push({ text: ok ? line.text : line.gloss || line.text, lang: ok ? L : 'en' }); },
    flush(sess, then, opt) {
      const body = Object.assign({ says: sess.says, then }, opt || {}); sess.says = [];
      return fetch('api/phone/say/' + sess.id, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
    },
    end(sess) {
      if (!sess || sess.done) return; sess.done = true;
      if (sess.says.length) this.flush(sess, 'hangup'); else fetch('api/phone/end/' + sess.id, { method: 'POST' }).catch(() => {});
    },
    numberFor: (person) => normPhone(person && person.phone),
    use: (person) => Phone.ready && S.demo.realPhone && !!normPhone(person && person.phone),
  };

  // ---------- Call engine ----------
  const KEYPAD_LINE = { dose: 'keypad', yesno: 'keypadYN', notice: 'keypadAck' };
  const addMin = (c, m) => { const t = c.min + m; return { day: c.day + Math.floor(t / 1440), min: t % 1440 }; };
  const Engine = {
    call: null, waiter: null, queued: null, cgQueue: [],
    ui(patch) { commit((n) => { if (n.ui.call) Object.assign(n.ui.call, patch); }); },
    line(c, parts) {
      const P = c.P; const mk = (L) => parts.map(([k, p]) => BP.say(L, k, Object.assign({ g: P.gender, name: nameIn(P, L) }, p || {}))).join(' ');
      return { text: mk(c.L), gloss: c.L === 'en' ? '' : mk('en') };
    },
    input(inp) {
      const c = this.call; if (!c || c.ended) return;
      if (inp.via === 'voice') this.ui({ heard: inp.silence ? { silence: true } : { text: inp.text, conf: S.demo.noisy ? 0.42 : (inp.conf == null ? 0.92 : inp.conf) } });
      if (this.waiter) { const w = this.waiter; this.waiter = null; w(inp); } else { this.queued = inp; if (Voice.speaking) Voice.stop(); }
    },
    key(k) { this.input({ via: 'key', key: String(k) }); },
    wait(ctx) {
      if (this.queued) { const q = this.queued; this.queued = null; return Promise.resolve(q); }
      const c = this.call; // real phone: send the lines said so far, then listen on the phone
      if (c && c.phone && !c.ended) Phone.flush(c.phone, 'gather', { keypad: c.keypad, hints: c.keypad ? '' : hintsFor(c.L, ctx || 'dose') });
      return new Promise((r) => { this.waiter = r; });
    },
    async say(line, vis, ctx) {
      const c = this.call; if (!c || c.ended) return;
      this.ui({ line: Object.assign({ id: BP.uid('ln') }, line, vis || {}), ctx: ctx || null, speaking: !c.phone });
      if (c.phone) Phone.say(c.phone, line, c.L); else await Voice.speak(line.text, c.L, { rate: 0.92 });
      if (this.call === c) this.ui({ speaking: false });
    },
    async hear(ctx, opt) {
      const once = opt && opt.once; const c = this.call;
      for (;;) {
        if (!c || c.ended) return { intent: 'END' };
        this.ui({ ctx });
        const inp = await this.wait(ctx);
        if (c.ended || inp.via === 'end') return { intent: 'END' };
        if (inp.via === 'key') {
          const it = BP.KEYMAP[ctx][inp.key]; if (!it) continue;
          c.fails = 0; commit((n) => addLog(n, c.P.id, 'Key ' + inp.key + ' → ' + it, 'key'));
          return { intent: it, via: 'key', key: inp.key };
        }
        if (c.keypad) continue;
        const dg = !inp.silence && BP.digitOf(inp.text || '');
        if (dg && BP.KEYMAP[ctx][dg]) { c.fails = 0; commit((n) => addLog(n, c.P.id, '“' + inp.text + '” → key ' + dg + ' → ' + BP.KEYMAP[ctx][dg], 'key')); return { intent: BP.KEYMAP[ctx][dg], via: 'key', key: dg }; }
        const conf = S.demo.noisy ? 0.42 : (inp.conf == null ? 0.92 : inp.conf);
        let r = null, why = '';
        if (inp.silence) why = '5 seconds of silence';
        else if (conf < 0.6) why = 'low confidence ' + conf.toFixed(2) + ' for “' + inp.text + '”';
        else {
          r = BP.interpret(inp.text, ctx, S.syn, c.L);
          if (r) commit((n) => addLog(n, c.P.id, 'Heard “' + inp.text + '” (' + conf.toFixed(2) + ') → ' + r.intent + ' · synonym “' + r.phrase + '”', 'hear'));
          else if (LLM.ok()) {
            this.ui({ thinking: true }); r = await LLM.intent(inp.text, ctx, c.L); if (this.call === c) this.ui({ thinking: false });
            if (c.ended) return { intent: 'END' };
            if (r) commit((n) => {
              addLog(n, c.P.id, 'Heard “' + inp.text + '” → ' + r.intent + ' · LLM (' + r.conf.toFixed(2) + ')', 'llm');
              const raw = r.intent === 'UNDERSTOOD' ? 'UNDERSTOOD' : r.intent === 'YES' ? 'YES' : r.intent === 'NO' ? 'NO' : r.intent;
              if (raw !== 'EMERGENCY' && !n.synSuggest.some((x) => x.phrase === inp.text)) n.synSuggest.unshift({ lang: c.L, intent: raw, phrase: inp.text });
            });
          }
          if (!r) why = 'no match for “' + inp.text + '”';
        }
        if (r) { c.fails = 0; r.heard = inp.text; r.via = 'voice'; return r; }
        c.fails++;
        commit((n) => addLog(n, c.P.id, 'Not understood: ' + why, 'warn'));
        if (once) return { intent: null, why };
        if (c.fails >= 2) { c.keypad = true; this.ui({ keypad: true }); commit((n) => addLog(n, c.P.id, 'Switched to keypad input', 'warn')); await this.say(this.line(c, [[KEYPAD_LINE[ctx]]]), null, ctx); }
        else await this.say(this.line(c, [['sorry']]), null, ctx);
      }
    },
    pushDose(n, c, m, status, via) {
      n.logs.push({ id: BP.uid('log'), pid: c.P.id, medId: m.id, day: c.ev.day, slot: c.ev.slot, status, via: via || '', at: { ...n.clocks[c.P.id] }, seq: ++n.seq });
      addLog(n, c.P.id, 'Logged ' + status + ' · ' + m.name + ' · ' + c.ev.slot + (via ? ' · ' + via : ''), status === 'Taken' ? 'ok' : status === 'Missed' ? 'bad' : '');
      if (status === 'Missed') this.checkStreak(n, c.P.id);
    },
    checkStreak(n, pid) {
      if (BP.missedStreak(n.logs, pid) !== 2) return;
      const P = pat(n, pid);
      n.alerts.unshift({ id: BP.uid('al'), pid, type: 'missed', to: P.caregiver.name + ' (' + P.caregiver.relation + ')', text: BP.say(P.caregiver.lang, 'cgMissed', { name: nameIn(P, P.caregiver.lang), g: P.gender }), gloss: BP.say('en', 'cgMissed', { name: P.name, g: P.gender }), at: { ...n.clocks[pid] } });
      addLog(n, pid, 'Two missed doses in a row → calling ' + P.caregiver.name, 'bad');
      this.cgQueue.push({ pid, type: 'missed' });
      tick(n, pid, 'missed');
    },
    async startCall(ev) {
      if (this.call) return;
      const P = pat(S, ev.pid); const L = LANGS[P.lang] ? P.lang : 'hing';
      const meds = medsOf(S, P.id);
      const notices = meds.filter((m) => m.verified && m.notice && m.dotPattern);
      const due = ev.medIds.map((id) => meds.find((m) => m.id === id)).filter((m) => m && BP.isCallable(m, ev.day));
      const ORD = { before: 0, any: 1, after: 2 }; due.sort((a, b) => ORD[a.food] - ORD[b.food]);
      commit((n) => {
        n.clocks[P.id] = { ...ev.at };
        if (ev.recallId) n.recalls = n.recalls.filter((r) => r.id !== ev.recallId);
        addLog(n, P.id, 'Calling ' + P.name + ' in ' + LANGS[L].name + ': ' + due.map((m) => m.name).join(', ') + (notices.length ? ' + ' + notices.length + ' change notice' : '') + (ev.kind === 'recall' ? ' (retry)' : ''), 'call');
      });
      if (!due.length && !notices.length) { toast('Nothing is due for ' + P.name + ' at this time.'); return; }
      const c = this.call = { id: BP.uid('call'), ev, P, L, notices, due, ended: false, hungUp: false, fails: 0, keypad: false, lastTaken: false, madeRecall: false, results: [], doneIds: new Set() };
      this.waiter = null; this.queued = null;
      commit((n) => { n.ui.call = { since: Date.now(), phase: 'ringing', pid: P.id, L, slot: ev.slot, at: ev.at, kind: ev.kind, keypad: false, line: null, ctx: null, heard: null, emergency: false, summary: [] }; });
      if (Phone.use(P)) { // ring the patient's real phone
        const num = Phone.numberFor(P);
        try {
          c.phone = await Phone.start(num, L, 'dose', (ev) => this.phoneEvent(c, ev));
          this.ui({ real: num }); commit((n) => addLog(n, P.id, 'Real call to ' + num.slice(0, -4).replace(/\d/g, '•') + num.slice(-4), 'call'));
        } catch (e) { c.phone = null; toast('Real call failed: ' + e.message + ' Playing the call here instead.'); commit((n) => addLog(n, P.id, 'Real call failed: ' + e.message, 'warn')); }
      }
      if (!c.phone) Ring.start();
      const ans = c.ended ? 'timeout' : await new Promise((res) => { c.ring = res; c.ringTimer = setTimeout(() => res('timeout'), c.phone ? 60000 : 30000); });
      clearTimeout(c.ringTimer); Ring.stop(); c.answered = ans === 'answer';
      commit((n) => { (n.callLog = n.callLog || []).unshift({ id: BP.uid('cl'), pid: P.id, at: { ...ev.at }, type: ans === 'answer' ? 'Received' : 'Missed' }); });
      if (ans !== 'answer') { this.noAnswer(c, due); return this.finish(c); }
      this.ui({ phase: 'talking', startedAt: Date.now() });
      let first = true;
      const stops = notices.filter((m) => m.notice === 'stop');
      if (stops.length && !c.ended) { await this.stopNotice(c, stops, first); first = false; }
      for (const m of notices.filter((x) => x.notice !== 'stop')) { if (c.ended) break; await this.noticeStep(c, m, first); first = false; }
      for (const m of due) { if (c.ended) break; await this.medStep(c, m, first); first = false; }
      if (c.hungUp) this.noAnswer(c, due.filter((m) => !c.doneIds.has(m.id)));
      else if (!c.ended) {
        const parts = [];
        if (c.lastTaken) parts.push(['good']);
        parts.push(...this.visitPart(c, ev));
        if (!c.madeRecall) parts.push(['callAgain', BP.nextSlotAfter(medsOf(S, P.id), ev.day, ev.at.min)]);
        if (parts.length) await this.say(this.line(c, parts));
      }
      this.finish(c);
    },
    answer() { if (this.call && this.call.ring && !this.call.phone) this.call.ring('answer'); },
    phoneEvent(c, ev) {
      if (ev.type === 'ringing') { if (!c.answered) commit((n) => addLog(n, c.P.id, 'Real phone is ringing', 'call')); return; }
      if (ev.type === 'answered') { if (c.ring) c.ring('answer'); return; }
      if (ev.type === 'input') {
        if (this.call !== c || c.ended) return;
        if (ev.digits) return this.input({ via: 'key', key: ev.digits[0] });
        if (ev.speech) return this.input({ via: 'voice', text: ev.speech, conf: ev.conf });
        return this.input({ via: 'voice', silence: true });
      }
      if (ev.type === 'ended') {
        if (!c.answered) { commit((n) => addLog(n, c.P.id, 'Real call: ' + ev.status, 'warn')); if (c.ring) c.ring('timeout'); else c.ended = true; return; }
        if (this.call === c && !c.ended) this.hangUp();
      }
    },
    letRing() { if (this.call && this.call.ring) this.call.ring('timeout'); },
    hangUp() {
      const c = this.call; if (!c) return;
      if (c.ring && S.ui.call && S.ui.call.phase === 'ringing') { c.ring('timeout'); return; }
      if (c.ended) { this.close(); return; }
      c.hungUp = true; c.ended = true; Voice.stop(); Ears.stop();
      if (this.waiter) { const w = this.waiter; this.waiter = null; w({ via: 'end' }); }
    },
    noAnswer(c, meds) {
      const ev = c.ev; const second = ev.kind === 'recall' && ev.reason === 'noanswer';
      commit((n) => {
        if (!meds.length) { addLog(n, c.P.id, 'No answer — change notice stays for the next call', 'warn'); return; }
        if (second) { addLog(n, c.P.id, 'No answer on retry', 'warn'); meds.forEach((m) => this.pushDose(n, c, m, 'Missed', 'no answer')); }
        else {
          meds.forEach((m) => this.pushDose(n, c, m, 'NoAnswer', ''));
          const at = addMin(n.clocks[c.P.id], 10);
          n.recalls.push({ id: BP.uid('rc'), pid: c.P.id, medIds: meds.map((m) => m.id), day: ev.day, slot: ev.slot, at, reason: 'noanswer', tries: 1 });
          addLog(n, c.P.id, 'No answer → retry at ' + BP.fmtTime(at.min), 'warn');
        }
      });
    },
    finish(c) {
      c.ended = true; Voice.stop(); Ears.stop(); if (c.phone) Phone.end(c.phone);
      const summary = c.results.slice();
      commit((n) => { if (n.ui.call) Object.assign(n.ui.call, { phase: 'ended', ctx: null, summary, speaking: false, endedAt: Date.now() }); if (summary.length) tick(n, c.P.id, 'dose'); });
      if (!c.emergency || c.phone) setTimeout(() => { if (this.call === c) this.close(); }, c.emergency ? 5000 : 2600);
    },
    close() { this.call = null; this.waiter = null; this.queued = null; Voice.stop(); commit((n) => { n.ui.call = null; }); this.nextCg(); },
    result(c, m, status) { c.results.push({ name: m.name, dots: m.dotPattern, status }); c.doneIds.add(m.id); },
    // Double check: repeat back what the patient chose, and record only after a clear yes.
    async confirm(c, r, vis, ck) {
      const p = r.via === 'voice' ? { how: 'voice', heard: r.heard, ck } : { how: 'key', key: r.key || '1', ck };
      await this.say(this.line(c, [['confirm', p]]), vis, 'yesno');
      const y = await this.hear('yesno');
      if (y.intent === 'END') return 'END';
      if (y.intent === 'EMERGENCY') { await this.emergency(c, y.heard); return 'END'; }
      commit((n) => addLog(n, c.P.id, 'Confirmation: ' + (y.intent === 'YES' ? 'yes' : 'no, ask again'), y.intent === 'YES' ? 'ok' : 'warn'));
      return y.intent === 'YES';
    },
    async medStep(c, m, first) {
      const parts = [];
      if (first) parts.push(['greet']); else if (c.lastTaken) parts.push(['good']);
      c.lastTaken = false;
      if (m.food === 'after') parts.push(['askAte']);
      parts.push(['take', { n: m.dotPattern, dose: m.dose, food: m.food }], ['options']);
      const vis = { dots: m.dotPattern, count: m.dose, food: m.food };
      await this.say(this.line(c, parts), vis, 'dose');
      let retried = false;
      for (;;) {
        const r = await this.hear('dose');
        if (r.intent === 'END') return;
        if (r.intent === 'EMERGENCY') return this.emergency(c, r.heard);
        if (r.intent === 'TAKEN' || r.intent === 'LATER' || r.intent === 'NOT_TAKEN') {
          const ok = await this.confirm(c, r, vis, { TAKEN: 'taken', LATER: 'later', NOT_TAKEN: 'not' }[r.intent]);
          if (ok === 'END') return;
          if (!ok) { await this.say(this.line(c, [['take', { n: m.dotPattern, dose: m.dose, food: m.food }], ['options']]), vis, 'dose'); continue; }
        }
        if (r.intent === 'TAKEN') {
          commit((n) => this.pushDose(n, c, m, 'Taken', r.via === 'voice' ? 'voice “' + r.heard + '”' : r.via));
          this.result(c, m, 'Taken'); c.lastTaken = true; return;
        }
        if (r.intent === 'LATER') {
          const snoozes = S.logs.filter((l) => l.medId === m.id && l.day === c.ev.day && l.slot === c.ev.slot && l.status === 'Later').length;
          if (snoozes >= 2) { await this.say(this.line(c, [['missed']]), vis); commit((n) => this.pushDose(n, c, m, 'Missed', 'third “later”')); this.result(c, m, 'Missed'); return; }
          await this.say(this.line(c, [['later']]), vis);
          commit((n) => {
            this.pushDose(n, c, m, 'Later', r.via);
            const at = addMin(n.clocks[c.P.id], 15); const ex = n.recalls.find((x) => x.pid === c.P.id && x.reason === 'later' && x.at.day === at.day && x.at.min === at.min);
            if (ex) ex.medIds.push(m.id); else n.recalls.push({ id: BP.uid('rc'), pid: c.P.id, medIds: [m.id], day: c.ev.day, slot: c.ev.slot, at, reason: 'later', tries: 0 });
            addLog(n, c.P.id, 'Reminder set for ' + BP.fmtTime(at.min), '');
          });
          this.result(c, m, 'Later'); c.madeRecall = true; return;
        }
        if (r.intent === 'NOT_TAKEN') {
          if (!retried) {
            await this.say(this.line(c, [['notTaken']]), vis, 'yesno');
            const y = await this.hear('yesno');
            if (y.intent === 'END') return; if (y.intent === 'EMERGENCY') return this.emergency(c, y.heard);
            if (y.intent === 'YES') { retried = true; await this.say(this.line(c, [['takeNow']]), vis, 'dose'); continue; }
          }
          await this.say(this.line(c, [['missed']]), vis);
          commit((n) => this.pushDose(n, c, m, 'Missed', r.via));
          this.result(c, m, 'Missed'); return;
        }
      }
    },
    // Every stopped medicine in one sentence, said once. Nothing to press, nothing to confirm.
    async stopNotice(c, stops, first) {
      const ns = stops.map((m) => m.dotPattern);
      const core = ns.length === 1 ? ['stop', { n: ns[0] }] : ['stopAll', { ns }];
      await this.say(this.line(c, (first ? [['greet']] : []).concat([core])), { dots: ns[0], stopDots: ns, notice: 'stop' }, null);
      if (c.ended) return;
      commit((n) => {
        for (const m of stops) { const x = n.meds.find((z) => z.id === m.id); if (x) { x.notice = null; x.noticeAck = 'told'; } }
        addLog(n, c.P.id, 'Told ' + c.P.name + ' these are stopped: ' + stops.map((m) => m.name + ' (' + m.dotPattern + ' dots)').join(', '), 'ok'); tick(n, c.P.id, 'stop');
      });
      stops.forEach((m) => c.results.push({ name: m.name, dots: m.dotPattern, status: 'Told: stopped' }));
    },
    // "Your next check-up is on Tuesday, 15 December" — once a day, until the day itself.
    visitPart(c, ev) {
      const P = pat(S, c.P.id); if (!P || !P.nextVisit || P.visitTold === ev.day) return [];
      const today = new Date(); today.setHours(12, 0, 0, 0); today.setDate(today.getDate() + ev.day);
      const diff = Math.round((new Date(P.nextVisit + 'T12:00:00') - today) / 86400000);
      if (!(diff >= 0)) return [];
      commit((n) => { const x = pat(n, P.id); x.visitTold = ev.day; addLog(n, P.id, 'Told the next check-up date: ' + BP.visitDate('en', P.nextVisit), 'ok'); });
      return diff === 0 ? [['visitToday']] : [['visit', { date: P.nextVisit }]];
    },
    async noticeStep(c, m, first) {
      const core = m.notice === 'stop' ? ['stop', { n: m.dotPattern }] : ['change', { n: m.dotPattern, med: m }];
      const vis = { dots: m.dotPattern, notice: m.notice, count: m.notice === 'change' ? m.dose : null, food: m.notice === 'change' ? m.food : null };
      for (let attempt = 1; attempt <= 2; attempt++) {
        await this.say(this.line(c, (first && attempt === 1 ? [['greet']] : []).concat([core, ['ackAsk']])), vis, 'notice');
        const r = await this.hear('notice', { once: true });
        if (r.intent === 'END') return;
        if (r.intent === 'EMERGENCY') return this.emergency(c, r.heard);
        if (r.intent !== 'UNDERSTOOD') continue;
        const ok = await this.confirm(c, r, vis, 'understood');
        if (ok === 'END') return;
        if (!ok) continue;
        commit((n) => { const x = n.meds.find((z) => z.id === m.id); x.notice = null; x.noticeAck = 'confirmed'; addLog(n, c.P.id, 'Confirmed by patient: ' + m.name + (m.notice === 'stop' ? ' stopped' : ' changed'), 'ok'); tick(n, c.P.id, 'stop'); });
        c.results.push({ name: m.name, dots: m.dotPattern, status: m.notice === 'stop' ? 'Stop understood' : 'Change understood' });
        return;
      }
      await this.say(this.line(c, [['noticeFail']]), vis);
      commit((n) => {
        const x = n.meds.find((z) => z.id === m.id); x.notice = null; x.noticeAck = 'unconfirmed';
        n.alerts.unshift({ id: BP.uid('al'), pid: c.P.id, type: 'notice', to: 'Pharmacist', text: c.P.name + ' did not confirm that ' + m.name + ' (' + m.dotPattern + ' dots) is ' + (m.notice === 'stop' ? 'stopped' : 'changed') + '. Please call.', at: { ...n.clocks[c.P.id] } });
        addLog(n, c.P.id, 'Not confirmed twice → pharmacist alerted', 'bad'); tick(n, c.P.id, 'stop');
      });
      c.results.push({ name: m.name, dots: m.dotPattern, status: 'Not confirmed · pharmacist alerted' });
    },
    async emergency(c, heard) {
      c.emergency = true; this.ui({ emergency: true });
      this.raiseEmergency(c.P.id, heard);
      await this.say(this.line(c, [['emergency']]), { emergency: true });
      c.ended = true;
    },
    raiseEmergency(pid, heard) {
      commit((n) => {
        const P = pat(n, pid);
        n.alerts.unshift({ id: BP.uid('al'), pid, type: 'emergency', to: P.caregiver.name + ' (' + P.caregiver.relation + ')', text: BP.say(P.caregiver.lang, 'cgEmergency', { name: nameIn(P, P.caregiver.lang), g: P.gender, heard }), gloss: BP.say('en', 'cgEmergency', { name: P.name, g: P.gender, heard }), at: { ...n.clocks[pid] } });
        addLog(n, pid, 'Emergency words “' + heard + '” → told to call 108, family alerted', 'bad');
      });
      this.cgQueue.push({ pid, type: 'emergency', heard });
    },
    // ----- family / ASHA call -----
    nextCg() { if (this.call || S.ui.cg || S.ui.qcall) return; const it = this.cgQueue.shift(); if (it) this.startCg(it, 'caregiver'); },
    startCg(item, who) {
      const P = pat(S, item.pid); const person = who === 'asha' ? P.asha : P.caregiver; const L = person.lang || P.lang;
      const key = item.type === 'emergency' ? 'cgEmergency' : 'cgMissed';
      const text = BP.say(L, key, { name: nameIn(P, L), g: P.gender, heard: item.heard }); const gloss = L === 'en' ? '' : BP.say('en', key, { name: P.name, g: P.gender, heard: item.heard });
      const real = Phone.use(person) ? Phone.numberFor(person) : null; const tag = BP.uid('cg');
      commit((n) => { n.ui.cg = { since: Date.now(), phase: 'ringing', item, who, name: person.name, relation: person.relation, L, text, gloss, pid: P.id, real, tag }; });
      if (!real) { Ring.start(); return; }
      this.cgPhone = null;
      Phone.start(real, L, 'alert', (ev) => {
        const g = S.ui.cg; const mine = g && g.tag === tag;
        if (ev.type === 'answered' && mine) this.cgAnswer();
        if (ev.type === 'ended' && mine) { if (g.phase === 'ringing') this.cgNoAnswer(); else setTimeout(() => { if (S.ui.cg && S.ui.cg.tag === tag) this.cgClose(); }, 1500); }
      }).then((sess) => { if (S.ui.cg && S.ui.cg.tag === tag) { this.cgPhone = sess; commit((n) => addLog(n, P.id, 'Real alert call to ' + person.name, 'call')); } else Phone.end(sess); })
        .catch((e) => { toast('Real call failed: ' + e.message); commit((n) => { if (n.ui.cg && n.ui.cg.tag === tag) n.ui.cg.real = null; }); Ring.start(); });
    },
    cgAnswer() {
      const g = S.ui.cg; if (!g) return; Ring.stop();
      commit((n) => { n.ui.cg.phase = 'talking'; addLog(n, g.pid, g.name + ' answered the alert call', 'ok'); });
      if (g.real && this.cgPhone) { const line = { text: g.text, gloss: g.gloss }; Phone.say(this.cgPhone, line, g.L); Phone.say(this.cgPhone, line, g.L); Phone.end(this.cgPhone); }
      else if (!g.real) Voice.speak(g.text, g.L, { rate: 0.95 });
    },
    cgNoAnswer() {
      const g = S.ui.cg; if (!g) return; Ring.stop(); if (this.cgPhone) { Phone.end(this.cgPhone); this.cgPhone = null; }
      if (g.who === 'caregiver') { commit((n) => { addLog(n, g.pid, g.name + ' did not answer → calling ASHA worker', 'warn'); n.ui.cg = null; }); this.startCg(g.item, 'asha'); }
      else { commit((n) => { addLog(n, g.pid, 'ASHA worker did not answer — alert stays on the dashboard', 'warn'); n.ui.cg = null; }); this.nextCg(); }
    },
    cgClose() { Voice.stop(); Ring.stop(); if (this.cgPhone) { Phone.end(this.cgPhone); this.cgPhone = null; } commit((n) => { n.ui.cg = null; }); this.nextCg(); },
  };

  // ---------- Patient questions (outside a call) ----------
  async function askQuestion(pid, text) {
    text = String(text || '').trim(); if (!text) return;
    const P = pat(S, pid); const L = LANGS[P.lang] ? P.lang : 'hing';
    const id = BP.uid('q');
    commit((n) => { n.questions.unshift({ id, pid, text, at: { ...n.clocks[pid] }, status: 'thinking' }); addLog(n, pid, 'Question: “' + text + '”', 'q'); });
    const set = (patch, extra) => commit((n) => { const q = n.questions.find((x) => x.id === id); Object.assign(q, patch); extra && extra(n); });
    const em = BP.interpret(text, 'dose', S.syn, L);
    if (em && em.intent === 'EMERGENCY') {
      const a = BP.say(L, 'emergency'); set({ status: 'emergency', answer: a, gloss: BP.say('en', 'emergency'), dots: [] });
      Engine.raiseEmergency(pid, text); return Voice.speak(a, L);
    }
    let cls = BP.classifyQuestion(text), by = 'rules';
    if (cls.type === 'unknown' && LLM.ok()) { const r = await LLM.question(text); if (r) { cls = r; by = 'LLM'; } }
    const ans = cls.type === 'time' || cls.type === 'dots' || cls.type === 'today' ? BP.answerFor(cls, medsOf(S, pid), L, S.clocks[pid].day) : null;
    if (ans && ans.text) {
      set({ status: 'answered', answer: ans.text, gloss: L === 'en' ? '' : ans.gloss, dots: ans.dots, by }, (n) => { addLog(n, pid, 'Answered from verified prescription (' + by + ')', 'ok'); tick(n, pid, 'question'); });
      return Voice.speak(ans.text, L);
    } else {
      const a = BP.say(L, 'qPharm');
      set({ status: 'pending', answer: a, gloss: L === 'en' ? '' : BP.say('en', 'qPharm'), dots: [], by, why: cls.why || cls.type }, (n) => { addLog(n, pid, 'Sent to pharmacist inbox (' + (cls.why || 'not in prescription') + ')', 'warn'); tick(n, pid, 'question'); });
      return Voice.speak(a, L);
    }
  }

  function jump() {
    if (Engine.call || S.ui.cg) return;
    Ring.unlock();
    const pid = S.pid;
    const ev = BP.nextEvent({ clock: S.clocks[pid], meds: S.meds, logs: S.logs, recalls: S.recalls }, pid);
    if (!ev) { toast('No doses scheduled. Verify a medicine and assign its dots first.'); return; }
    ev.pid = pid;
    Engine.startCall(ev);
  }
  function preload() {
    const pid = S.pid;
    commit((n) => {
      if (!n.meds.some((m) => m.pid === pid && m.name === 'Metformin' && m.verified)) n.meds.push({ id: BP.uid('med'), pid, name: 'Metformin', strength: 500, unit: 'mg', dose: 1, times: ['morning', 'evening', 'night'], food: 'after', days: 30, dotPattern: 2, active: true, verified: true, startDay: n.clocks[pid].day, notice: null, pending: null });
      const amx = n.meds.find((m) => m.pid === pid && m.name === 'Amoxicillin' && m.active);
      if (amx) { amx.active = false; amx.notice = 'stop'; amx.pending = null; }
      n.drafts[pid] = [];
      ['dictate', 'verify', 'dots'].forEach((k) => tick(n, pid, k, true));
      addLog(n, pid, 'Preloaded: Metformin (morning, evening, night) verified with 2 dots, Amoxicillin stopped', '');
    });
    toast('Doctor and pharmacist steps preloaded. Tap “Next dose call”.');
  }

  // ---------- Adding and removing patients ----------
  // Every language gets the typed name; the own-script name (if given) replaces it for the call language.
  function namesFor(name, lang, script) {
    const names = {}; Object.keys(LANGS).forEach((k) => { names[k] = name; });
    if (script) names[lang] = script;
    return names;
  }
  function addPatient(f) {
    const name = String(f.name || '').trim() || 'Patient'; const script = String(f.script || '').trim();
    const lang = LANGS[f.lang] ? f.lang : 'hi'; const id = BP.uid('p');
    commit((n) => {
      n.patients.push({
        id, name, names: namesFor(name, lang, script), age: parseInt(f.age, 10) || '', gender: f.gender === 'm' ? 'm' : 'f', lang, phone: String(f.phone || '').trim(),
        caregiver: { name: String(f.cgName || '').trim() || 'Family member', relation: f.cgRel || 'Family', lang, phone: String(f.cgPhone || '').trim() },
        asha: { name: String(f.asha || '').trim() || 'ASHA worker', relation: 'ASHA worker', lang },
      });
      n.clocks[id] = { day: 0, min: 475 };
      if (f.sample === true) n.meds.push(...seedMeds(id)); // a new patient starts with no medicines
      n.drafts[id] = [];
      n.pid = id;
      addLog(n, id, 'Patient added with no medicines yet' + (f.sample === true ? ' (sample medicines added)' : ''), 'ok');
    });
    return id;
  }
  function removePatient(pid) {
    if (S.patients.length < 2 || Engine.call || S.ui.call || S.ui.cg || S.ui.qcall) return false;
    commit((n) => {
      n.patients = n.patients.filter((p) => p.id !== pid);
      for (const k of ['meds', 'logs', 'recalls', 'questions', 'alerts', 'log', 'callLog']) if (Array.isArray(n[k])) n[k] = n[k].filter((x) => x.pid !== pid);
      delete n.clocks[pid]; delete n.drafts[pid];
      for (const k of ['done', 'started', 'finished']) if (n.demo[k]) delete n.demo[k][pid];
      if (n.pid === pid) n.pid = n.patients[0].id;
    });
    return true;
  }

  // Wire up capabilities when the page runs as a Claude artifact.
  Voice.init();
  cap('tts').then((t) => { if (t) { Voice.tts = t; bump(); } });
  cap('dictation').then((d) => { if (d) { Ears.attach(d); bump(); } });
  cap('sample').then((s) => {
    if (s) { LLM.s = s; bump(); return; }
    // Hosted with server.js: ask whether an AI key is set.
    if (/^https?:$/.test(location.protocol)) fetch('api/health').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && j.ok) { LLM.server = !!j.llm; LLM.keyMissing = !j.llm; if (j.phone) { Phone.ready = !!j.phone.ready; Phone.msg = j.phone.message; } bump(); } }).catch(() => {});
  });

  window.BPX = { get, commit, subs, pat, nameIn, medsOf, addLog, tick, toast, reset, Engine, Voice, Ears, LLM, Ring, askQuestion, jump, preload, CHECK, namesFor, addPatient, removePatient, Phone, normPhone };
})();
