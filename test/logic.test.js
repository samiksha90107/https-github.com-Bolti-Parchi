const BP = require('../src/logic.js');
const assert = require('assert');
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log('FAIL', name, '\n  ', e.message); } };

// Dictation
t('spec dictation', () => {
  const r = BP.parseDictation('Metformin 500, ek goli, subah aur raat, khane ke baad, 30 din.');
  assert.equal(r.length, 1); const x = r[0];
  assert.equal(x.name, 'Metformin'); assert.equal(x.strength, 500); assert.equal(x.dose, 1);
  assert.deepEqual(x.times, ['morning', 'night']); assert.equal(x.food, 'after'); assert.equal(x.days, 30);
  assert.equal(BP.readBack(x), 'Metformin five hundred milligram, one tablet, morning and night, after food, thirty days.');
  assert.deepEqual(BP.rowIssues(x), []);
});
t('no punctuation, two meds', () => {
  const r = BP.parseDictation('Metformin 500 ek goli subah aur raat khane ke baad 30 din Amlodipine 5 mg ek goli subah 30 din');
  assert.equal(r.length, 2); assert.equal(r[1].name, 'Amlodipine'); assert.equal(r[1].strength, 5); assert.deepEqual(r[1].times, ['morning']); assert.equal(r[0].days, 30);
});
t('english + 1-0-1', () => {
  const r = BP.parseDictation('Telmisartan 40 mg one tablet 1-0-1 before food for 2 weeks');
  assert.equal(r[0].name, 'Telmisartan'); assert.deepEqual(r[0].times, ['morning', 'night']); assert.equal(r[0].food, 'before'); assert.equal(r[0].days, 14);
});
t('brand name', () => { const r = BP.parseDictation('Glycomet 500 twice daily after food 1 month'); assert.equal(r[0].name, 'Metformin'); assert.ok(BP.rowIssues(r[0]).includes('dose')); assert.deepEqual(r[0].times, ['morning', 'night']); assert.equal(r[0].days, 30); });
t('ambiguous name asks', () => {
  const r = BP.parseDictation('Metfomol 500 ek goli subah 30 din');
  assert.equal(r.length, 1); assert.equal(r[0].check.status, 'ask'); console.log('   ask options:', r[0].check.options.join(' / '));
  assert.ok(r[0].check.options.includes('Metformin') && r[0].check.options.includes('Metoprolol'));
});
t('near miss auto', () => { const r = BP.parseDictation('Amlodipin 5 subah'); assert.equal(r[0].name, 'Amlodipine'); assert.equal(r[0].check.status, 'ok'); });
t('half tablet decimal', () => { const r = BP.parseDictation('Glimepiride 0.5 aadhi goli subah khane se pehle 10 din'); assert.equal(r[0].strength, 0.5); assert.equal(r[0].dose, 0.5); assert.equal(r[0].food, 'before'); assert.equal(BP.numWords(2.5), 'two point five'); });
t('numwords', () => { assert.equal(BP.numWords(500), 'five hundred'); assert.equal(BP.numWords(1000), 'one thousand'); assert.equal(BP.numWords(25), 'twenty-five'); });

// Intents
const S = BP.DEFAULT_SYN;
const I = (txt, ctx) => (BP.interpret(txt, ctx, S) || {}).intent || null;
t('taken variants', () => {
  for (const x of ['le li', 'le liya', 'kha li', 'ho gaya', 'haan', 'done', 'kheyechi', 'ले ली', 'खेयेछি'.slice(0, 0) + 'খেয়েছি', 'tablet le li', 'haan le li']) assert.equal(I(x, 'dose'), 'TAKEN', x);
});
t('later / not', () => {
  assert.equal(I('baad mein', 'dose'), 'LATER'); assert.equal(I('abhi nahi', 'dose'), 'LATER'); assert.equal(I('পরে খাব', 'dose'), 'LATER');
  assert.equal(I('nahi li', 'dose'), 'NOT_TAKEN'); assert.equal(I('नहीं ली', 'dose'), 'NOT_TAKEN'); assert.equal(I('খাইনি', 'dose'), 'NOT_TAKEN'); assert.equal(I('nahi', 'dose'), 'NOT_TAKEN');
});
t('yes/no ctx', () => { assert.equal(I('haan', 'yesno'), 'YES'); assert.equal(I('हाँ', 'yesno'), 'YES'); assert.equal(I('হ্যাঁ', 'yesno'), 'YES'); assert.equal(I('na', 'yesno'), 'NO'); assert.equal(I('না', 'yesno'), 'NO'); assert.equal(I('theek hai', 'yesno'), 'YES'); });
t('notice ctx', () => { assert.equal(I('samajh gayi', 'notice'), 'UNDERSTOOD'); assert.equal(I('বুঝেছি', 'notice'), 'UNDERSTOOD'); assert.equal(I('le li', 'notice'), null); });
t('emergency anywhere', () => { assert.equal(I('mere seene mein dard hai', 'dose'), 'EMERGENCY'); assert.equal(I('বুকে ব্যথা করছে', 'yesno'), 'EMERGENCY'); assert.equal(I('सांस नहीं आ रही', 'notice'), 'EMERGENCY'); });
t('nukta fold', () => { assert.equal(I('हाँ जी', 'yesno'), 'YES'); assert.equal(I('हां', 'yesno'), 'YES'); });
t('gibberish', () => { assert.equal(I('aaj mausam accha hai', 'dose'), null); });

