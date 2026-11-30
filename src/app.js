/* Bolti Parchi — UI. The patient's phone is a normal basic phone: it only rings, shows the caller and the call time,
   and takes key presses. Doctor, pharmacy and family/ASHA work on a plain clinic page beside it. */
(function () {
  'use strict';
  const { useState, useEffect, useReducer, useRef } = React;
  const html = htm.bind(React.createElement);
  const X = window.BPX; const { commit, pat, nameIn, medsOf, Engine, Voice, Ears, LLM } = X;
  const LANGS = BP.LANGS;

  function useS() { const [, f] = useReducer((x) => x + 1, 0); useEffect(() => { X.subs.add(f); return () => X.subs.delete(f); }, []); return X.get(); }
  function useNow(ms) { const [, f] = useReducer((x) => x + 1, 0); useEffect(() => { const t = setInterval(f, ms); return () => clearInterval(t); }, [ms]); return Date.now(); }
  const cx = (...a) => a.filter(Boolean).join(' ');
  const lc = (L) => 'lang-' + L;
  const mmss = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  const SLOT_EN = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', night: 'Night' };
  const dateStr = (d) => { const x = new Date(); x.setDate(x.getDate() + d); return x.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }); };
  const when = (at) => (at.day === 0 ? '' : dateStr(at.day) + ' ') + BP.fmtTime(at.min);
  const scrollTo = (id) => { const el = document.getElementById(id); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  // ---------- Samples ----------
  const DICT_SAMPLES = ['Metformin 500, ek goli, subah, shaam aur raat, khane ke baad, 30 din.', 'Metfomol 500 ek goli subah 30 din', 'Glycomet 500 BD after food 1 month'];
  const Q_SAMPLES = {
    hi: ['रात को कौन सी गोली है?', 'सुबह कितनी गोली?', 'तीन बिंदु वाली गोली कब लूँ?', 'सर दर्द है, ये गोली ले लूँ?', 'सीने में दर्द है'],
    hing: ['Raat ko kaunsi goli hai?', 'Subah kitni goli?', 'Do bindu wali goli kab leni hai?', 'Sar dard hai, ye goli le loon?', 'Seene mein dard hai'],
    bn: ['রাতে কোন বড়িটা?', 'সকালে কটা বড়ি?', 'দুই বিন্দুর বড়ি কখন খাব?', 'মাথা ব্যথা করছে, এই বড়িটা খাব?', 'বুকে ব্যথা করছে'],
    en: ['Which tablet at night?', 'How many tablets in the morning?', 'When do I take the two-dot tablet?', 'I have a headache, can I take this tablet?', 'I have chest pain'],
  };
  const SIM = {
    hi: [['ले ली', 'dose'], ['kha li', 'dose'], ['हो गया', 'dose'], ['बाद में', 'dose'], ['नहीं ली', 'dose'], ['खा चुकी हूँ', 'dose'], ['हाँ', 'yesno'], ['ना', 'yesno'], ['समझ गई', 'notice'], ['क्या?', 'notice'], ['सीने में दर्द है', 'any']],
    hing: [['le li', 'dose'], ['tablet le li', 'dose'], ['done', 'dose'], ['baad mein', 'dose'], ['nahi li', 'dose'], ['kha chuki hoon', 'dose'], ['haan', 'yesno'], ['na', 'yesno'], ['samajh gayi', 'notice'], ['kya?', 'notice'], ['seene mein dard', 'any']],
    bn: [['খেয়েছি', 'dose'], ['kheyechi', 'dose'], ['হয়ে গেছে', 'dose'], ['পরে খাব', 'dose'], ['খাইনি', 'dose'], ['খাওয়া শেষ', 'dose'], ['হ্যাঁ', 'yesno'], ['না', 'yesno'], ['বুঝেছি', 'notice'], ['কী?', 'notice'], ['বুকে ব্যথা', 'any']],
    en: [['taken', 'dose'], ['I took it', 'dose'], ['later', 'dose'], ['not taken', 'dose'], ['all done with it', 'dose'], ['yes', 'yesno'], ['no', 'yesno'], ['understood', 'notice'], ['what?', 'notice'], ['chest pain', 'any']],
  };
  const QUICK_REPLY = { hi: 'डॉक्टर से बात करके आपको फ़ोन करेंगे।', hing: 'Doctor se baat karke aapko phone karenge.', bn: 'ডাক্তারের সাথে কথা বলে আপনাকে ফোন করব।', en: 'We will speak to the doctor and call you back.' };
  const ASK_PROMPT = { hi: 'नमस्ते। अपना सवाल बोलिए।', hing: 'Namaste. Apna sawal boliye.', bn: 'নমস্কার। আপনার প্রশ্নটা বলুন।', en: 'Hello. Please say your question.', ta: 'வணக்கம். உங்கள் கேள்வியைச் சொல்லுங்கள்.', te: 'నమస్కారం. మీ ప్రశ్న చెప్పండి.', mr: 'नमस्कार. तुमचा प्रश्न सांगा.', gu: 'નમસ્તે. તમારો સવાલ બોલો.', kn: 'ನಮಸ್ಕಾರ. ನಿಮ್ಮ ಪ್ರಶ್ನೆ ಹೇಳಿ.', ml: 'നമസ്കാരം. നിങ്ങളുടെ ചോദ്യം പറയൂ.', pa: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ। ਆਪਣਾ ਸਵਾਲ ਬੋਲੋ।', ur: 'آداب۔ اپنا سوال بولیے۔', or: 'ନମସ୍କାର। ଆପଣଙ୍କ ପ୍ରଶ୍ନ କୁହନ୍ତୁ।' };
  const SIM_TAGS = ['dose', 'dose', 'dose', 'dose', 'dose', 'dose', 'yesno', 'yesno', 'notice', 'notice', 'any'];
  const simFor = (L) => SIM[L] || (BP.SAMPLES[L] ? BP.SAMPLES[L].sim.map((t, i) => [t, SIM_TAGS[i]]) : SIM.en);
  const qsFor = (L) => Q_SAMPLES[L] || (BP.SAMPLES[L] && BP.SAMPLES[L].qs) || Q_SAMPLES.en;
  const quickFor = (L) => QUICK_REPLY[L] || (BP.SAMPLES[L] && BP.SAMPLES[L].quick) || QUICK_REPLY.en;
  const TIME_COMBOS = [['morning', 'evening', 'night'], ['morning', 'night'], ['morning'], ['evening'], ['night'], ['morning', 'evening'], ['evening', 'night'], ['morning', 'afternoon', 'night']];
  const timesEn = (t) => (t.length ? t.map((x) => SLOT_EN[x]).join(', ') : 'not said');
  const doseEn = (d) => (d == null ? 'not said' : d === 0.5 ? '½ tablet' : d + (d === 1 ? ' tablet' : ' tablets'));
  const foodEn = { before: 'before food', after: 'after food', any: 'any time' };

  // ---------- Small pictures ----------
  const PIPS = { 1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]], 6: [[0, 0], [0, 1], [0, 2], [2, 0], [2, 1], [2, 2]] };
  function Dots({ n, size, off, dim }) {
    size = size || 34;
    if (!n) return html`<svg className="dots" viewBox="0 0 40 40" width=${size} height=${size} aria-label="No dots yet"><rect x="3" y="3" width="34" height="34" rx="8" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray="5 4"/></svg>`;
    return html`<svg className=${cx('dots', (off || dim) && 'faint')} viewBox="0 0 40 40" width=${size} height=${size} role="img" aria-label=${n + ' raised dots' + (off ? ', stopped' : '')}>
      <rect x="3" y="3" width="34" height="34" rx="8" fill="none" stroke="currentColor" strokeWidth="3"/>
      ${PIPS[n].map(([c, r], i) => html`<circle key=${i} cx=${11 + c * 9} cy=${11 + r * 9} r="4.3" fill="currentColor"/>`)}
      ${off ? html`<line x1="5" y1="35" x2="35" y2="5" stroke="currentColor" strokeWidth="3.5"/>` : null}</svg>`;
  }
  function Pills({ n, size }) {
    if (n == null) return null; size = size || 26; const full = Math.floor(n), half = n % 1 !== 0;
    const one = (k, h) => html`<svg key=${k} viewBox="0 0 24 24" width=${size} height=${size} aria-hidden="true"><path d=${h ? 'M12 4 A9 6 0 0 0 12 20 Z' : 'M3 12 a9 6 0 1 0 18 0 a9 6 0 1 0 -18 0'} fill="none" stroke="currentColor" strokeWidth="2.4"/>${h ? null : html`<line x1="12" y1="6.5" x2="12" y2="17.5" stroke="currentColor" strokeWidth="2"/>`}</svg>`;
    return html`<span className="pills" aria-label=${n + ' tablet'}>${Array.from({ length: full }, (_, i) => one(i))}${half ? one('h', true) : null}</span>`;
  }
  function Food({ f, size }) {
    if (!f || f === 'any') return null; size = size || 30;
    return html`<svg viewBox="0 0 28 28" width=${size} height=${size} aria-hidden="true"><ellipse cx="14" cy="19" rx="12" ry="5" fill="none" stroke="currentColor" strokeWidth="2.2"/>${f === 'after' ? html`<path d="M7 18 q7 -10 14 0 z" fill="currentColor"/>` : html`<circle cx="21" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="2"/><path d="M21 4.5 v3 l2 1" stroke="currentColor" strokeWidth="1.8" fill="none"/>`}</svg>`;
  }
  const Handset = ({ size, rot }) => html`<svg viewBox="0 0 24 24" width=${size || 20} height=${size || 20} aria-hidden="true" style=${rot ? { transform: 'rotate(135deg)' } : null}><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" fill="currentColor"/></svg>`;
  const Signal = () => html`<svg viewBox="0 0 14 12" width="16" height="13" fill="currentColor" aria-hidden="true"><rect x="0" y="9" width="2" height="3"/><rect x="3" y="7" width="2" height="5"/><rect x="6" y="4" width="2" height="8"/><rect x="9" y="1" width="2" height="11"/></svg>`;
  const Battery = () => html`<svg viewBox="0 0 18 10" width="20" height="11" fill="currentColor" aria-hidden="true"><rect x="0.8" y="0.8" width="13.4" height="8.4" fill="none" stroke="currentColor" strokeWidth="1.6"/><rect x="15.5" y="3" width="2" height="4"/><rect x="2.5" y="2.5" width="10" height="5"/></svg>`;

  // ---------- Actions ----------
  function finishRow(r) {
    const check = r.check || BP.matchMedicine(r.raw || r.name) || { status: 'ask', raw: r.name, options: BP.FORMULARY.slice(0, 2) };
    return Object.assign({}, r, { id: r.id || BP.uid('rx'), check, name: check.status === 'ok' ? check.name : r.name });
  }
  async function convert(pid, src) {
    let rows = null, by = 'on-device parser';
    if (LLM.ok()) { rows = await LLM.rx(src); if (rows) by = 'Claude'; }
    if (!rows) rows = BP.parseDictation(src);
    rows = rows.map(finishRow);
    commit((n) => { n.drafts[pid] = (n.drafts[pid] || []).concat(rows); X.addLog(n, pid, 'Dictation → ' + rows.length + ' line(s) · ' + by, 'llm'); if (rows.length) X.tick(n, pid, 'dictate'); });
    if (rows.length) { const r = rows[0]; if (r.check.status === 'ok' && r.dose != null && r.times.length) Voice.speak(rows.map(BP.readBack).join(' ') + ' Correct?', 'doctor', { rate: 1.02 }); }
    return rows.length;
  }
  const setDraft = (pid, id, fn) => commit((n) => { const r = (n.drafts[pid] || []).find((x) => x.id === id); if (r) fn(r); });
  const removeDraft = (pid, id) => commit((n) => { n.drafts[pid] = (n.drafts[pid] || []).filter((x) => x.id !== id); });
  function verifyRow(pid, id) {
    commit((n) => {
      const r = (n.drafts[pid] || []).find((x) => x.id === id); if (!r) return;
      n.meds.push({ id: BP.uid('med'), pid, name: r.name, strength: r.strength, unit: r.unit, dose: r.dose, times: r.times, food: r.food, days: r.days, dotPattern: null, active: true, verified: true, startDay: n.clocks[pid].day, notice: null, pending: null });
      n.drafts[pid] = n.drafts[pid].filter((x) => x.id !== id);
      X.addLog(n, pid, 'Doctor verified ' + r.name + ' → sent to pharmacy', 'ok'); X.tick(n, pid, 'verify');
    });
  }
  function stopMed(pid, id) { commit((n) => { const m = n.meds.find((x) => x.id === id); m.active = false; m.notice = 'stop'; m.noticeAck = null; m.pending = null; X.addLog(n, pid, 'Doctor stopped and verified ' + m.name + ' → patient told on next call', 'ok'); X.tick(n, pid, 'verify'); }); }
  function assignDots(pid, id, k) { commit((n) => { if (n.meds.some((z) => z.pid === pid && z.dotPattern === k)) return; const m = n.meds.find((z) => z.id === id); m.dotPattern = k; X.addLog(n, pid, 'Pharmacist gave ' + m.name + ' ' + k + ' dot' + (k > 1 ? 's' : ''), 'ok'); X.tick(n, pid, 'dots'); }); }
  function sendReply(pid, qid, text) { commit((n) => { const q = n.questions.find((z) => z.id === qid); q.status = 'replied'; q.reply = text; X.addLog(n, pid, 'Pharmacist replied to a question', 'ok'); }); }
  // Browsers only speak languages they have a voice for (Chrome on Windows: usually Hindi and English;
  // Microsoft Edge: natural voices for most Indian languages). Say so instead of going silent.
  const noVoice = (L) => 'This browser has no ' + LANGS[L].name + ' voice, so the call shows as text only. Open the app in Microsoft Edge to hear ' + LANGS[L].name + '.';
  // Voice replies need speech recognition (Chrome, Edge) and an allowed microphone.
  const noVoiceReply = () => Ears.mode() !== 'none' ? null : Ears.blocked
    ? 'Voice reply is off: the microphone is blocked. Click the lock icon in the address bar, allow the microphone, then reload. Until then, press 1, 2 or 3, or type the number.'
    : 'Voice reply is not available in this browser. Press 1, 2 or 3 on the phone, or type the number. To answer by voice, open the app in Chrome or Microsoft Edge.';
  function setLang(pid, k) {
    commit((n) => { const p = pat(n, pid); p.lang = k; p.caregiver.lang = k; p.asha.lang = k; X.addLog(n, pid, 'Call language set to ' + LANGS[k].name, ''); });
    if (Voice.engine(k) === 'text' && !X.get().demo.mute) X.toast(noVoice(k));
  }

  // The patient phones Bolti Parchi to ask a question (an ordinary outgoing call).
  async function questionCall(pid) {
    const s = X.get(); if (s.ui.call || s.ui.cg || s.ui.qcall) return;
    X.Ring.unlock();
    const P = pat(s, pid); const L = LANGS[P.lang] ? P.lang : 'hing';
    const set = (patch) => commit((n) => { if (n.ui.qcall) Object.assign(n.ui.qcall, patch); });
    commit((n) => { n.ui.qcall = { pid, L, phase: 'dialing', since: Date.now() }; (n.callLog = n.callLog || []).unshift({ id: BP.uid('cl'), pid, at: { ...n.clocks[pid] }, type: 'Dialled' }); X.addLog(n, pid, P.name + ' calls Bolti Parchi with a question', 'call'); });
    try { X.Ring.beep(); } catch (e) { /* ignore */ }
    await new Promise((r) => setTimeout(r, 1300));
    if (!X.get().ui.qcall) return;
    const prompt = ASK_PROMPT[L] || ASK_PROMPT.en;
    set({ phase: 'talking', startedAt: Date.now(), line: { text: prompt, gloss: L === 'en' ? '' : ASK_PROMPT.en }, waiting: true });
    await Voice.speak(prompt, L);
  }
  async function questionAsked(text) {
    const q = X.get().ui.qcall; if (!q || !q.waiting) return;
    commit((n) => { Object.assign(n.ui.qcall, { waiting: false, heard: text, line: { text: '…', gloss: '' } }); });
    const sp = X.askQuestion(q.pid, text);
    const t0 = Date.now();
    while (Date.now() - t0 < 15000) { const a = X.get().questions[0]; if (a && a.text === text && a.status !== 'thinking') break; await new Promise((r) => setTimeout(r, 120)); }
    const a = X.get().questions[0];
    if (X.get().ui.qcall && a) commit((n) => { Object.assign(n.ui.qcall, { line: { text: a.answer, gloss: a.gloss, dots: (a.dots || [])[0] } }); });
    await sp;
    await new Promise((r) => setTimeout(r, 700));
    endQuestionCall();
  }
  function endQuestionCall() {
    if (!X.get().ui.qcall) return; Voice.stop();
    commit((n) => { if (n.ui.qcall) Object.assign(n.ui.qcall, { phase: 'ended', endedAt: Date.now(), waiting: false }); });
    setTimeout(() => { commit((n) => { n.ui.qcall = null; }); Engine.nextCg(); }, 1600);
  }

  // ---------- The patient's phone: what a basic phone can show ----------
  function phoneScreen(top, c) {
    const { s, P, nav, sc } = c; const clock = s.clocks[P.id];
    const log = (s.callLog || []).filter((x) => x.pid === P.id);
    const missed = log.filter((x) => x.type === 'Missed' && (x.at.day * 1440 + x.at.min) > (sc.seen || -1e9)).length;
    const seeLog = () => { c.setSc({ seen: clock.day * 1440 + clock.min }); nav.push('log'); };
    switch (top.id) {
      case 'menu': return { title: 'Menu', items: [{ label: 'Names', onSelect: () => nav.push('names') }, { label: 'Call log', onSelect: seeLog }, { label: 'Settings', onSelect: () => nav.push('settings') }] };
      case 'names': return { title: 'Names', items: [
        { label: 'Bolti Parchi', sub: 'Medicine helpline', onSelect: () => questionCall(P.id) },
        { label: P.caregiver.name, sub: P.caregiver.relation, onSelect: () => X.toast('In this demo you can call Bolti Parchi.') },
        { label: 'Ambulance', sub: '108', onSelect: () => X.toast('Call 108 from a real phone in an emergency.') }], soft: { l: ['Call', null], r: ['Back', null] }, green: () => questionCall(P.id) };
      case 'log': return { title: 'Call log', body: log.length ? null : html`<p className="note">No calls yet.</p>`,
        items: log.slice(0, 20).map((x) => ({ label: 'Bolti Parchi', sub: x.type + ' · ' + when(x.at), onSelect: () => questionCall(P.id) })), green: () => questionCall(P.id) };
      case 'settings': return { title: 'Settings', body: html`<p className="note">Ringing volume: loud</p><p className="note">Phone language: English</p><p className="note">Bolti Parchi calls in ${LANGS[P.lang].name}. The clinic sets this.</p>` };
      default: return { idle: true, body: html`<div className="idle"><p className="op">Bolti</p><p className="bigclock">${BP.fmtTime(clock.min)}</p><p className="date">${dateStr(clock.day)}</p>
          ${missed ? html`<p className="missed">${missed} missed call${missed > 1 ? 's' : ''}</p>` : null}</div>`,
        soft: missed ? { l: ['Show', seeLog], r: ['Names', () => nav.push('names')] } : { l: ['Menu', () => nav.push('menu')], r: ['Names', () => nav.push('names')] },
        ok: () => nav.push('menu'), green: seeLog };
    }
  }
  function CallTime({ from, to }) { const now = useNow(1000); return html`<span>${mmss((to || now) - from)}</span>`; }
  function callScreen(s, dtmf, mic) {
    const k = s.ui.call; const close = () => Engine.close();
    if (k.phase === 'ringing' && k.real) return { body: html`<div className="callbox"><p className="cname">Real call</p><p className="blink">Ringing</p><p className="dim">${k.real}</p></div>`,
      soft: { l: ['', null], r: ['Cancel', () => Engine.hangUp()] }, red: () => Engine.hangUp(), green: () => {}, ok: () => {}, digit: () => {} };
    if (k.phase === 'ringing') return { ring: true, body: html`<div className="callbox"><p className="cname">Bolti Parchi</p><p className="blink">Calling</p><p className="dim">Mobile</p></div>`,
      soft: { l: ['Answer', () => { X.Ring.unlock(); Engine.answer(); }], r: ['Silence', () => Engine.letRing()] }, green: () => { X.Ring.unlock(); Engine.answer(); }, red: () => Engine.letRing(), ok: () => { X.Ring.unlock(); Engine.answer(); }, digit: () => {} };
    if (k.phase === 'ended') return { body: html`<div className="callbox"><p className="cname">Bolti Parchi</p><p>Call ended</p><p className="dim">${k.startedAt ? mmss((k.endedAt || Date.now()) - k.startedAt) : '00:00'}</p></div>`,
      soft: { l: ['', null], r: ['OK', close] }, ok: close, red: close, green: close, digit: close };
    const ln = k.line || {};
    if (k.real) return { body: html`<div className="callbox"><p className="cname">Real call</p><p className="timer"><${CallTime} from=${k.startedAt || Date.now()}/></p><p className="dim">On ${k.real}</p></div>`,
      soft: { l: ['', null], r: ['End', () => Engine.hangUp()] }, red: () => Engine.hangUp(), ok: () => {}, green: () => {}, digit: () => {} };
    return { body: html`<div className="callbox"><p className="cname">Bolti Parchi</p><p className="timer"><${CallTime} from=${k.startedAt || Date.now()}/></p><p className="dtmf">${dtmf || ' '}</p></div>`,
      soft: { l: ['', null], r: ['End', () => Engine.hangUp()] }, red: () => Engine.hangUp(), ok: () => {}, green: () => mic && mic(),
      digit: (d) => { if (d === '9') { if (ln.text) Voice.speak(ln.text, k.L); return; } Engine.key(d); } };
  }
  function qcallScreen(s) {
    const q = s.ui.qcall;
    if (q.phase === 'dialing') return { body: html`<div className="callbox"><p className="cname">Bolti Parchi</p><p className="blink">Calling…</p></div>`, soft: { l: ['', null], r: ['End', endQuestionCall] }, red: endQuestionCall, digit: () => {}, ok: () => {} };
    if (q.phase === 'ended') return { body: html`<div className="callbox"><p className="cname">Bolti Parchi</p><p>Call ended</p><p className="dim">${q.startedAt ? mmss(q.endedAt - q.startedAt) : '00:00'}</p></div>`, soft: { l: ['', null], r: ['OK', null] }, digit: () => {}, ok: () => {} };
    return { body: html`<div className="callbox"><p className="cname">Bolti Parchi</p><p className="timer"><${CallTime} from=${q.startedAt}/></p></div>`, soft: { l: ['', null], r: ['End', endQuestionCall] }, red: endQuestionCall, ok: () => {},
      digit: (d) => { if (d === '9' && q.line) Voice.speak(q.line.text, q.L); } };
  }
  function cgScreen(s) {
    const g = s.ui.cg;
    if (g.real) return { ring: false, body: html`<div className="callbox"><p className="cname">Real call</p>${g.phase === 'ringing' ? html`<p className="blink">Ringing</p>` : html`<p className="timer"><${CallTime} from=${g.since}/></p>`}<p className="dim">${g.real}</p></div>`,
      soft: { l: ['', null], r: ['End', () => Engine.cgClose()] }, red: () => Engine.cgClose(), green: () => {}, ok: () => {}, digit: () => {} };
    if (g.phase === 'ringing') return { ring: true, body: html`<div className="callbox"><p className="cname">Bolti Parchi</p><p className="blink">Calling</p><p className="dim">Mobile</p></div>`,
      soft: { l: ['Answer', () => Engine.cgAnswer()], r: ['Silence', () => Engine.cgNoAnswer()] }, green: () => Engine.cgAnswer(), red: () => Engine.cgNoAnswer(), ok: () => Engine.cgAnswer(), digit: () => {} };
    return { body: html`<div className="callbox"><p className="cname">Bolti Parchi</p><p className="timer"><${CallTime} from=${g.since}/></p></div>`, soft: { l: ['', null], r: ['End', () => Engine.cgClose()] }, red: () => Engine.cgClose(), ok: () => {}, digit: (d) => { if (d === '9') Voice.speak(g.text, g.L); } };
  }

  const KEYS = [['1', ''], ['2', 'abc'], ['3', 'def'], ['4', 'ghi'], ['5', 'jkl'], ['6', 'mno'], ['7', 'pqrs'], ['8', 'tuv'], ['9', 'wxyz'], ['*', '+'], ['0', '␣'], ['#', '']];
  function Phone({ d, sel, setSel, press, owner, toast }) {
    const body = useRef(null);
    useEffect(() => { const el = body.current && body.current.querySelector('.sel'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); }, [sel, d.title]);
    const items = d.items || [];
    const sl = d.soft && d.soft.l ? d.soft.l[0] : items.length ? 'Select' : '';
    const sr = d.soft && d.soft.r ? d.soft.r[0] : d.idle ? '' : 'Back';
    const K = (k, aria, cls, inner) => html`<button key=${k} type="button" className=${cls} aria-label=${aria} onClick=${() => press(k)}>${inner}</button>`;
    return html`<div className="phonewrap">
      <p className="owner" aria-live="polite">${owner}</p>
      <div className="handset">
        <div className="speaker" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
        <div className="bezel"><div className=${cx('lcd', d.ring && 'ringing')}>
          <div className="sbar"><${Signal}/><span className="stitle">${d.title || ''}</span><${Battery}/></div>
          <div className="lcdbody" ref=${body}>
            ${d.body || null}
            ${items.length ? html`<div className="list" role="listbox" aria-label=${d.title || 'Options'}>${items.map((it, i) => html`<button key=${i} type="button" role="option" aria-selected=${i === sel} className=${cx('li', i === sel && 'sel')} onClick=${() => { setSel(i); it.onSelect && it.onSelect(); }}>
                <span className="lab">${it.label}${it.sub ? html`<small>${it.sub}</small>` : null}</span></button>`)}</div>` : null}
          </div>
          ${toast ? html`<div className="pop" role="status" key=${toast.id}>${toast.text}</div>` : null}
          <div className="softbar"><button type="button" onClick=${() => press('l')}>${sl}</button><button type="button" onClick=${() => press('r')}>${sr}</button></div>
        </div></div>
        <div className="keys">
          <div className="navrow">
            ${K('l', 'Left soft key', 'sk', html`<i className="ridge"></i>`)}
            <div className="navi">${K('up', 'Up', 'nk', '▲')}${K('ok', 'OK', 'nk ok', '')}${K('down', 'Down', 'nk', '▼')}</div>
            ${K('r', 'Right soft key', 'sk', html`<i className="ridge"></i>`)}
          </div>
          <div className="callrow">${K('green', 'Call key', 'callk', html`<${Handset} size=${22}/>`)}${K('red', 'End key', 'endk', html`<${Handset} size=${22} rot/>`)}</div>
          <div className="numpad">${KEYS.map(([k, sub]) => K(k, 'Key ' + k, 'k', html`<b>${k}</b><small>${sub}</small>`))}</div>
        </div>
      </div></div>`;
  }

  // ---------- Below the phone: subtitles and the patient's replies ----------
  function Hears({ s, P }) {
    const k = s.ui.call, q = s.ui.qcall, g = s.ui.cg; let who = P.name, L = P.lang, ln = null, heard = null, hint = '';
    if (g && g.phase === 'talking') { who = g.name; L = g.L; ln = { text: g.text, gloss: g.gloss }; }
    else if (k && k.phase !== 'ringing') { L = k.L; ln = k.line; heard = k.heard; hint = 'Press 9 on the phone to hear it again.'; }
    else if (q && q.phase !== 'dialing') { L = q.L; ln = q.line; heard = q.heard ? { text: q.heard } : null; }
    if (!ln) return html`<section className="card hears idle"><h2>What the patient hears</h2><p className="meta">Calls appear here as subtitles. Press “Next dose call” to ring ${P.name}'s phone.</p></section>`;
    const show = s.demo.gloss;
    return html`<section className="card hears" aria-live="polite"><h2>${who} hears</h2>
      ${ln.stopDots && ln.stopDots.length > 1 ? html`<div className="vis">${ln.stopDots.map((n) => html`<${Dots} key=${n} n=${n} size=${52} off=${true}/>`)}</div>` : ln.dots ? html`<div className="vis"><${Dots} n=${ln.dots} size=${52} off=${ln.notice === 'stop'}/>${ln.notice === 'stop' ? null : html`<${Pills} n=${ln.count}/>`}<${Food} f=${ln.food}/></div>` : null}
      ${Voice.engine(L) === 'text' ? html`<p className="novoice">${noVoice(L)}</p>` : null}
      <p className=${cx('say', lc(L))}>${ln.text || '…'}</p>${show && ln.gloss ? html`<p className="gloss">${ln.gloss}</p>` : null}
      ${k && k.phase === 'talking' && !k.emergency && k.ctx ? html`<ol className="opts" aria-label="Choices">${({ dose: [['1', 'taken'], ['2', 'later'], ['3', 'not']], yesno: [['1', 'yes'], ['2', 'no']], notice: [['1', 'understood']] }[k.ctx] || []).map(([n, key]) => html`<li key=${n}><b>${n}</b><span className=${lc(L)}>${BP.ui(key, L)}</span>${show && L !== 'en' ? html`<small>${BP.ui(key, 'en')}</small>` : null}</li>`)}</ol>` : null}
      ${heard ? html`<p className="heard">${who} said: ${heard.silence ? '(silence)' : '“' + heard.text + '”'}${heard.conf != null && !heard.silence ? ' · confidence ' + heard.conf.toFixed(2) : ''}</p>` : null}
      <div className="row wrap"><button className="btn sm" onClick=${() => ln.text && Voice.speak(ln.text, L)}>Replay</button><span className="meta">${hint}</span></div></section>`;
  }
  function Says({ s, fn, sc, handsFree, stop }) {
    const k = s.ui.call, q = s.ui.qcall; const [typed, setTyped] = useState('');
    if (q && q.phase === 'talking' && q.waiting) {
      return html`<section className="card says"><h2>${pat(s, q.pid).name} asks…</h2>${noVoiceReply() ? html`<p className="novoice">${noVoiceReply().replace('Press 1, 2 or 3 on the phone, or type the number', 'Tap a question or type it').replace('press 1, 2 or 3, or type the number', 'tap a question or type it')}</p>` : html`<p className="meta">Tap a question, speak, or type.</p>`}
        <div className="row wrap">${qsFor(q.L).map((t) => html`<button key=${t} className=${cx('chip', lc(q.L))} onClick=${() => questionAsked(t)}>${t}</button>`)}</div>
        <div className="row"><button className=${cx('btn sm', sc.qListening && 'live')} disabled=${Ears.mode() === 'none'} onClick=${fn.micAsk}>${sc.qListening ? 'Listening… tap to stop' : 'Speak'}</button><input className="inp grow" value=${typed} placeholder="Or type a question" onChange=${(e) => setTyped(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && typed.trim()) { questionAsked(typed.trim()); setTyped(''); } }}/></div></section>`;
    }
    if (!k || k.phase !== 'talking' || k.emergency) return null;
    if (k.real) return html`<section className="card says"><h2>${pat(s, k.pid).name} answers on the real phone</h2>
      <p className="meta">Speak, or press 1, 2 or 3 on ${k.real}. Press 9 to hear the question again. What the phone heard shows above.</p></section>`;
    const L = k.L; const say = (t) => { stop(); Engine.input({ via: 'voice', text: t, conf: 0.92 }); };
    const chips = simFor(L).filter(([, tag]) => tag === 'any' || tag === (k.ctx || 'dose'));
    const P2 = pat(s, k.pid); const first = (k.ctx === 'yesno' ? BP.ui('yes', L) : k.ctx === 'notice' ? BP.ui('understood', L) : BP.ui('taken', L));
    const nvr = noVoiceReply();
    return html`<section className="card says"><h2>${P2.name} answers</h2>
      ${k.keypad ? html`<p className="meta">The line is noisy, so only keys work now: press 1, 2 or 3 on the phone.</p>` : nvr ? html`<p className="novoice">${nvr}</p>` : html`<ol className="ways">
        <li><b>Say it.</b> ${sc.cListening ? html`<span className="live">Listening… <i className=${lc(L)}>${sc.cPartial || ''}</i></span>` : handsFree ? 'The phone listens after each question — just say ' : 'Press the green key (or Speak) and say '}${sc.cListening ? null : html`“<span className=${lc(L)}>${first}</span>”.`}</li>
        <li><b>Or press a key.</b> 1, 2 or 3 on the phone, or type the number.</li></ol>`}
      <div className="row wrap">${chips.map(([t]) => html`<button key=${t} className=${cx('chip', lc(L))} disabled=${k.keypad} onClick=${() => say(t)}>${t}</button>`)}<button className="chip" disabled=${k.keypad} onClick=${() => { stop(); Engine.input({ via: 'voice', silence: true }); }}>(silence)</button></div>
      <div className="row"><button className=${cx('btn sm', sc.cListening && 'live')} disabled=${k.keypad || Ears.mode() === 'none'} onClick=${fn.micCall}>${sc.cListening ? 'Stop listening' : 'Speak'}</button><input className="inp grow" value=${typed} disabled=${k.keypad} placeholder="Type a reply or a number" onChange=${(e) => setTyped(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && typed.trim()) { say(typed.trim()); setTyped(''); } }}/></div></section>`;
  }
  function RealPhone({ s, P, busy }) {
    const ph = X.Phone; const num = ph.numberFor(P); const on = !!s.demo.realPhone && ph.ready;
    const note = !ph.ready ? 'Real phone calls: key not set. Add the Twilio keys to .env and open the app on its public address (README: “Real phone calls”).'
      : !on ? 'Twilio is ready. Tick to ring ' + (num || P.name + '’s phone') + ' instead of the phone on screen.'
      : num ? 'Calls ring ' + num + '. Answer there and speak, or press 1, 2, 3. The family alert rings ' + (ph.numberFor(P.caregiver) || 'the screen (no number saved)') + '.'
      : 'Add ' + P.name + '’s phone number in Settings below.';
    return html`<div className="realph"><label className="tog"><input type="checkbox" checked=${on} disabled=${!ph.ready || busy} onChange=${(e) => commit((n) => { n.demo.realPhone = e.target.checked; })}/>Ring a real phone</label><p className="meta">${note}</p></div>`;
  }
  function Controls({ s, P }) {
    const L = LANGS[P.lang] ? P.lang : 'hing'; const r = s.ui.sound && s.ui.sound.L === L ? s.ui.sound : null; const vs = Voice.list(L); const busy = !!(s.ui.call || s.ui.cg || s.ui.qcall);
    const tog = (k, label) => html`<label className="tog"><input type="checkbox" checked=${!!s.demo[k]} onChange=${(e) => commit((n) => { n.demo[k] = e.target.checked; })}/>${label}</label>`;
    let msg = 'Voice now: ' + Voice.describe(L);
    if (r && r.state === 'playing') msg = 'Playing a beep, then a line…';
    else if (r && r.engine === 'device') msg = 'Played with “' + r.voice + '”. Heard nothing? Turn the volume up.';
    else if (r && r.engine === 'claude') msg = "Played with Claude's voice. Heard nothing? Turn the volume up.";
    else if (r && r.engine === 'muted') msg = '“Mute voice” is on.';
    else if (r) msg = 'No ' + LANGS[L].name + ' voice could play here. The beep shows your speakers work.';
    return html`<section className="card ctrls">
      <div className="row wrap"><button className="btn primary grow" disabled=${busy} onClick=${X.jump}>Next dose call</button><button className="btn grow" disabled=${busy} onClick=${() => questionCall(P.id)}>${P.name} calls with a question</button></div>
      <div className="togs">${tog('noisy', 'Noisy line')}${tog('gloss', 'English subtitles')}${tog('mute', 'Mute voice')}${Ears.mode() === 'web' ? html`<label className="tog"><input type="checkbox" checked=${s.demo.handsfree !== false} onChange=${(e) => commit((n) => { n.demo.handsfree = e.target.checked; })}/>Hands-free listening</label>` : null}</div>
      ${noVoiceReply() ? html`<p className="novoice">${noVoiceReply()}</p>` : null}
      <${RealPhone} s=${s} P=${P} busy=${busy}/>
      <div className="row wrap"><button className="btn sm" disabled=${busy} onClick=${() => Voice.check(L)}>Sound check</button>
        ${vs.length ? html`<select className="inp sm vsel" aria-label="Speaker voice" value=${(s.demo.voiceName || {})[L] || vs[0].name} onChange=${(e) => { Voice.failed = {}; const v = e.target.value; commit((n) => { n.demo.voiceName = Object.assign({}, n.demo.voiceName, { [L]: v }); }); }}>${vs.map((v) => html`<option key=${v.name} value=${v.name}>${Voice.rank(v) === 0 ? '★ ' : ''}${v.name}</option>`)}</select>` : null}</div>
      <p className="meta">${msg}</p>
      ${vs.some((v) => Voice.rank(v) === 0) ? null : html`<p className="tip">For a voice that sounds like a person, open this page in Microsoft Edge (its “Natural” voices are picked automatically).</p>`}</section>`;
  }

  // ---------- The clinic page (computer or smartphone) ----------
  const isoDay = (d) => { const x = new Date(); x.setDate(x.getDate() + d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  function NextVisit({ P }) {
    const L = LANGS[P.lang] ? P.lang : 'hing';
    const set = (v) => commit((n) => { const p = pat(n, P.id); p.nextVisit = v || null; p.visitTold = null; X.addLog(n, P.id, v ? 'Next check-up set: ' + BP.visitDate('en', v) : 'Next check-up cleared', ''); });
    return html`<div className="visit"><h3>Next check-up</h3>
      <div className="row wrap"><input className="inp" type="date" aria-label="Next check-up date" min=${isoDay(0)} value=${P.nextVisit || ''} onChange=${(e) => set(e.target.value)}/>
        ${[7, 15, 30].map((d) => html`<button key=${d} className="btn sm" onClick=${() => set(isoDay(d))}>In ${d} days</button>`)}${P.nextVisit ? html`<button className="btn sm" onClick=${() => set('')}>Clear</button>` : null}</div>
      <p className="meta">${P.nextVisit ? html`${P.name} hears this once a day, at the end of a call: <span className=${lc(L)}>“${BP.say(L, 'visit', { date: P.nextVisit })}”</span>` : 'Not set. Pick a date and ' + P.name + ' is told it on the calls.'}</p></div>`;
  }
  function Doctor({ s, P }) {
    const [text, setText] = useState(''); const [busy, setBusy] = useState(''); const [partial, setPartial] = useState(''); const [armed, setArmed] = useState(null); const [edit, setEdit] = useState(null);
    const drafts = s.drafts[P.id] || []; const meds = medsOf(s, P.id).filter((m) => m.verified);
    async function run(t) { t = String(t || '').trim(); if (!t) return; setBusy('read'); const k = await convert(P.id, t); setBusy(''); if (k) setText(''); else X.toast('No medicine name found. Try again.'); }
    function mic() {
      if (busy === 'listen') { Ears.stop(); return; }
      Voice.stop(); setBusy('listen'); setPartial('');
      Ears.listen('en-IN', { continuous: true, silenceMs: 6000, onPartial: setPartial }).then((r) => { setBusy(''); setPartial(''); if (r.error) X.toast(r.error); else if (r.text) { setText(r.text); run(r.text); } else X.toast('Heard nothing. Try again.'); });
    }
    return html`<section className="block" id="doctor"><h2>Doctor</h2>
      <label className="lbl" htmlFor="dict">Dictate in English or Hinglish</label>
      <div className="row"><textarea id="dict" className="inp grow" rows="2" value=${busy === 'listen' ? partial : text} placeholder=${DICT_SAMPLES[0]} onChange=${(e) => setText(e.target.value)}></textarea></div>
      <div className="row wrap"><button className=${cx('btn', busy === 'listen' && 'live')} disabled=${Ears.mode() === 'none'} onClick=${mic}>${busy === 'listen' ? 'Listening… tap to stop' : 'Speak'}</button><button className="btn primary" disabled=${!text.trim() || !!busy} onClick=${() => run(text)}>${busy === 'read' ? 'Reading…' : 'Read prescription'}</button></div>
      ${LLM.keyMissing ? html`<p className="keynote">AI reading: key not set. Using the built-in reader, which handles English and Hinglish. Add ANTHROPIC_API_KEY to .env to turn on AI.</p>` : null}
      <p className="meta">Or try: ${DICT_SAMPLES.map((d, i) => html`<button key=${i} className="linkbtn" onClick=${() => { setText(d); run(d); }}>${d}</button>`)}</p>
      ${drafts.map((r) => {
        const ask = r.check && r.check.status === 'ask';
        return html`<div className="rx" key=${r.id}>
          ${ask ? html`<p className="ask">Heard “${r.check.raw}”. Which medicine?</p><div className="row wrap">${r.check.options.map((o) => html`<button key=${o} className="btn" onClick=${() => setDraft(P.id, r.id, (x) => { x.name = o; x.check = { status: 'ok', name: o }; })}>${o}</button>`)}<button className="btn" onClick=${() => removeDraft(P.id, r.id)}>Remove</button></div>`
          : r.dose == null ? html`<p className="ask">${r.name}: how many tablets each time?</p><div className="row wrap">${[0.5, 1, 2, 3].map((d) => html`<button key=${d} className="btn" onClick=${() => setDraft(P.id, r.id, (x) => { x.dose = d; })}>${doseEn(d)}</button>`)}</div>`
          : !r.times.length ? html`<p className="ask">${r.name}: when?</p><div className="row wrap">${TIME_COMBOS.slice(0, 5).map((tc) => html`<button key=${tc.join()} className="btn" onClick=${() => setDraft(P.id, r.id, (x) => { x.times = tc; })}>${timesEn(tc)}</button>`)}</div>`
          : html`<p className="rxline"><b>${r.name}${r.strength != null ? ' ' + r.strength + ' ' + r.unit : ''}</b> · ${doseEn(r.dose)} · ${timesEn(r.times)} · ${foodEn[r.food]} · ${r.days ? r.days + ' days' : 'ongoing'}</p>
            <p className="meta">Read back: “${BP.readBack(r)} Correct?”</p>
            ${edit === r.id ? html`<div className="row wrap">
              <select className="inp" aria-label="Tablets" value=${String(r.dose)} onChange=${(e) => setDraft(P.id, r.id, (x) => { x.dose = parseFloat(e.target.value); })}>${[0.5, 1, 2, 3].map((d) => html`<option key=${d} value=${String(d)}>${doseEn(d)}</option>`)}</select>
              <select className="inp" aria-label="When" value=${r.times.join(',')} onChange=${(e) => setDraft(P.id, r.id, (x) => { x.times = e.target.value.split(','); })}>${(TIME_COMBOS.some((tc) => tc.join(',') === r.times.join(',')) ? TIME_COMBOS : [r.times].concat(TIME_COMBOS)).map((tc) => html`<option key=${tc.join(',')} value=${tc.join(',')}>${timesEn(tc)}</option>`)}</select>
              <select className="inp" aria-label="Food" value=${r.food} onChange=${(e) => setDraft(P.id, r.id, (x) => { x.food = e.target.value; })}>${['before', 'after', 'any'].map((f) => html`<option key=${f} value=${f}>${foodEn[f]}</option>`)}</select>
              <select className="inp" aria-label="Days" value=${String(r.days || '')} onChange=${(e) => setDraft(P.id, r.id, (x) => { x.days = e.target.value ? parseInt(e.target.value, 10) : null; })}>${['5', '7', '10', '15', '30', ''].concat(r.days && ![5, 7, 10, 15, 30].includes(r.days) ? [String(r.days)] : []).map((d) => html`<option key=${d} value=${d}>${d ? d + ' days' : 'ongoing'}</option>`)}</select>
              <button className="btn" onClick=${() => setEdit(null)}>Done</button></div>` : null}
            <div className="row wrap"><button className="btn primary" onClick=${() => { verifyRow(P.id, r.id); X.toast(r.name + ' sent to pharmacy'); }}>Verify and send</button><button className="btn" onClick=${() => setEdit(edit === r.id ? null : r.id)}>Change</button><button className="btn" onClick=${() => removeDraft(P.id, r.id)}>Remove</button></div>`}
        </div>`;
      })}
      <h3>${P.name}'s medicines</h3>
      ${meds.map((m) => html`<div className=${cx('medrow', !m.active && 'stopped')} key=${m.id}><${Dots} n=${m.dotPattern} size=${30} off=${!m.active}/>
        <div className="grow"><b>${m.name} ${m.strength != null ? m.strength + ' ' + m.unit : ''}</b><span className="meta">${BP.instr('en', m)}${m.days ? ' · ' + m.days + ' days' : ''} · ${!m.active ? (m.notice ? 'stopped, patient told on next call' : m.noticeAck === 'unconfirmed' ? 'stopped, not confirmed' : m.noticeAck === 'told' ? 'stopped, patient told' : 'stopped, patient confirmed') : !m.dotPattern ? 'waiting for dots' : 'active'}</span></div>
        ${m.active ? html`<button className=${cx('btn sm', armed === m.id && 'danger')} onClick=${() => { if (armed === m.id) { stopMed(P.id, m.id); setArmed(null); X.toast(m.name + ' stopped'); } else { setArmed(m.id); setTimeout(() => setArmed(null), 4000); } }}>${armed === m.id ? 'Tap again: stop and verify' : 'Stop'}</button>` : null}</div>`)}
      <${NextVisit} P=${P}/>
      <p className="meta">Nothing reaches the patient until the doctor verifies it.</p></section>`;
  }
  function Pharmacy({ s, P }) {
    const L = LANGS[P.lang] ? P.lang : 'hing'; const meds = medsOf(s, P.id).filter((m) => m.verified);
    const used = {}; meds.forEach((m) => { if (m.dotPattern) used[m.dotPattern] = m; }); const free = [1, 2, 3, 4, 5, 6].find((k) => !used[k]);
    const need = meds.filter((m) => m.active && !m.dotPattern); const qs = s.questions.filter((q) => q.pid === P.id && (q.status === 'pending' || q.status === 'replied'));
    const al = s.alerts.filter((a) => a.pid === P.id && a.type === 'notice'); const [reply, setReply] = useState({});
    return html`<section className="block" id="pharmacy"><h2>Pharmacy</h2>
      ${need.length ? need.map((m) => html`<div key=${m.id} className="rx"><p className="ask">Give ${m.name} its dots</p><div className="dotpick">${[1, 2, 3, 4, 5, 6].map((k) => html`<button key=${k} className=${cx('dotbtn', k === free && 'best')} disabled=${!!used[k]} onClick=${() => { assignDots(P.id, m.id, k); X.toast(m.name + ' = ' + k + ' dot' + (k > 1 ? 's' : '')); }} aria-label=${k + ' dots' + (used[k] ? ', used by ' + used[k].name : '')}><${Dots} n=${k} size=${40} dim=${!!used[k]}/><span>${used[k] ? used[k].name : k === free ? 'Suggested' : k}</span></button>`)}</div></div>`)
        : html`<p className="meta">Every medicine has its dots. A stopped medicine keeps its pattern, so no two packets at home match.</p>`}
      ${meds.filter((m) => m.dotPattern).sort((a, b) => a.dotPattern - b.dotPattern).map((m) => html`<div className=${cx('medrow', !m.active && 'stopped')} key=${m.id}><${Dots} n=${m.dotPattern} size=${30} off=${!m.active}/><div className="grow"><b className=${lc(L)}>${BP.dots(L, m.dotPattern)}</b><span className="meta">${m.name} · ${m.active ? BP.instr('en', m) : 'stopped — take the packet back'}</span></div></div>`)}
      <h3>Inbox</h3>
      ${!qs.length && !al.length ? html`<p className="meta">No questions.</p>` : null}
      ${al.map((a) => html`<p className="alert" key=${a.id}>${a.text}</p>`)}
      ${qs.map((q) => html`<div className="rx" key=${q.id}><p className=${cx('ask', lc(L))}>“${q.text}”</p><p className="meta">${P.name} was told: ${q.gloss || q.answer}</p>
        ${q.status === 'replied' ? html`<p className="meta">Replied: <span className=${lc(L)}>${q.reply}</span></p>` : html`<div className="row wrap"><input className=${cx('inp grow', lc(L))} placeholder=${'Reply in ' + LANGS[L].name} value=${reply[q.id] || ''} onChange=${(e) => setReply(Object.assign({}, reply, { [q.id]: e.target.value }))}/><button className="btn" onClick=${() => setReply(Object.assign({}, reply, { [q.id]: quickFor(L) }))}>Suggest</button><button className="btn primary" disabled=${!(reply[q.id] || '').trim()} onClick=${() => { sendReply(P.id, q.id, reply[q.id].trim()); X.toast('Reply sent'); }}>Send</button></div>`}</div>`)}
    </section>`;
  }
  function Family({ s, P }) {
    const clock = s.clocks[P.id]; const meds = medsOf(s, P.id).filter((m) => m.verified && m.dotPattern); const logs = s.logs.filter((l) => l.pid === P.id);
    const al = s.alerts.filter((a) => a.pid === P.id && a.type !== 'notice');
    const week = logs.filter((l) => l.day > clock.day - 7 && (l.status === 'Taken' || l.status === 'Missed')); const taken = week.filter((l) => l.status === 'Taken').length;
    const today = BP.SLOTS.filter((sl) => BP.dueMeds(meds, clock.day, sl).length).map((sl) => {
      const due = BP.dueMeds(meds, clock.day, sl); const st = due.map((m) => { const l = logs.filter((x) => x.medId === m.id && x.day === clock.day && x.slot === sl).sort((a, b) => b.seq - a.seq)[0]; return l ? l.status : null; });
      const word = st.every((x) => x === 'Taken') ? 'taken' : st.some((x) => x === 'Missed') ? 'missed' : st.some((x) => x === 'Later') ? 'reminder set' : BP.SLOT_MIN[sl] > clock.min ? 'not yet' : 'waiting';
      return SLOT_EN[sl] + ' (' + BP.fmtTime(BP.SLOT_MIN[sl]) + '): ' + word;
    });
    return html`<section className="block" id="family"><h2>Family and ASHA</h2>
      <p className="meta">${P.caregiver.name} (${P.caregiver.relation.toLowerCase()}) gets a phone call when two doses in a row are missed, or in an emergency. ${P.asha.name} (ASHA) is called if there's no answer.</p>
      <p><b>Today:</b> ${today.length ? today.join(' · ') : 'no doses'}</p>
      ${P.nextVisit ? html`<p><b>Next check-up:</b> ${BP.visitDate('en', P.nextVisit)}</p>` : null}
      <p><b>Last 7 days:</b> ${week.length ? taken + ' of ' + week.length + ' doses taken (' + Math.round((taken / week.length) * 100) + '%)' : 'no doses yet'} <span className="meta">— earlier days are sample data</span></p>
      ${al.map((a) => html`<p className="alert" key=${a.id}><b>${a.type === 'emergency' ? 'Emergency' : 'Missed doses'}</b> · ${when(a.at)} · called ${a.to}<br/><span className=${lc(P.caregiver.lang)}>${a.text}</span></p>`)}</section>`;
  }
  function Guide({ s, P, go }) {
    useNow(1000);
    const done = s.demo.done[P.id] || {}; const st = s.demo.started[P.id]; const fin = s.demo.finished[P.id];
    const HOW = {
      dictate: ['Doctor reads a prescription', () => go('doctor')], verify: [medsOf(s, P.id).some((m) => m.name === 'Amoxicillin' && m.verified) ? 'Doctor verifies it, and stops Amoxicillin' : 'Doctor verifies it, and stops a medicine', () => go('doctor')], dots: ['Pharmacist gives Metformin its dots', () => go('pharmacy')],
      dose: [P.name + ' answers the dose call', X.jump], stop: ['The call opens with the stop notice', X.jump], question: [P.name + ' calls with a question', () => questionCall(P.id)], missed: ['Two missed doses → family is called', X.jump],
    };
    const next = X.CHECK.find((c) => !done[c.k]); const busy = !!(s.ui.call || s.ui.cg || s.ui.qcall);
    return html`<section className="card guide"><div className="row"><h2 className="grow">Try the full flow</h2><b className=${cx('timer', fin && fin < 180000 && 'ok')}>${fin ? mmss(fin) : st ? mmss(Date.now() - st) : '00:00'}</b></div>
      <ol>${X.CHECK.map((c, i) => html`<li key=${c.k} className=${cx(done[c.k] && 'done', next && next.k === c.k && 'now')}><span className="tick">${done[c.k] ? '✓' : i + 1}</span><span className="grow">${HOW[c.k][0]}</span>
        ${next && next.k === c.k && !busy ? html`<button className="btn sm primary" onClick=${HOW[c.k][1]}>Go</button>` : null}</li>`)}</ol>
      ${fin ? html`<p className="okline">Done in ${mmss(fin)}${fin < 180000 ? ' — under three minutes.' : '.'}</p>` : null}</section>`;
  }
  const phoneField = (label, val, set) => {
    const bad = val && !X.normPhone(val);
    return html`<label>${label}<input className="inp" type="tel" inputMode="tel" placeholder="98765 43210" value=${val || ''} onChange=${(e) => set(e.target.value)}/>${bad ? html`<span className="bad">Use a 10-digit mobile number or +country code</span>` : null}</label>`;
  };
  const RELATIONS = ['Son', 'Daughter', 'Husband', 'Wife', 'Brother', 'Sister', 'Friend', 'Other'];
  const relOpts = (cur) => (RELATIONS.includes(cur) ? RELATIONS : [cur].concat(RELATIONS)).map((r) => html`<option key=${r} value=${r}>${r}</option>`);
  function AddPatient({ done }) {
    const [f, setF] = useState({ name: '', script: '', age: '', gender: 'f', lang: 'hi', cgName: '', cgRel: 'Son', asha: '', phone: '', cgPhone: '' });
    const up = (k) => (e) => { const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value; setF((o) => Object.assign({}, o, { [k]: v })); };
    const age = parseInt(f.age, 10); const ok = !!f.name.trim() && age > 0 && age < 121;
    const add = () => { if (!ok) return; X.addPatient(f); X.toast(f.name.trim() + ' added with no medicines. Calls will be in ' + LANGS[f.lang].name + '. Add medicines on the Doctor card.'); done(); };
    return html`<div className="block more addp"><h3>Add a patient</h3>
      <div className="grid2">
        <label>Name<input className="inp" value=${f.name} placeholder="e.g. Kamla" onChange=${up('name')}/></label>
        <label>Name in own script (optional)<input className=${cx('inp', lc(f.lang))} value=${f.script} placeholder=${'In ' + LANGS[f.lang].name + ' script'} onChange=${up('script')}/></label>
        <label>Age<input className="inp" type="number" min="1" max="120" value=${f.age} onChange=${up('age')}/></label>
        <label>Gender<select className="inp" value=${f.gender} onChange=${up('gender')}><option value="f">Female</option><option value="m">Male</option></select></label>
        <label>Calls in<select className="inp" value=${f.lang} onChange=${up('lang')}>${Object.entries(LANGS).map(([k, v]) => html`<option key=${k} value=${k}>${v.name} · ${v.label}</option>`)}</select></label>
        <label>Family member<input className="inp" value=${f.cgName} placeholder="e.g. Suresh" onChange=${up('cgName')}/></label>
        <label>Relation<select className="inp" value=${f.cgRel} onChange=${up('cgRel')}>${relOpts(f.cgRel)}</select></label>
        <label>ASHA worker<input className="inp" value=${f.asha} placeholder="e.g. Geeta Devi" onChange=${up('asha')}/></label>
        ${phoneField('Phone number (optional)', f.phone, (v) => setF((o) => Object.assign({}, o, { phone: v })))}
        ${phoneField('Family member’s phone (optional)', f.cgPhone, (v) => setF((o) => Object.assign({}, o, { cgPhone: v })))}
      </div>
      <p className="meta">The new patient starts with no medicines. Add them on the Doctor card after saving.</p>
      ${!ok && (f.name || f.age) ? html`<p className="meta">Add a name and an age from 1 to 120.</p>` : null}
      <div className="row wrap"><button className="btn primary" disabled=${!ok} onClick=${add}>Add patient</button><button className="btn" onClick=${done}>Cancel</button></div></div>`;
  }
  function More({ s, P }) {
    const [sl, setSl] = useState(P.lang in s.syn ? P.lang : 'hi'); const [ver, setVer] = useState(0); const [armed, setArmed] = useState(false); const [rm, setRm] = useState(false);
    const setP = (fx) => commit((n) => fx(pat(n, P.id))); const log = s.log.filter((l) => l.pid === P.id).slice(0, 40);
    const busy = !!(s.ui.call || s.ui.cg || s.ui.qcall);
    return html`<details className="block more"><summary>Settings, answer words and system log</summary>
      <div className="grid2"><label>Name<input className="inp" value=${P.name} onChange=${(e) => setP((p) => { p.name = e.target.value; p.names = X.namesFor(e.target.value, p.lang, ''); })}/></label>
        <label>Name in own script<input className=${cx('inp', lc(P.lang))} value=${(P.names && P.names[P.lang]) || ''} placeholder=${'In ' + LANGS[P.lang].name + ' script'} onChange=${(e) => setP((p) => { p.names[p.lang] = e.target.value; })}/></label>
        <label>Age<input className="inp" type="number" value=${P.age} onChange=${(e) => setP((p) => { p.age = parseInt(e.target.value, 10) || ''; })}/></label>
        <label>Gender<select className="inp" value=${P.gender} onChange=${(e) => setP((p) => { p.gender = e.target.value; })}><option value="f">Female</option><option value="m">Male</option></select></label>
        <label>Family contact<input className="inp" value=${P.caregiver.name} onChange=${(e) => setP((p) => { p.caregiver.name = e.target.value; })}/></label>
        <label>Relation<select className="inp" value=${P.caregiver.relation} onChange=${(e) => setP((p) => { p.caregiver.relation = e.target.value; })}>${relOpts(P.caregiver.relation)}</select></label>
        <label>ASHA worker<input className="inp" value=${P.asha.name} onChange=${(e) => setP((p) => { p.asha.name = e.target.value; })}/></label>
        ${phoneField('Phone number', P.phone, (v) => setP((p) => { p.phone = v; }))}
        ${phoneField('Family member’s phone', P.caregiver.phone, (v) => setP((p) => { p.caregiver.phone = v; }))}
        ${phoneField('ASHA worker’s phone', P.asha.phone, (v) => setP((p) => { p.asha.phone = v; }))}</div>
      <p className="meta">Phone numbers are only used when “Ring a real phone” is on. They stay in this browser.</p>
      <p className="meta">A new name is used everywhere, including the calls. Type it again in ${LANGS[P.lang].name} script above for the most natural voice.</p>
      <div className="row wrap"><button className=${cx('btn sm', rm && 'danger')} disabled=${s.patients.length < 2 || busy} onClick=${() => { if (rm) { const nm = P.name; if (X.removePatient(P.id)) X.toast(nm + ' removed'); setRm(false); } else { setRm(true); setTimeout(() => setRm(false), 3000); } }}>${rm ? 'Tap again to remove ' + P.name : 'Remove this patient'}</button></div>
      <h3>What counts as an answer</h3><select className="inp" value=${sl} onChange=${(e) => setSl(e.target.value)}>${Object.keys(s.syn).map((k) => html`<option key=${k} value=${k}>${LANGS[k] ? LANGS[k].name : k}</option>`)}</select>
      ${s.synSuggest.length ? html`<div className="sugg"><b>Learned from calls</b>${s.synSuggest.slice(0, 5).map((x, i) => html`<div className="row" key=${i}><span className="grow">“${x.phrase}” → ${x.intent}</span><button className="btn sm" onClick=${() => { commit((n) => { const list = n.syn[x.lang] && n.syn[x.lang][x.intent]; if (list && !list.includes(x.phrase)) list.push(x.phrase); n.synSuggest = n.synSuggest.filter((y) => y.phrase !== x.phrase); }); setVer(ver + 1); }}>Add</button></div>`)}</div>` : null}
      ${BP.INTENTS.map((it) => html`<label key=${sl + it + ver}>${{ TAKEN: 'Taken', LATER: 'Later', NOT_TAKEN: 'Not taken', YES: 'Yes', NO: 'No', UNDERSTOOD: 'Understood', EMERGENCY: 'Emergency → 108' }[it]}<textarea className=${cx('inp', lc(sl))} rows="2" defaultValue=${(s.syn[sl][it] || []).join(', ')} onBlur=${(e) => { const v = e.target.value.split(/[,\n]/).map((x) => x.trim()).filter(Boolean); commit((n) => { n.syn[sl][it] = v; }); }}></textarea></label>`)}
      <p className="meta">Listening: ${Ears.describe()} · Understanding: ${LLM.describe()}. Speech sits behind one adapter, so Bhashini can replace it for all 22 languages.</p>
      <div className="row wrap"><button className="btn sm" onClick=${X.preload}>Preload steps 1–3</button><button className=${cx('btn sm', armed && 'danger')} onClick=${() => { if (armed) { X.reset(); setArmed(false); } else { setArmed(true); setTimeout(() => setArmed(false), 3000); } }}>${armed ? 'Tap again to reset' : 'Reset demo'}</button></div>
      <ol className="log">${log.map((l) => html`<li key=${l.id} className=${'k-' + (l.kind || 'none')}><time>${BP.fmtTime(l.at.min)}</time><span>${l.text}</span></li>`)}</ol></details>`;
  }

  // ---------- App ----------
  function App() {
    const s = useS(); const P = pat(s); const L = LANGS[P.lang] ? P.lang : 'hing';
    const [stack, setStack] = useState([{ id: 'home' }]); const [sel, setSel] = useState(0); const [sc, setScRaw] = useState({}); const [adding, setAdding] = useState(false);
    const setSc = (p) => setScRaw((o) => Object.assign({}, o, p));
    const listenRef = useRef(false); const drop = useRef(false);
    const nav = { push: (id) => { setStack((st) => st.concat([{ id }])); setSel(0); }, back: () => { setStack((st) => (st.length > 1 ? st.slice(0, -1) : st)); setSel(0); }, home: () => { setStack([{ id: 'home' }]); setSel(0); } };
    const fn = {
      micCall: (auto) => {
        const k = X.get().ui.call; if (!k || k.keypad || k.phase !== 'talking' || k.emergency) return;
        if (Ears.mode() === 'none') { if (auto !== true) X.toast('No microphone here. Use keys 1, 2, 3.'); return; }
        if (listenRef.current) { if (auto === true) return; drop.current = true; Ears.stop(); return; }
        const tok = (k.line && k.line.id) + ':' + k.ctx;
        if (auto !== true) Voice.stop();
        listenRef.current = true; setSc({ cListening: true, cPartial: '' });
        Ears.listen(LANGS[k.L].asr, { endSilenceMs: 900, silenceMs: 5000, onPartial: (t) => setSc({ cPartial: t }) }).then((r) => {
          listenRef.current = false; setSc({ cListening: false, cPartial: '' });
          if (drop.current) { drop.current = false; return; }
          const now = X.get().ui.call; if (!now || now.phase !== 'talking') return;
          if (auto === true && (now.line && now.line.id) + ':' + now.ctx !== tok) return;
          if (r.error) { if (auto !== true) X.toast(r.error); return; }
          Engine.input({ via: 'voice', text: r.text, conf: r.conf, silence: r.silence });
        });
      },
      micAsk: () => {
        const q = X.get().ui.qcall; if (!q) return;
        if (sc.qListening) { Ears.stop(); return; }
        Voice.stop(); setSc({ qListening: true });
        Ears.listen(LANGS[q.L].asr, { endSilenceMs: 1500 }).then((r) => { setSc({ qListening: false }); if (r.error) X.toast(r.error); else if (r.text) questionAsked(r.text); });
      },
    };
    const active = !!(s.ui.call || s.ui.cg || s.ui.qcall); const wasActive = useRef(false);
    useEffect(() => { if (wasActive.current && !active) { setStack([{ id: 'home' }]); setSel(0); } wasActive.current = active; }, [active]);
    const kc = s.ui.call; const handsFree = s.demo.handsfree !== false && Ears.mode() === 'web';
    const autoKey = kc && kc.phase === 'talking' && kc.ctx && !kc.speaking && !kc.keypad && !kc.emergency && !kc.thinking && !kc.real ? (kc.line && kc.line.id) + ':' + kc.ctx : null;
    useEffect(() => { if (autoKey && handsFree) { const t = setTimeout(() => fn.micCall(true), 250); return () => clearTimeout(t); } }, [autoKey, handsFree]);
    const stopListening = () => { if (listenRef.current) { drop.current = true; Ears.stop(); } };
    const callKey = s.ui.call ? s.ui.call.since : 0;
    useEffect(() => { setSc({ dtmf: '' }); }, [callKey]);
    const top = stack[stack.length - 1];
    let d, owner = P.name + "'s phone";
    if (s.ui.cg) { d = cgScreen(s); owner = s.ui.cg.name + "'s phone"; }
    else if (s.ui.call) d = callScreen(s, sc.dtmf, fn.micCall);
    else if (s.ui.qcall) d = qcallScreen(s);
    else d = phoneScreen(top, { s, P, nav, sc, setSc });
    const items = d.items || [];
    const ref = useRef({}); ref.current = { d, items, sel };
    useEffect(() => { if (sel >= items.length && items.length) setSel(0); }, [items.length]);
    function press(key) {
      const { d, items, sel } = ref.current; const pick = () => { const it = items[sel]; if (it && it.onSelect) it.onSelect(); };
      if (X.get().ui.call && /^[0-9*#]$/.test(key) && X.get().ui.call.phase === 'talking') { setSc({ dtmf: ((sc.dtmf || '') + key).slice(-12) }); if (key !== '9') stopListening(); }
      if (key === 'up' || key === 'down') { if (items.length) setSel((sel + (key === 'up' ? -1 : 1) + items.length) % items.length); return; }
      if (key === 'l') { if (d.soft && d.soft.l && d.soft.l[1]) d.soft.l[1](); else if (!d.soft || !d.soft.l) pick(); else pick(); return; }
      if (key === 'r') { if (d.soft && d.soft.r && d.soft.r[1]) d.soft.r[1](); else if (!d.idle) nav.back(); return; }
      if (key === 'ok') { if (d.ok) d.ok(); else pick(); return; }
      if (key === 'red') { if (d.red) d.red(); else nav.home(); return; }
      if (key === 'green') { if (d.green) d.green(); return; }
      if (/^[0-9*#]$/.test(key)) { if (d.digit) { d.digit(key); return; } const it = items[+key - 1]; if (it && it.onSelect) { setSel(+key - 1); it.onSelect(); } }
    }
    const pressRef = useRef(press); pressRef.current = press;
    useEffect(() => {
      const map = { ArrowUp: 'up', ArrowDown: 'down', Enter: 'ok', Escape: 'r' };
      const h = (e) => { if (e.target.closest && e.target.closest('input,textarea,select,button,summary')) return; const k = /^[0-9*#]$/.test(e.key) ? e.key : map[e.key]; if (!k) return; e.preventDefault(); pressRef.current(k); };
      window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
    }, []);
    const toast = s.ui.toast && !((s.ui.call || s.ui.cg || s.ui.qcall) && s.ui.toast.id < ((s.ui.call || s.ui.cg || s.ui.qcall).since || 0)) ? s.ui.toast : null;
    return html`<header className="top"><h1>Bolti Parchi</h1><p>The patient keeps their ordinary keypad phone. At every dose it rings, a voice in their own language says which medicine to take — known by the raised dots on its packet — and they answer by talking or pressing 1, 2 or 3.</p></header>
      <main className="stage">
        <div className="patientcol">
          <${Phone} d=${d} sel=${sel} setSel=${setSel} press=${press} owner=${owner} toast=${toast}/>
          <${Hears} s=${s} P=${P}/>
          <${Says} s=${s} fn=${fn} sc=${sc} handsFree=${handsFree} stop=${stopListening}/>
          <${Controls} s=${s} P=${P}/>
        </div>
        <div className="clinic">
          <${Guide} s=${s} P=${P} go=${scrollTo}/>
          <section className="card clinicpage"><div className="clinichead"><h2>Clinic</h2><span className="meta">computer or smartphone</span></div>
            <div className="row wrap pick"><label className="row">Patient <select className="inp" value=${P.id} disabled=${active} onChange=${(e) => { setAdding(false); commit((n) => { n.pid = e.target.value; }); }}>${s.patients.map((p) => html`<option key=${p.id} value=${p.id}>${p.name}, ${p.age}</option>`)}</select></label>
              <button className="btn sm" disabled=${active} onClick=${() => setAdding(!adding)}>${adding ? 'Close' : '+ Add patient'}</button>
              <label className="row">Calls in <select className="inp" value=${P.lang} disabled=${active} onChange=${(e) => setLang(P.id, e.target.value)}>${Object.entries(LANGS).map(([k, v]) => html`<option key=${k} value=${k}>${v.name} · ${v.label}</option>`)}</select></label></div>
            ${adding ? html`<${AddPatient} done=${() => setAdding(false)}/>` : null}
            <${Doctor} key=${'d' + P.id} s=${s} P=${P}/><${Pharmacy} key=${'p' + P.id} s=${s} P=${P}/><${Family} key=${'f' + P.id} s=${s} P=${P}/><${More} key=${'m' + P.id} s=${s} P=${P}/>
          </section>
        </div>
      </main>`;
  }

  ReactDOM.createRoot(document.getElementById('root')).render(html`<${App}/>`);
})();
