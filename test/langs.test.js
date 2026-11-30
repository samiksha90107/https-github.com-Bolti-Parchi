global.BP = require('../src/logic.js'); require('../src/langs.js');
const assert = require('assert');
const NEW = { ta: /[஀-௿]/, te: /[ఀ-౿]/, mr: /[ऀ-ॿ]/, gu: /[઀-૿]/, kn: /[ಀ-೿]/, ml: /[ഀ-ൿ]/, pa: /[਀-੿]/, ur: /[؀-ۿ]/, or: /[଀-୿]/ };
const med = { id: 'a', name: 'Metformin', dose: 1, times: ['morning', 'night'], food: 'after', dotPattern: 2, active: true, verified: true, startDay: 0, days: 30 };
const meds = [med, { id: 'b', name: 'Amlodipine', dose: 1, times: ['morning'], food: 'any', dotPattern: 1, active: true, verified: true, startDay: -6, days: 30 }, { id: 'c', name: 'Amoxicillin', dose: 1, times: ['morning', 'night'], food: 'after', dotPattern: 3, active: false, verified: true, startDay: -3, days: 5 }];
const P = { name: 'X', g: 'f', n: 2, dose: 1, food: 'before', slot: 'night', heard: 'abc', items: ['i1', 'i2'], med, text: 'reply', how: 'key', key: '1', ck: 'taken', ns: [3, 4], date: '2026-12-15' };
let pass = 0, fail = 0; const bad = (L, m) => { fail++; console.log('FAIL', L, m); };
for (const [L, re] of Object.entries(NEW)) {
  assert.ok(BP.LANGS[L], 'lang ' + L);
  for (const k of BP.MSG_KEYS) { const t = BP.say(L, k, P); if (!t || /undefined|NaN/.test(t) || !re.test(t)) bad(L, 'msg ' + k + ': ' + t); else pass++; }
  for (const k of Object.keys(BP.UI)) { if (!BP.UI[k][L]) bad(L, 'ui ' + k); else pass++; }
  for (const n of [1, 2, 3, 4, 5, 6]) { const d = BP.dots(L, n); if (!d || /undefined/.test(d)) bad(L, 'dots ' + n); else pass++; }
  for (const it of BP.INTENTS) { if (!(BP.DEFAULT_SYN[L][it] || []).length) bad(L, 'syn ' + it); else pass++; }
  const sm = BP.SAMPLES[L].sim, expect = [['dose', 'TAKEN'], ['dose', 'TAKEN'], ['dose', 'TAKEN'], ['dose', 'LATER'], ['dose', 'NOT_TAKEN'], ['dose', null], ['yesno', 'YES'], ['yesno', 'NO'], ['notice', 'UNDERSTOOD'], ['notice', null], ['dose', 'EMERGENCY']];
  sm.forEach((t, i) => { const r = BP.interpret(t, expect[i][0], BP.DEFAULT_SYN, L); const got = r ? r.intent : null; if (got !== expect[i][1]) bad(L, `sim "${t}" in ${expect[i][0]} → ${got} (want ${expect[i][1]})`); else pass++; });
  const qs = BP.SAMPLES[L].qs; const c = qs.map((q) => BP.classifyQuestion(q));
  const ok = [c[0].type === 'time' && c[0].slot === 'night', c[1].type === 'time' && c[1].slot === 'morning', c[2].type === 'dots' && c[2].dots === 2, c[3].type === 'other', (BP.interpret(qs[4], 'dose', BP.DEFAULT_SYN, L) || {}).intent === 'EMERGENCY'];
  ok.forEach((v, i) => { if (!v) bad(L, `question ${i} "${qs[i]}" → ${JSON.stringify(c[i])}`); else pass++; });
  const a0 = BP.answerFor(c[0], meds, L, 0), a2 = BP.answerFor(c[2], meds, L, 0), a1 = BP.answerFor(c[1], meds, L, 0);
  for (const a of [a0, a1, a2]) { if (!a || /undefined/.test(a.text) || !re.test(a.text)) bad(L, 'answer ' + JSON.stringify(a)); else pass++; }
  // cross-language safety: Hindi words must not count as answers for this patient, emergency in Hindi must
  if ((BP.interpret('हो जाएगा', 'dose', BP.DEFAULT_SYN, L) || {}).intent === 'TAKEN' && L !== 'mr') bad(L, 'hindi leak');
  if ((BP.interpret('सीने में दर्द', 'dose', BP.DEFAULT_SYN, L) || {}).intent !== 'EMERGENCY') bad(L, 'emergency cross-language'); else pass++;
  console.log(L.padEnd(3), BP.LANGS[L].name.padEnd(10), BP.say(L, 'greet', { name: BP.NAMES[L].shanti, g: 'f' }), BP.say(L, 'askAte'), BP.say(L, 'take', { n: 2, dose: 1, food: 'after' }));
  console.log('    answer:', a0.text);
}
// existing languages unaffected: Marathi "हो" (yes) must not leak into Hindi calls
const h = BP.interpret('हो जाएगा', 'dose', BP.DEFAULT_SYN, 'hi'); if (h) bad('hi', 'marathi leak → ' + h.intent); else pass++;
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