// Messages
t('hinglish spec lines', () => {
  const L = 'hing';
  assert.equal(BP.say(L, 'greet', { name: 'Shanti' }) + ' ' + BP.say(L, 'askAte') + ' ' + BP.say(L, 'take', { n: 2, dose: 1, food: 'after' }), 'Namaste Shanti ji. Khana kha liya? Ab do bindu wali goli lijiye, sirf ek.');
  assert.equal(BP.say(L, 'good') + ' ' + BP.say(L, 'callAgain', { slot: 'night' }), 'Bahut accha. Raat ko phir call karenge.');
  assert.equal(BP.say(L, 'stop', { n: 3 }), 'Zaroori baat: teen bindu wali goli ab band hai, mat lijiye.');
  assert.equal(BP.say(L, 'notTaken', { g: 'f' }), 'Koi baat nahi. Abhi le sakti hain?');
});
t('hindi/bangla script', () => {
  console.log('   hi:', BP.say('hi', 'greet', { name: 'शांति' }), BP.say('hi', 'askAte'), BP.say('hi', 'take', { n: 2, dose: 1, food: 'after' }));
  console.log('   bn:', BP.say('bn', 'greet', { name: 'সুজাতা' }), BP.say('bn', 'askAte'), BP.say('bn', 'take', { n: 2, dose: 1, food: 'after' }));
  console.log('   bn stop:', BP.say('bn', 'stop', { n: 3 }), BP.say('bn', 'ackAsk', {}));
  assert.ok(/দুই বিন্দুর বড়িটা/.test(BP.say('bn', 'take', { n: 2, dose: 1 })));
});

// Questions
const meds = [
  { id: 'a', name: 'Metformin', dose: 1, times: ['morning', 'night'], food: 'after', dotPattern: 2, active: true, verified: true, startDay: 0, days: 30 },
  { id: 'b', name: 'Amlodipine', dose: 1, times: ['morning'], food: 'any', dotPattern: 1, active: true, verified: true, startDay: -6, days: 30 },
  { id: 'c', name: 'Amoxicillin', dose: 1, times: ['morning', 'night'], food: 'after', dotPattern: 3, active: false, verified: true, startDay: -3, days: 5 },
];
const Q = (txt, L) => { const c = BP.classifyQuestion(txt); return { c, a: BP.answerFor(c, meds, L || 'hing', 0) }; };
t('q night', () => { const { a } = Q('Raat ko kaunsi goli hai?'); assert.equal(a.text, 'Raat ko do bindu wali goli, ek, khane ke baad.'); });
t('q night hindi', () => { const { a } = Q('रात को कौन सी गोली है?', 'hi'); console.log('   ', a.text); assert.ok(a.text.startsWith('रात को दो बिंदु')); });
t('q bangla', () => { const { a } = Q('রাতে কোন বড়িটা খাব', 'bn'); assert.ok(a.text.startsWith('রাতে দুই')); assert.equal(BP.classifyQuestion('মাথা ব্যথা করছে, এই বড়িটা খাব?').type, 'other'); const r2 = Q('রাতে কোন বড়ি?', 'bn'); console.log('   ', r2.a.text); assert.ok(r2.a.text.startsWith('রাতে দুই')); });
t('q advice → pharmacist', () => { const { c } = Q('Sar dard hai, ye goli le loon?'); assert.equal(c.type, 'other'); });
t('q stopped', () => { const { a } = Q('teen bindu wali goli kab leni hai?'); assert.ok(a.stopped); });
t('q morning two', () => { const { a } = Q('subah kitni goli?'); console.log('   ', a.text); assert.equal(a.dots.length, 2); });
t('q unknown', () => { assert.equal(BP.classifyQuestion('mera beta kab aayega').type, 'unknown'); });

// Scheduler
const st = { clock: { day: 0, min: 475 }, meds: meds.map((m) => ({ ...m, pid: 'p' })), logs: [], recalls: [] };
t('next event morning', () => { const e = BP.nextEvent(st, 'p'); assert.equal(e.slot, 'morning'); assert.equal(e.at.min, 480); assert.deepEqual(e.medIds.sort(), ['a', 'b']); });
t('recall first', () => {
  const s2 = { ...st, clock: { day: 0, min: 482 }, logs: [{ pid: 'p', medId: 'a', day: 0, slot: 'morning', status: 'Taken', seq: 1 }], recalls: [{ id: 'r', pid: 'p', medIds: ['b'], day: 0, slot: 'morning', at: { day: 0, min: 495 }, reason: 'later', tries: 1 }] };
  const e = BP.nextEvent(s2, 'p'); assert.equal(e.kind, 'recall'); assert.equal(e.at.min, 495);
  const s3 = { ...s2, recalls: [], logs: [...s2.logs, { pid: 'p', medId: 'b', day: 0, slot: 'morning', status: 'Missed', seq: 2 }] };
  const e2 = BP.nextEvent(s3, 'p'); assert.equal(e2.slot, 'night'); assert.deepEqual(e2.medIds, ['a']);
});
t('streak', () => { assert.equal(BP.missedStreak([{ pid: 'p', status: 'Taken', seq: 1 }, { pid: 'p', status: 'Missed', seq: 2 }, { pid: 'p', status: 'Later', seq: 3 }, { pid: 'p', status: 'Missed', seq: 4 }], 'p'), 2); });
t('next slot after', () => { assert.deepEqual(BP.nextSlotAfter(meds, 0, 480), { slot: 'night', tomorrow: false }); assert.deepEqual(BP.nextSlotAfter(meds, 0, 1260), { slot: 'morning', tomorrow: true }); });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
