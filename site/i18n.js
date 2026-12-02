// SpaceDream i18n: English is the game's own language (it stays in the code as is); other languages are
// dictionaries laid over the English text that reaches the screen. Keys are the English strings themselves.
//   'Sell cargo': 'Продати вантаж'                                       exact line
//   'Sold {#n} units for {#cr} cr.': 'Продано {n} {n|одиницю|одиниці|одиниць} за {cr} кр.'   a pattern
// {x} matches any text and is translated too when it is known (ore names, moods…); {#n} matches only a number
// (+5, −2, 0.5, 40%); {s@stage} translates the value with a context ('stage|close'); {n|a|b|c} picks a plural form.
// '@@(mood)': '(настрій)' replaces a piece inside a line that has no other translation (labels in the dice line).
// Lines joined with " · ", "; " or made of sentences are translated part by part; anything without a translation
// stays English. Text written by the player or the model is never touched (see SKIP in watch()).
(function (root) {
  'use strict';
  const dicts = {};          // lang -> { exact: Map, patterns: [{ re, names, ctxs, to, weight }], inline: [[from, to]] }
  const NAMES = { en: 'English', uk: 'Українська', ru: 'Русский' };
  const CHAT = { en: 'English', uk: 'Ukrainian', ru: 'Russian' };   // the conversation language the model is told
  let lang = 'en';
  const cache = new Map(), outputs = new Set(), misses = new Set();
  const MAXD = 12;   // how deep values and parts are translated
  const BREAK = / · |[.!?)]\s+[A-Z("]/;
  const WEAK = 4;   // a pattern with less own text than this is tried last   // a value that holds this spans parts or sentences

  const escRe = s => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
  const NUM = '([+\\-−±~]?\\d+(?:[.,]\\d+)?%?)';
  function compile(key, to) {
    const names = [], ctxs = [], wide = [];
    const parts = key.split(/\{([#*]?\w+(?:@\w+)?)\}/);
    let re = '^', literal = 0;
    parts.forEach((p, i) => {
      if (i % 2) {
        const num = p[0] === '#', [name, ctx] = p.replace(/^[#*]/, '').split('@');
        names.push(name); ctxs.push(ctx || null); wide.push(p[0] === '*');
        re += num ? NUM : '([\\s\\S]+?)';
        if (num) literal += 1;
      } else { re += escRe(p); literal += p.length; }
    });
    return { re: new RegExp(re + '$'), names, ctxs, wide, to, weight: literal };
  }
  function add(l, table) {
    const d = dicts[l] || (dicts[l] = { exact: new Map(), patterns: [], inline: [] });
    for (const [k, v] of Object.entries(table)) {
      if (k.startsWith('@@')) d.inline.push([k.slice(2), v]);
      else if (/\{[#*]?\w+(@\w+)?\}/.test(k)) d.patterns.push(compile(k, v));
      else d.exact.set(k, v);
    }
    d.patterns.sort((a, b) => b.weight - a.weight);
    cache.clear();
  }
  // Ukrainian and Russian plural forms: 1 / 2-4 / 5+ (fractions take the 2-4 form).
  function pluralIndex(n) {
    n = Math.abs(Number(n));
    if (!Number.isInteger(n)) return 1;
    const a = n % 10, b = n % 100;
    return a === 1 && b !== 11 ? 0 : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 1 : 2;
  }
  function fill(to, vals) {
    return to.replace(/\{(\w+)((?:\|[^|}]*)+)?\}/g, (m, name, forms) => {
      if (!(name in vals)) return m;
      if (forms) { const f = forms.slice(1).split('|'); const num = parseFloat(String(vals[name]).replace(/[^\d.\-]/g, '')); return f[Math.min(f.length - 1, isNaN(num) ? 2 : pluralIndex(num))]; }
      return vals[name];
    });
  }
  const wordy = s => /[A-Za-z]/.test(s);

  // parentheses in a value must pair up: "success); affinity +1 (you" is two items, not one value
  function balanced(v) {
    let n = 0;
    for (const ch of v) { if (ch === '(') n++; else if (ch === ')' && --n < 0) return false; }
    return n === 0;
  }
  function byPattern(s, d, depth, strong) {
    for (const p of d.patterns) {
      if ((p.weight >= WEAK) !== strong) continue;
      const m = s.match(p.re);
      // a value never swallows another sentence or part of the line, unless the slot says so ({*desc})
      if (!m || p.names.some((n, i) => !p.wide[i] && (BREAK.test(m[i + 1]) || !balanced(m[i + 1])))) continue;
      const vals = {};
      p.names.forEach((n, i) => {
        const v = m[i + 1], cx = p.ctxs[i];
        vals[n] = cx && d.exact.has(cx + '|' + v) ? d.exact.get(cx + '|' + v) : depth < MAXD ? one(v, d, depth + 1) : v;
      });
      return fill(p.to, vals);
    }
    return null;
  }
  function core(s, d, depth) {
    if (d.exact.has(s)) return d.exact.get(s);
    const strong = byPattern(s, d, depth, true);
    if (strong != null) return strong;
    // symbols around the words (level pips, icons): translate the words, keep the symbols
    const sym = s.match(/^([^A-Za-z]*?)([A-Za-z][\s\S]*?)([\s●○◆✓⚔▶◀❚⚠]*)$/);
    if (sym && (sym[1] || sym[3]) && /[●○◆✓⚔▶◀❚⚠]/.test(sym[1] + sym[3])) {
      const t = core(sym[2], d, depth + 1);
      if (t != null) return sym[1] + t + sym[3];
    }
    if (depth < MAXD) {
      // a line made of parts: translate each part
      // bigger units first: lines, " · " parts, sentences, then "; " parts
      for (const sep of ['\n', ' · ', 'SENTENCE', '; ']) {
        const parts = sep === 'SENTENCE' ? s.split(/(?<=[.!?])\s+(?=[A-Z"(])/) : s.includes(sep) ? s.split(sep) : [s];
        if (parts.length < 2) continue;
        const out = parts.map(x => one(x, d, depth + 1));
        if (out.some((x, i) => x !== parts[i])) return out.join(sep === 'SENTENCE' ? ' ' : sep);
      }
      // a list ("affinity +1, intimacy +1"): only when every item has a translation
      if (s.includes(', ')) {
        const parts = s.split(', ');
        const out = parts.map(x => core(x.trim(), d, depth + 1));
        if (out.every(x => x != null)) return out.join(', ');
      }
    }
    // patterns that are almost all values ("{g} ×{#n}") come after the line is split into parts
    const weak = byPattern(s, d, depth, false);
    if (weak != null) return weak;
    // labels inside a line with no other translation (e.g. "9 − 2 (relationship) + 1 (mood) = 8")
    if (d.inline.length) {
      let t = s;
      for (const [a, b] of d.inline) t = t.split(a).join(b);
      if (t !== s) return t;
    }
    return null;
  }
  function one(s, d, depth) {
    const m = String(s).match(/^(\s*)([\s\S]*?)(\s*)$/);
    const body = m[2];
    if (!body || !wordy(body)) return s;
    const t = core(body, d, depth);
    if (t == null) { if (depth === 0 && /[A-Za-z]{2}/.test(body)) misses.add(body); return s; }
    return m[1] + t + m[3];
  }
  // Translate one string into the current language. ctx picks a meaning for a word that has several
  // ('close' as a range vs. 'close' as a relationship stage): the dictionary key is 'ctx|word'.
  function tr(s, ctx) {
    if (lang === 'en' || s == null) return s;
    s = String(s);
    const d = dicts[lang];
    if (!d || outputs.has(s)) return s;
    if (ctx) { const t = s.trim(), k = ctx + '|' + t; if (d.exact.has(k)) { const r = s.replace(t, d.exact.get(k)); outputs.add(r); return r; } }
    if (cache.has(s)) return cache.get(s);
    const t = one(s, d, 0);
    if (cache.size > 5000) cache.clear();
    cache.set(s, t);
    if (t !== s) outputs.add(t);
    return t;
  }
  function setLang(l) { lang = dicts[l] || l === 'en' ? l : 'en'; cache.clear(); misses.clear(); }

  // ---- the page: translate every English text that appears, except what the player or the model wrote ----
  const SKIP = 'textarea,input,script,style,[data-notr],.msg,#say,.lyra span,.item .t,datalist';
  const ATTRS = ['placeholder', 'title', 'aria-label'];
  function translateTree(node) {
    if (lang === 'en') return;
    if (node.nodeType === 3) {
      const el = node.parentElement;
      if (!el || el.closest(SKIP)) return;
      const cx = el.closest('[data-ctx]');
      const v = node.nodeValue, t = tr(v, cx && cx.dataset.ctx);
      if (t !== v) node.nodeValue = t;
      return;
    }
    if (node.nodeType !== 1 || node.closest(SKIP.replace('textarea,input,', ''))) return;
    for (const a of ATTRS) if (node.hasAttribute(a)) { const v = node.getAttribute(a), t = tr(v); if (t !== v) node.setAttribute(a, t); }
    if (node.matches('textarea,input')) return;
    for (const c of Array.from(node.childNodes)) translateTree(c);
  }
  function watch(rootEl) {
    if (typeof MutationObserver === 'undefined') return;
    translateTree(rootEl);
    new MutationObserver(list => {
      if (lang === 'en') return;
      for (const m of list) {
        if (m.type === 'characterData') translateTree(m.target);
        else for (const n of m.addedNodes) translateTree(n);
      }
    }).observe(rootEl, { childList: true, subtree: true, characterData: true });
  }

  const api = {
    add, tr, setLang, watch, pluralIndex,
    get lang() { return lang; },
    langs: () => ['en'].concat(Object.keys(dicts)),
    NAMES, CHAT, misses, dicts,
  };
  root.I18N = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

// Ukrainian over English. Keys are the English lines exactly as the game shows them; see src/i18n.js.
I18N.add('uk', {
  // ---- tabs, header, map ----
  'Map': 'Карта', 'Comms': 'Зв\'язок', 'Ship': 'Корабель', 'Settings': 'Налаштування',
  'depth {n}': 'глибина {n}', '{n} cr': '{n} кр', 'decide': 'рішення', 'time paused': 'час на паузі',
  'STATION': 'СТАНЦІЯ', 'Hazard': 'Небезпека', 'Reply…': 'Відповісти…', 'Send': 'Надіслати',
  'Fuel': 'Паливо', 'Oxygen': 'Кисень', 'Hull': 'Корпус', 'Cargo': 'Вантаж', 'Shield': 'Щит',
  'Ice': 'Лід', 'Ferrite': 'Ферит', 'Cobalt': 'Кобальт', 'Crystal': 'Кристал',
  'Sector map': 'Карта сектора',

  // ---- ship log lines ----
  'Engines stopped. Saved {n} fuel.': 'Двигуни зупинено. Збережено {n} палива.',
  'Docked at station.': 'Пристикувались до станції.',
  'Arrived at {ore} asteroid.': 'Прибули до астероїда ({ore}).',
  'Scan: {n} units, {stab}.': 'Скан: {n} {n|одиниця|одиниці|одиниць}, {stab}.',
  'Scan: {n} units, {stab}, rich vein.': 'Скан: {n} {n|одиниця|одиниці|одиниць}, {stab}, багата жила.',
  '{name} upgraded to level {n}.': '{name}: покращено до рівня {n}.',
  'Broke and empty: the station tops you up with {n} fuel on credit (once per game day).': 'Без грошей і палива: станція заливає {n} палива в борг (раз на ігровий день).',
  '+{n} {ore} ({left} left in rock)': '+{n} {ore} (у скелі лишилось {left})',
  'Hazard: hull -{n}': 'Небезпека: корпус −{n}',
  'Hazard: hull -{n}, 1 unit lost': 'Небезпека: корпус −{n}, втрачено 1 одиницю',
  'Sold {n} units for {cr} cr.': 'Продано {n} {n|одиницю|одиниці|одиниць} за {cr} кр.',
  'Refuelled +{n}.': 'Заправлено +{n}.',
  'Repaired +{n} hull.': 'Відремонтовано +{n} корпусу.',
  'Bought {item}. It is in the ship locker.': 'Куплено: {item}. Лежить у шафці корабля.',
  'You gave {item}.': 'Подаровано: {item}.',
  '(less effect: given recently)': '(слабший ефект: нещодавно вже дарував)',
  'Drone warning: fracture caught in time, no damage.': 'Попередження дрона: тріщину помічено вчасно, пошкоджень немає.',
  '+1 ore from the drone assist.': '+1 руда завдяки дронам.',
  'Rested. Crew energy restored.': 'Відпочили. Енергію екіпажу відновлено.',
  'Arrived in sector {name}.': 'Прибули в сектор {name}.',
  'Towed ({reason}). Lost {n} units, fee {cr} cr.': 'Відбуксировано ({reason}). Втрачено {n} {n|одиницю|одиниці|одиниць}, збір {cr} кр.',
  'Warning: oxygen below 30%.': 'Увага: кисню менше 30%.',
  'Warning: fuel below 20%.': 'Увага: палива менше 20%.',
  'Save file failed its integrity check. Started a new game (old save kept as backup).': 'Сейв не пройшов перевірку цілісності. Почато нову гру (старий сейв збережено як резервну копію).',
  'Save could not be read. Started a new game.': 'Сейв не вдалося прочитати. Почато нову гру.',
  'Finish the fight first.': 'Спершу заверши бій.',
  'Save imported.': 'Сейв імпортовано.', 'New game started.': 'Почато нову гру.',

  // ---- her offline lines (test stub) ----
  'Systems online. Tap an asteroid on the map to plot a course.': 'Системи в мережі. Торкнись астероїда на карті, щоб прокласти курс.',
  'Course plotted. Engines warm.': 'Курс прокладено. Двигуни прогріті.',
  'Leaving the dock. Try not to scratch the paint.': 'Відходимо від доку. Постарайся не подряпати фарбу.',
  'Burn started. I have the helm telemetry.': 'Розгін пішов. Телеметрія керма в мене.',
  'All stop. We are drifting. Where to now?': 'Повна зупинка. Дрейфуємо. Куди тепер?',
  'Engines cut. Just say the word.': 'Двигуни вимкнено. Тільки скажи.',
  'Matching rotation. Drill is ready when you are.': 'Вирівнюю обертання. Бур готовий, коли й ти.',
  'We are on station. Looks solid.': 'Ми на місці. Виглядає надійно.',
  'Clamped on. Your call, miner.': 'Зачепились. Тобі вирішувати, шахтарю.',
  'Sensors are flagging micro-fractures here. Careful with the drill.': 'Сенсори бачать тут мікротріщини. Обережно з буром.',
  'I do not like this rock. Debris field all around it.': 'Не подобається мені ця скеля. Навколо поле уламків.',
  'Crystal signature. If it is real, dinner is on me.': 'Сигнатура кристала. Якщо це правда, вечеря з мене.',
  'Docked. Air smells like recycled coffee again.': 'Пристикувались. Повітря знову пахне переробленою кавою.',
  'Home, sort of. Let us cash in.': 'Майже вдома. Час заробити.',
  'Good cut.': 'Гарний зріз.', 'Steady. Keep going.': 'Рівно. Продовжуй.',
  'Cargo is filling up nicely.': 'Трюм гарно наповнюється.', 'Clean extraction.': 'Чистий видобуток.',
  'Hold is full. One more kilo and we will not lift off.': 'Трюм повний. Ще кілограм — і ми не злетимо.',
  'That rock is spent. Let us find another.': 'Ця скеля вичерпана. Пошукаймо іншу.',
  'Impact! Hull took a hit and we lost a chunk of ore.': 'Удар! Корпус дістав, і ми втратили шматок руди.',
  'Fracture burst. Patching the breach, hold on.': 'Тріщину прорвало. Латаю пробоїну, тримайся.',
  'Look at that number. We make a decent team.': 'Глянь на цю цифру. Ми непогана команда.',
  'Now that is a payday.': 'Оце так зарплатня.',
  'Sold. Prices here are getting soft, by the way.': 'Продано. До речі, ціни тут просідають.',
  'Credits in. Not a fortune, but honest work.': 'Кредити є. Не статок, але чесна робота.',
  'Tanks topped up.': 'Баки повні.', 'Hull patched. Feels better already.': 'Корпус залатано. Вже краще.',
  'Spooling the FTL drive. Hold on to something.': 'Розкручую FTL-двигун. Тримайся за щось.',
  'Jump complete. I always get a little nervous after a jump.': 'Стрибок завершено. Я завжди трохи нервую після стрибка.',
  'New sector. New rocks. New ways to die. Kidding. Mostly.': 'Новий сектор. Нові скелі. Нові способи загинути. Жартую. Здебільшого.',
  'That was too close. Tow drones dragged us in. We lost the cargo.': 'Це було надто близько. Буксирні дрони затягли нас. Вантаж втрачено.',
  'Oxygen is getting low. We should head back soon.': 'Кисень закінчується. Скоро треба повертатись.',
  'For me? ...Okay. Thank you. Really.': 'Це мені? ...Добре. Дякую. Справді.',
  'You did not have to. I am keeping it anyway.': 'Не треба було. Але я все одно залишу.',
  'Drone caught a fracture line. Drill stopped. You are welcome.': 'Дрон помітив лінію тріщини. Бур зупинено. Нема за що.',
  'Quarters. Finally. Wake me if the station explodes.': 'Каюта. Нарешті. Розбуди, якщо станція вибухне.',
  'Okay. Human again. Mostly.': 'Гаразд. Знову людина. Майже.',
  'Fuel is low. Watch the distance to the station.': 'Палива мало. Стеж за відстанню до станції.',
  'Systems restored from backup. Welcome back.': 'Системи відновлено з резервної копії. З поверненням.',
  'Fresh start. New ship smell. Where to first?': 'Новий початок. Запах нового корабля. Куди спершу?',
  'That was close. I am watching the readings.': 'Це було близько. Я стежу за показниками.',

  // ---- panel: travel, rocks, station ----
  'En route to station': 'Курс на станцію', 'En route to asteroid': 'Курс на астероїд',
  'Drilling fast': 'Швидке буріння', 'Drilling carefully': 'Обережне буріння', 'Scanning the rock': 'Сканування скелі',
  'Resting in the station quarters': 'Відпочинок у каюті станції', 'FTL jump to sector {name}': 'FTL-стрибок у сектор {name}',
  '{n}s remaining': 'лишилось {n} с',
  'Stop engines': 'Зупинити двигуни', 'halt here, keep unused fuel': 'стати тут, зберегти невикористане паливо',
  'Station': 'Станція', 'Trade, refuel, repair, jump.': 'Торгівля, заправка, ремонт, стрибок.',
  '{ore} asteroid': 'Астероїд: {ore}',
  '{n} units left': 'лишилось {n}', 'rich vein': 'багата жила', 'not scanned': 'не скановано',
  '{n} cr/unit here': '{n} кр/од. тут', 'hazardous': 'небезпечний', 'looks cracked': 'схоже, з тріщинами',
  'Fly here': 'Летіти сюди', '{n} fuel': '{n} палива', '~{n}s': '~{n} с', 'Cancel': 'Скасувати',
  'Docked. Oxygen refilled. Tap an asteroid on the map to head out.': 'Пристикувались. Кисень поповнено. Торкнись астероїда на карті, щоб вирушити.',
  'Sell cargo': 'Продати вантаж', '+{n} cr': '+{n} кр', 'hold empty': 'трюм порожній',
  'Refuel': 'Заправитись', 'full': 'повний', 'Repair hull': 'Ремонт корпусу', 'intact': 'цілий',
  'FTL jump': 'FTL-стрибок', 'Shop': 'Крамниця', 'gifts and supplies': 'подарунки й припаси',
  'Upgrades': 'Покращення', 'engine, shields, weapon, hold…': 'двигун, щити, зброя, трюм…',
  'Rest in quarters': 'Відпочити в каюті', 'restores {name}': 'відновлює: {name}', 'crew': 'екіпаж',
  'Fitted here, paid in credits. Each system has 3 levels.': 'Встановлюють тут, за кредити. Кожна система має 3 рівні.',
  'max level': 'максимальний рівень',
  'Things you buy go to the ship locker. Give them from Comms.': 'Покупки йдуть у шафку корабля. Дарувати — у вкладці Зв\'язок.',
  'have {n}': 'є {n}',
  'Deeper sectors: richer ore, more hazards.': 'Глибші сектори: багатша руда, більше небезпек.',
  '◀ Inward': '◀ Углиб до дому', 'Outward ▶': 'Назовні ▶', 'home sector': 'домашній сектор',
  'Drifting in open space': 'Дрейф у відкритому космосі',
  'Engines idle. Tap any target on the map to set a new course.': 'Двигуни без роботи. Торкнись будь-якої цілі на карті, щоб задати курс.',
  'Request tow': 'Викликати буксир', 'lose cargo': 'втрата вантажу', 'Return to station': 'Повернутись на станцію',
  'Not scanned: amount, stability and veins unknown': 'Не скановано: кількість, стабільність і жили невідомі',
  '+{n} ore': '+{n} руди', 'risk {p}': 'ризик {p}', 'risk ?': 'ризик ?',
  '{name} refused this risk: overrules her': '{name} відмовилась від цього ризику: це піти проти неї',
  'Scan': 'Сканувати', 'amount, stability, veins': 'кількість, стабільність, жили',
  'Drill carefully': 'Бурити обережно', 'Drill fast': 'Бурити швидко', 'Continue': 'Продовжити',
  'stable': 'стабільна', 'slightly unstable': 'трохи нестабільна', 'unstable': 'нестабільна', 'very unstable': 'дуже нестабільна',

  // ---- items and upgrades ----
  'Station snacks': 'Станційні снеки', 'Real coffee beans': 'Справжня кава в зернах', 'Sci-fi novel datachip': 'Датачип з фантастичним романом',
  'Drone mod kit': 'Набір модів для дронів', 'Vintage vinyl record': 'Вінтажна вінілова платівка',
  'Small energy boost.': 'Трохи енергії.', 'Good coffee. Energy up.': 'Добра кава. Більше енергії.',
  'Something to read in downtime.': 'Що почитати на відпочинку.', 'Toys for her drones.': 'Іграшки для її дронів.',
  'Rare record. She would love it.': 'Рідкісна платівка. Їй би сподобалась.',
  'Engine': 'Двигун', 'Shields': 'Щити', 'Weapon': 'Зброя', 'Hull armor': 'Броня корпусу', 'Cargo hold': 'Трюм', 'Drill': 'Бур', 'Scanner': 'Сканер',
  '+15% speed, −10% fuel per flight, +1 engine in fights': '+15% швидкості, −10% палива на політ, +1 двигун у бою',
  '+5 shield in fights': '+5 щита в бою', 'a stronger gun: 9 / 10 / 12 damage': 'сильніша гармата: 9 / 10 / 12 шкоди',
  '+20 max hull': '+20 до макс. корпусу', '+10 cargo space': '+10 місця в трюмі',
  '−12% drill time; level 3: +1 ore per cycle': '−12% часу буріння; рівень 3: +1 руда за цикл',
  'level 1: −25% scan time; level 2: no fuel; level 3: scans each rock on arrival': 'рівень 1: −25% часу скану; рівень 2: без палива; рівень 3: сканує кожну скелю по прибуттю',

  // ---- ship tab ----
  'Ore': 'Руда', 'In hold': 'У трюмі', 'Price here': 'Ціна тут',
  'Prices drop when you sell a lot of one ore and recover over time.': 'Ціни падають, коли продаєш багато однієї руди, і з часом відновлюються.',
  'Hold capacity': 'Місткість трюму', 'Max hull': 'Макс. корпус',
  'Upgrades are fitted at a station (Upgrades).': 'Покращення встановлюють на станції (Покращення).',
  'Log': 'Журнал', 'Time played (game)': 'Зіграно (ігровий час)', '{n} min': '{n} хв', 'Trips': 'Рейси',
  'Ore mined': 'Видобуто руди', 'Credits earned': 'Зароблено кредитів', 'Tows': 'Буксирування',
  'Crew': 'Екіпаж', 'Energy': 'Енергія', 'Stress': 'Стрес', 'Help in the field': 'Допомога в роботі',
  'Hazard damage risk': 'Ризик шкоди від небезпек', 'Extra ore from drones': 'Додаткова руда від дронів',
  '{n}% per drill': '{n}% за буріння', 'needs 60% help': 'потрібно 60% допомоги',
  'Her help grows with trust and energy and drops with stress. Rest and gifts help; hazards and tows hurt.': 'Її допомога росте з довірою та енергією і падає від стресу. Відпочинок і подарунки допомагають; небезпеки й буксир шкодять.',
  'Ship locker: {list}': 'Шафка корабля: {list}', 'empty': 'порожньо',

  // ---- settings: save, language ----
  'Save': 'Збереження',
  'The game autosaves after every action. Export a save file to back it up or move it between PC and phone.': 'Гра зберігається після кожної дії. Експортуй файл сейву, щоб мати копію або перенести гру між ПК і телефоном.',
  'Export save file': 'Експортувати сейв', 'downloads .sdsave': 'завантажує .sdsave', 'Import save file': 'Імпортувати сейв', 'pick a .sdsave': 'вибери .sdsave',
  'Backup option: copy and paste as text': 'Запасний варіант: скопіювати й вставити текстом',
  'Show save text': 'Показати текст сейву', 'Load from text': 'Завантажити з тексту',
  'Save text appears here. Paste a save here to load it.': 'Тут з\'явиться текст сейву. Встав сюди сейв, щоб завантажити.',
  'New game': 'Нова гра', 'Wipes the current save.': 'Стирає поточний сейв.', 'Start new game': 'Почати нову гру',
  'build {b}': 'збірка {b}',
  'Tap again to confirm. This cannot be undone.': 'Торкнись ще раз для підтвердження. Це не можна скасувати.',
  'Saved as {name}': 'Збережено як {name}', 'That file is too large to be a save.': 'Цей файл завеликий для сейву.',
  'That save failed its integrity check.': 'Цей сейв не пройшов перевірку цілісності.',
  'That save is from an incompatible version.': 'Цей сейв з несумісної версії.',
  'That does not look like a SpaceDream save.': 'Це не схоже на сейв SpaceDream.',
  'Language': 'Мова',
  'Interface language. The game is written in English; parts without a translation stay in English.': 'Мова інтерфейсу. Гра написана англійською; те, що ще не перекладено, лишається англійською.',

  // ---- combat screen ----
  'Turn {a}/{b}': 'Хід {a}/{b}', 'Your ship': 'Твій корабель', 'best at {band}': 'найкраще: {band}',
  'far': 'далеко', 'mid': 'середньо', 'close': 'близько',
  'mining laser': 'гірничий лазер', 'pulse laser': 'імпульсний лазер', 'heavy laser': 'важкий лазер', 'plasma lance': 'плазмовий спис',
  '⚠ Next: {intent}': '⚠ Далі: {intent}',
  'Power {a}/{b}': 'Енергія {a}/{b}', 'free to move, works from your next action': 'перерозподіл безкоштовний, діє з наступної дії',
  'Weapons': 'Зброя', 'Engines': 'Двигуни',
  'damage ×{x}': 'шкода ×{x}', '+{n} shield a turn': '+{n} щита за хід', 'move/run {x}%': 'маневр/втеча {x}%',
  'Already off.': 'Вже вимкнено.', 'That system is at full power.': 'Ця система вже на повній потужності.',
  'No free power: take some from another system first.': 'Немає вільної енергії: спершу забери з іншої системи.',
  '{name} this turn ({p} to work):': '{name} цього ходу (шанс {p}):', 'her idea': 'її ідея',
  'Auto': 'Авто', 'let the ship fight the rest': 'корабель довоює сам',
  'Victory': 'Перемога', 'They ran': 'Вони втекли', 'Escaped': 'Втекли', 'Boarded': 'Абордаж', 'Ships pulled apart': 'Кораблі розійшлися', 'Fight over': 'Бій закінчено',
  'Fight log ({n})': 'Журнал бою ({n})', 'Return to map': 'Повернутись до карти',
  '{name} insists on this': '{name} наполягає на цьому', '{name} would choose this': '{name} обрала б це',

  // ---- comms: her card, chat ----
  'Character': 'Персонаж', 'Memory': 'Пам\'ять', 'Report': 'Звіт',
  'real numbers since the last report, and what she makes of them': 'реальні цифри від минулого звіту і що вона про них думає',
  'Say something to {name}…': 'Скажи щось {name}…',
  'Mood: {mood}': 'Настрій: {mood}',
  'calm': 'спокійна', 'happy': 'щаслива', 'playful': 'грайлива', 'focused': 'зосереджена', 'excited': 'схвильована',
  'tender': 'ніжна', 'worried': 'стривожена', 'annoyed': 'роздратована', 'sad': 'сумна', 'tired': 'втомлена',
  'acquaintances': 'знайомі', 'friends': 'друзі', 'devoted': 'віддані',
  'stage|acquaintances': 'знайомі', 'stage|friends': 'друзі', 'stage|close': 'близькі', 'stage|devoted': 'віддані',
  'Trust': 'Довіра', 'Affinity': 'Симпатія', 'Intimacy': 'Близькість',
  'Injured in a fight': 'Поранена в бою', 'energy stays at 50 or less': 'енергія не вище 50', '~{n} min of play': '~{n} хв гри',
  'Give from the ship locker:': 'Подарувати зі шафки корабля:', '{item} ×{n}': '{item} ×{n}',
  'No gifts aboard. Station → Shop.': 'Подарунків на борту немає. Станція → Крамниця.',
  '{name} wants: {list}': '{name} хоче: {list}', '{w} (asked)': '{w} (просила)', '{w} (insists)': '{w} (наполягає)', '~{n} min': '~{n} хв',
  'You promised: {list}': 'Твої обіцянки: {list}',
  'Refused: {what}': 'Відмовила: {what}',
  'drilling a cracked rock now overrules her: no drone cover, trust drops': 'бурити тріснуту скелю зараз — піти проти неї: без прикриття дронів, довіра падає',
  'Feels pushed: {list}': 'Відчуває тиск: {list}', 'cools down with time on missions or rest': 'минає з часом у рейсах або на відпочинку',
  'Today: trust {a}/{c}': 'Сьогодні: довіра {a}/{c}', 'affinity {a}/{c}': 'симпатія {a}/{c}', 'intimacy {a}/{c}': 'близькість {a}/{c}',
  'resets in ~{n} min of play': 'скинеться через ~{n} хв гри',
  'resets in ~{n} min of play (game time moves only on missions)': 'скинеться через ~{n} хв гри (ігровий час іде тільки в рейсах)',
  'Older conversations are kept in long-term memory ({n} summaries, see Memory).': 'Старі розмови зберігаються в довгій пам\'яті ({n} підсумків, див. Пам\'ять).',
  'Say hi to {name}. She sees the ship\'s state and remembers what you talk about.': 'Привітайся з {name}. Вона бачить стан корабля і пам\'ятає, про що ви говорите.',
  '{name} suggests: {what}': '{name} радить: {what}',
  'head back to the station': 'повернутись на станцію', 'refuel': 'заправитись', 'repair the hull': 'відремонтувати корпус',
  'sell the cargo': 'продати вантаж', 'stay away from cracked rocks': 'триматись подалі від тріснутих скель', 'explore further out': 'розвідати далі', 'take a break': 'відпочити',
  'Daily AI spending limit reached. Raise it in Settings or switch to the test stub.': 'Денний ліміт витрат на ШІ вичерпано. Підніми його в Налаштуваннях або перемкнись на тестову заглушку.',
  'Daily AI spending limit reached.': 'Денний ліміт витрат на ШІ вичерпано.',
  'No reply: {e}': 'Немає відповіді: {e}', 'No report: {e}': 'Немає звіту: {e}', 'Comms down: {e}': 'Зв\'язок впав: {e}',
  'Memory upkeep failed: {e}': 'Не вдалося оновити пам\'ять: {e}',
  'Reply cut off: hit the {limit}-token limit ({out} output tokens, {r} of them hidden reasoning); shown up to the last full sentence.': 'Відповідь обрізано: досягнуто ліміту {limit} токенів ({out} на виході, з них {r} прихованих міркувань); показано до останнього повного речення.',
  'last reply: {a}/{b} tokens, {r} reasoning, end: {f}': 'остання відповідь: {a}/{b} токенів, {r} міркувань, кінець: {f}',
  'check: {n} tokens': 'перевірка: {n} токенів',
  'OpenRouter': 'OpenRouter', 'no model set': 'модель не задана', 'today ${a} of ${b}': 'сьогодні ${a} з ${b}',
  'Test stub (free, canned replies). Connect a real AI in Settings.': 'Тестова заглушка (безкоштовно, готові відповіді). Підключи справжній ШІ в Налаштуваннях.',

  // ---- character editor ----
  'Fields work like Kindroid. Everything is saved inside your game save.': 'Поля працюють як у Kindroid. Усе зберігається всередині сейву гри.',
  'Paste from Kindroid': 'Вставити з Kindroid',
  'Paste text with headings like "Backstory:", "Key Memories:", "Response Directive:", "Example Message:".': 'Встав текст із заголовками на кшталт "Backstory:", "Key Memories:", "Response Directive:", "Example Message:".',
  'Fill fields from text': 'Заповнити поля з тексту', 'Name': 'Ім\'я', 'Age (18+)': 'Вік (18+)', 'Role aboard': 'Роль на борту',
  'Appearance (avatar description)': 'Зовнішність (опис аватара)', 'Backstory': 'Передісторія',
  'Key memories (always remembered)': 'Ключові спогади (пам\'ятає завжди)', 'Response directive': 'Директива відповідей',
  'Example message': 'Приклад повідомлення', 'Who you are (player persona)': 'Хто ти (персонаж гравця)',
  'Sarcasm:': 'Сарказм:', 'Openness:': 'Відкритість:', 'Jealousy:': 'Ревнивість:',
  'Initiative (0 = follows your lead, 10 = acts first):': 'Ініціатива (0 = йде за тобою, 10 = діє першою):',
  'Interests → personal wants (one per line: hook — why). Hooks: {list}': 'Інтереси → особисті бажання (по одному в рядку: хук — чому). Хуки: {list}',
  'ore:crystal — for her drone prototype': 'ore:crystal — для її прототипу дрона',
  'Suggest from the character sheet': 'Підказати з опису персонажа',
  'Relationship stage (saving a new stage sets trust, affinity and intimacy right away; clearing memory returns to it)': 'Стадія стосунків (нова стадія одразу задає довіру, симпатію й близькість; очищення пам\'яті повертає до неї)',
  'Save character': 'Зберегти персонажа', 'Back to chat': 'Назад до чату', 'Load default character (Lyra)': 'Завантажити стандартного персонажа (Ліра)',
  'Lyra loaded into the form. Tap Save to keep her.': 'Ліру завантажено у форму. Натисни «Зберегти», щоб залишити.',
  'Filled {n} field(s). Check them and tap Save.': 'Заповнено полів: {n}. Перевір і натисни «Зберегти».',
  'No known headings found in the text.': 'У тексті не знайдено відомих заголовків.',
  'Suggested from the sheet. Check them and tap Save.': 'Підказано з опису. Перевір і натисни «Зберегти».',
  'Nothing fitting found in the sheet.': 'В описі нічого підхожого не знайдено.',
  'Could not read interests: {e}': 'Не вдалося прочитати інтереси: {e}',
  'Key memories contain content that is not allowed.': 'Ключові спогади містять заборонений вміст.',
  'Saved.': 'Збережено.', 'Not allowed.': 'Заборонено.',

  // ---- memory screen ----
  'Everything here is part of your game save ({kb} KB). Older layers are smaller summaries of newer ones.': 'Усе тут — частина сейву гри ({kb} КБ). Старіші шари — стисліші підсумки новіших.',
  'Key memories': 'Ключові спогади', 'Always included. Edit freely.': 'Додаються завжди. Редагуй вільно.', 'Save key memories': 'Зберегти ключові спогади',
  'Journal': 'Журнал', 'Entries are recalled when one of their keywords comes up in the chat or in ship events.': 'Записи згадуються, коли одне з їхніх ключових слів трапляється в чаті або в подіях корабля.',
  'Keywords (comma separated)': 'Ключові слова (через кому)', 'mars, red planet': 'марс, червона планета', 'Entry': 'Запис', 'Add journal entry': 'Додати запис',
  'Learned facts': 'Вивчені факти', '{name} extracts these from your talks. Pinned facts are always remembered.': '{name} бере їх з ваших розмов. Закріплені факти пам\'ятаються завжди.',
  'Add a fact by hand': 'Додати факт вручну', 'Add': 'Додати', 'Long-term summaries': 'Довгострокові підсумки', 'Recent messages': 'Останні повідомлення',
  '{n} messages kept word for word.': '{n} {n|повідомлення|повідомлення|повідомлень} збережено дослівно.',
  'Tap again to clear everything': 'Торкнись ще раз, щоб стерти все', 'Clear chat and all memory': 'Очистити чат і всю пам\'ять',
  'relationship goes back to the chosen stage': 'стосунки повертаються до вибраної стадії',
  'No entries yet.': 'Записів ще немає.', 'None yet. They appear automatically as you talk.': 'Поки немає. З\'являться самі, коли спілкуватиметесь.',
  'None yet. Old messages are folded into summaries automatically.': 'Поки немає. Старі повідомлення автоматично згортаються в підсумки.',
  'off': 'вимк.', 'Turn on': 'Увімкнути', 'Turn off': 'Вимкнути', 'Delete': 'Видалити', 'Pin': 'Закріпити', 'Unpin': 'Відкріпити',
  'level {n}': 'рівень {n}', '{n} messages': '{n} {n|повідомлення|повідомлення|повідомлень}',

  // ---- AI settings ----
  'Companion AI': 'ШІ компаньйона', 'Provider': 'Провайдер', 'Test stub (free, offline, canned)': 'Тестова заглушка (безкоштовно, офлайн, готові відповіді)',
  'KoboldCpp (local PC)': 'KoboldCpp (локальний ПК)', 'OpenRouter API key': 'API-ключ OpenRouter', 'Show': 'Показати', 'Hide': 'Сховати',
  'Stored only on this device. Never included in save files.': 'Зберігається лише на цьому пристрої. Ніколи не потрапляє в сейв.',
  'Model': 'Модель', 'pick from the list or type a model id': 'вибери зі списку або введи id моделі',
  'Price: ${a} in / ${b} out per 1M tokens': 'Ціна: ${a} вхід / ${b} вихід за 1M токенів', 'context {n}': 'контекст {n}',
  'Reload model list ({n})': 'Оновити список моделей ({n})', 'Load model list': 'Завантажити список моделей',
  'Daily spending limit, USD': 'Денний ліміт витрат, USD', 'Spent today: ${n}': 'Витрачено сьогодні: ${n}',
  'KoboldCpp address': 'Адреса KoboldCpp',
  'Works when the game runs on the same PC as KoboldCpp, or on a phone in the same Wi-Fi with the PC\'s address.': 'Працює, коли гра запущена на тому ж ПК, що й KoboldCpp, або на телефоні в тій самій Wi-Fi мережі з адресою ПК.',
  'Conversation language': 'Мова розмови', 'Other…': 'Інша…', 'Language name in English, e.g. Polish': 'Назва мови англійською, напр. Polish',
  'Let her react to big events on her own (costs a little)': 'Хай сама реагує на великі події (коштує трохи)',
  'Show dice rolls in chat (🎲 line when she decides on your attempt)': 'Показувати кидки кубика в чаті (рядок 🎲, коли вона вирішує щодо твоєї спроби)',
  'Adult content (18+)': 'Контент для дорослих (18+)',
  'All characters are adults. Minors, bestiality, incest, non-consent and real people are always blocked, in any mode.': 'Усі персонажі повнолітні. Неповнолітні, зоофілія, інцест, примус і реальні люди заблоковані завжди, у будь-якому режимі.',
  'Save AI settings': 'Зберегти налаштування ШІ', 'Test connection': 'Перевірити з\'єднання',
  'Adult content: tap Save again to confirm you are 18 or older.': 'Контент для дорослих: натисни «Зберегти» ще раз, щоб підтвердити, що тобі 18+.',
  'Testing…': 'Перевіряю…', 'Connected. The model answered: {x}': 'З\'єднано. Модель відповіла: {x}', 'Failed: {e}': 'Помилка: {e}',
  'Loading models…': 'Завантажую моделі…',
  'Loaded {n} models, cheapest first. Start typing in the Model field to search.': 'Завантажено моделей: {n}, спершу найдешевші. Почни вводити в полі «Модель», щоб шукати.',
  'Could not load models: {e}': 'Не вдалося завантажити моделі: {e}',
});

// ---- the game's own messages (src/logic.js) ----
I18N.add('uk', {
  // relationship words and notes
  'trust': 'довіра', 'affinity': 'симпатія', 'intimacy': 'близькість',
  'trust {#d}': 'довіра {d}', 'affinity {#d}': 'симпатія {d}', 'intimacy {#d}': 'близькість {d}',
  '{keys}: daily limit reached': '{keys}: денний ліміт вичерпано',
  'Relationship: {ch} ({why})': 'Стосунки: {ch} ({why})',
  'Relationship: no change, {keys}: daily limit reached ({why})': 'Стосунки: без змін, {keys}: денний ліміт вичерпано ({why})',
  'trust {#d} ({why})': 'довіра {d} ({why})', 'affinity {#d} ({why})': 'симпатія {d} ({why})', 'intimacy {#d} ({why})': 'близькість {d} ({why})',
  'trust {#a}, affinity {#b} ({why})': 'довіра {a}, симпатія {b} ({why})', 'affinity {#a}, intimacy {#b} ({why})': 'симпатія {a}, близькість {b} ({why})',
  'affinity {#a}, trust {#b} ({why})': 'симпатія {a}, довіра {b} ({why})', 'trust {#a}, intimacy {#b} ({why})': 'довіра {a}, близькість {b} ({why})',
  'how the talk went': 'як пройшла розмова', 'a good run together': 'вдалий рейс разом',
  'you relied on her drones and they saved the ship': 'її дрони врятували корабель',
  'a new sector, explored together': 'новий сектор, досліджений разом', 'downtime together': 'відпочинок разом',
  'downtime together, just the two of you': 'відпочинок разом, лише ви двоє', 'the ship got hit': 'корабель дістав удару',
  'we ended up towed back': 'нас відбуксирували назад', 'you appreciated what she did': 'вдячність за її роботу',
  'you took her advice and said so': 'її пораду прийнято, і це сказано вголос', 'gift: {item}': 'подарунок: {item}',
  'we fought our way out together': 'ми разом пробились', 'we helped someone together': 'ми разом комусь допомогли',
  '{name} wanted: {opt}': '{name} хотіла: {opt}',
  'intimacy: {w}': 'близькість: {w}', 'comfort: {w}': 'втіха: {w}', 'persuade: {w}': 'переконання: {w}', 'request: {w}': 'прохання: {w}', 'risk: {w}': 'ризик: {w}',
  'success': 'успіх', 'critical success': 'критичний успіх', 'critical fail': 'критичний провал', 'not now': 'не зараз',
  'refused': 'відмова', 'refused (too early)': 'відмова (зарано)',
  'strangers': 'незнайомці', 'stage|strangers': 'незнайомці',
  '{name} and you: {a@stage} → {b@stage}': '{name} і ти: {a} → {b}',
  '{a@stage} → {b@stage}': '{a} → {b}',
  'stage {s@stage}': 'стадія {s}', 'stage {a@stage} → {b@stage}': 'стадія {a} → {b}',

  // dice line: 🎲 Intimacy (compliment): 9 − 2 (relationship) + 1 (mood) = 8 vs 8 — success · intimacy +1
  '🎲 {what}: {calc} vs {#dc} — {word}': '🎲 {what}: {calc} проти {dc} — {word}',
  '🎲 {what}: too early for this ({s@stage}) — refused': '🎲 {what}: зарано для цього ({s}) — відмова',
  'Intimacy ({g})': 'Близькість ({g})', 'Comfort ({g})': 'Втіха ({g})', 'Persuade ({g})': 'Переконання ({g})', 'Request ({g})': 'Прохання ({g})', 'Risk ({g})': 'Ризик ({g})',
  '@@(relationship)': '(стосунки)', '@@(stage)': '(стадія)', '@@(mood)': '(настрій)', '@@(gift)': '(подарунок)', '@@(repeat)': '(повтор)',
  '@@(pushing)': '(тиск)', '@@(trouble)': '(неприємності)', '@@(stress)': '(стрес)', '@@(energy)': '(енергія)',
  'compliment': 'комплімент', 'kiss': 'поцілунок', 'hug': 'обійми', 'flirt': 'флірт', 'confession': 'зізнання', 'date': 'побачення',
  'hold hands': 'тримати за руку', 'touch': 'дотик', 'sex': 'секс', 'say something seductive': 'сказати щось спокусливе',
  'cheer up': 'підбадьорити', 'change mind': 'передумати', 'favour': 'послуга', 'fly to hazard': 'летіти в небезпеку', 'stay late': 'лишитися довше',

  // her wishes and your promises
  '{name} wants: {w}': '{name} хоче: {w}', '{name} is still waiting for: {w}': '{name} досі чекає: {w}',
  '{name} insists on: {w}': '{name} наполягає: {w}', '{name} feels ignored about: {w}': '{name} почувається проігнорованою: {w}',
  'Done: {w}': 'Виконано: {w}', 'Said no: {w}': 'Відмовлено: {w}',
  'rest': 'відпочинок', 'some quiet': 'трохи тиші', 'your attention': 'твоя увага', 'time together': 'час разом', 'a date': 'побачення',
  'a new sector': 'новий сектор', 'a gift': 'подарунок', 'a deep sector': 'глибокий сектор', 'a risky rock': 'ризикована скеля',
  '{ore} ×{#n}': '{ore} ×{n}', '{ore} ×{#n} ({#a}/{#b})': '{ore} ×{n} ({a}/{b})', 'a mining run ({#a}/{#b})': 'рейс по руду ({a}/{b})',
  'a gift: music': 'подарунок: музика', 'a gift: books': 'подарунок: книжки', 'a gift: tech': 'подарунок: техніка', 'a gift: food': 'подарунок: щось смачне',
  'Promise noted: {p}': 'Обіцянку записано: {p}', 'Promise kept: {p}': 'Обіцянку виконано: {p}', 'Promise broken: {p}': 'Обіцянку порушено: {p}',
  'downtime together at the station': 'відпочинок разом на станції', 'a gift for her': 'подарунок для неї',
  'a gift: something with music': 'подарунок: щось музичне', 'a gift: a book': 'подарунок: книжка', 'a gift: some tech': 'подарунок: якась техніка',
  'a gift: something to eat or drink': 'подарунок: щось поїсти чи випити',
  '{ore} ore ({#n} units)': '{ore}, руда ({n} од.)', '{ore} ore ({#n} units) {#a}/{#b}': '{ore}, руда ({n} од.) {a}/{b}',
  'a trip to a new sector': 'політ у новий сектор', 'a trip to a deeper sector': 'політ у глибший сектор',
  'a proper mining run ({#n} units)': 'справжній рейс по руду ({n} од.)', 'a proper mining run ({#n} units) {#a}/{#b}': 'справжній рейс по руду ({n} од.) {a}/{b}',
  'You overruled {name}: no drone cover': '{name}: рішення всупереч її відмові, без прикриття дронів', '{name} warned you': '{name} попереджала',
  'You gave {name}: {item}.': 'Подарунок для {name}: {item}.', 'You gave {name}: {item} — what she asked for.': 'Подарунок для {name}: {item} — саме те, що вона просила.',
  'You gave {name}: {item} (again).': 'Подарунок для {name}: {item} (знову).',
  '{g} ×{#n}': '{g} ×{n}',

  // encounters
  'Pirates': 'Пірати', 'Distress signal': 'Сигнал лиха', 'Drifting wreck': 'Покинутий уламок', 'Meteor stream': 'Метеорний потік',
  'Encounter: {*desc}': 'Зустріч: {desc}', 'Scan: {*desc}': 'Скан: {desc}', 'Encounter over: {c}.': 'Зустріч завершено: {c}.',
  '{name} would choose: {opt}.': '{name} обрала б: {opt}.', '{name} would choose: {opt} (insists).': '{name} обрала б: {opt} (наполягає).',
  'A {foe} cuts across our course and demands cargo ({traits}).': '{foe} перетинає нам курс і вимагає вантаж ({traits}).',
  'Pirate raider': 'Піратський рейдер', 'Pirate brute': 'Піратський громило', 'Pirate gunship': 'Піратська канонерка', 'Scavenger': 'Мародер',
  'a weak scavenger': 'слабкий мародер', 'fast': 'швидкий', 'breaks off when hurt': 'тікає, коли поранений', 'wants to close in and ram': 'прагне зблизитись і таранити',
  'missiles from afar': 'ракети здалеку', 'charges heavy volleys': 'заряджає важкі залпи', 'armed': 'озброєний',
  'The distress signal is a lure: a pirate ship hides behind the wreck.': 'Сигнал лиха — приманка: за уламком ховається піратський корабель.',
  'The distress signal is real: a damaged hauler with a stranded crew.': 'Сигнал лиха справжній: пошкоджений вантажник із застряглим екіпажем.',
  'A distress signal: a damaged ship asks for help.': 'Сигнал лиха: пошкоджений корабель просить допомоги.',
  'A drifting wreck, dark and silent.': 'Покинутий уламок, темний і мовчазний.', 'There may be something worth salvaging.': 'Там може знайтися щось цінне.',
  'A meteor stream crosses our course.': 'Метеорний потік перетинає наш курс.',
  'Run': 'Тікати', 'Pay them off': 'Відкупитися', 'Negotiate': 'Домовитися', 'Fight': 'Битися', 'Help them': 'Допомогти', 'Scan first': 'Спершу просканувати',
  'Fly past': 'Пролетіти повз', 'Search it': 'Обшукати', 'Leave it': 'Залишити', 'Go around': 'Обійти', 'Push through': 'Пройти напролом',
  '−{#n} fuel; if it fails, a fight at close range': '−{n} палива; якщо не вийде — бій на близькій дистанції',
  '−{#n} units of cargo': '−{n} од. вантажу', '−{#n} credits': '−{n} кр', 'dice; if it fails, a fight': 'кубик; якщо не вийде — бій',
  'hull damage; win: loot; lose ~{#p}: boarded, cargo and credits, {name} gets hurt; otherwise both ships pull apart': 'шкода корпусу; перемога: здобич; поразка ~{p}: абордаж, вантаж і кредити, {name} поранена; інакше кораблі розходяться',
  'hull damage; win: loot; lose ~{#p}: boarded, cargo and credits, ; otherwise both ships pull apart': 'шкода корпусу; перемога: здобич; поразка ~{p}: абордаж, вантаж і кредити; інакше кораблі розходяться',
  'time, −{#a} fuel, −{#b} oxygen; it IS a trap: a fight': 'час, −{a} палива, −{b} кисню; це ТОЧНО пастка: бій',
  'time, −{#a} fuel, −{#b} oxygen; safe': 'час, −{a} палива, −{b} кисню; безпечно',
  'time, −{#a} fuel, −{#b} oxygen; trap risk ~{#p}': 'час, −{a} палива, −{b} кисню; ризик пастки ~{p}',
  '−{#n} fuel; shows whether it is a trap': '−{n} палива; покаже, чи це пастка', 'nothing': 'нічого',
  '−{#n} fuel; fail: hull damage': '−{n} палива; невдача: шкода корпусу', '−{#n} fuel': '−{n} палива', 'fail: hull damage': 'невдача: шкода корпусу',
  'Not enough fuel to run.': 'Замало палива, щоб тікати.', 'Nothing to pay them with.': 'Нема чим заплатити.', 'Not enough fuel.': 'Замало палива.',
  'Not enough fuel to go around.': 'Замало палива, щоб обійти.',
  'You burn hard and leave them behind.': 'Повний газ — і вони позаду.', 'They catch you: a fight at close range.': 'Вони наздоганяють: бій на близькій дистанції.',
  'You hand over {#n} units of cargo.': 'Віддаєш {n} {n|одиницю|одиниці|одиниць} вантажу.', 'They let you go.': 'Вони відпускають.',
  'You pay {#n} credits.': 'Платиш {n} {n|кредит|кредити|кредитів}.',
  'You talk them down, {name} backing you up.': 'Вдається їх умовити, {name} підтримує.', 'You talk them down.': 'Вдається їх умовити.', 'They let you pass.': 'Вони пропускають.',
  'Talks fail.': 'Перемовини провалились.', 'They open fire.': 'Вони відкривають вогонь.',
  'It was a trap: pirates jump you at close range.': 'Це була пастка: пірати нападають з близької дистанції.',
  'You help the stranded crew.': 'Допомагаєш екіпажу, що застряг.', 'They pay {#n} credits.': 'Вони платять {n} {n|кредит|кредити|кредитів}.',
  'You fly past the signal.': 'Пролітаєш повз сигнал.',
  "{name}'s drones find salvage: +{#n} credits.": '{name} та її дрони знаходять здобич: +{n} кр.', 'You find salvage: +{#n} credits.': 'Знаходиш здобич: +{n} кр.',
  'Something in the wreck gives way: hull −{#n}.': 'Щось в уламку обвалюється: корпус −{n}.', 'You leave the wreck to the dark.': 'Лишаєш уламок темряві.',
  'You swing wide around the stream.': 'Обходиш потік широкою дугою.', 'You thread the stream without a scratch.': 'Проходиш крізь потік без жодної подряпини.',
  'Rocks hammer the hull: −{#n}.': 'Каміння гатить по корпусу: −{n}.',
  '{name} wanted: {opt}.': '{name} хотіла: {opt}.', '{name} wanted: {opt}. affinity {#d}': '{name} хотіла: {opt}. симпатія {d}',
  'You won.': 'Перемога.', 'Salvage: +{#n} credits.': 'Здобич: +{n} кр.', 'They ran.': 'Вони втекли.',
  'You pick up +{#n} credits of scrap.': 'Підбираєш брухту на +{n} кр.',
  'We fought our way out together (trust: daily limit reached).': 'Ми разом пробились (довіра: денний ліміт вичерпано).',
  'We helped someone together (trust: daily limit reached).': 'Ми разом комусь допомогли (довіра: денний ліміт вичерпано).',
  'You got away.': 'Вдалося втекти.', 'Both ships pull apart.': 'Кораблі розходяться.', 'Nobody wins, nobody loses cargo.': 'Ніхто не виграв, вантаж ніхто не втратив.',
  'Boarded: they took {#a} units of cargo and {#b} credits.': 'Абордаж: забрали {a} {a|одиницю|одиниці|одиниць} вантажу і {b} {b|кредит|кредити|кредитів}.',
  '{name} is hurt: her energy stays low for a while.': '{name} поранена: її енергія якийсь час лишатиметься низькою.',

  // combat screen and log
  'Attack': 'Атака', 'Close in': 'Зблизитись', 'Back off': 'Відійти', 'Evade': 'Ухилитись', 'Repair': 'Ремонт', 'Jam': 'Глушіння', 'Drones': 'Дрони',
  'gun cooling': 'гармата охолоджується', 'no power': 'без енергії', '{#n} dmg': '{n} шкоди',
  'their hit chance ×{#x}': 'їхній шанс влучити ×{x}', 'their hit ×{#x}': 'їхні влучання ×{x}', '+{#n} shield': '+{n} щита', '+{#n} hull': '+{n} корпусу',
  'next hit ×{#x}, crit +{#p}': 'наступне влучання ×{x}, крит +{p}', 'she may refuse at close range': 'на близькій дистанції може відмовитись',
  'The gun is cooling.': 'Гармата охолоджується.', 'No power to weapons.': 'Зброя без енергії.',
  'Already at close range.': 'Вже на близькій дистанції.', 'Already at far range.': 'Вже на далекій дистанції.',
  'Not fitted.': 'Не встановлено.', 'Ready in {#n} turn.': 'Буде готово через {n} хід.', 'Ready in {#n} turns.': 'Буде готово через {n} {n|хід|ходи|ходів}.',
  'Used up for this fight.': 'Вичерпано на цей бій.', 'Close range only.': 'Тільки на близькій дистанції.',
  'Brace': 'Тримати удар', 'Afterburner': 'Форсаж', 'Overcharge shields': 'Перезарядити щити', 'Aimed shot': 'Прицільний постріл', 'Overload': 'Перевантаження',
  'Emergency patch': 'Аварійна латка', 'Drill ram': 'Таран буром', 'Analyze': 'Аналіз',
  '−40% damage this turn': '−40% шкоди цього ходу', 'sure move + evade': 'гарантований маневр + ухилення', '+10 shield now': '+10 щита зараз',
  '+50% damage, harder to hit': '+50% шкоди, важче влучити', 'double damage; the gun cools next turn': 'подвійна шкода; гармата охолоне наступного ходу',
  'close range: 20 damage, 5 to you': 'близька дистанція: 20 шкоди, 5 тобі', 'her next scan finds a deeper weak spot (×2)': 'її наступний скан знайде глибше вразливе місце (×2)',
  '{#n} left': 'лишилось {n}', 'gun cools': 'гармата охолоне',
  'autocannon': 'автогармата', 'heavy cannon': 'важка гармата', 'missiles': 'ракети',
  'They aim their {w}.': 'Вони наводять зброю: {w}.', 'They aim their {w} ({#d} damage, {#p} to hit).': 'Вони наводять зброю: {w} ({d} шкоди, влучання {p}).',
  'They are charging something big: next turn a heavy hit.': 'Вони заряджають щось велике: наступного ходу важкий удар.',
  'Heavy shot incoming!': 'Летить важкий постріл!', 'Heavy shot incoming ({#d} damage, {#p} to hit)!': 'Летить важкий постріл ({d} шкоди, влучання {p})!',
  'They try to move to far range.': 'Вони пробують відійти на далеку дистанцію.', 'They try to move to mid range.': 'Вони пробують перейти на середню дистанцію.',
  'They try to move to close range.': 'Вони пробують підійти на близьку дистанцію.', 'They try to move to another range.': 'Вони пробують змінити дистанцію.',
  'They line up to ram you!': 'Вони заходять на таран!', 'They line up to ram you ({#d} damage, {#p} to hit)!': 'Вони заходять на таран ({d} шкоди, влучання {p})!',
  'They are trying to break off and run — hit them now or they get away.': 'Вони намагаються вийти з бою — бий зараз, або вони втечуть.',
  '{name} refuses to go out on the hull at close range.': '{name} відмовляється виходити на корпус на близькій дистанції.',
  '{name} scans them and marks a weak spot.': '{name} сканує їх і позначає вразливе місце.', '{name} scans them and marks a deep weak spot.': '{name} сканує їх і позначає глибоке вразливе місце.',
  '{name} patches the hull (+{#n}).': '{name} латає корпус (+{n}).', '{name} jams their targeting.': '{name} глушить їхнє наведення.',
  "{name}'s drones hit them ({#n}).": '{name} б\'є по них дронами ({n}).',
  '{name} tries to scan them, but it does not work.': '{name} пробує їх просканувати, але не виходить.',
  '{name} tries to patch the hull, but it does not work.': '{name} пробує залатати корпус, але не виходить.',
  '{name} tries to jam them, but it does not work.': '{name} пробує їх заглушити, але не виходить.',
  '{name} tries to send the drones, but it does not work.': '{name} пробує запустити дронів, але не виходить.',
  '{name} sees an opening: the drones strike again ({#n}).': '{name} бачить шанс: дрони б\'ють ще раз ({n}).',
  'No power to weapons: the gun stays silent.': 'Зброя без енергії: гармата мовчить.',
  'miss': 'промах', 'critical hit ({#n})': 'критичне влучання ({n})', 'graze ({#n})': 'дотичне влучання ({n})', 'hit ({#n})': 'влучання ({n})',
  'You fire the {w}: {s}.': 'Постріл ({w}): {s}.', 'Aimed shot: {s}.': 'Прицільний постріл: {s}.', 'Overloaded shot: {s}.': 'Перевантажений постріл: {s}.',
  'Your gun is still cooling.': 'Гармата ще охолоджується.',
  'You move to far range.': 'Відходиш на далеку дистанцію.', 'You move to mid range.': 'Переходиш на середню дистанцію.', 'You move to close range.': 'Підходиш на близьку дистанцію.',
  'Your maneuver fails.': 'Маневр не вдався.',
  'Afterburner: you swing to far range and jink.': 'Форсаж: ривок на далеку дистанцію і петляння.', 'Afterburner: you swing to mid range and jink.': 'Форсаж: ривок на середню дистанцію і петляння.',
  'Afterburner: you swing to close range and jink.': 'Форсаж: ривок на близьку дистанцію і петляння.',
  'You evade.': 'Ухиляєшся.', 'You push power to the shields (+{#n}).': 'Енергію віддано щитам (+{n}).', 'Shields overcharged (+{#n}).': 'Щити перезаряджено (+{n}).',
  'You brace for impact.': 'Готуєшся тримати удар.', 'Emergency patch (+{#n} hull).': 'Аварійна латка (+{n} корпусу).',
  'You ram them with the drill ({#a}); it shakes you too ({#b}).': 'Удар буром ({a}); тебе теж струснуло ({b}).',
  'You run a deep analysis of their hull.': 'Глибокий аналіз їхнього корпусу.', 'You break away and escape.': 'Відриваєшся й тікаєш.',
  'You try to break away, but they stay on you.': 'Спроба відірватися, але вони не відстають.',
  'The {foe} breaks apart.': '{foe}: корабель розвалюється.', 'The {foe} breaks off and runs.': '{foe} виходить з бою й тікає.',
  'They fail to break away.': 'Їм не вдається відірватися.',
  'They move to far range.': 'Вони відходять на далеку дистанцію.', 'They move to mid range.': 'Вони переходять на середню дистанцію.', 'They move to close range.': 'Вони підходять на близьку дистанцію.',
  'They try to reposition.': 'Вони пробують змінити позицію.', 'They charge their {w}.': 'Вони заряджають зброю: {w}.',
  'They ram you: {s}; it costs them too ({#n}).': 'Таран: {s}; їм це теж коштує ({n}).',
  'Heavy shot: {s}.': 'Важкий постріл: {s}.', 'Their {w}: {s}.': 'Їхня зброя ({w}): {s}.',
  'Your ship is crippled.': 'Твій корабель знерухомлено.', 'They board you.': 'Вони йдуть на абордаж.',
  'Both ships pull apart; nobody wins.': 'Кораблі розходяться; ніхто не виграв.',

  // her default combat lines (offline / test stub; a live model writes her own in her language)
  "Shields up. Let's do this.": 'Щити підняті. Поїхали.', 'Weak spot marked, hit it!': 'Вразливе місце позначено, бий!', "Scanner's fuzzy, sorry!": 'Сканер глючить, вибач!',
  'Patched! Hold her steady.': 'Залатала! Тримай рівно.', "Couldn't seal it, trying again!": 'Не вдалося загерметизувати, пробую ще!', "Their targeting's scrambled!": 'Їхнє наведення збите!',
  "Jammer didn't take!": 'Глушилка не взяла!', 'Drones away, direct hit!': 'Дрони пішли, пряме влучання!', 'Drones missed, recalling!': 'Дрони схибили, відкликаю!',
  'Big shot charging, brace!': 'Заряджають великий постріл, тримайся!', "We're taking a beating!": 'Нас добряче б\'ють!', 'Not going out there at this range!': 'На такій дистанції я туди не вийду!',
  'Opening! Got them again!': 'Є шанс! Дістала їх ще раз!', 'We did it. Breathe.': 'Ми впорались. Дихай.', "They're boarding... stay with me.": 'Вони йдуть на абордаж... будь зі мною.',
  'Out! Burn, burn, burn!': 'Вирвались! Газу, газу, газу!', "They're running!": 'Вони тікають!', "They've had enough. So have I.": 'З них досить. З мене теж.',

  // rocks
  'rich part of the vein': 'багата частина жили', 'vein thinning out': 'жила тоншає', 'steady vein': 'рівна жила',

  // why a button is grey
  'Already here.': 'Ми вже тут.', 'Already scanned.': 'Вже проскановано.', 'Busy: finish the current operation first.': 'Зайнято: спершу заверши поточну дію.',
  'Cargo hold is full.': 'Трюм повний.', 'Dock at a station to refuel.': 'Заправитись можна лише на станції.', 'Dock at a station to repair.': 'Ремонт — лише на станції.',
  'Dock at a station to shop.': 'Крамниця — лише на станції.', 'Dock at a station to trade.': 'Торгівля — лише на станції.',
  'Finish the encounter first.': 'Спершу заверши зустріч.', 'Fly to an asteroid first.': 'Спершу долети до астероїда.', 'Hull is intact.': 'Корпус цілий.',
  'Jumps start from a station.': 'Стрибки — лише зі станції.', 'No charted sector in that direction.': 'У тому напрямку немає нанесених на карту секторів.',
  'No encounter.': 'Зустрічі немає.', 'No fight.': 'Бою немає.', 'Not an option here.': 'Тут так не можна.', 'Not enough credits.': 'Замало кредитів.',
  'Not enough fuel to run the scanner.': 'Замало палива для сканера.', 'Not flying.': 'Ми не летимо.', 'Nothing to sell.': 'Нема чого продавати.',
  'Tank is already full.': 'Бак уже повний.', 'This asteroid is depleted.': 'Цей астероїд вичерпано.', 'Unknown action.': 'Невідома дія.',
  'Unknown item.': 'Невідомий предмет.', 'Unknown system.': 'Невідома система.', 'Unknown target.': 'Невідома ціль.', 'Unknown upgrade.': 'Невідоме покращення.',
  'Upgrades are fitted at a station.': 'Покращення встановлюють на станції.', 'You can only rest docked at a station.': 'Відпочити можна лише на станції.',
  'You can still make it back on your own fuel.': 'Палива ще вистачить, щоб повернутись самим.',
  '{u} is fully upgraded.': '{u}: максимальний рівень.', 'FTL needs {#n} fuel.': 'Для FTL треба {n} палива.',
  'Not enough credits ({#n} needed).': 'Замало кредитів (треба {n}).', 'Not enough fuel ({#n} needed).': 'Замало палива (треба {n}).',
  'Not enough fuel to run the drill ({#n} needed).': 'Замало палива для бура (треба {n}).', 'Quarters cost {#n} credits.': 'Каюта коштує {n} кр.',
  'You do not have {item} aboard.': 'На борту немає: {item}.',
  'station snacks': 'станційні снеки', 'real coffee beans': 'справжня кава в зернах', 'sci-fi novel datachip': 'датачип з фантастичним романом',
  'drone mod kit': 'набір модів для дронів', 'vintage vinyl record': 'вінтажна вінілова платівка',

  // her report
  'last {#n} min of play': 'останні {n} хв гри',
  'Trust {#a} ({#d})': 'Довіра {a} ({d})', 'Affinity {#a} ({#d})': 'Симпатія {a} ({d})', 'Intimacy {#a} ({#d})': 'Близькість {a} ({d})',
  'Energy {#a} ({#d})': 'Енергія {a} ({d})', 'Stress {#a} ({#d})': 'Стрес {a} ({d})', 'injured': 'поранена',
  'Trips {#n}': 'Рейси {n}', 'Mined {#n}': 'Видобуто {n}', 'Earned {#n} cr': 'Зароблено {n} кр', 'Jumps {#n}': 'Стрибки {n}', 'Tows {#n}': 'Буксирування {n}',
  'Encounters {#n}: won {#a}, escaped {#b}, paid {#c}, lost {#d}, other {#e}': 'Зустрічі {n}: перемоги {a}, втечі {b}, відкупи {c}, поразки {d}, інше {e}',
  'Fights: you led {#a}, auto {#b}': 'Бої: вручну {a}, авто {b}',
  'Her wishes: done {#a}, ignored {#b}, said no {#c}': 'Її бажання: виконано {a}, проігноровано {b}, відмовлено {c}',
  'Your promises: kept {#a}, broken {#b}': 'Твої обіцянки: дотримано {a}, порушено {b}',
  'Overruled her refusal: {#n}': 'Рішень всупереч її відмові: {n}', 'Why: {list}': 'Чому: {list}',
});
