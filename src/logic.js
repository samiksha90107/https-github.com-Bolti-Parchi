/* Bolti Parchi — core logic (no UI). Pure functions shared by the React app and the node tests.
   Swap points for production:
   - parseDictation / interpret / answerQuestion run on-device; the app layers an LLM on top when one is available.
   - Speech in/out lives in the app's Voice + Ears adapters (Web Speech API today, Bhashini later). */
(function (root) {
  const BP = {};

  // ---------- Languages ----------
  BP.LANGS = {
    hi:   { label: 'हिन्दी', name: 'Hindi', asr: 'hi-IN', tts: 'hi-IN', script: 'Devanagari' },
    hing: { label: 'Hinglish', name: 'Hinglish', asr: 'hi-IN', tts: 'en-IN', script: 'Latin' },
    bn:   { label: 'বাংলা', name: 'Bangla', asr: 'bn-IN', tts: 'bn-IN', script: 'Bengali' },
    en:   { label: 'English', name: 'English', asr: 'en-IN', tts: 'en-IN', script: 'Latin' },
  };
  BP.SCHEDULED = ['Assamese', 'Bangla (Bengali)', 'Bodo', 'Dogri', 'Gujarati', 'Hindi', 'Kannada', 'Kashmiri', 'Konkani', 'Maithili', 'Malayalam', 'Manipuri', 'Marathi', 'Nepali', 'Odia', 'Punjabi', 'Sanskrit', 'Santali', 'Sindhi', 'Tamil', 'Telugu', 'Urdu'];
  BP.SLOTS = ['morning', 'afternoon', 'evening', 'night'];
  BP.SLOT_MIN = { morning: 480, afternoon: 840, evening: 1080, night: 1260 };

  let seq = 0;
  BP.uid = (p) => (p || 'id') + '_' + Date.now().toString(36) + '_' + (++seq).toString(36);

  // ---------- Text normalisation ----------
  BP.normalize = function (s) {
    return String(s || '').toLowerCase()
      .normalize('NFD').replace(/[़়਼઼଼಼‌‍ً-ٰٟ]/g, '').replace(/ँ/g, 'ं').replace(/ੰ/g, 'ਂ')
      .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').normalize('NFC')
      .replace(/[.,!?।॥'"“”‘’()\-:;/۔؟،؛]/g, ' ').replace(/\s+/g, ' ').trim();
  };
  const has = (t, q) => (' ' + t + ' ').includes(' ' + q + ' ');

  // ---------- Medicine list ----------
  BP.FORMULARY = ['Metformin', 'Metoprolol', 'Amlodipine', 'Amoxicillin', 'Atorvastatin', 'Azithromycin', 'Aspirin', 'Cetirizine', 'Glimepiride', 'Losartan', 'Telmisartan', 'Pantoprazole', 'Omeprazole', 'Paracetamol', 'Levothyroxine', 'Rosuvastatin', 'Clopidogrel', 'Ramipril', 'Vildagliptin', 'Montelukast', 'Ondansetron', 'Ibuprofen', 'Diclofenac', 'Metronidazole', 'Ciprofloxacin', 'Prednisolone', 'Furosemide', 'Spironolactone', 'Gliclazide', 'Sitagliptin'];
  BP.BRANDS = { glycomet: 'Metformin', amlong: 'Amlodipine', amlokind: 'Amlodipine', mox: 'Amoxicillin', novamox: 'Amoxicillin', dolo: 'Paracetamol', crocin: 'Paracetamol', calpol: 'Paracetamol', telma: 'Telmisartan', thyronorm: 'Levothyroxine', ecosprin: 'Aspirin', pantocid: 'Pantoprazole', azee: 'Azithromycin', atorva: 'Atorvastatin', metolar: 'Metoprolol' };

  function lev(a, b) {
    const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }
  BP.lev = lev;
  const prefixLen = (a, b) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };

  // ok: confident match. ask: "Metformin or Metoprolol?" — never guess a medicine.
  BP.matchMedicine = function (raw) {
    const w = String(raw || '').toLowerCase().replace(/[^a-z]/g, '');
    if (!w) return null;
    if (BP.BRANDS[w]) return { status: 'ok', name: BP.BRANDS[w], note: raw + ' (brand) → ' + BP.BRANDS[w] };
    const scored = BP.FORMULARY.map((n) => ({ n, d: lev(w, n.toLowerCase()), p: prefixLen(w, n.toLowerCase()) }))
      .sort((a, b) => a.d - b.d || b.p - a.p);
    const [a, b] = scored;
    if (a.d === 0) return { status: 'ok', name: a.n };
    if (a.d === 1 && b.d >= 3) return { status: 'ok', name: a.n, note: '“' + raw + '” read as ' + a.n };
    // prefer two candidates that share the opening letters with what was heard
    const near = scored.filter((s) => s.p >= 3);
    const opts = (near.length >= 2 ? near : scored).slice(0, 2).map((s) => s.n);
    return { status: 'ask', raw, options: opts, far: a.d > Math.max(3, w.length * 0.5) };
  };
  BP.medLikeScore = function (tok) {
    const w = tok.toLowerCase().replace(/[^a-z]/g, '');
    if (w.length < 4 || STOP.has(w)) return 99;
    if (BP.BRANDS[w]) return 0;
    let best = 99; for (const n of BP.FORMULARY) best = Math.min(best, lev(w, n.toLowerCase()) / n.length);
    return best;
  };

  // ---------- Numbers ----------
  const NUMW = { ek: 1, one: 1, do: 2, two: 2, teen: 3, tin: 3, three: 3, char: 4, chaar: 4, four: 4, paanch: 5, panch: 5, five: 5, chhe: 6, chhah: 6, cheh: 6, six: 6, saat: 7, seven: 7, aath: 8, eight: 8, nau: 9, nine: 9, das: 10, ten: 10, pandrah: 15, fifteen: 15, bees: 20, twenty: 20, tees: 30, thirty: 30, chalis: 40, forty: 40, pachaas: 50, fifty: 50, sau: 100, hundred: 100, aadhi: 0.5, aadha: 0.5, adhi: 0.5, half: 0.5 };
  const toNum = (t) => { if (t == null) return null; if (/^\d+(\.\d+)?$/.test(t)) return parseFloat(t); return NUMW[t] != null ? NUMW[t] : null; };
  const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  BP.numWords = function (n) {
    if (n == null || isNaN(n)) return '';
    if (n === 0.5) return 'half';
    if (!Number.isInteger(n)) { const [i, d] = String(n).split('.'); return BP.numWords(parseInt(i, 10)) + ' point ' + d.split('').map((c) => ONES[+c]).join(' '); }
    if (n < 20) return ONES[n];
    if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
    if (n < 1000) return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + BP.numWords(n % 100) : '');
    if (n < 10000) return BP.numWords(Math.floor(n / 1000)) + ' thousand' + (n % 1000 ? ' ' + BP.numWords(n % 1000) : '');
    return String(n);
  };

  // ---------- Dictation → rows ----------
  const STOP = new Set(('goli goliyan golis tablet tablets tab tabs capsule capsules cap caps subah subha savere morning dopahar dophar afternoon lunch shaam sham evening raat night bedtime sote samay khane khana khaane khali pehle pahle baad after before food meal meals breakfast dinner empty stomach din dino days day hafte hafta week weeks mahina mahine month months baar times daily twice thrice once aur and phir then next roz rozana every ke ki ka se mein me ko for with take lena lijiye dena dijiye sirf only half aadhi aadha teen chaar char paanch panch tees bees pandrah saat aath unit units drop drops syrup spoon chammach sugar patient continue stop band').split(' '));

  BP.parseDictation = function (text) {
    const clean = String(text || '').replace(/(?<!\d)\.|\.(?!\d)/g, ' , ').replace(/[;\n]/g, ' , ').replace(/,/g, ' , ').replace(/\s+/g, ' ').trim();
    const toks = clean.split(' ').filter(Boolean);
    const starts = [];
    toks.forEach((t, i) => {
      const w = t.toLowerCase().replace(/[^a-z]/g, '');
      if (w.length < 4 || STOP.has(w) || NUMW[w] != null) return;
      const nextNum = toNum((toks[i + 1] || '').toLowerCase()) != null;
      const s = BP.medLikeScore(t);
      if (s <= 0.5 || (nextNum && /^[a-z]+$/i.test(t))) starts.push(i);
    });
    return starts.map((st, k) => parseSegment(toks[st], toks.slice(st + 1, k + 1 < starts.length ? starts[k + 1] : toks.length)));
  };

  const TIMEW = { morning: ['subah', 'subha', 'savere', 'morning', 'sakal', 'sokal', 'breakfast'], afternoon: ['dopahar', 'dophar', 'dupahar', 'afternoon', 'lunch', 'dupur'], evening: ['shaam', 'sham', 'evening'], night: ['raat', 'rat', 'night', 'bedtime', 'dinner', 'hs'] };
  function parseSegment(nameTok, rest) {
    const toks = rest.map((t) => t.toLowerCase()).filter((t) => t !== ',');
    const s = ' ' + toks.join(' ') + ' ';
    const row = { id: BP.uid('rx'), raw: nameTok, name: nameTok, strength: null, unit: 'mg', dose: 1, times: [], food: 'any', days: null };
    const m = BP.matchMedicine(nameTok);
    row.check = m;
    if (m && m.status === 'ok') row.name = m.name;
    // strength: first number not describing count / duration
    const FOLLOW = /^(din|dino|day|days|hafte|hafta|week|weeks|mahina|mahine|month|months|goli|goliyan|tablet|tablets|tab|tabs|capsule|cap|baar|bar|times)$/;
    for (let i = 0; i < toks.length; i++) {
      const n = /^\d+(\.\d+)?$/.test(toks[i]) ? parseFloat(toks[i]) : null;
      if (n == null) continue;
      if (FOLLOW.test(toks[i + 1] || '') || /^[01]-[01]-[01]$/.test(toks[i])) continue;
      row.strength = n;
      const u = toks[i + 1] || '';
      if (/^(mg|mcg|g|ml|iu|units?)$/.test(u)) row.unit = u === 'units' ? 'unit' : u;
      break;
    }
    // dose
    const dm = s.match(/ (\d+(?:\.\d+)?|ek|one|do|two|teen|three|aadhi|aadha|adhi|half) (goli|goliyan|tablet|tablets|tab|tabs|capsule|capsules|cap) /);
    row.dose = dm ? toNum(dm[1]) : null;
    // times
    const p = s.match(/ ([01])\s*-\s*([01])\s*-\s*([01]) /);
    const set = new Set();
    if (p) { if (p[1] === '1') set.add('morning'); if (p[2] === '1') set.add('afternoon'); if (p[3] === '1') set.add('night'); }
    for (const [slot, words] of Object.entries(TIMEW)) if (words.some((w) => has(s.trim(), w))) set.add(slot);
    if (!set.size) {
      if (/ (do baar|2 baar|twice|bd|bid) /.test(s)) { set.add('morning'); set.add('night'); }
      else if (/ (teen baar|3 baar|thrice|tds|tid|three times) /.test(s)) { set.add('morning'); set.add('afternoon'); set.add('night'); }
      else if (/ (ek baar|1 baar|once|od) /.test(s)) set.add('morning');
    }
    row.times = BP.SLOTS.filter((x) => set.has(x));
    // food
    if (/ (khane|khana|khaane) (ke|k) baad | after (food|meal|meals|breakfast|dinner|eating) /.test(s)) row.food = 'after';
    else if (/ (khane|khana|khaane) se (pehle|pahle) | khali pet | before (food|meal|meals|breakfast|eating) | empty stomach /.test(s)) row.food = 'before';
    // days
    let dd = s.match(/ (\d+|ek|do|teen|paanch|saat|das|pandrah|bees|tees|five|seven|ten|fifteen|twenty|thirty) (din|dino|day|days) /);
    if (dd) row.days = toNum(dd[1]);
    else if ((dd = s.match(/ (\d+|ek|do|teen|one|two|three) (hafte|hafta|week|weeks) /))) row.days = toNum(dd[1]) * 7;
    else if ((dd = s.match(/ (\d+|ek|do|teen|one|two|three) (mahina|mahine|month|months) /))) row.days = toNum(dd[1]) * 30;
    return row;
  }

  BP.rowIssues = function (r) {
    const out = [];
    if (r.check && r.check.status === 'ask') out.push('name');
    if (r.dose == null) out.push('dose');
    if (r.strength == null) out.push('strength');
    if (!r.times.length) out.push('times');
    if (!r.days) out.push('days');
    return out;
  };
  const UNIT_W = { mg: 'milligram', mcg: 'microgram', g: 'gram', ml: 'millilitre', iu: 'units', unit: 'units' };
  BP.joinList = (arr, and) => arr.length <= 1 ? (arr[0] || '') : arr.slice(0, -1).join(', ') + ' ' + and + ' ' + arr[arr.length - 1];
  BP.readBack = function (r) {
    const parts = [r.name + (r.strength != null ? ' ' + BP.numWords(r.strength) + ' ' + (UNIT_W[r.unit] || r.unit) : '')];
    parts.push(r.dose == null ? 'dose not said' : r.dose === 0.5 ? 'half tablet' : BP.numWords(r.dose) + (r.dose === 1 ? ' tablet' : ' tablets'));
    if (r.times.length) parts.push(BP.joinList(r.times, 'and'));
    if (r.food !== 'any') parts.push(r.food + ' food');
    if (r.days) parts.push(BP.numWords(r.days) + ' days');
    return parts.join(', ') + '.';
  };

  // ---------- Intent synonyms (editable per language) ----------
  BP.INTENTS = ['TAKEN', 'LATER', 'NOT_TAKEN', 'YES', 'NO', 'UNDERSTOOD', 'EMERGENCY'];
  BP.DEFAULT_SYN = {
    hi: {
      TAKEN: ['ले ली', 'लेली', 'ले लिया', 'ले ली है', 'खा ली', 'खा लिया', 'हो गया', 'ले चुकी', 'ले चुका', 'ली है', 'खा ली है'],
      LATER: ['बाद में', 'थोड़ी देर में', 'थोड़ी देर बाद', 'अभी नहीं', 'रुकिए', 'याद दिलाना'],
      NOT_TAKEN: ['नहीं ली', 'नहीं लिया', 'नहीं खाई', 'नहीं खाया', 'भूल गई', 'भूल गया', 'नहीं ली है'],
      YES: ['हाँ', 'हां', 'हा', 'जी', 'जी हाँ', 'हाँ जी', 'सही', 'सही है'],
      NO: ['ना', 'नहीं', 'नही', 'गलत', 'जी नहीं'],
      UNDERSTOOD: ['समझ गई', 'समझ गया', 'समझ गए', 'समझ गयी', 'ठीक है', 'समझ लिया'],
      EMERGENCY: ['सीने में दर्द', 'छाती में दर्द', 'सांस नहीं', 'साँस नहीं आ रही', 'सांस नहीं आ रही', 'बेहोश', 'चक्कर आकर गिर'],
    },
    hing: {
      TAKEN: ['le li', 'leli', 'le liya', 'kha li', 'kha liya', 'ho gaya', 'le chuki', 'le chuka', 'li hai', 'tablet le li', 'goli le li', 'done'],
      LATER: ['baad mein', 'baad me', 'thodi der', 'thodi der mein', 'abhi nahi', 'abhi nahin', 'ruko'],
      NOT_TAKEN: ['nahi li', 'nahin li', 'nahi liya', 'nahi khayi', 'nahi khai', 'bhool gayi', 'bhool gaya', 'bhul gayi'],
      YES: ['haan', 'haa', 'han', 'ha', 'ji', 'ji haan', 'haan ji', 'sahi', 'sahi hai'],
      NO: ['na', 'nahi', 'nahin', 'nai', 'galat'],
      UNDERSTOOD: ['samajh gayi', 'samajh gaya', 'samajh gaye', 'samjh gayi', 'samaj gayi', 'theek hai', 'thik hai'],
      EMERGENCY: ['seene mein dard', 'sine me dard', 'seene me dard', 'chhati mein dard', 'saans nahi', 'sans nahi', 'saans nahi aa rahi', 'behosh'],
    },
    bn: {
      TAKEN: ['খেয়েছি', 'খেয়ে নিয়েছি', 'খেলাম', 'হয়ে গেছে', 'খাওয়া হয়ে গেছে', 'kheyechi', 'kheye niyechi', 'khelam', 'hoye geche'],
      LATER: ['পরে', 'পরে খাব', 'একটু পরে', 'এখন না', 'pore', 'pore khabo', 'ektu pore'],
      NOT_TAKEN: ['খাইনি', 'খাই নি', 'খাইনি এখনো', 'ভুলে গেছি', 'khaini', 'khai ni', 'bhule gechi'],
      YES: ['হ্যাঁ', 'হ্যা', 'হাঁ', 'হুঁ', 'ঠিক', 'hyan', 'hya'],
      NO: ['না', 'ভুল', 'না না'],
      UNDERSTOOD: ['বুঝেছি', 'বুঝলাম', 'বুঝতে পেরেছি', 'ঠিক আছে', 'bujhechi', 'bujhlam', 'thik ache'],
      EMERGENCY: ['বুকে ব্যথা', 'বুকে ব্যাথা', 'শ্বাস নিতে পারছি না', 'শ্বাসকষ্ট', 'নিঃশ্বাস নিতে পারছি না', 'অজ্ঞান', 'buke byatha', 'shash nite parchi na'],
    },
    en: {
      TAKEN: ['taken', 'took it', 'i took it', 'i have taken', 'done', 'had it', 'already taken'],
      LATER: ['later', 'not now', 'after some time', 'remind me', 'in a while'],
      NOT_TAKEN: ['not taken', "didn't take", 'did not take', 'forgot', 'not yet'],
      YES: ['yes', 'yeah', 'correct', 'right', 'yep'],
      NO: ['no', 'wrong', 'nope', 'incorrect'],
      UNDERSTOOD: ['understood', 'got it', 'okay', 'ok', 'i understand'],
      EMERGENCY: ['chest pain', "can't breathe", 'cannot breathe', 'breathless', 'fainted', 'unconscious'],
    },
  };

  // Context decides what a raw intent means: in a dose prompt "haan" means taken.
  BP.CONTEXT = {
    dose: { TAKEN: 'TAKEN', LATER: 'LATER', NOT_TAKEN: 'NOT_TAKEN', YES: 'TAKEN', NO: 'NOT_TAKEN' },
    yesno: { YES: 'YES', NO: 'NO', TAKEN: 'YES', UNDERSTOOD: 'YES', NOT_TAKEN: 'NO' },
    notice: { UNDERSTOOD: 'UNDERSTOOD', YES: 'UNDERSTOOD', NO: 'NO' },
  };
  BP.langsFor = (L) => !L ? null : Array.from(new Set([L, 'en', 'hing', L === 'hing' || L === 'ur' ? 'hi' : null].filter(Boolean)));
  BP.matchAll = function (text, syn, L) {
    const t = BP.normalize(text); const out = [];
    if (!t) return out;
    const scope = BP.langsFor(L);
    for (const lang of Object.keys(syn)) for (const intent of Object.keys(syn[lang])) {
      // Emergency words are checked in every language and inside longer words; everything else only in the patient's languages.
      const em = intent === 'EMERGENCY';
      if (!em && scope && !scope.includes(lang)) continue;
      for (const p of syn[lang][intent] || []) { const q = BP.normalize(p); if (q && (em ? t.includes(q) : has(t, q))) out.push({ intent, phrase: q, lang }); }
    }
    return out.sort((a, b) => b.phrase.length - a.phrase.length);
  };
  // → {intent, phrase, lang, emergency?} or null
  BP.interpret = function (text, ctx, syn, L) {
    const all = BP.matchAll(text, syn, L);
    const em = all.find((m) => m.intent === 'EMERGENCY');
    if (em) return { intent: 'EMERGENCY', phrase: em.phrase, lang: em.lang };
    const map = BP.CONTEXT[ctx] || {};
    for (const m of all) if (map[m.intent]) return { intent: map[m.intent], raw: m.intent, phrase: m.phrase, lang: m.lang };
    return null;
  };
  const NUMWORDS = {
    1: ['1', '१', '১', '૧', 'ek', 'one', 'एक', 'এক', 'ஒன்று', 'ఒకటి', 'એક', 'ಒಂದು', 'ഒന്ന്', 'ਇੱਕ', 'ایک', 'ଏକ'],
    2: ['2', '२', '২', '૨', 'do', 'two', 'दो', 'দুই', 'இரண்டு', 'రెండు', 'दोन', 'બે', 'ಎರಡು', 'രണ്ട്', 'ਦੋ', 'دو', 'ଦୁଇ'],
    3: ['3', '३', '৩', '૩', 'teen', 'three', 'तीन', 'তিন', 'மூன்று', 'మూడు', 'ત્રણ', 'ಮೂರು', 'മൂന്ന്', 'ਤਿੰਨ', 'تین', 'ତିନି'],
  };
  // The whole reply is just a number (typed "2", or said "do") → treat it as that key.
  BP.digitOf = function (text) {
    const t = BP.normalize(text).replace(/^(number|नंबर|nambar|no)\s+/, '').replace(/\s+(dabaya|दबाया|press|pressed)$/, '').trim();
    for (const d of [1, 2, 3]) if (NUMWORDS[d].some((w) => BP.normalize(w) === t)) return String(d);
    return null;
  };
  BP.KEYMAP = { dose: { 1: 'TAKEN', 2: 'LATER', 3: 'NOT_TAKEN' }, yesno: { 1: 'YES', 2: 'NO' }, notice: { 1: 'UNDERSTOOD' } };

  // ---------- Spoken phrases ----------
  const DOTS = {
    hi: ['', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह'], hing: ['', 'ek', 'do', 'teen', 'chaar', 'paanch', 'chhah'],
    bn: ['', 'এক', 'দুই', 'তিন', 'চার', 'পাঁচ', 'ছয়'], en: ['', 'one', 'two', 'three', 'four', 'five', 'six'],
  };
  const DOTFN = { hi: (n) => DOTS.hi[n] + ' बिंदु वाली गोली', hing: (n) => DOTS.hing[n] + ' bindu wali goli', bn: (n) => DOTS.bn[n] + ' বিন্দুর বড়ি', en: (n) => DOTS.en[n] + '-dot tablet' };
  const COUNT = { hi: { 0.5: 'आधी', 1: 'एक', 2: 'दो', 3: 'तीन' }, hing: { 0.5: 'aadhi', 1: 'ek', 2: 'do', 3: 'teen' }, bn: { 0.5: 'আধখানা', 1: 'একটা', 2: 'দুটো', 3: 'তিনটে' }, en: { 0.5: 'half', 1: 'one', 2: 'two', 3: 'three' } };
  BP.dots = (L, n) => (DOTFN[L] || DOTFN.en)(n);
  BP.count = (L, d) => (COUNT[L] || COUNT.en)[d] || String(d);
  const SLOT_AT = { hi: { morning: 'सुबह', afternoon: 'दोपहर को', evening: 'शाम को', night: 'रात को' }, hing: { morning: 'subah', afternoon: 'dopahar ko', evening: 'shaam ko', night: 'raat ko' }, bn: { morning: 'সকালে', afternoon: 'দুপুরে', evening: 'সন্ধ্যায়', night: 'রাতে' }, en: { morning: 'in the morning', afternoon: 'in the afternoon', evening: 'in the evening', night: 'at night' } };
  const SLOT_NAME = { hi: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम', night: 'रात' }, hing: { morning: 'subah', afternoon: 'dopahar', evening: 'shaam', night: 'raat' }, bn: { morning: 'সকাল', afternoon: 'দুপুর', evening: 'সন্ধ্যা', night: 'রাত' }, en: { morning: 'morning', afternoon: 'afternoon', evening: 'evening', night: 'night' } };
  const FOOD = { hi: { after: 'खाने के बाद', before: 'खाने से पहले' }, hing: { after: 'khane ke baad', before: 'khane se pehle' }, bn: { after: 'খাওয়ার পরে', before: 'খাওয়ার আগে' }, en: { after: 'after food', before: 'before food' } };
  const AND = { hi: 'और', hing: 'aur', bn: 'আর', en: 'and' };
  BP.slotAt = (L, s) => (SLOT_AT[L] || SLOT_AT.en)[s];
  BP.slotName = (L, s) => (SLOT_NAME[L] || SLOT_NAME.en)[s];
  BP.food = (L, f) => (FOOD[L] || FOOD.en)[f] || '';
  BP.times = (L, arr) => { const n = arr.map((s) => BP.slotName(L, s)); const and = AND[L] || AND.en; return n.length > 1 ? n.slice(0, -1).join(BP.comma(L)) + ' ' + and + ' ' + n[n.length - 1] : n[0] || ''; };
  BP.comma = (L) => (L === 'ur' ? '، ' : ', ');
  // "the one-dot tablet, the two-dot tablet and the three-dot tablet", in the call's language
  BP.dotList = (L, ns) => { const n = ns.map((x) => BP.dots(L, x)); const and = AND[L] || AND.en; return n.length > 1 ? n.slice(0, -1).join(BP.comma(L)) + ' ' + and + ' ' + n[n.length - 1] : n[0] || ''; };
  // Check-up date in the call's own language and calendar words, e.g. "सोमवार, 15 दिसंबर"
  const LOCALE = { hing: 'en-IN' };
  BP.visitDate = (L, iso) => {
    const d = new Date(String(iso) + 'T12:00:00'); if (isNaN(d)) return String(iso || '');
    const loc = LOCALE[L] || (BP.LANGS[L] && BP.LANGS[L].tts) || 'en-IN';
    try { return new Intl.DateTimeFormat(loc, { weekday: 'long', day: 'numeric', month: 'long' }).format(d); } catch (e) { return d.toDateString(); }
  };
  BP.instr = (L, m) => [BP.count(L, m.dose), BP.times(L, m.times), BP.food(L, m.food)].filter(Boolean).join(BP.comma(L));
  const BN_DIG = '০১২৩৪৫৬৭৮৯';
  const num = (L, n) => L === 'bn' ? String(n).replace(/\d/g, (d) => BN_DIG[d]) : String(n);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const bnHon = (g) => (g === 'm' ? 'বাবু' : 'দেবী');

  const MSG = {
    greet: { hi: (p) => `नमस्ते ${p.name} जी।`, hing: (p) => `Namaste ${p.name} ji.`, bn: (p) => `নমস্কার ${p.name} ${bnHon(p.g)}।`, en: (p) => `Hello ${p.name} ji.` },
    askAte: { hi: () => 'खाना खा लिया?', hing: () => 'Khana kha liya?', bn: () => 'খাওয়া হয়ে গেছে?', en: () => 'Have you eaten?' },
    take: {
      hi: (p) => `अब ${BP.dots('hi', p.n)} लीजिए, सिर्फ़ ${BP.count('hi', p.dose)}।` + (p.food === 'before' ? ' खाने से पहले।' : ''),
      hing: (p) => `Ab ${BP.dots('hing', p.n)} lijiye, sirf ${BP.count('hing', p.dose)}.` + (p.food === 'before' ? ' Khane se pehle.' : ''),
      bn: (p) => `এবার ${BP.dots('bn', p.n)}টা খান, শুধু ${BP.count('bn', p.dose)}।` + (p.food === 'before' ? ' খাওয়ার আগে।' : ''),
      en: (p) => `Now take the ${BP.dots('en', p.n)}, just ${BP.count('en', p.dose)}.` + (p.food === 'before' ? ' Before food.' : ''),
    },
    options: {
      hi: (p) => `ले ली हो तो 1 दबाइए। बाद में लेनी हो तो 2 दबाइए। नहीं ली, या आज नहीं लेनी, तो 3 दबाइए। आप बोलकर भी बता ${p.g === 'm' ? 'सकते' : 'सकती'} हैं।`,
      hing: (p) => `Le li ho to 1 dabaiye. Baad mein leni ho to 2 dabaiye. Nahi li, ya aaj nahi leni, to 3 dabaiye. Aap bolkar bhi bata ${p.g === 'm' ? 'sakte' : 'sakti'} hain.`,
      bn: () => 'খাওয়া হয়ে গেলে ১ চাপুন। পরে খেলে ২ চাপুন। খাননি, বা আজ খাবেন না, তাহলে ৩ চাপুন। মুখে বলেও জানাতে পারেন।',
      en: () => 'If you have taken it, press 1. If you will take it later, press 2. If you have not taken it, or will not take it today, press 3. You can also just say it.',
    },
    confirm: {
      hi: (p) => (p.how === 'key' ? `आपने ${p.key} दबाया` : `आपने कहा '${p.heard}'`) + `, यानी: ${BP.choice('hi', p.ck)}। सही है तो 1 दबाइए या 'हाँ' बोलिए; बदलना हो तो 2 दबाइए या 'ना' बोलिए।`,
      hing: (p) => (p.how === 'key' ? `Aapne ${p.key} dabaya` : `Aapne kaha '${p.heard}'`) + `, yaani: ${BP.choice('hing', p.ck)}. Sahi hai to 1 dabaiye ya 'haan' boliye; badalna ho to 2 dabaiye ya 'na' boliye.`,
      bn: (p) => (p.how === 'key' ? `আপনি ${num('bn', p.key)} চাপলেন` : `আপনি বললেন '${p.heard}'`) + `, মানে: ${BP.choice('bn', p.ck)}। ঠিক হলে ১ চাপুন বা 'হ্যাঁ' বলুন; বদলাতে চাইলে ২ চাপুন বা 'না' বলুন।`,
      en: (p) => (p.how === 'key' ? `You pressed ${p.key}` : `You said '${p.heard}'`) + `, which means: ${BP.choice('en', p.ck)}. If that is right, press 1 or say 'yes'. To change it, press 2 or say 'no'.`,
    },
    good: { hi: () => 'बहुत अच्छा।', hing: () => 'Bahut accha.', bn: () => 'খুব ভালো।', en: () => 'Very good.' },
    callAgain: {
      hi: (p) => p.tomorrow ? 'कल सुबह फिर कॉल करेंगे।' : `${SLOT_AT.hi[p.slot]} फिर कॉल करेंगे।`,
      hing: (p) => p.tomorrow ? 'Kal subah phir call karenge.' : `${cap(SLOT_AT.hing[p.slot])} phir call karenge.`,
      bn: (p) => p.tomorrow ? 'কাল সকালে আবার ফোন করব।' : `${SLOT_AT.bn[p.slot]} আবার ফোন করব।`,
      en: (p) => p.tomorrow ? 'We will call again tomorrow morning.' : `We will call again ${SLOT_AT.en[p.slot]}.`,
    },
    readback: { hi: (p) => `आपने कहा '${p.heard}', सही है? हाँ या ना।`, hing: (p) => `Aapne kaha '${p.heard}', sahi hai? Haan ya na.`, bn: (p) => `আপনি বললেন '${p.heard}', ঠিক তো? হ্যাঁ বা না।`, en: (p) => `You said '${p.heard}', is that right? Yes or no.` },
    later: { hi: () => 'ठीक है, 15 मिनट बाद याद दिलाएँगे।', hing: () => 'Theek hai, 15 minute baad yaad dilayenge.', bn: () => 'ঠিক আছে, ১৫ মিনিট পরে মনে করিয়ে দেব।', en: () => 'Okay, we will remind you in 15 minutes.' },
    notTaken: { hi: (p) => `कोई बात नहीं। अभी ले ${p.g === 'm' ? 'सकते' : 'सकती'} हैं?`, hing: (p) => `Koi baat nahi. Abhi le ${p.g === 'm' ? 'sakte' : 'sakti'} hain?`, bn: () => 'কোনো ব্যাপার না। এখন খেতে পারবেন?', en: () => 'No problem. Can you take it now?' },
    takeNow: { hi: () => "ठीक है, अभी लीजिए। ले लें तो 'ले ली' बोलिए या 1 दबाइए।", hing: () => "Theek hai, abhi lijiye. Le lein to 'le li' boliye ya 1 dabaiye.", bn: () => "ঠিক আছে, এখনই খেয়ে নিন। খাওয়া হলে 'খেয়েছি' বলুন বা ১ চাপুন।", en: () => "Okay, take it now. Then say 'taken' or press 1." },
    missed: { hi: () => 'ठीक है। अगली बार याद से लीजिएगा।', hing: () => 'Theek hai. Agli baar yaad se lijiyega.', bn: () => 'ঠিক আছে। পরের বার মনে করে খাবেন।', en: () => 'Okay. Please remember next time.' },
    sorry: { hi: () => 'माफ़ कीजिए, फिर से बोलिए।', hing: () => 'Maaf kijiye, phir se boliye.', bn: () => 'মাফ করবেন, আবার বলুন।', en: () => 'Sorry, please say that again.' },
    keypad: { hi: () => 'कृपया बटन दबाइए: 1 ले ली, 2 बाद में, 3 नहीं ली।', hing: () => 'Kripya button dabaiye: 1 le li, 2 baad mein, 3 nahi li.', bn: () => 'দয়া করে বোতাম চাপুন: ১ খেয়েছি, ২ পরে, ৩ খাইনি।', en: () => 'Please press a key: 1 taken, 2 later, 3 not taken.' },
    keypadYN: { hi: () => 'हाँ के लिए 1, ना के लिए 2 दबाइए।', hing: () => 'Haan ke liye 1, na ke liye 2 dabaiye.', bn: () => 'হ্যাঁ হলে ১, না হলে ২ চাপুন।', en: () => 'Press 1 for yes, 2 for no.' },
    keypadAck: { hi: () => 'समझ गए हों तो 1 दबाइए।', hing: () => 'Samajh gaye hon to 1 dabaiye.', bn: () => 'বুঝলে ১ চাপুন।', en: () => 'Press 1 if you understood.' },
    stop: {
      hi: (p) => `ज़रूरी बात: ${BP.dots('hi', p.n)} अब बंद है, मत लीजिए।`, hing: (p) => `Zaroori baat: ${BP.dots('hing', p.n)} ab band hai, mat lijiye.`,
      bn: (p) => `জরুরি কথা: ${BP.dots('bn', p.n)}টা এখন বন্ধ, আর খাবেন না।`, en: (p) => `Important: the ${BP.dots('en', p.n)} is now stopped. Do not take it.`,
    },
    stopAll: {
      hi: (p) => `ज़रूरी बात: ${BP.dotList('hi', p.ns)} अब बंद हैं, इन्हें मत लीजिए।`, hing: (p) => `Zaroori baat: ${BP.dotList('hing', p.ns)} ab band hain, inhein mat lijiye.`,
      bn: (p) => `জরুরি কথা: ${BP.dotList('bn', p.ns)} এখন বন্ধ, এগুলো আর খাবেন না।`, en: (p) => `Important: the ${BP.dotList('en', p.ns).replace(/ and /, ' and the ').replace(/, /g, ', the ')} are now stopped. Do not take them.`,
    },
    visit: {
      hi: (p) => `याद रखिए, आपकी अगली जाँच ${BP.visitDate('hi', p.date)} को है।`, hing: (p) => `Yaad rakhiye, aapki agli jaanch ${BP.visitDate('hing', p.date)} ko hai.`,
      bn: (p) => `মনে রাখবেন, আপনার পরের চেকআপ ${BP.visitDate('bn', p.date)} তারিখে।`, en: (p) => `Remember, your next check-up is on ${BP.visitDate('en', p.date)}.`,
    },
    visitToday: {
      hi: () => 'याद रखिए, आज आपकी जाँच है। डॉक्टर के पास ज़रूर जाइए।', hing: () => 'Yaad rakhiye, aaj aapki jaanch hai. Doctor ke paas zaroor jaiye.',
      bn: () => 'মনে রাখবেন, আজ আপনার চেকআপ। ডাক্তারের কাছে অবশ্যই যাবেন।', en: () => 'Remember, your check-up is today. Please visit your doctor.',
    },
    change: {
      hi: (p) => `ज़रूरी बात: ${BP.dots('hi', p.n)} बदल गई है। अब ${BP.instr('hi', p.med)}।`, hing: (p) => `Zaroori baat: ${BP.dots('hing', p.n)} badal gayi hai. Ab ${BP.instr('hing', p.med)}.`,
      bn: (p) => `জরুরি কথা: ${BP.dots('bn', p.n)}টা বদলেছে। এখন থেকে ${BP.instr('bn', p.med)}।`, en: (p) => `Important: the ${BP.dots('en', p.n)} has changed. Now ${BP.instr('en', p.med)}.`,
    },
    ackAsk: {
      hi: (p) => `समझ ${p.g === 'm' ? 'गए' : 'गईं'} तो 'समझ ${p.g === 'm' ? 'गया' : 'गई'}' बोलिए या 1 दबाइए।`, hing: (p) => `Samajh ${p.g === 'm' ? 'gaye' : 'gayi'} to 'samajh ${p.g === 'm' ? 'gaya' : 'gayi'}' boliye ya 1 dabaiye.`,
      bn: () => "বুঝলে 'বুঝেছি' বলুন বা ১ চাপুন।", en: () => "If you understand, say 'understood' or press 1.",
    },
    noticeFail: { hi: () => 'ठीक है, फार्मासिस्ट आपसे बात करेंगे।', hing: () => 'Theek hai, pharmacist aapse baat karenge.', bn: () => 'ঠিক আছে, ফার্মাসিস্ট আপনার সাথে কথা বলবেন।', en: () => 'Okay, the pharmacist will talk to you.' },
    emergency: { hi: () => 'तुरंत 108 पर कॉल कीजिए। आपके परिवार को बता दिया है।', hing: () => 'Turant 108 par call kijiye. Aapke parivaar ko bata diya hai.', bn: () => 'এখনই ১০৮-এ ফোন করুন। আপনার পরিবারকে জানানো হয়েছে।', en: () => 'Call 108 right now. Your family has been told.' },
    qPharm: { hi: () => 'ये मैं फार्मासिस्ट से पूछ कर बताती हूँ।', hing: () => 'Ye main pharmacist se poochh kar batati hoon.', bn: () => 'এটা আমি ফার্মাসিস্টকে জিজ্ঞেস করে জানাচ্ছি।', en: () => 'Let me ask the pharmacist and tell you.' },
    qTime: {
      hi: (p) => `${SLOT_AT.hi[p.slot]} ${p.items.join('; और ')}।`, hing: (p) => `${cap(SLOT_AT.hing[p.slot])} ${p.items.join('; aur ')}.`,
      bn: (p) => `${SLOT_AT.bn[p.slot]} ${p.items.join('; আর ')}।`, en: (p) => `${cap(SLOT_AT.en[p.slot])}: the ${p.items.join('; and the ')}.`,
    },
    qNone: { hi: (p) => `${SLOT_AT.hi[p.slot]} कोई गोली नहीं है।`, hing: (p) => `${cap(SLOT_AT.hing[p.slot])} koi goli nahi hai.`, bn: (p) => `${SLOT_AT.bn[p.slot]} কোনো বড়ি নেই।`, en: (p) => `No tablet ${SLOT_AT.en[p.slot]}.` },
    qWhen: { hi: (p) => `${BP.dots('hi', p.n)}: ${BP.instr('hi', p.med)}।`, hing: (p) => `${cap(BP.dots('hing', p.n))}: ${BP.instr('hing', p.med)}.`, bn: (p) => `${BP.dots('bn', p.n)}: ${BP.instr('bn', p.med)}।`, en: (p) => `The ${BP.dots('en', p.n)}: ${BP.instr('en', p.med)}.` },
    qStopped: { hi: (p) => `${BP.dots('hi', p.n)} अब बंद है, मत लीजिए।`, hing: (p) => `${cap(BP.dots('hing', p.n))} ab band hai, mat lijiye.`, bn: (p) => `${BP.dots('bn', p.n)}টা এখন বন্ধ, খাবেন না।`, en: (p) => `The ${BP.dots('en', p.n)} is stopped. Do not take it.` },
    reply: { hi: (p) => `फार्मासिस्ट का जवाब: ${p.text}`, hing: (p) => `Pharmacist ka jawab: ${p.text}`, bn: (p) => `ফার্মাসিস্টের উত্তর: ${p.text}`, en: (p) => `Pharmacist's reply: ${p.text}` },
    cgMissed: {
      hi: (p) => `${p.name} जी ने आज दवाई नहीं ली। लगातार दो खुराक छूट गई हैं।`, hing: (p) => `${p.name} ji ne aaj dawai nahi li. Lagataar do khuraak chhoot gayi hain.`,
      bn: (p) => `${p.name} ${bnHon(p.g)} আজ ওষুধ খাননি। পরপর দুটো ডোজ বাদ গেছে।`, en: (p) => `${p.name} ji did not take the medicine today. Two doses in a row were missed.`,
    },
    cgEmergency: {
      hi: (p) => `ज़रूरी: ${p.name} जी ने कहा '${p.heard}'। उन्हें 108 पर कॉल करने को कहा गया है। कृपया तुरंत संपर्क कीजिए।`, hing: (p) => `Zaroori: ${p.name} ji ne kaha '${p.heard}'. Unhe 108 par call karne ko kaha gaya hai. Turant sampark kijiye.`,
      bn: (p) => `জরুরি: ${p.name} ${bnHon(p.g)} বললেন '${p.heard}'। ওনাকে ১০৮-এ ফোন করতে বলা হয়েছে। দয়া করে এখনই যোগাযোগ করুন।`, en: (p) => `Urgent: ${p.name} ji said '${p.heard}'. They were told to call 108. Please contact them now.`,
    },
  };
  BP.say = function (L, key, p) { const f = MSG[key] && (MSG[key][L] || MSG[key].en); return f ? f(p || {}) : ''; };
  BP.num = num;

  BP.UI = {
    taken: { hi: 'हाँ, ले ली', hing: 'Haan, le li', bn: 'খেয়েছি', en: 'Yes, taken' }, later: { hi: 'बाद में लूँगी', hing: 'Baad mein lungi', bn: 'পরে খাব', en: 'I will take it later' },
    not: { hi: 'नहीं ली / आज नहीं', hing: 'Nahi li / aaj nahi', bn: 'খাইনি / আজ না', en: 'Not taken / not today' }, yes: { hi: 'हाँ', hing: 'Haan', bn: 'হ্যাঁ', en: 'Yes' }, no: { hi: 'ना', hing: 'Na', bn: 'না', en: 'No' },
    understood: { hi: 'समझ गई', hing: 'Samajh gayi', bn: 'বুঝেছি', en: 'Understood' }, ask: { hi: 'सवाल पूछिए', hing: 'Sawal poochhiye', bn: 'প্রশ্ন করুন', en: 'Ask a question' },
    replay: { hi: 'फिर सुनिए', hing: 'Phir suniye', bn: 'আবার শুনুন', en: 'Replay' }, speak: { hi: 'बोलिए', hing: 'Boliye', bn: 'বলুন', en: 'Speak' },
    today: { hi: 'आज की दवाई', hing: 'Aaj ki dawai', bn: 'আজকের ওষুধ', en: "Today's medicines" }, answer: { hi: 'उठाइए', hing: 'Uthaiye', bn: 'ধরুন', en: 'Answer' },
    ringing: { hi: 'दवाई का समय', hing: 'Dawai ka samay', bn: 'ওষুধের সময়', en: 'Medicine time' }, tablets: { hi: 'गोली', hing: 'goli', bn: 'বড়ি', en: 'tablet' },
  };
  BP.choice = (L, ck) => String(BP.ui(ck, L)).split(' / ')[0];
  BP.ui = (key, L) => (BP.UI[key] && (BP.UI[key][L] || BP.UI[key].en)) || key;

  // ---------- Schedule ----------
  BP.isCallable = (m, day) => m.verified && m.active && m.dotPattern && day >= (m.startDay || 0) && day < (m.startDay || 0) + (m.days || 9999);
  BP.dueMeds = (meds, day, slot) => meds.filter((m) => BP.isCallable(m, day) && m.times.includes(slot));
  BP.resolved = (logs, medId, day, slot) => logs.some((l) => l.medId === medId && l.day === day && l.slot === slot && (l.status === 'Taken' || l.status === 'Missed'));
  const cmp = (a, b) => a.day - b.day || a.min - b.min;
  // Earliest upcoming call for a patient: a reminder retry, or the next scheduled dose time.
  BP.nextEvent = function (st, pid) {
    const clock = st.clock; const meds = st.meds.filter((m) => m.pid === pid); const logs = st.logs.filter((l) => l.pid === pid);
    const recalls = st.recalls.filter((r) => r.pid === pid).sort((a, b) => cmp(a.at, b.at));
    const inRecall = (medId, day, slot) => recalls.some((r) => r.day === day && r.slot === slot && r.medIds.includes(medId));
    let slotEv = null;
    for (let d = clock.day; d <= clock.day + 3 && !slotEv; d++) {
      for (const slot of BP.SLOTS) {
        const t = BP.SLOT_MIN[slot];
        if (d === clock.day && t <= clock.min) continue;
        const due = BP.dueMeds(meds, d, slot).filter((m) => !BP.resolved(logs, m.id, d, slot) && !inRecall(m.id, d, slot));
        if (due.length) { slotEv = { kind: 'slot', at: { day: d, min: t }, day: d, slot, medIds: due.map((m) => m.id) }; break; }
      }
    }
    const r = recalls[0];
    const recEv = r ? { kind: 'recall', at: r.at, day: r.day, slot: r.slot, medIds: r.medIds, recallId: r.id, reason: r.reason, tries: r.tries } : null;
    if (recEv && (!slotEv || cmp(recEv.at, slotEv.at) <= 0)) return recEv;
    return slotEv;
  };
  // Which slot comes after this call, for "Raat ko phir call karenge".
  BP.nextSlotAfter = function (meds, day, min) {
    for (const slot of BP.SLOTS) if (BP.SLOT_MIN[slot] > min && BP.dueMeds(meds, day, slot).length) return { slot, tomorrow: false };
    return { slot: 'morning', tomorrow: true };
  };
  BP.missedStreak = function (logs, pid) {
    const fin = logs.filter((l) => l.pid === pid && (l.status === 'Taken' || l.status === 'Missed')).sort((a, b) => a.seq - b.seq);
    let n = 0; for (let i = fin.length - 1; i >= 0 && fin[i].status === 'Missed'; i--) n++;
    return n;
  };
  BP.fmtTime = (min) => { const h = Math.floor(min / 60) % 24, m = min % 60; const hh = h % 12 || 12; return hh + ':' + String(m).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); };
  BP.fmtDay = (d) => { if (d === 0) return 'Today'; if (d === 1) return 'Tomorrow'; if (d === -1) return 'Yesterday'; const x = new Date(); x.setDate(x.getDate() + d); return x.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }); };
  // The patient's daily call times. Doses are grouped into these calls.
  BP.DAILY_CALLS = ['morning', 'evening', 'night'];

  // ---------- Patient questions ----------
  const Q_TIME = { morning: ['subah', 'subha', 'savere', 'सुबह', 'morning', 'sakal', 'sokal', 'সকাল', 'সকালে'], afternoon: ['dopahar', 'dupahar', 'दोपहर', 'afternoon', 'dupur', 'দুপুর', 'দুপুরে'], evening: ['shaam', 'sham', 'शाम', 'evening', 'sondhya', 'সন্ধ্যা', 'সন্ধ্যায়', 'সন্ধ্যেবেলা'], night: ['raat', 'rat', 'रात', 'night', 'tonight', 'raate', 'রাত', 'রাতে'] };
  const Q_WHICH = ['kaunsi', 'konsi', 'kaun si', 'kaun', 'kya', 'कौन', 'कौनसी', 'कौन सी', 'क्या', 'which', 'what', 'kon', 'কোন', 'কোনটা', 'কী', 'কি', 'kitni', 'कितनी', 'how many', 'koto', 'কত', 'কটা', 'goli', 'गोली', 'dawai', 'dawa', 'दवा', 'दवाई', 'tablet', 'medicine', 'oshudh', 'ওষুধ', 'bori', 'বড়ি'];
  const Q_WHEN = ['kab', 'कब', 'when', 'kokhon', 'কখন', 'kaise', 'कैसे', 'how'];
  const Q_DOTWORD = ['bindu', 'बिंदु', 'dot', 'dots', 'বিন্দু', 'বিন্দুর', 'bindur'];
  const Q_TODAY = ['aaj', 'आज', 'today', 'আজ', 'ajke', 'আজকে'];
  const DOTNUM = [null, ['ek', 'एक', 'one', '1', 'এক'], ['do', 'दो', 'two', '2', 'দুই', 'dui'], ['teen', 'तीन', 'three', '3', 'তিন', 'tin'], ['chaar', 'char', 'चार', 'four', '4', 'চার'], ['paanch', 'पाँच', 'पांच', 'five', '5', 'পাঁচ'], ['chhah', 'छह', 'six', '6', 'ছয়']];
  // Anything about symptoms, safety, or "should I" goes to a human. Never medical advice.
  BP.ADVICE_FLAGS = ['dard', 'दर्द', 'pain', 'byatha', 'ব্যথা', 'ব্যাথা', 'bukhar', 'बुखार', 'fever', 'জ্বর', 'ulti', 'उल्टी', 'vomit', 'বমি', 'chakkar', 'चक्कर', 'dizzy', 'মাথা ঘোরা', 'khujli', 'खुजली', 'itch', 'allerg', 'एलर्जी', 'sujan', 'सूजन', 'swell', 'le loon', 'le lu', 'ले लूँ', 'ले लूं', 'kha loon', 'खा लूँ', 'खा लूं', 'sakti hoon', 'sakta hoon', 'सकती हूँ', 'सकती हूं', 'can i', 'should i', 'খেতে পারি', 'khete pari', 'chhod', 'छोड', 'skip', 'double', 'dugni', 'दुगनी', 'sharab', 'शराब', 'alcohol', 'pregnan', 'side effect', 'doctor', 'डॉक्टर', 'ডাক্তার', 'kam kar', 'badha', 'বাড়িয়ে', 'কমিয়ে'];

  BP.classifyQuestion = function (text) {
    const t = BP.normalize(text);
    const flag = BP.ADVICE_FLAGS.find((f) => t.includes(BP.normalize(f)));
    if (flag) return { type: 'other', why: 'advice: ' + flag };
    let dots = null;
    if (Q_DOTWORD.some((w) => has(t, BP.normalize(w)) || t.includes(BP.normalize(w)))) {
      for (let n = 1; n <= 6; n++) if (DOTNUM[n].some((w) => has(t, BP.normalize(w)))) { dots = n; break; }
    }
    if (dots) return { type: 'dots', dots };
    const slot = BP.SLOTS.find((s) => Q_TIME[s].some((w) => has(t, BP.normalize(w))));
    if (slot && Q_WHICH.some((w) => has(t, BP.normalize(w)))) return { type: 'time', slot };
    if (Q_TODAY.some((w) => has(t, BP.normalize(w))) && Q_WHICH.some((w) => has(t, BP.normalize(w)))) return { type: 'today' };
    return { type: 'unknown' };
  };
  // Answers only from the verified prescription, through fixed templates.
  BP.answerFor = function (cls, meds, L, day) {
    const live = meds.filter((m) => m.verified && m.dotPattern);
    const item = (m) => [BP.dots(L, m.dotPattern), BP.count(L, m.dose), BP.food(L, m.food)].filter(Boolean).join(BP.comma(L));
    if (cls.type === 'time') {
      const due = BP.dueMeds(live, day, cls.slot);
      if (!due.length) return { text: BP.say(L, 'qNone', { slot: cls.slot }), gloss: BP.say('en', 'qNone', { slot: cls.slot }), dots: [] };
      return { text: BP.say(L, 'qTime', { slot: cls.slot, items: due.map(item) }), gloss: BP.say('en', 'qTime', { slot: cls.slot, items: due.map((m) => [BP.dots('en', m.dotPattern), BP.count('en', m.dose), BP.food('en', m.food)].filter(Boolean).join(', ')) }), dots: due.map((m) => m.dotPattern) };
    }
    if (cls.type === 'dots') {
      const m = live.find((x) => x.dotPattern === cls.dots);
      if (!m) return null;
      if (!m.active) return { text: BP.say(L, 'qStopped', { n: m.dotPattern }), gloss: BP.say('en', 'qStopped', { n: m.dotPattern }), dots: [m.dotPattern], stopped: true };
      return { text: BP.say(L, 'qWhen', { n: m.dotPattern, med: m }), gloss: BP.say('en', 'qWhen', { n: m.dotPattern, med: m }), dots: [m.dotPattern] };
    }
    if (cls.type === 'today') {
      const parts = [], gl = [], dots = [];
      for (const s of BP.SLOTS) {
        const due = BP.dueMeds(live, day, s); if (!due.length) continue;
        parts.push(BP.say(L, 'qTime', { slot: s, items: due.map(item) }));
        gl.push(BP.say('en', 'qTime', { slot: s, items: due.map((m) => [BP.dots('en', m.dotPattern), BP.count('en', m.dose), BP.food('en', m.food)].filter(Boolean).join(', ')) }));
        due.forEach((m) => dots.includes(m.dotPattern) || dots.push(m.dotPattern));
      }
      return { text: parts.join(' '), gloss: gl.join(' '), dots };
    }
    return null;
  };

  // ---------- Language registry: more languages plug in here (see langs.js) ----------
  BP.SAMPLES = {}; BP.NAMES = {};
  BP.addLang = function (code, d) {
    BP.LANGS[code] = { label: d.label, name: d.name, asr: d.asr, tts: d.tts, script: d.script, rtl: !!d.rtl };
    DOTFN[code] = d.dots; COUNT[code] = d.count; SLOT_AT[code] = d.slotAt; SLOT_NAME[code] = d.slotName; FOOD[code] = d.food; AND[code] = d.and;
    const msgs = d.msg({ D: (n) => BP.dots(code, n), C: (x) => BP.count(code, x), I: (m) => BP.instr(code, m), SA: (sl) => SLOT_AT[code][sl], DL: (ns) => BP.dotList(code, ns), VD: (iso) => BP.visitDate(code, iso) });
    for (const k of Object.keys(MSG)) if (msgs[k]) MSG[k][code] = msgs[k];
    for (const k of Object.keys(BP.UI)) if (d.ui[k]) BP.UI[k][code] = d.ui[k];
    BP.DEFAULT_SYN[code] = d.syn;
    for (const sl of BP.SLOTS) Q_TIME[sl].push(...(d.q.time[sl] || []));
    Q_WHICH.push(...d.q.which); Q_WHEN.push(...d.q.when); Q_DOTWORD.push(...d.q.dot); Q_TODAY.push(...d.q.today); BP.ADVICE_FLAGS.push(...d.q.advice);
    d.q.dotnum.forEach((arr, i) => DOTNUM[i + 1].push(...arr));
    BP.SAMPLES[code] = { sim: d.sim, qs: d.qs, quick: d.quick }; BP.NAMES[code] = d.names;
  };
  BP.MSG_KEYS = Object.keys(MSG);

  if (typeof module !== 'undefined' && module.exports) module.exports = BP; else root.BP = BP;
})(typeof window !== 'undefined' ? window : globalThis);
