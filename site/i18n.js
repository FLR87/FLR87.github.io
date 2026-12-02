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

// Russian over English. Keys are the English lines exactly as the game shows them; see src/i18n.js.
// Same keys as src/lang-uk.js (tests/i18n.test.js checks that both dictionaries cover the same lines).
I18N.add('ru', {
  // ---- tabs, header, map ----
  'Map': 'Карта', 'Comms': 'Связь', 'Ship': 'Корабль', 'Settings': 'Настройки',
  'depth {n}': 'глубина {n}', '{n} cr': '{n} кр', 'decide': 'решение', 'time paused': 'время на паузе',
  'STATION': 'СТАНЦИЯ', 'Hazard': 'Опасность', 'Reply…': 'Ответить…', 'Send': 'Отправить',
  'Fuel': 'Топливо', 'Oxygen': 'Кислород', 'Hull': 'Корпус', 'Cargo': 'Груз', 'Shield': 'Щит',
  'Ice': 'Лёд', 'Ferrite': 'Феррит', 'Cobalt': 'Кобальт', 'Crystal': 'Кристалл',
  'Sector map': 'Карта сектора',

  // ---- ship log lines ----
  'Engines stopped. Saved {n} fuel.': 'Двигатели остановлены. Сэкономлено {n} топлива.',
  'Docked at station.': 'Пристыковались к станции.',
  'Arrived at {ore} asteroid.': 'Прибыли к астероиду ({ore}).',
  'Scan: {n} units, {stab}.': 'Скан: {n} {n|единица|единицы|единиц}, {stab}.',
  'Scan: {n} units, {stab}, rich vein.': 'Скан: {n} {n|единица|единицы|единиц}, {stab}, богатая жила.',
  '{name} upgraded to level {n}.': '{name}: улучшено до уровня {n}.',
  'Broke and empty: the station tops you up with {n} fuel on credit (once per game day).': 'Без денег и топлива: станция заливает {n} топлива в долг (раз в игровой день).',
  '+{n} {ore} ({left} left in rock)': '+{n} {ore} (в породе осталось {left})',
  'Hazard: hull -{n}': 'Опасность: корпус −{n}',
  'Hazard: hull -{n}, 1 unit lost': 'Опасность: корпус −{n}, потеряна 1 единица',
  'Sold {n} units for {cr} cr.': 'Продано {n} {n|единица|единицы|единиц} за {cr} кр.',
  'Refuelled +{n}.': 'Заправлено +{n}.',
  'Repaired +{n} hull.': 'Отремонтировано +{n} корпуса.',
  'Bought {item}. It is in the ship locker.': 'Куплено: {item}. Лежит в шкафчике корабля.',
  'You gave {item}.': 'Подарено: {item}.',
  '(less effect: given recently)': '(слабее эффект: недавно уже дарили)',
  'Drone warning: fracture caught in time, no damage.': 'Предупреждение дрона: трещину заметили вовремя, повреждений нет.',
  '+1 ore from the drone assist.': '+1 руда благодаря дронам.',
  'Rested. Crew energy restored.': 'Отдохнули. Энергия экипажа восстановлена.',
  'Arrived in sector {name}.': 'Прибыли в сектор {name}.',
  'Towed ({reason}). Lost {n} units, fee {cr} cr.': 'Отбуксировано ({reason}). Потеряно {n} {n|единица|единицы|единиц}, сбор {cr} кр.',
  'Warning: oxygen below 30%.': 'Внимание: кислорода меньше 30%.',
  'Warning: fuel below 20%.': 'Внимание: топлива меньше 20%.',
  'Save file failed its integrity check. Started a new game (old save kept as backup).': 'Сейв не прошёл проверку целостности. Начата новая игра (старый сейв сохранён как резервная копия).',
  'Save could not be read. Started a new game.': 'Сейв не удалось прочитать. Начата новая игра.',
  'Finish the fight first.': 'Сначала закончи бой.',
  'Save imported.': 'Сейв импортирован.', 'New game started.': 'Начата новая игра.',

  // ---- her offline lines (test stub) ----
  'Systems online. Tap an asteroid on the map to plot a course.': 'Системы в сети. Нажми на астероид на карте, чтобы проложить курс.',
  'Course plotted. Engines warm.': 'Курс проложен. Двигатели прогреты.',
  'Leaving the dock. Try not to scratch the paint.': 'Отходим от дока. Постарайся не поцарапать краску.',
  'Burn started. I have the helm telemetry.': 'Разгон пошёл. Телеметрия руля у меня.',
  'All stop. We are drifting. Where to now?': 'Полная остановка. Дрейфуем. Куда теперь?',
  'Engines cut. Just say the word.': 'Двигатели выключены. Только скажи.',
  'Matching rotation. Drill is ready when you are.': 'Синхронизирую вращение. Бур готов, когда будешь готов и ты.',
  'We are on station. Looks solid.': 'Мы на месте. Выглядит надёжно.',
  'Clamped on. Your call, miner.': 'Зацепились. Решать тебе, шахтёр.',
  'Sensors are flagging micro-fractures here. Careful with the drill.': 'Сенсоры видят здесь микротрещины. Осторожнее с буром.',
  'I do not like this rock. Debris field all around it.': 'Не нравится мне эта глыба. Вокруг поле обломков.',
  'Crystal signature. If it is real, dinner is on me.': 'Сигнатура кристалла. Если это правда, ужин с меня.',
  'Docked. Air smells like recycled coffee again.': 'Пристыковались. Воздух опять пахнет переработанным кофе.',
  'Home, sort of. Let us cash in.': 'Почти дома. Пора заработать.',
  'Good cut.': 'Хороший срез.', 'Steady. Keep going.': 'Ровно. Продолжай.',
  'Cargo is filling up nicely.': 'Трюм хорошо заполняется.', 'Clean extraction.': 'Чистая добыча.',
  'Hold is full. One more kilo and we will not lift off.': 'Трюм полон. Ещё килограмм — и мы не взлетим.',
  'That rock is spent. Let us find another.': 'Эта глыба выработана. Поищем другую.',
  'Impact! Hull took a hit and we lost a chunk of ore.': 'Удар! Корпус задело, и мы потеряли кусок руды.',
  'Fracture burst. Patching the breach, hold on.': 'Трещину прорвало. Латаю пробоину, держись.',
  'Look at that number. We make a decent team.': 'Глянь на эту цифру. Мы неплохая команда.',
  'Now that is a payday.': 'Вот это зарплата.',
  'Sold. Prices here are getting soft, by the way.': 'Продано. Кстати, цены здесь проседают.',
  'Credits in. Not a fortune, but honest work.': 'Кредиты есть. Не состояние, но честная работа.',
  'Tanks topped up.': 'Баки полные.', 'Hull patched. Feels better already.': 'Корпус залатан. Уже лучше.',
  'Spooling the FTL drive. Hold on to something.': 'Раскручиваю FTL-двигатель. Держись за что-нибудь.',
  'Jump complete. I always get a little nervous after a jump.': 'Прыжок завершён. Я всегда немного нервничаю после прыжка.',
  'New sector. New rocks. New ways to die. Kidding. Mostly.': 'Новый сектор. Новые глыбы. Новые способы умереть. Шучу. В основном.',
  'That was too close. Tow drones dragged us in. We lost the cargo.': 'Это было слишком близко. Буксирные дроны притащили нас. Груз потерян.',
  'Oxygen is getting low. We should head back soon.': 'Кислород заканчивается. Скоро надо возвращаться.',
  'For me? ...Okay. Thank you. Really.': 'Это мне? ...Хорошо. Спасибо. Правда.',
  'You did not have to. I am keeping it anyway.': 'Не стоило. Но я всё равно оставлю.',
  'Drone caught a fracture line. Drill stopped. You are welcome.': 'Дрон заметил линию трещины. Бур остановлен. Не за что.',
  'Quarters. Finally. Wake me if the station explodes.': 'Каюта. Наконец-то. Разбуди, если станция взорвётся.',
  'Okay. Human again. Mostly.': 'Ладно. Снова человек. Почти.',
  'Fuel is low. Watch the distance to the station.': 'Топлива мало. Следи за расстоянием до станции.',
  'Systems restored from backup. Welcome back.': 'Системы восстановлены из резервной копии. С возвращением.',
  'Fresh start. New ship smell. Where to first?': 'Новое начало. Запах нового корабля. Куда сначала?',
  'That was close. I am watching the readings.': 'Это было близко. Я слежу за показаниями.',

  // ---- panel: travel, rocks, station ----
  'En route to station': 'Курс на станцию', 'En route to asteroid': 'Курс на астероид',
  'Drilling fast': 'Быстрое бурение', 'Drilling carefully': 'Осторожное бурение', 'Scanning the rock': 'Сканирование глыбы',
  'Resting in the station quarters': 'Отдых в каюте станции', 'FTL jump to sector {name}': 'FTL-прыжок в сектор {name}',
  '{n}s remaining': 'осталось {n} с',
  'Stop engines': 'Остановить двигатели', 'halt here, keep unused fuel': 'встать здесь, сохранить неиспользованное топливо',
  'Station': 'Станция', 'Trade, refuel, repair, jump.': 'Торговля, заправка, ремонт, прыжок.',
  '{ore} asteroid': 'Астероид: {ore}',
  '{n} units left': 'осталось {n}', 'rich vein': 'богатая жила', 'not scanned': 'не просканирован',
  '{n} cr/unit here': '{n} кр/ед. здесь', 'hazardous': 'опасный', 'looks cracked': 'похоже, с трещинами',
  'Fly here': 'Лететь сюда', '{n} fuel': '{n} топлива', '~{n}s': '~{n} с', 'Cancel': 'Отмена',
  'Docked. Oxygen refilled. Tap an asteroid on the map to head out.': 'Пристыковались. Кислород пополнен. Нажми на астероид на карте, чтобы вылететь.',
  'Sell cargo': 'Продать груз', '+{n} cr': '+{n} кр', 'hold empty': 'трюм пуст',
  'Refuel': 'Заправиться', 'full': 'полный', 'Repair hull': 'Ремонт корпуса', 'intact': 'цел',
  'FTL jump': 'FTL-прыжок', 'Shop': 'Магазин', 'gifts and supplies': 'подарки и припасы',
  'Upgrades': 'Улучшения', 'engine, shields, weapon, hold…': 'двигатель, щиты, оружие, трюм…',
  'Rest in quarters': 'Отдохнуть в каюте', 'restores {name}': 'восстанавливает: {name}', 'crew': 'экипаж',
  'Fitted here, paid in credits. Each system has 3 levels.': 'Ставят здесь, за кредиты. У каждой системы 3 уровня.',
  'max level': 'максимальный уровень',
  'Things you buy go to the ship locker. Give them from Comms.': 'Покупки идут в шкафчик корабля. Дарить — во вкладке Связь.',
  'have {n}': 'есть {n}',
  'Deeper sectors: richer ore, more hazards.': 'Глубже сектора: богаче руда, больше опасностей.',
  '◀ Inward': '◀ Ближе к дому', 'Outward ▶': 'Дальше ▶', 'home sector': 'домашний сектор',
  'Drifting in open space': 'Дрейф в открытом космосе',
  'Engines idle. Tap any target on the map to set a new course.': 'Двигатели простаивают. Нажми на любую цель на карте, чтобы задать курс.',
  'Request tow': 'Вызвать буксир', 'lose cargo': 'потеря груза', 'Return to station': 'Вернуться на станцию',
  'Not scanned: amount, stability and veins unknown': 'Не просканирован: количество, стабильность и жилы неизвестны',
  '+{n} ore': '+{n} руды', 'risk {p}': 'риск {p}', 'risk ?': 'риск ?',
  '{name} refused this risk: overrules her': '{name} отказалась от этого риска: это пойти против неё',
  'Scan': 'Сканировать', 'amount, stability, veins': 'количество, стабильность, жилы',
  'Drill carefully': 'Бурить осторожно', 'Drill fast': 'Бурить быстро', 'Continue': 'Продолжить',
  'stable': 'стабильная', 'slightly unstable': 'слегка нестабильная', 'unstable': 'нестабильная', 'very unstable': 'очень нестабильная',

  // ---- items and upgrades ----
  'Station snacks': 'Станционные снеки', 'Real coffee beans': 'Настоящий кофе в зёрнах', 'Sci-fi novel datachip': 'Датачип с фантастическим романом',
  'Drone mod kit': 'Набор модов для дронов', 'Vintage vinyl record': 'Винтажная виниловая пластинка',
  'Small energy boost.': 'Немного энергии.', 'Good coffee. Energy up.': 'Хороший кофе. Больше энергии.',
  'Something to read in downtime.': 'Что почитать на отдыхе.', 'Toys for her drones.': 'Игрушки для её дронов.',
  'Rare record. She would love it.': 'Редкая пластинка. Ей бы понравилась.',
  'Engine': 'Двигатель', 'Shields': 'Щиты', 'Weapon': 'Оружие', 'Hull armor': 'Броня корпуса', 'Cargo hold': 'Трюм', 'Drill': 'Бур', 'Scanner': 'Сканер',
  '+15% speed, −10% fuel per flight, +1 engine in fights': '+15% скорости, −10% топлива на полёт, +1 двигатель в бою',
  '+5 shield in fights': '+5 щита в бою', 'a stronger gun: 9 / 10 / 12 damage': 'пушка мощнее: 9 / 10 / 12 урона',
  '+20 max hull': '+20 к макс. корпусу', '+10 cargo space': '+10 места в трюме',
  '−12% drill time; level 3: +1 ore per cycle': '−12% времени бурения; уровень 3: +1 руда за цикл',
  'level 1: −25% scan time; level 2: no fuel; level 3: scans each rock on arrival': 'уровень 1: −25% времени скана; уровень 2: без топлива; уровень 3: сканирует каждую глыбу по прибытии',

  // ---- ship tab ----
  'Ore': 'Руда', 'In hold': 'В трюме', 'Price here': 'Цена здесь',
  'Prices drop when you sell a lot of one ore and recover over time.': 'Цены падают, когда продаёшь много одной руды, и со временем восстанавливаются.',
  'Hold capacity': 'Вместимость трюма', 'Max hull': 'Макс. корпус',
  'Upgrades are fitted at a station (Upgrades).': 'Улучшения ставят на станции (Улучшения).',
  'Log': 'Журнал', 'Time played (game)': 'Сыграно (игровое время)', '{n} min': '{n} мин', 'Trips': 'Рейсы',
  'Ore mined': 'Добыто руды', 'Credits earned': 'Заработано кредитов', 'Tows': 'Буксировки',
  'Crew': 'Экипаж', 'Energy': 'Энергия', 'Stress': 'Стресс', 'Help in the field': 'Помощь в работе',
  'Hazard damage risk': 'Риск урона от опасностей', 'Extra ore from drones': 'Доп. руда от дронов',
  '{n}% per drill': '{n}% за бурение', 'needs 60% help': 'нужно 60% помощи',
  'Her help grows with trust and energy and drops with stress. Rest and gifts help; hazards and tows hurt.': 'Её помощь растёт с доверием и энергией и падает от стресса. Отдых и подарки помогают; опасности и буксир вредят.',
  'Ship locker: {list}': 'Шкафчик корабля: {list}', 'empty': 'пусто',

  // ---- settings: save, language ----
  'Save': 'Сохранение',
  'The game autosaves after every action. Export a save file to back it up or move it between PC and phone.': 'Игра сохраняется после каждого действия. Экспортируй файл сейва, чтобы иметь копию или перенести игру между ПК и телефоном.',
  'Export save file': 'Экспортировать сейв', 'downloads .sdsave': 'скачивает .sdsave', 'Import save file': 'Импортировать сейв', 'pick a .sdsave': 'выбери .sdsave',
  'Backup option: copy and paste as text': 'Запасной вариант: скопировать и вставить текстом',
  'Show save text': 'Показать текст сейва', 'Load from text': 'Загрузить из текста',
  'Save text appears here. Paste a save here to load it.': 'Здесь появится текст сейва. Вставь сюда сейв, чтобы загрузить.',
  'New game': 'Новая игра', 'Wipes the current save.': 'Стирает текущий сейв.', 'Start new game': 'Начать новую игру',
  'build {b}': 'сборка {b}',
  'Tap again to confirm. This cannot be undone.': 'Нажми ещё раз для подтверждения. Это нельзя отменить.',
  'Saved as {name}': 'Сохранено как {name}', 'That file is too large to be a save.': 'Этот файл слишком большой для сейва.',
  'That save failed its integrity check.': 'Этот сейв не прошёл проверку целостности.',
  'That save is from an incompatible version.': 'Этот сейв из несовместимой версии.',
  'That does not look like a SpaceDream save.': 'Это не похоже на сейв SpaceDream.',
  'Language': 'Язык',
  'Interface language. The game is written in English; parts without a translation stay in English.': 'Язык интерфейса. Игра написана на английском; то, что ещё не переведено, остаётся на английском.',

  // ---- combat screen ----
  'Turn {a}/{b}': 'Ход {a}/{b}', 'Your ship': 'Твой корабль', 'best at {band}': 'лучше всего: {band}',
  'far': 'далеко', 'mid': 'средне', 'close': 'близко',
  'mining laser': 'горный лазер', 'pulse laser': 'импульсный лазер', 'heavy laser': 'тяжёлый лазер', 'plasma lance': 'плазменное копьё',
  '⚠ Next: {intent}': '⚠ Дальше: {intent}',
  'Power {a}/{b}': 'Энергия {a}/{b}', 'free to move, works from your next action': 'перераспределение бесплатно, действует со следующего действия',
  'Weapons': 'Оружие', 'Engines': 'Двигатели',
  'damage ×{x}': 'урон ×{x}', '+{n} shield a turn': '+{n} щита за ход', 'move/run {x}%': 'манёвр/побег {x}%',
  'Already off.': 'Уже выключено.', 'That system is at full power.': 'Эта система уже на полной мощности.',
  'No free power: take some from another system first.': 'Нет свободной энергии: сначала забери у другой системы.',
  '{name} this turn ({p} to work):': '{name} в этот ход (шанс {p}):', 'her idea': 'её идея',
  'Auto': 'Авто', 'let the ship fight the rest': 'корабль довоюет сам',
  'Victory': 'Победа', 'They ran': 'Они сбежали', 'Escaped': 'Ушли', 'Boarded': 'Абордаж', 'Ships pulled apart': 'Корабли разошлись', 'Fight over': 'Бой окончен',
  'Fight log ({n})': 'Журнал боя ({n})', 'Return to map': 'Вернуться к карте',
  '{name} insists on this': '{name} настаивает на этом', '{name} would choose this': '{name} выбрала бы это',

  // ---- comms: her card, chat ----
  'Character': 'Персонаж', 'Memory': 'Память', 'Report': 'Отчёт',
  'real numbers since the last report, and what she makes of them': 'реальные цифры с прошлого отчёта и что она о них думает',
  'Say something to {name}…': 'Скажи что-нибудь {name}…',
  'Mood: {mood}': 'Настроение: {mood}',
  'calm': 'спокойная', 'happy': 'счастливая', 'playful': 'игривая', 'focused': 'сосредоточенная', 'excited': 'взволнованная',
  'tender': 'нежная', 'worried': 'встревоженная', 'annoyed': 'раздражённая', 'sad': 'грустная', 'tired': 'уставшая',
  'acquaintances': 'знакомые', 'friends': 'друзья', 'devoted': 'преданные',
  'stage|acquaintances': 'знакомые', 'stage|friends': 'друзья', 'stage|close': 'близкие', 'stage|devoted': 'преданные',
  'Trust': 'Доверие', 'Affinity': 'Симпатия', 'Intimacy': 'Близость',
  'Injured in a fight': 'Ранена в бою', 'energy stays at 50 or less': 'энергия не выше 50', '~{n} min of play': '~{n} мин игры',
  'Give from the ship locker:': 'Подарить из шкафчика корабля:', '{item} ×{n}': '{item} ×{n}',
  'No gifts aboard. Station → Shop.': 'Подарков на борту нет. Станция → Магазин.',
  '{name} wants: {list}': '{name} хочет: {list}', '{w} (asked)': '{w} (просила)', '{w} (insists)': '{w} (настаивает)', '~{n} min': '~{n} мин',
  'You promised: {list}': 'Твои обещания: {list}',
  'Refused: {what}': 'Отказала: {what}',
  'drilling a cracked rock now overrules her: no drone cover, trust drops': 'бурить треснувшую глыбу сейчас — пойти против неё: без прикрытия дронов, доверие падает',
  'Feels pushed: {list}': 'Чувствует давление: {list}', 'cools down with time on missions or rest': 'проходит со временем в рейсах или на отдыхе',
  'Today: trust {a}/{c}': 'Сегодня: доверие {a}/{c}', 'affinity {a}/{c}': 'симпатия {a}/{c}', 'intimacy {a}/{c}': 'близость {a}/{c}',
  'resets in ~{n} min of play': 'сбросится через ~{n} мин игры',
  'resets in ~{n} min of play (game time moves only on missions)': 'сбросится через ~{n} мин игры (игровое время идёт только в рейсах)',
  'Older conversations are kept in long-term memory ({n} summaries, see Memory).': 'Старые разговоры хранятся в долгой памяти ({n} {n|сводка|сводки|сводок}, см. Память).',
  'Say hi to {name}. She sees the ship\'s state and remembers what you talk about.': 'Поздоровайся с {name}. Она видит состояние корабля и помнит, о чём вы говорите.',
  '{name} suggests: {what}': '{name} советует: {what}',
  'head back to the station': 'вернуться на станцию', 'refuel': 'заправиться', 'repair the hull': 'отремонтировать корпус',
  'sell the cargo': 'продать груз', 'stay away from cracked rocks': 'держаться подальше от треснувших глыб', 'explore further out': 'разведать дальше', 'take a break': 'отдохнуть',
  'Daily AI spending limit reached. Raise it in Settings or switch to the test stub.': 'Дневной лимит расходов на ИИ исчерпан. Подними его в Настройках или переключись на тестовую заглушку.',
  'Daily AI spending limit reached.': 'Дневной лимит расходов на ИИ исчерпан.',
  'No reply: {e}': 'Нет ответа: {e}', 'No report: {e}': 'Нет отчёта: {e}', 'Comms down: {e}': 'Связь пропала: {e}',
  'Memory upkeep failed: {e}': 'Не удалось обновить память: {e}',
  'Reply cut off: hit the {limit}-token limit ({out} output tokens, {r} of them hidden reasoning); shown up to the last full sentence.': 'Ответ обрезан: достигнут лимит {limit} токенов ({out} на выходе, из них {r} скрытых рассуждений); показано до последнего полного предложения.',
  'last reply: {a}/{b} tokens, {r} reasoning, end: {f}': 'последний ответ: {a}/{b} токенов, {r} рассуждений, конец: {f}',
  'check: {n} tokens': 'проверка: {n} токенов',
  'OpenRouter': 'OpenRouter', 'no model set': 'модель не задана', 'today ${a} of ${b}': 'сегодня ${a} из ${b}',
  'Test stub (free, canned replies). Connect a real AI in Settings.': 'Тестовая заглушка (бесплатно, готовые ответы). Подключи настоящий ИИ в Настройках.',

  // ---- character editor ----
  'Fields work like Kindroid. Everything is saved inside your game save.': 'Поля работают как в Kindroid. Всё хранится внутри сейва игры.',
  'Paste from Kindroid': 'Вставить из Kindroid',
  'Paste text with headings like "Backstory:", "Key Memories:", "Response Directive:", "Example Message:".': 'Вставь текст с заголовками вроде "Backstory:", "Key Memories:", "Response Directive:", "Example Message:".',
  'Fill fields from text': 'Заполнить поля из текста', 'Name': 'Имя', 'Age (18+)': 'Возраст (18+)', 'Role aboard': 'Роль на борту',
  'Appearance (avatar description)': 'Внешность (описание аватара)', 'Backstory': 'Предыстория',
  'Key memories (always remembered)': 'Ключевые воспоминания (помнит всегда)', 'Response directive': 'Директива ответов',
  'Example message': 'Пример сообщения', 'Who you are (player persona)': 'Кто ты (персонаж игрока)',
  'Sarcasm:': 'Сарказм:', 'Openness:': 'Открытость:', 'Jealousy:': 'Ревнивость:',
  'Initiative (0 = follows your lead, 10 = acts first):': 'Инициатива (0 = идёт за тобой, 10 = действует первой):',
  'Interests → personal wants (one per line: hook — why). Hooks: {list}': 'Интересы → личные желания (по одному в строке: хук — почему). Хуки: {list}',
  'ore:crystal — for her drone prototype': 'ore:crystal — для её прототипа дрона',
  'Suggest from the character sheet': 'Подсказать из описания персонажа',
  'Relationship stage (saving a new stage sets trust, affinity and intimacy right away; clearing memory returns to it)': 'Стадия отношений (новая стадия сразу задаёт доверие, симпатию и близость; очистка памяти возвращает к ней)',
  'Save character': 'Сохранить персонажа', 'Back to chat': 'Назад в чат', 'Load default character (Lyra)': 'Загрузить стандартного персонажа (Лира)',
  'Lyra loaded into the form. Tap Save to keep her.': 'Лира загружена в форму. Нажми «Сохранить», чтобы оставить.',
  'Filled {n} field(s). Check them and tap Save.': 'Заполнено полей: {n}. Проверь и нажми «Сохранить».',
  'No known headings found in the text.': 'В тексте не найдено известных заголовков.',
  'Suggested from the sheet. Check them and tap Save.': 'Подсказано из описания. Проверь и нажми «Сохранить».',
  'Nothing fitting found in the sheet.': 'В описании ничего подходящего не найдено.',
  'Could not read interests: {e}': 'Не удалось прочитать интересы: {e}',
  'Key memories contain content that is not allowed.': 'Ключевые воспоминания содержат запрещённое содержимое.',
  'Saved.': 'Сохранено.', 'Not allowed.': 'Запрещено.',

  // ---- memory screen ----
  'Everything here is part of your game save ({kb} KB). Older layers are smaller summaries of newer ones.': 'Всё здесь — часть сейва игры ({kb} КБ). Более старые слои — сжатые сводки более новых.',
  'Key memories': 'Ключевые воспоминания', 'Always included. Edit freely.': 'Добавляются всегда. Редактируй свободно.', 'Save key memories': 'Сохранить ключевые воспоминания',
  'Journal': 'Журнал', 'Entries are recalled when one of their keywords comes up in the chat or in ship events.': 'Записи вспоминаются, когда одно из их ключевых слов встречается в чате или в событиях корабля.',
  'Keywords (comma separated)': 'Ключевые слова (через запятую)', 'mars, red planet': 'марс, красная планета', 'Entry': 'Запись', 'Add journal entry': 'Добавить запись',
  'Learned facts': 'Выученные факты', '{name} extracts these from your talks. Pinned facts are always remembered.': '{name} берёт их из ваших разговоров. Закреплённые факты помнятся всегда.',
  'Add a fact by hand': 'Добавить факт вручную', 'Add': 'Добавить', 'Long-term summaries': 'Долгосрочные сводки', 'Recent messages': 'Последние сообщения',
  '{n} messages kept word for word.': '{n} {n|сообщение|сообщения|сообщений} сохранено дословно.',
  'Tap again to clear everything': 'Нажми ещё раз, чтобы стереть всё', 'Clear chat and all memory': 'Очистить чат и всю память',
  'relationship goes back to the chosen stage': 'отношения возвращаются к выбранной стадии',
  'No entries yet.': 'Записей пока нет.', 'None yet. They appear automatically as you talk.': 'Пока нет. Появятся сами, когда будете общаться.',
  'None yet. Old messages are folded into summaries automatically.': 'Пока нет. Старые сообщения автоматически сворачиваются в сводки.',
  'off': 'выкл.', 'Turn on': 'Включить', 'Turn off': 'Выключить', 'Delete': 'Удалить', 'Pin': 'Закрепить', 'Unpin': 'Открепить',
  'level {n}': 'уровень {n}', '{n} messages': '{n} {n|сообщение|сообщения|сообщений}',

  // ---- AI settings ----
  'Companion AI': 'ИИ компаньона', 'Provider': 'Провайдер', 'Test stub (free, offline, canned)': 'Тестовая заглушка (бесплатно, офлайн, готовые ответы)',
  'KoboldCpp (local PC)': 'KoboldCpp (локальный ПК)', 'OpenRouter API key': 'API-ключ OpenRouter', 'Show': 'Показать', 'Hide': 'Скрыть',
  'Stored only on this device. Never included in save files.': 'Хранится только на этом устройстве. Никогда не попадает в сейв.',
  'Model': 'Модель', 'pick from the list or type a model id': 'выбери из списка или введи id модели',
  'Price: ${a} in / ${b} out per 1M tokens': 'Цена: ${a} вход / ${b} выход за 1M токенов', 'context {n}': 'контекст {n}',
  'Reload model list ({n})': 'Обновить список моделей ({n})', 'Load model list': 'Загрузить список моделей',
  'Daily spending limit, USD': 'Дневной лимит расходов, USD', 'Spent today: ${n}': 'Потрачено сегодня: ${n}',
  'KoboldCpp address': 'Адрес KoboldCpp',
  'Works when the game runs on the same PC as KoboldCpp, or on a phone in the same Wi-Fi with the PC\'s address.': 'Работает, когда игра запущена на том же ПК, что и KoboldCpp, или на телефоне в той же Wi-Fi сети с адресом ПК.',
  'Conversation language': 'Язык разговора', 'Other…': 'Другой…', 'Language name in English, e.g. Polish': 'Название языка на английском, напр. Polish',
  'Let her react to big events on her own (costs a little)': 'Пусть сама реагирует на крупные события (стоит немного)',
  'Show dice rolls in chat (🎲 line when she decides on your attempt)': 'Показывать броски кубика в чате (строка 🎲, когда она решает насчёт твоей попытки)',
  'Adult content (18+)': 'Контент для взрослых (18+)',
  'All characters are adults. Minors, bestiality, incest, non-consent and real people are always blocked, in any mode.': 'Все персонажи совершеннолетние. Несовершеннолетние, зоофилия, инцест, принуждение и реальные люди заблокированы всегда, в любом режиме.',
  'Save AI settings': 'Сохранить настройки ИИ', 'Test connection': 'Проверить соединение',
  'Adult content: tap Save again to confirm you are 18 or older.': 'Контент для взрослых: нажми «Сохранить» ещё раз, чтобы подтвердить, что тебе 18+.',
  'Testing…': 'Проверяю…', 'Connected. The model answered: {x}': 'Соединено. Модель ответила: {x}', 'Failed: {e}': 'Ошибка: {e}',
  'Loading models…': 'Загружаю модели…',
  'Loaded {n} models, cheapest first. Start typing in the Model field to search.': 'Загружено моделей: {n}, сначала самые дешёвые. Начни вводить в поле «Модель», чтобы искать.',
  'Could not load models: {e}': 'Не удалось загрузить модели: {e}',
});

// ---- the game's own messages (src/logic.js) ----
I18N.add('ru', {
  // relationship words and notes
  'trust': 'доверие', 'affinity': 'симпатия', 'intimacy': 'близость',
  'trust {#d}': 'доверие {d}', 'affinity {#d}': 'симпатия {d}', 'intimacy {#d}': 'близость {d}',
  '{keys}: daily limit reached': '{keys}: дневной лимит исчерпан',
  'Relationship: {ch} ({why})': 'Отношения: {ch} ({why})',
  'Relationship: no change, {keys}: daily limit reached ({why})': 'Отношения: без изменений, {keys}: дневной лимит исчерпан ({why})',
  'trust {#d} ({why})': 'доверие {d} ({why})', 'affinity {#d} ({why})': 'симпатия {d} ({why})', 'intimacy {#d} ({why})': 'близость {d} ({why})',
  'trust {#a}, affinity {#b} ({why})': 'доверие {a}, симпатия {b} ({why})', 'affinity {#a}, intimacy {#b} ({why})': 'симпатия {a}, близость {b} ({why})',
  'affinity {#a}, trust {#b} ({why})': 'симпатия {a}, доверие {b} ({why})', 'trust {#a}, intimacy {#b} ({why})': 'доверие {a}, близость {b} ({why})',
  'how the talk went': 'как прошёл разговор', 'a good run together': 'удачный рейс вместе',
  'you relied on her drones and they saved the ship': 'её дроны спасли корабль',
  'a new sector, explored together': 'новый сектор, исследованный вместе', 'downtime together': 'отдых вместе',
  'downtime together, just the two of you': 'отдых вместе, только вы вдвоём', 'the ship got hit': 'корабль получил удар',
  'we ended up towed back': 'нас отбуксировали обратно', 'you appreciated what she did': 'благодарность за её работу',
  'you took her advice and said so': 'её совет принят, и это сказано вслух', 'gift: {item}': 'подарок: {item}',
  'we fought our way out together': 'мы вместе пробились', 'we helped someone together': 'мы вместе кому-то помогли',
  '{name} wanted: {opt}': '{name} хотела: {opt}',
  'intimacy: {w}': 'близость: {w}', 'comfort: {w}': 'утешение: {w}', 'persuade: {w}': 'убеждение: {w}', 'request: {w}': 'просьба: {w}', 'risk: {w}': 'риск: {w}',
  'success': 'успех', 'critical success': 'критический успех', 'critical fail': 'критический провал', 'not now': 'не сейчас',
  'refused': 'отказ', 'refused (too early)': 'отказ (рано)',
  'strangers': 'незнакомцы', 'stage|strangers': 'незнакомцы',
  '{name} and you: {a@stage} → {b@stage}': '{name} и ты: {a} → {b}',
  '{a@stage} → {b@stage}': '{a} → {b}',
  'stage {s@stage}': 'стадия {s}', 'stage {a@stage} → {b@stage}': 'стадия {a} → {b}',

  // dice line
  '🎲 {what}: {calc} vs {#dc} — {word}': '🎲 {what}: {calc} против {dc} — {word}',
  '🎲 {what}: too early for this ({s@stage}) — refused': '🎲 {what}: рано для этого ({s}) — отказ',
  'Intimacy ({g})': 'Близость ({g})', 'Comfort ({g})': 'Утешение ({g})', 'Persuade ({g})': 'Убеждение ({g})', 'Request ({g})': 'Просьба ({g})', 'Risk ({g})': 'Риск ({g})',
  '@@(relationship)': '(отношения)', '@@(stage)': '(стадия)', '@@(mood)': '(настроение)', '@@(gift)': '(подарок)', '@@(repeat)': '(повтор)',
  '@@(pushing)': '(давление)', '@@(trouble)': '(неприятности)', '@@(stress)': '(стресс)', '@@(energy)': '(энергия)',
  'compliment': 'комплимент', 'kiss': 'поцелуй', 'hug': 'объятия', 'flirt': 'флирт', 'confession': 'признание', 'date': 'свидание',
  'hold hands': 'держаться за руки', 'touch': 'прикосновение', 'sex': 'секс', 'say something seductive': 'сказать что-то соблазнительное',
  'cheer up': 'подбодрить', 'change mind': 'передумать', 'favour': 'услуга', 'fly to hazard': 'лететь в опасность', 'stay late': 'остаться подольше',

  // her wishes and your promises
  '{name} wants: {w}': '{name} хочет: {w}', '{name} is still waiting for: {w}': '{name} всё ещё ждёт: {w}',
  '{name} insists on: {w}': '{name} настаивает: {w}', '{name} feels ignored about: {w}': '{name} чувствует себя проигнорированной: {w}',
  'Done: {w}': 'Выполнено: {w}', 'Said no: {w}': 'Отказано: {w}',
  'rest': 'отдых', 'some quiet': 'немного тишины', 'your attention': 'твоё внимание', 'time together': 'время вместе', 'a date': 'свидание',
  'a new sector': 'новый сектор', 'a gift': 'подарок', 'a deep sector': 'глубокий сектор', 'a risky rock': 'рискованная глыба',
  '{ore} ×{#n}': '{ore} ×{n}', '{ore} ×{#n} ({#a}/{#b})': '{ore} ×{n} ({a}/{b})', 'a mining run ({#a}/{#b})': 'рейс за рудой ({a}/{b})',
  'a gift: music': 'подарок: музыка', 'a gift: books': 'подарок: книги', 'a gift: tech': 'подарок: техника', 'a gift: food': 'подарок: что-то вкусное',
  'Promise noted: {p}': 'Обещание записано: {p}', 'Promise kept: {p}': 'Обещание выполнено: {p}', 'Promise broken: {p}': 'Обещание нарушено: {p}',
  'downtime together at the station': 'отдых вместе на станции', 'a gift for her': 'подарок для неё',
  'a gift: something with music': 'подарок: что-то музыкальное', 'a gift: a book': 'подарок: книга', 'a gift: some tech': 'подарок: какая-нибудь техника',
  'a gift: something to eat or drink': 'подарок: что-нибудь поесть или выпить',
  '{ore} ore ({#n} units)': '{ore}, руда ({n} ед.)', '{ore} ore ({#n} units) {#a}/{#b}': '{ore}, руда ({n} ед.) {a}/{b}',
  'a trip to a new sector': 'полёт в новый сектор', 'a trip to a deeper sector': 'полёт в сектор поглубже',
  'a proper mining run ({#n} units)': 'настоящий рейс за рудой ({n} ед.)', 'a proper mining run ({#n} units) {#a}/{#b}': 'настоящий рейс за рудой ({n} ед.) {a}/{b}',
  'You overruled {name}: no drone cover': '{name}: решение вопреки её отказу, без прикрытия дронов', '{name} warned you': '{name} предупреждала',
  'You gave {name}: {item}.': 'Подарок для {name}: {item}.', 'You gave {name}: {item} — what she asked for.': 'Подарок для {name}: {item} — именно то, что она просила.',
  'You gave {name}: {item} (again).': 'Подарок для {name}: {item} (снова).',
  '{g} ×{#n}': '{g} ×{n}',

  // encounters
  'Pirates': 'Пираты', 'Distress signal': 'Сигнал бедствия', 'Drifting wreck': 'Брошенный обломок', 'Meteor stream': 'Метеорный поток',
  'Encounter: {*desc}': 'Встреча: {desc}', 'Scan: {*desc}': 'Скан: {desc}', 'Encounter over: {c}.': 'Встреча окончена: {c}.',
  '{name} would choose: {opt}.': '{name} выбрала бы: {opt}.', '{name} would choose: {opt} (insists).': '{name} выбрала бы: {opt} (настаивает).',
  'A {foe} cuts across our course and demands cargo ({traits}).': '{foe} пересекает нам курс и требует груз ({traits}).',
  'Pirate raider': 'Пиратский рейдер', 'Pirate brute': 'Пиратский громила', 'Pirate gunship': 'Пиратская канонерка', 'Scavenger': 'Мародёр',
  'a weak scavenger': 'слабый мародёр', 'fast': 'быстрый', 'breaks off when hurt': 'удирает, когда ранен', 'wants to close in and ram': 'хочет сблизиться и таранить',
  'missiles from afar': 'ракеты издалека', 'charges heavy volleys': 'заряжает тяжёлые залпы', 'armed': 'вооружён',
  'The distress signal is a lure: a pirate ship hides behind the wreck.': 'Сигнал бедствия — приманка: за обломком прячется пиратский корабль.',
  'The distress signal is real: a damaged hauler with a stranded crew.': 'Сигнал бедствия настоящий: повреждённый грузовоз с застрявшим экипажем.',
  'A distress signal: a damaged ship asks for help.': 'Сигнал бедствия: повреждённый корабль просит о помощи.',
  'A drifting wreck, dark and silent.': 'Брошенный обломок, тёмный и молчаливый.', 'There may be something worth salvaging.': 'Там может найтись что-то ценное.',
  'A meteor stream crosses our course.': 'Метеорный поток пересекает наш курс.',
  'Run': 'Бежать', 'Pay them off': 'Откупиться', 'Negotiate': 'Договориться', 'Fight': 'Драться', 'Help them': 'Помочь', 'Scan first': 'Сначала просканировать',
  'Fly past': 'Пролететь мимо', 'Search it': 'Обыскать', 'Leave it': 'Оставить', 'Go around': 'Обойти', 'Push through': 'Пройти напролом',
  '−{#n} fuel; if it fails, a fight at close range': '−{n} топлива; если не выйдет — бой на близкой дистанции',
  '−{#n} units of cargo': '−{n} ед. груза', '−{#n} credits': '−{n} кр', 'dice; if it fails, a fight': 'кубик; если не выйдет — бой',
  'hull damage; win: loot; lose ~{#p}: boarded, cargo and credits, {name} gets hurt; otherwise both ships pull apart': 'урон корпусу; победа: добыча; поражение ~{p}: абордаж, груз и кредиты, {name} ранена; иначе корабли расходятся',
  'hull damage; win: loot; lose ~{#p}: boarded, cargo and credits, ; otherwise both ships pull apart': 'урон корпусу; победа: добыча; поражение ~{p}: абордаж, груз и кредиты; иначе корабли расходятся',
  'time, −{#a} fuel, −{#b} oxygen; it IS a trap: a fight': 'время, −{a} топлива, −{b} кислорода; это ТОЧНО ловушка: бой',
  'time, −{#a} fuel, −{#b} oxygen; safe': 'время, −{a} топлива, −{b} кислорода; безопасно',
  'time, −{#a} fuel, −{#b} oxygen; trap risk ~{#p}': 'время, −{a} топлива, −{b} кислорода; риск ловушки ~{p}',
  '−{#n} fuel; shows whether it is a trap': '−{n} топлива; покажет, ловушка ли это', 'nothing': 'ничего',
  '−{#n} fuel; fail: hull damage': '−{n} топлива; неудача: урон корпусу', '−{#n} fuel': '−{n} топлива', 'fail: hull damage': 'неудача: урон корпусу',
  'Not enough fuel to run.': 'Мало топлива, чтобы бежать.', 'Nothing to pay them with.': 'Нечем заплатить.', 'Not enough fuel.': 'Мало топлива.',
  'Not enough fuel to go around.': 'Мало топлива, чтобы обойти.',
  'You burn hard and leave them behind.': 'Полный газ — и они позади.', 'They catch you: a fight at close range.': 'Они догоняют: бой на близкой дистанции.',
  'You hand over {#n} units of cargo.': 'Отдаёшь {n} {n|единицу|единицы|единиц} груза.', 'They let you go.': 'Они отпускают.',
  'You pay {#n} credits.': 'Платишь {n} {n|кредит|кредита|кредитов}.',
  'You talk them down, {name} backing you up.': 'Удаётся их уговорить, {name} поддерживает.', 'You talk them down.': 'Удаётся их уговорить.', 'They let you pass.': 'Они пропускают.',
  'Talks fail.': 'Переговоры провалились.', 'They open fire.': 'Они открывают огонь.',
  'It was a trap: pirates jump you at close range.': 'Это была ловушка: пираты нападают с близкой дистанции.',
  'You help the stranded crew.': 'Помогаешь застрявшему экипажу.', 'They pay {#n} credits.': 'Они платят {n} {n|кредит|кредита|кредитов}.',
  'You fly past the signal.': 'Пролетаешь мимо сигнала.',
  "{name}'s drones find salvage: +{#n} credits.": '{name} и её дроны находят добычу: +{n} кр.', 'You find salvage: +{#n} credits.': 'Находишь добычу: +{n} кр.',
  'Something in the wreck gives way: hull −{#n}.': 'Что-то в обломке обрушивается: корпус −{n}.', 'You leave the wreck to the dark.': 'Оставляешь обломок темноте.',
  'You swing wide around the stream.': 'Обходишь поток широкой дугой.', 'You thread the stream without a scratch.': 'Проходишь сквозь поток без единой царапины.',
  'Rocks hammer the hull: −{#n}.': 'Камни молотят по корпусу: −{n}.',
  '{name} wanted: {opt}.': '{name} хотела: {opt}.', '{name} wanted: {opt}. affinity {#d}': '{name} хотела: {opt}. симпатия {d}',
  'You won.': 'Победа.', 'Salvage: +{#n} credits.': 'Добыча: +{n} кр.', 'They ran.': 'Они сбежали.',
  'You pick up +{#n} credits of scrap.': 'Подбираешь лома на +{n} кр.',
  'We fought our way out together (trust: daily limit reached).': 'Мы вместе пробились (доверие: дневной лимит исчерпан).',
  'We helped someone together (trust: daily limit reached).': 'Мы вместе кому-то помогли (доверие: дневной лимит исчерпан).',
  'You got away.': 'Удалось уйти.', 'Both ships pull apart.': 'Корабли расходятся.', 'Nobody wins, nobody loses cargo.': 'Никто не выиграл, груз никто не потерял.',
  'Boarded: they took {#a} units of cargo and {#b} credits.': 'Абордаж: забрали {a} {a|единицу|единицы|единиц} груза и {b} {b|кредит|кредита|кредитов}.',
  '{name} is hurt: her energy stays low for a while.': '{name} ранена: её энергия какое-то время будет низкой.',

  // combat screen and log
  'Attack': 'Атака', 'Close in': 'Сблизиться', 'Back off': 'Отойти', 'Evade': 'Уклониться', 'Repair': 'Ремонт', 'Jam': 'Глушение', 'Drones': 'Дроны',
  'gun cooling': 'пушка остывает', 'no power': 'без энергии', '{#n} dmg': '{n} урона',
  'their hit chance ×{#x}': 'их шанс попасть ×{x}', 'their hit ×{#x}': 'их попадания ×{x}', '+{#n} shield': '+{n} щита', '+{#n} hull': '+{n} корпуса',
  'next hit ×{#x}, crit +{#p}': 'следующее попадание ×{x}, крит +{p}', 'she may refuse at close range': 'на близкой дистанции может отказаться',
  'The gun is cooling.': 'Пушка остывает.', 'No power to weapons.': 'Оружие без энергии.',
  'Already at close range.': 'Уже на близкой дистанции.', 'Already at far range.': 'Уже на дальней дистанции.',
  'Not fitted.': 'Не установлено.', 'Ready in {#n} turn.': 'Будет готово через {n} ход.', 'Ready in {#n} turns.': 'Будет готово через {n} {n|ход|хода|ходов}.',
  'Used up for this fight.': 'Исчерпано на этот бой.', 'Close range only.': 'Только на близкой дистанции.',
  'Brace': 'Держать удар', 'Afterburner': 'Форсаж', 'Overcharge shields': 'Перезарядить щиты', 'Aimed shot': 'Прицельный выстрел', 'Overload': 'Перегрузка',
  'Emergency patch': 'Аварийная заплатка', 'Drill ram': 'Таран буром', 'Analyze': 'Анализ',
  '−40% damage this turn': '−40% урона в этот ход', 'sure move + evade': 'гарантированный манёвр + уклонение', '+10 shield now': '+10 щита сейчас',
  '+50% damage, harder to hit': '+50% урона, сложнее попасть', 'double damage; the gun cools next turn': 'двойной урон; пушка остынет в следующий ход',
  'close range: 20 damage, 5 to you': 'близкая дистанция: 20 урона, 5 тебе', 'her next scan finds a deeper weak spot (×2)': 'её следующий скан найдёт уязвимость глубже (×2)',
  '{#n} left': 'осталось {n}', 'gun cools': 'пушка остынет',
  'autocannon': 'автопушка', 'heavy cannon': 'тяжёлая пушка', 'missiles': 'ракеты',
  'They aim their {w}.': 'Они наводят оружие: {w}.', 'They aim their {w} ({#d} damage, {#p} to hit).': 'Они наводят оружие: {w} ({d} урона, попадание {p}).',
  'They are charging something big: next turn a heavy hit.': 'Они заряжают что-то большое: в следующий ход тяжёлый удар.',
  'Heavy shot incoming!': 'Летит тяжёлый выстрел!', 'Heavy shot incoming ({#d} damage, {#p} to hit)!': 'Летит тяжёлый выстрел ({d} урона, попадание {p})!',
  'They try to move to far range.': 'Они пытаются отойти на дальнюю дистанцию.', 'They try to move to mid range.': 'Они пытаются перейти на среднюю дистанцию.',
  'They try to move to close range.': 'Они пытаются подойти на близкую дистанцию.', 'They try to move to another range.': 'Они пытаются сменить дистанцию.',
  'They line up to ram you!': 'Они заходят на таран!', 'They line up to ram you ({#d} damage, {#p} to hit)!': 'Они заходят на таран ({d} урона, попадание {p})!',
  'They are trying to break off and run — hit them now or they get away.': 'Они пытаются выйти из боя — бей сейчас, или они уйдут.',
  '{name} refuses to go out on the hull at close range.': '{name} отказывается выходить на корпус на близкой дистанции.',
  '{name} scans them and marks a weak spot.': '{name} сканирует их и отмечает уязвимое место.', '{name} scans them and marks a deep weak spot.': '{name} сканирует их и отмечает глубокое уязвимое место.',
  '{name} patches the hull (+{#n}).': '{name} латает корпус (+{n}).', '{name} jams their targeting.': '{name} глушит их наведение.',
  "{name}'s drones hit them ({#n}).": '{name} бьёт по ним дронами ({n}).',
  '{name} tries to scan them, but it does not work.': '{name} пытается их просканировать, но не выходит.',
  '{name} tries to patch the hull, but it does not work.': '{name} пытается залатать корпус, но не выходит.',
  '{name} tries to jam them, but it does not work.': '{name} пытается их заглушить, но не выходит.',
  '{name} tries to send the drones, but it does not work.': '{name} пытается запустить дронов, но не выходит.',
  '{name} sees an opening: the drones strike again ({#n}).': '{name} видит шанс: дроны бьют ещё раз ({n}).',
  'No power to weapons: the gun stays silent.': 'Оружие без энергии: пушка молчит.',
  'miss': 'промах', 'critical hit ({#n})': 'критическое попадание ({n})', 'graze ({#n})': 'касательное попадание ({n})', 'hit ({#n})': 'попадание ({n})',
  'You fire the {w}: {s}.': 'Выстрел ({w}): {s}.', 'Aimed shot: {s}.': 'Прицельный выстрел: {s}.', 'Overloaded shot: {s}.': 'Перегруженный выстрел: {s}.',
  'Your gun is still cooling.': 'Пушка ещё остывает.',
  'You move to far range.': 'Отходишь на дальнюю дистанцию.', 'You move to mid range.': 'Переходишь на среднюю дистанцию.', 'You move to close range.': 'Подходишь на близкую дистанцию.',
  'Your maneuver fails.': 'Манёвр не удался.',
  'Afterburner: you swing to far range and jink.': 'Форсаж: рывок на дальнюю дистанцию и петляние.', 'Afterburner: you swing to mid range and jink.': 'Форсаж: рывок на среднюю дистанцию и петляние.',
  'Afterburner: you swing to close range and jink.': 'Форсаж: рывок на близкую дистанцию и петляние.',
  'You evade.': 'Уклоняешься.', 'You push power to the shields (+{#n}).': 'Энергия отдана щитам (+{n}).', 'Shields overcharged (+{#n}).': 'Щиты перезаряжены (+{n}).',
  'You brace for impact.': 'Готовишься держать удар.', 'Emergency patch (+{#n} hull).': 'Аварийная заплатка (+{n} корпуса).',
  'You ram them with the drill ({#a}); it shakes you too ({#b}).': 'Удар буром ({a}); тебя тоже тряхнуло ({b}).',
  'You run a deep analysis of their hull.': 'Глубокий анализ их корпуса.', 'You break away and escape.': 'Отрываешься и уходишь.',
  'You try to break away, but they stay on you.': 'Попытка оторваться, но они не отстают.',
  'The {foe} breaks apart.': '{foe}: корабль разваливается.', 'The {foe} breaks off and runs.': '{foe} выходит из боя и удирает.',
  'They fail to break away.': 'Им не удаётся оторваться.',
  'They move to far range.': 'Они отходят на дальнюю дистанцию.', 'They move to mid range.': 'Они переходят на среднюю дистанцию.', 'They move to close range.': 'Они подходят на близкую дистанцию.',
  'They try to reposition.': 'Они пытаются сменить позицию.', 'They charge their {w}.': 'Они заряжают оружие: {w}.',
  'They ram you: {s}; it costs them too ({#n}).': 'Таран: {s}; им это тоже стоит ({n}).',
  'Heavy shot: {s}.': 'Тяжёлый выстрел: {s}.', 'Their {w}: {s}.': 'Их оружие ({w}): {s}.',
  'Your ship is crippled.': 'Твой корабль обездвижен.', 'They board you.': 'Они идут на абордаж.',
  'Both ships pull apart; nobody wins.': 'Корабли расходятся; никто не выиграл.',

  // her default combat lines (offline / test stub; a live model writes her own in her language)
  "Shields up. Let's do this.": 'Щиты подняты. Поехали.', 'Weak spot marked, hit it!': 'Уязвимое место отмечено, бей!', "Scanner's fuzzy, sorry!": 'Сканер глючит, прости!',
  'Patched! Hold her steady.': 'Залатала! Держи ровно.', "Couldn't seal it, trying again!": 'Не получилось загерметизировать, пробую ещё!', "Their targeting's scrambled!": 'Их наведение сбито!',
  "Jammer didn't take!": 'Глушилка не взяла!', 'Drones away, direct hit!': 'Дроны пошли, прямое попадание!', 'Drones missed, recalling!': 'Дроны промахнулись, отзываю!',
  'Big shot charging, brace!': 'Заряжают большой выстрел, держись!', "We're taking a beating!": 'Нас здорово бьют!', 'Not going out there at this range!': 'На такой дистанции я туда не выйду!',
  'Opening! Got them again!': 'Есть шанс! Достала их ещё раз!', 'We did it. Breathe.': 'Мы справились. Дыши.', "They're boarding... stay with me.": 'Они идут на абордаж... будь со мной.',
  'Out! Burn, burn, burn!': 'Вырвались! Газу, газу, газу!', "They're running!": 'Они удирают!', "They've had enough. So have I.": 'С них хватит. С меня тоже.',

  // rocks
  'rich part of the vein': 'богатая часть жилы', 'vein thinning out': 'жила истончается', 'steady vein': 'ровная жила',

  // why a button is grey
  'Already here.': 'Мы уже здесь.', 'Already scanned.': 'Уже просканировано.', 'Busy: finish the current operation first.': 'Занято: сначала закончи текущее действие.',
  'Cargo hold is full.': 'Трюм полон.', 'Dock at a station to refuel.': 'Заправиться можно только на станции.', 'Dock at a station to repair.': 'Ремонт — только на станции.',
  'Dock at a station to shop.': 'Магазин — только на станции.', 'Dock at a station to trade.': 'Торговля — только на станции.',
  'Finish the encounter first.': 'Сначала закончи встречу.', 'Fly to an asteroid first.': 'Сначала долети до астероида.', 'Hull is intact.': 'Корпус цел.',
  'Jumps start from a station.': 'Прыжки — только со станции.', 'No charted sector in that direction.': 'В этом направлении нет нанесённых на карту секторов.',
  'No encounter.': 'Встречи нет.', 'No fight.': 'Боя нет.', 'Not an option here.': 'Здесь так нельзя.', 'Not enough credits.': 'Мало кредитов.',
  'Not enough fuel to run the scanner.': 'Мало топлива для сканера.', 'Not flying.': 'Мы не летим.', 'Nothing to sell.': 'Нечего продавать.',
  'Tank is already full.': 'Бак уже полон.', 'This asteroid is depleted.': 'Этот астероид выработан.', 'Unknown action.': 'Неизвестное действие.',
  'Unknown item.': 'Неизвестный предмет.', 'Unknown system.': 'Неизвестная система.', 'Unknown target.': 'Неизвестная цель.', 'Unknown upgrade.': 'Неизвестное улучшение.',
  'Upgrades are fitted at a station.': 'Улучшения ставят на станции.', 'You can only rest docked at a station.': 'Отдохнуть можно только на станции.',
  'You can still make it back on your own fuel.': 'Топлива ещё хватит, чтобы вернуться самим.',
  '{u} is fully upgraded.': '{u}: максимальный уровень.', 'FTL needs {#n} fuel.': 'Для FTL нужно {n} топлива.',
  'Not enough credits ({#n} needed).': 'Мало кредитов (нужно {n}).', 'Not enough fuel ({#n} needed).': 'Мало топлива (нужно {n}).',
  'Not enough fuel to run the drill ({#n} needed).': 'Мало топлива для бура (нужно {n}).', 'Quarters cost {#n} credits.': 'Каюта стоит {n} кр.',
  'You do not have {item} aboard.': 'На борту нет: {item}.',
  'station snacks': 'станционные снеки', 'real coffee beans': 'настоящий кофе в зёрнах', 'sci-fi novel datachip': 'датачип с фантастическим романом',
  'drone mod kit': 'набор модов для дронов', 'vintage vinyl record': 'винтажная виниловая пластинка',

  // her report
  'last {#n} min of play': 'последние {n} мин игры',
  'Trust {#a} ({#d})': 'Доверие {a} ({d})', 'Affinity {#a} ({#d})': 'Симпатия {a} ({d})', 'Intimacy {#a} ({#d})': 'Близость {a} ({d})',
  'Energy {#a} ({#d})': 'Энергия {a} ({d})', 'Stress {#a} ({#d})': 'Стресс {a} ({d})', 'injured': 'ранена',
  'Trips {#n}': 'Рейсы {n}', 'Mined {#n}': 'Добыто {n}', 'Earned {#n} cr': 'Заработано {n} кр', 'Jumps {#n}': 'Прыжки {n}', 'Tows {#n}': 'Буксировки {n}',
  'Encounters {#n}: won {#a}, escaped {#b}, paid {#c}, lost {#d}, other {#e}': 'Встречи {n}: победы {a}, побеги {b}, откупы {c}, поражения {d}, другое {e}',
  'Fights: you led {#a}, auto {#b}': 'Бои: вручную {a}, авто {b}',
  'Her wishes: done {#a}, ignored {#b}, said no {#c}': 'Её желания: выполнено {a}, проигнорировано {b}, отказано {c}',
  'Your promises: kept {#a}, broken {#b}': 'Твои обещания: выполнено {a}, нарушено {b}',
  'Overruled her refusal: {#n}': 'Решений вопреки её отказу: {n}', 'Why: {list}': 'Почему: {list}',
});

// ---- 0.6.0: inventory ----
I18N.add('ru', {
  'Inventory': 'Инвентарь', 'Hold': 'Трюм', 'Mine': 'Моё', 'Hers': 'Её', 'All': 'Всё', 'Gifts': 'Подарки', 'Food & drink': 'Еда и напитки',
  'keepsake': 'сувенир', 'common': 'обычная', 'uncommon': 'необычная', 'rare': 'редкая', 'epic': 'эпическая', 'legendary': 'легендарная',
  'Sell': 'Продать', 'Give': 'Подарить', 'Sell all ore': 'Продать всю руду',
  'The hold is empty.': 'Трюм пуст.', 'Your locker is empty. Station → Shop.': 'Твой шкафчик пуст. Станция → Магазин.',
  'Nothing of hers yet. Gifts she keeps show up here.': 'Её вещей пока нет. Подарки, которые она оставит себе, появятся здесь.',
  'Things find their place by themselves: ore and materials go to the hold, gifts and small things to your locker.': 'Вещи раскладываются сами: руда и материалы — в трюм, подарки и мелочи — в твой шкафчик.',
  'What she was given and kept. Her things are hers: they cannot be sold.': 'Что ей подарили и что она оставила себе. Её вещи — её: продать их нельзя.',
  'Your locker is full ({#n} things).': 'Шкафчик полон ({n} {n|вещь|вещи|вещей}).',
});


// ---- 0.6.1: station types and trade ----
I18N.add('ru', {
  'mining station': 'шахтёрская станция', 'agri-textile station': 'агро-текстильная станция', 'tech station': 'техническая станция', 'trade hub': 'торговый хаб',
  'Mining station': 'Шахтёрская станция', 'Agri-textile station': 'Агро-текстильная станция', 'Tech station': 'Техническая станция', 'Trade hub': 'Торговый хаб',
  'pays more for: {list}': 'платит больше за: {list}', 'fair prices, small margin': 'честные цены, малая наценка',
  'food': 'еда', 'plant': 'растения', 'tech': 'техника', 'metal': 'металл', 'crystal': 'кристаллы', 'conductive': 'проводящее',
  'goods and gifts': 'товары и подарки', 'Trade goods: they go to the hold. Next delivery in ~{#n} min of play.': 'Товары идут в трюм. Следующая поставка через ~{n} мин игры.',
  'buy {#a} cr': 'купить {a} кр', 'sells {#b} cr': 'продажа {b} кр', '{#n} left': 'осталось {n}', 'sold out': 'распродано', 'Nothing in stock.': 'Ничего нет в наличии.',
  'Bought {#n} × {item} for {#c} cr.': 'Куплено {n} × {item} за {c} кр.',
  'This station does not sell that.': 'Эта станция такое не продаёт.', 'Only {#n} in stock.': 'В наличии только {n}.', 'That is hers. It cannot be sold.': 'Это её вещь. Продать нельзя.',
  'Scrap metal': 'Металлолом', 'Electronics': 'Электроника', 'Servo motors': 'Сервоприводы', 'Polymer sheets': 'Полимерные листы', 'Synthetic fabric': 'Синтетическая ткань',
  'Silk': 'Шёлк', 'Synth leather': 'Синткожа', 'Lace': 'Кружево', 'Spices': 'Специи', 'Seeds and seedlings': 'Семена и рассада',
  'Bent plates and offcuts. Melts down into anything.': 'Гнутые пластины и обрезки. Переплавится во что угодно.', 'Boards, chips and wiring.': 'Платы, чипы и провода.',
  'Small motors for drones and gadgets.': 'Маленькие моторы для дронов и гаджетов.', 'Light, tough, easy to shape.': 'Лёгкие, прочные, легко формуются.',
  'A roll of hard-wearing cloth.': 'Рулон износостойкой ткани.', 'Real silk, grown on an orbital farm.': 'Настоящий шёлк с орбитальной фермы.',
  'Supple, dark, smells new.': 'Мягкая, тёмная, пахнет новым.', 'Fine lace, made for close company.': 'Тонкое кружево для близкой компании.',
  'Jars of real spice from the farms.': 'Банки настоящих специй с ферм.', 'Something green for a ship.': 'Что-то зелёное для корабля.',
});

// ---- 0.6.2: loot, wear, rare finds ----
I18N.add('ru', {
  'Iridium': 'Иридий', 'Luminite': 'Люминит', 'Fog pearl': 'Туманная жемчужина',
  'A dense, silvery metal from deep unstable rock.': 'Плотный серебристый металл из глубокой нестабильной породы.',
  'A crystal that glows faintly in the dark.': 'Кристалл, слабо светящийся в темноте.', 'A pearl of frozen mist. Almost nobody has seen one.': 'Жемчужина из застывшего тумана. Её почти никто не видел.',
  'Found: {list}.': 'Найдено: {list}.', 'No room aboard: left behind {list}.': 'Нет места на борту: оставлено {list}.',
  '{item} ×{#n}': '{item} ×{n}', 'Damaged in the fight: {list}.': 'Повреждено в бою: {list}.',
  'Crates knocked about: {list}.': 'Ящики побило: {list}.', 'Rare find in the rock: {item} ×{#n}.': 'Редкая находка в породе: {item} ×{n}.',
  'rough': 'грубая', 'fine': 'добротная', 'condition {#n}%': 'состояние {n}%', 'found': 'находка',
});

// ---- 0.7.0: the workbench ----
I18N.add('ru', {
  'Workbench': 'Верстак', 'Craft skill: level {#n}': 'Навык крафта: уровень {n}',
  'Put 1-4 things on the bench, then say what you want to make.': 'Положи на верстак 1–4 вещи и скажи, что хочешь сделать.',
  'e.g. a glowing pendant for her': 'напр. светящийся кулон для неё', 'Plan it': 'Спланировать', 'Thinking…': 'Думаю…', 'the game checks the materials': 'игра проверит материалы',
  'Put something on the bench first.': 'Сначала положи что-нибудь на верстак.', 'Say what you want to make.': 'Скажи, что хочешь сделать.',
  'Not possible: {why}': 'Невозможно: {why}', 'The AI did not answer; guessed from keywords.': 'ИИ не ответил; угадано по ключевым словам.',
  'It will be: {cat}': 'Получится: {cat}', 'Missing: {list}': 'Не хватает: {list}', 'Uses: {list}': 'Уйдёт: {list}',
  'Chance {p} · ~{#n}s · quality {q} · {r}': 'Шанс {p} · ~{n} с · качество: {q} · {r}', 'decent': 'хорошая',
  '{#n} × {tags}': '{n} × {tags}', 'anything': 'что угодно', '{#n} × {a} or {b}': '{n} × {a} или {b}', '{#n} × {a} or {b} or {c}': '{n} × {a}, {b} или {c}', '{#n} × {a} + {b}': '{n} × {a} + {b}',
  'Craft': 'Сделать', 'Change': 'Изменить', '~{#n}s of game time': '~{n} с игрового времени',
  'Making: {cat} · ~{#n}s left': 'Работа: {cat} · осталось ~{n} с', 'Working at the workbench': 'Работа за верстаком', 'Work started at the workbench.': 'Работа за верстаком началась.',
  'Named: {name}': 'Название: {name}', 'Name it': 'Дать название', 'ask the AI': 'спросить ИИ', 'handmade': 'самодельное',
  'jewellery': 'украшение', 'top': 'верх (одежда)', 'trousers or skirt': 'брюки или юбка', 'lingerie': 'бельё', 'shoes': 'обувь', 'armour patch': 'заплатка брони',
  'decoration': 'декор', 'lamp': 'лампа', 'planter': 'кашпо', 'music box': 'музыкальная шкатулка', 'drone part': 'деталь дрона', 'treat': 'лакомство', 'sculpture': 'фигурка',
  'Handmade {cat}': 'Самодельная вещь: {cat}', 'Made at the workbench from {list}.': 'Сделано за верстаком из: {list}.',
  'gem': 'самоцвет', 'fabric': 'ткань', 'leather': 'кожа', 'soft': 'мягкое', 'flexible': 'гибкое', 'glowing': 'светится',
  '🛠 Craft ({cat}): {calc} vs {#dc} — {word}': '🛠 Крафт ({cat}): {calc} против {dc} — {word}',
  '{line} · part of the materials spoilt': '{line} · часть материалов испорчена',
  'a masterpiece': 'шедевр', 'it works, but rough': 'вышло, но грубо', 'failed': 'не вышло',
  '@@(skill)': '(навык)', '@@(her help)': '(её помощь)',
  'Not something the workbench can make.': 'Такое верстак не сделает.', 'That needs adult content (18+) switched on.': 'Для этого нужен включённый контент 18+.',
  'At most {#n} things on the bench.': 'Не больше {n} вещей на верстаке.', 'Missing materials.': 'Не хватает материалов.',
});

// ---- 0.7.1: handmade gifts, decor ----
I18N.add('ru', {
  'You gave {name}: {item} — made by your hands.': 'Подарок для {name}: {item} — сделано твоими руками.',
  '{name} gave it back: {item} — too intimate for now.': '{name} вернула: {item} — пока слишком интимно.',
  'gift: {item}, too intimate for now': 'подарок: {item}, пока слишком интимно', 'gift: {item}, handmade': 'подарок: {item}, самодельный',
  'Ore is for the market.': 'Руда — для рынка.', 'That is not something to put on display.': 'Такое не выставляют.',
  'No free place on display ({#n} places).': 'Нет свободного места для вещей на виду ({n} {n|место|места|мест}).',
  'Put on display': 'Поставить на виду', 'Take down': 'Убрать', 'on display': 'на виду', 'makes the ship cosier': 'делает корабль уютнее',
  'Cosiness {#a}/{#b}': 'Уют {a}/{b}', 'on display {#c}/{#d}': 'на виду {c}/{d}',
  'On display: {item}.': 'На виду: {item}.', 'Taken down: {item}.': 'Убрано: {item}.', 'She gave it back: {item}.': 'Она вернула: {item}.',
  'jewellery': 'украшение', 'cosy': 'уютное', 'art': 'искусство', 'drone': 'дрон', 'armour': 'броня', 'work': 'рабочее', 'clothing': 'одежда', 'explicit': 'откровенное', 'organic': 'органика', 'music': 'музыка', 'books': 'книги', 'water': 'вода',
});

// ---- 0.8.0: wardrobe ----
I18N.add('ru', {
  'Wardrobe': 'Гардероб', 'You': 'Ты', 'Wear': 'Надеть', 'Take off': 'Снять', 'wearing it': 'надето', 'for later': 'на потом', 'not her style': 'не её стиль',
  'Ask her to wear it': 'Попросить надеть', 'an intimate ask: dice': 'интимная просьба: кубик', 'a request: dice': 'просьба: кубик',
  'head': 'голова', 'bottom': 'низ', 'underwear': 'бельё', 'feet': 'обувь', 'accessory': 'аксессуар', 'suit / armour': 'костюм / броня',
  'Nothing to wear yet: clothes, shoes and jewellery are made at the workbench.': 'Пока нечего надеть: одежда, обувь и украшения делаются на верстаке.',
  'Nothing of yours to wear.': 'Твоих вещей для одевания нет.', 'She has nothing to wear from you yet. What you give her, she decides about herself.': 'От тебя она ещё ничего не носит. Что надевать из подаренного — решает сама.',
  'in danger: her work suit shows': 'в опасности: виден её рабочий костюм', 'Wearing: {list}': 'Надето: {list}', 'her work suit': 'её рабочий костюм', '(danger)': '(опасность)',
  'You put on {item}.': 'Надето: {item}.', 'You took off {item}.': 'Снято: {item}.',
  '{name} put on {item}.': '{name} надела: {item}.', 'She put it on.': 'Она сразу надела.', 'She kept it for later.': 'Она оставила на потом.', 'She kept it, not her style.': 'Она оставила себе, но это не её стиль.',
  '{line} · she puts on {item}': '{line} · она надевает: {item}',
  'That is not something to wear.': 'Это не носят.', 'Nothing to take off there.': 'Там нечего снимать.', 'What she wears is her choice.': 'Что она носит — её выбор.', 'She is already wearing it.': 'Она уже это носит.',
  'Your appearance (she sees it; later also for pictures)': 'Твоя внешность (её видит она; позже — и для картинок)',
  'Request ({g})': 'Просьба ({g})', 'wear top': 'надеть верх', 'wear bottom': 'надеть низ', 'wear underwear': 'надеть бельё', 'wear feet': 'надеть обувь', 'wear accessory': 'надеть украшение', 'wear suit': 'надеть броню', 'wear head': 'надеть на голову',
  'she puts on {item}': 'она надевает: {item}',
});

// ---- 0.8.1: adult wardrobe, gear, dressing, her limits ----
I18N.add('ru', {
  'nightwear': 'ночное', 'intimate toy': 'интимная игрушка', 'toy': 'игрушка', 'intimate': 'интимное', 'revealing': 'откровенное', 'sexy': 'соблазнительное', 'lingerie': 'бельё', 'silk': 'шёлк', 'lace': 'кружево', 'romantic': 'романтичное', 'elegant': 'элегантное', 'warm': 'тёплое', 'sturdy': 'прочное', 'cute': 'милое', 'playful': 'игривое', 'simple': 'простое', 'bold': 'смелое',
  'Her adult side (18+): what she likes (+) and her limits (never)': 'Её взрослая сторона (18+): что ей нравится (+) и её границы (никогда)',
  'likes': 'нравится', 'limit': 'граница',
  '{name} gave it back: {item} — past her limits ({l}).': '{name} вернула: {item} — это за её границами ({l}).',
  '{name}: that is past her limits ({l}) — no': '{name}: это за её границами ({l}) — нет',
  '{name} changed into {list}.': '{name} переоделась: {list}.',
  'that needs adult content (18+) switched on': 'для этого нужен включённый контент 18+',
});

// ---- 0.9.0: the ship interior ----
I18N.add('ru', {
  "bridge": "мостик",
  "galley": "камбуз",
  "your cabin": "твоя каюта",
  "her cabin": "её каюта",
  "workshop": "мастерская",
  "Bridge": "Мостик",
  "Galley": "Камбуз",
  "Your cabin": "Твоя каюта",
  "Her cabin": "Её каюта",
  "Workshop": "Мастерская",
  "Coffee and a talk": "Кофе и разговор",
  "Cook together": "Готовить вместе",
  "Listen to music": "Слушать музыку",
  "Fix her drones together": "Чинить её дронов вместе",
  "Watch the stars from the bridge": "Смотреть на звёзды с мостика",
  "coffee and a talk": "кофе и разговор",
  "cook together": "готовить вместе",
  "listen to music": "слушать музыку",
  "fix her drones together": "чинить её дронов",
  "watch the stars from the bridge": "звёзды с мостика",
  "together coffee": "кофе вместе",
  "together cook": "готовить вместе",
  "together music": "музыка вместе",
  "together drones": "дроны вместе",
  "together stars": "звёзды вместе",
  "Aboard the ship": "На борту",
  "Time together: it costs game time; she can say no": "Время вместе: стоит игрового времени; она может отказаться",
  "Back": "Назад",
  "Together with": "Вместе с",
  "is here": "здесь",
  "The ship is busy ({x}): activities wait until it is done.": "Корабль занят ({x}): занятия подождут.",
  "travel": "полёт",
  "drill": "бурение",
  "scan": "скан",
  "jump": "прыжок",
  "craft": "крафт",
  "Play it as a scene": "Сыграть сценой",
  "the AI plays the moment": "ИИ разыграет момент",
  "Just do it": "Просто сделать",
  "a short note, no AI call": "короткая заметка, без запроса к ИИ",
  "{#p} she joins": "{p} что она согласится",
  "she loves this": "она это любит",
  "done today ×{#n}": "сегодня уже ×{n}",
  "Nobody aboard to share it with.": "Не с кем разделить.",
  "Not yet: this comes when you are closer.": "Пока рано: это придёт, когда вы станете ближе.",
  "Docked: the station blocks the view. Out in space.": "В доке станция закрывает вид. В открытом космосе.",
  "Needs something with {t} aboard.": "Нужно что-то с тегом «{t}» на борту.",
  "Needs {t} to use up.": "Нужно потратить: {t}.",
  "Needs {a} or {b} to use up.": "Нужно потратить: {a} или {b}.",
  "Ship interior": "Интерьер корабля",
  "rooms and time together": "комнаты и время вместе",
  "Time together": "Время вместе",
  "the ship interior": "интерьер корабля",
  "Time together aboard: how to show it": "Время вместе на борту: как показывать",
  "Ask each time": "Спрашивать каждый раз",
  "Always a scene by the AI": "Всегда сценой от ИИ",
  "Always short, no AI call": "Всегда коротко, без запроса к ИИ",
  "{line} · uses {item}": "{line} · тратится: {item}",
  "Time together: {act}.": "Время вместе: {act}.",
  "Time together: {act}": "Время вместе: {act}",
  "{name} went along, half-hearted": "{name} согласилась без особого желания",
  "{name} loves this": "{name} это любит",
  "again today: less": "сегодня уже было: меньше",
  "{name} says not now": "{name}: не сейчас",
  "time together: {act}": "время вместе: {act}",
  "stars": "звёзды",
});
I18N.add('ru', { 'Her space: only when she invites you.': 'Её пространство: только когда она пригласит.', '@@(light)': '(лёгкое)', '@@(loves it)': '(она это любит)' });

// ---- 0.9.1: rituals, rooms, Speed ----
I18N.add('ru', {
  "Play Speed": "Сыграть в «Спид»",
  "Tend the greenhouse together": "Ухаживать за оранжереей вместе",
  "Dance": "Танцевать",
  "Tend her wound": "Обработать её рану",
  "play speed": "«Спид»",
  "tend the greenhouse together": "оранжерея вместе",
  "dance": "танец",
  "tend her wound": "забота о её ране",
  "together cards": "карты вместе",
  "together garden": "оранжерея вместе",
  "together dance": "танец",
  "together tend": "забота",
  "observation dome": "обзорный купол",
  "greenhouse": "оранжерея",
  "music corner": "музыкальный уголок",
  "med bay": "медпункт",
  "Observation dome": "Обзорный купол",
  "Greenhouse": "Оранжерея",
  "Music corner": "Музыкальный уголок",
  "Med bay": "Медпункт",
  "the stars from anywhere, and a little more from them": "звёзды откуда угодно, и чуть больше от них",
  "grow things together (seeds + ice): a harvest of spices": "выращивать вместе (семена + лёд): урожай специй",
  "music means more; from \"friends\": dance": "музыка значит больше; с «друзей» — танец",
  "her injury heals twice as fast; tend her wound": "её рана заживает вдвое быстрее; забота о ране",
  "Needs the {room} (a station upgrade).": "Нужен {room} (улучшение на станции).",
  "She is not hurt.": "Она не ранена.",
  "Needs {ore} in the hold.": "Нужен {ore} в трюме.",
  "ice": "лёд",
  "Already fitted.": "Уже установлено.",
  "Speed": "«Спид»",
  "Tap a card one higher or one lower than a centre card. No turns: be quick.": "Нажимай карту на единицу выше или ниже центральной. Ходов нет — будь быстрым.",
  "Leave": "Уйти",
  "counts as a loss": "засчитается поражением",
  ": {#n} cards left": ": осталось карт: {n}",
  "You: {#n} cards left": "Ты: осталось карт: {n}",
  "You won": "Победа твоя",
  "{name} won": "{name} выиграла",
  "Score {#a}:{#b} (you : her)": "Счёт {a}:{b} (ты : она)",
  "Your rituals: {list}": "Ваши ритуалы: {list}",
  "{x} (missed)": "{x} (пропущено)",
  "Rooms to fit": "Комнаты для установки",
  "(at a station)": "(на станции)",
  "Fitted: {x}.": "Установлено: {x}.",
  "Her drone skill": "Её навык дронов",
  "you won": "победа твоя",
  "score {#a}:{#b}": "счёт {a}:{b}",
  "left in the middle: her win": "брошено посреди игры: её победа",
  "a ritual now": "теперь это ритуал",
  "your ritual": "ваш ритуал",
  "something new today": "что-то новое сегодня",
  "harvest: {x}": "урожай: {x}",
  "{name} misses your ritual: {x}.": "{name} скучает по вашему ритуалу: {x}.",
});

// ---- 0.9.2: watches, the drinks machine, projects, moments ----
I18N.add('ru', {
  "Drinks machine «Abyss Kiss»": "Автомат «Поцелуй Бездны»",
  "have a drink together, celebrate; being tipsy changes things": "выпить вместе, отпраздновать; хмель кое-что меняет",
  "bar": "бар",
  "Bar": "Бар",
  "Have a drink together": "Выпить вместе",
  "have a drink together": "выпить вместе",
  "together drink": "выпить вместе",
  "Build a drone from scratch": "Собрать дрона с нуля",
  "build a drone from scratch": "дрон с нуля",
  "together project drone": "проект: дрон",
  "Restore an old record player": "Восстановить старый проигрыватель",
  "restore an old record player": "старый проигрыватель",
  "together project player": "проект: проигрыватель",
  "Lay out a real garden": "Разбить настоящий сад",
  "lay out a real garden": "настоящий сад",
  "together project garden": "проект: сад",
  "Not with her wound.": "Не с её раной.",
  "She is asleep.": "Она спит.",
  "She says you have had enough for now.": "Она говорит, что тебе на сегодня хватит.",
  "Done: it is finished.": "Готово: завершено.",
  "her own drone (her help +0.03 for good)": "её собственный дрон (её помощь +0.03 навсегда)",
  "a record player on display (music without a record)": "проигрыватель на виду (музыка без пластинки)",
  "the greenhouse harvest doubles": "урожай в оранжерее удваивается",
  "the drone you built together from scratch": "дрон, который вы вместе собрали с нуля",
  "the old record player you brought back to life together": "старый проигрыватель, который вы вместе вернули к жизни",
  "the garden you laid out together": "сад, который вы разбили вместе",
  "the first time you watched the stars together": "первый раз, когда вы вместе смотрели на звёзды",
  "your first dance together": "ваш первый танец",
  "your first drink together": "ваша первая рюмка вместе",
  "your first game of Speed": "ваша первая игра в «Спид»",
  "the first time you gardened together": "первый раз, когда вы вместе возились в оранжерее",
  "a big sale": "удачная продажа",
  "a won fight": "выигранный бой",
  "a new sector": "новый сектор",
  "the two of you growing closer": "то, что вы стали ближе",
  "a finished project": "законченный проект",
  "Restored record player": "Восстановленный проигрыватель",
  "an old record player, polished and humming again": "старый проигрыватель, начищенный и снова гудит",
  "{name} is tipsy": "{name} навеселе",
  "{name} is merry": "{name} весела",
  "{name} is drunk": "{name} пьяна",
  "{name} is wasted": "{name} совсем пьяна",
  "a toast to {x}": "тост за {x}",
  "finished: {x}": "готово: {x}",
  "a moment: {x}": "момент: {x}",
  "the morning watch suits it": "утренняя вахта — самое время",
  "the day watch suits it": "дневная вахта — самое время",
  "the evening watch suits it": "вечерняя вахта — самое время",
  "the night watch suits it": "ночная вахта — самое время",
  "Morning watch, day {#n}": "Утренняя вахта, день {n}",
  "Day watch, day {#n}": "Дневная вахта, день {n}",
  "Evening watch, day {#n}": "Вечерняя вахта, день {n}",
  "Night watch, day {#n}": "Ночная вахта, день {n}",
  "Morning watch, day {#n}: a new day in {t} of game time": "Утренняя вахта, день {n}: новый день через {t} игрового времени",
  "Day watch, day {#n}: a new day in {t} of game time": "Дневная вахта, день {n}: новый день через {t} игрового времени",
  "Evening watch, day {#n}: a new day in {t} of game time": "Вечерняя вахта, день {n}: новый день через {t} игрового времени",
  "Night watch, day {#n}: a new day in {t} of game time": "Ночная вахта, день {n}: новый день через {t} игрового времени",
  "Day {#n}": "День {n}",
  "a little tipsy": "немного навеселе",
  "merry": "весела",
  "drunk": "пьяна",
  "very drunk": "совсем пьяна",
  "you: a little tipsy": "ты: немного навеселе",
  "you: merry": "ты: навеселе",
  "you: drunk": "ты: хмель берёт своё",
  "you: very drunk": "ты: совсем развезло",
  "a hangover": "похмелье",
  "🥂 Something to celebrate: {x}": "🥂 Есть что отпраздновать: {x}",
  "Moments you keep": "Моменты, которые вы храните",
  "✦ Day {#n}: {x}": "✦ День {n}: {x}",
  "a good time for it": "самое время",
  "finished": "готово",
  "project {a}/{b} → {x}": "проект {a}/{b} → {x}",
  "🎲 {what}: not like this — she has had too much to drink (no roll)": "🎲 {what}: не так — она слишком много выпила (без броска)",
  "@@(tipsy)": "(хмель)",
  "@@(hangover)": "(похмелье)",
});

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
  '(less effect: given recently)': '(слабший ефект: нещодавно вже дарували)',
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

// ---- 0.6.0: inventory ----
I18N.add('uk', {
  'Inventory': 'Інвентар', 'Hold': 'Трюм', 'Mine': 'Моє', 'Hers': 'Її', 'All': 'Усе', 'Gifts': 'Подарунки', 'Food & drink': 'Їжа й напої',
  'keepsake': 'сувенір', 'common': 'звичайна', 'uncommon': 'незвичайна', 'rare': 'рідкісна', 'epic': 'епічна', 'legendary': 'легендарна',
  'Sell': 'Продати', 'Give': 'Подарувати', 'Sell all ore': 'Продати всю руду',
  'The hold is empty.': 'Трюм порожній.', 'Your locker is empty. Station → Shop.': 'Твоя шафка порожня. Станція → Крамниця.',
  'Nothing of hers yet. Gifts she keeps show up here.': 'Її речей поки немає. Подарунки, які вона залишає собі, з\'являться тут.',
  'Things find their place by themselves: ore and materials go to the hold, gifts and small things to your locker.': 'Речі розкладаються самі: руда й матеріали — у трюм, подарунки й дрібниці — у твою шафку.',
  'What she was given and kept. Her things are hers: they cannot be sold.': 'Що їй подарували і що вона залишила собі. Її речі — її: продати їх не можна.',
  'Your locker is full ({#n} things).': 'Шафка повна ({n} {n|річ|речі|речей}).',
});


// ---- 0.6.1: station types and trade ----
I18N.add('uk', {
  'mining station': 'шахтарська станція', 'agri-textile station': 'аграрно-текстильна станція', 'tech station': 'технічна станція', 'trade hub': 'торговий хаб',
  'Mining station': 'Шахтарська станція', 'Agri-textile station': 'Аграрно-текстильна станція', 'Tech station': 'Технічна станція', 'Trade hub': 'Торговий хаб',
  'pays more for: {list}': 'платить більше за: {list}', 'fair prices, small margin': 'чесні ціни, мала націнка',
  'food': 'їжа', 'plant': 'рослини', 'tech': 'техніка', 'metal': 'метал', 'crystal': 'кристали', 'conductive': 'провідне',
  'goods and gifts': 'товари й подарунки', 'Trade goods: they go to the hold. Next delivery in ~{#n} min of play.': 'Товари йдуть у трюм. Наступна поставка через ~{n} хв гри.',
  'buy {#a} cr': 'купити {a} кр', 'sells {#b} cr': 'продаж {b} кр', '{#n} left': 'лишилось {n}', 'sold out': 'розпродано', 'Nothing in stock.': 'Нічого немає в наявності.',
  'Bought {#n} × {item} for {#c} cr.': 'Куплено {n} × {item} за {c} кр.',
  'This station does not sell that.': 'Ця станція таке не продає.', 'Only {#n} in stock.': 'В наявності лише {n}.', 'That is hers. It cannot be sold.': 'Це її річ. Продати не можна.',
  'Scrap metal': 'Металобрухт', 'Electronics': 'Електроніка', 'Servo motors': 'Сервоприводи', 'Polymer sheets': 'Полімерні листи', 'Synthetic fabric': 'Синтетична тканина',
  'Silk': 'Шовк', 'Synth leather': 'Синтшкіра', 'Lace': 'Мереживо', 'Spices': 'Спеції', 'Seeds and seedlings': 'Насіння й розсада',
  'Bent plates and offcuts. Melts down into anything.': 'Гнуті пластини й обрізки. Переплавиться на що завгодно.', 'Boards, chips and wiring.': 'Плати, чипи й дроти.',
  'Small motors for drones and gadgets.': 'Маленькі мотори для дронів і ґаджетів.', 'Light, tough, easy to shape.': 'Легкі, міцні, легко формуються.',
  'A roll of hard-wearing cloth.': 'Рулон зносостійкої тканини.', 'Real silk, grown on an orbital farm.': 'Справжній шовк з орбітальної ферми.',
  'Supple, dark, smells new.': 'М\'яка, темна, пахне новим.', 'Fine lace, made for close company.': 'Тонке мереживо для близького товариства.',
  'Jars of real spice from the farms.': 'Банки справжніх спецій з ферм.', 'Something green for a ship.': 'Щось зелене для корабля.',
});

// ---- 0.6.2: loot, wear, rare finds ----
I18N.add('uk', {
  'Iridium': 'Іридій', 'Luminite': 'Люмініт', 'Fog pearl': 'Туманна перлина',
  'A dense, silvery metal from deep unstable rock.': 'Щільний сріблястий метал з глибокої нестабільної породи.',
  'A crystal that glows faintly in the dark.': 'Кристал, що ледь світиться в темряві.', 'A pearl of frozen mist. Almost nobody has seen one.': 'Перлина із застиглого туману. Її майже ніхто не бачив.',
  'Found: {list}.': 'Знайдено: {list}.', 'No room aboard: left behind {list}.': 'Немає місця на борту: залишено {list}.',
  '{item} ×{#n}': '{item} ×{n}', 'Damaged in the fight: {list}.': 'Пошкоджено в бою: {list}.',
  'Crates knocked about: {list}.': 'Ящики побило: {list}.', 'Rare find in the rock: {item} ×{#n}.': 'Рідкісна знахідка в породі: {item} ×{n}.',
  'rough': 'груба', 'fine': 'добротна', 'condition {#n}%': 'стан {n}%', 'found': 'знахідка',
});

// ---- 0.7.0: the workbench ----
I18N.add('uk', {
  'Workbench': 'Верстак', 'Craft skill: level {#n}': 'Навичка крафту: рівень {n}',
  'Put 1-4 things on the bench, then say what you want to make.': 'Поклади на верстак 1–4 речі й скажи, що хочеш зробити.',
  'e.g. a glowing pendant for her': 'напр. кулон, що світиться, для неї', 'Plan it': 'Спланувати', 'Thinking…': 'Думаю…', 'the game checks the materials': 'гра перевірить матеріали',
  'Put something on the bench first.': 'Спершу поклади щось на верстак.', 'Say what you want to make.': 'Скажи, що хочеш зробити.',
  'Not possible: {why}': 'Неможливо: {why}', 'The AI did not answer; guessed from keywords.': 'ШІ не відповів; вгадано за ключовими словами.',
  'It will be: {cat}': 'Вийде: {cat}', 'Missing: {list}': 'Бракує: {list}', 'Uses: {list}': 'Піде: {list}',
  'Chance {p} · ~{#n}s · quality {q} · {r}': 'Шанс {p} · ~{n} с · якість: {q} · {r}', 'decent': 'добра',
  '{#n} × {tags}': '{n} × {tags}', 'anything': 'будь-що', '{#n} × {a} or {b}': '{n} × {a} або {b}', '{#n} × {a} or {b} or {c}': '{n} × {a}, {b} або {c}', '{#n} × {a} + {b}': '{n} × {a} + {b}',
  'Craft': 'Зробити', 'Change': 'Змінити', '~{#n}s of game time': '~{n} с ігрового часу',
  'Making: {cat} · ~{#n}s left': 'Робота: {cat} · лишилось ~{n} с', 'Working at the workbench': 'Робота за верстаком', 'Work started at the workbench.': 'Робота за верстаком почалась.',
  'Named: {name}': 'Назва: {name}', 'Name it': 'Дати назву', 'ask the AI': 'запитати ШІ', 'handmade': 'саморобне',
  'jewellery': 'прикраса', 'top': 'верх (одяг)', 'trousers or skirt': 'штани чи спідниця', 'lingerie': 'білизна', 'shoes': 'взуття', 'armour patch': 'латка броні',
  'decoration': 'декор', 'lamp': 'лампа', 'planter': 'вазон', 'music box': 'музична скринька', 'drone part': 'деталь дрона', 'treat': 'смаколик', 'sculpture': 'фігурка',
  'Handmade {cat}': 'Саморобна річ: {cat}', 'Made at the workbench from {list}.': 'Зроблено за верстаком з: {list}.',
  'gem': 'самоцвіт', 'fabric': 'тканина', 'leather': 'шкіра', 'soft': 'м\'яке', 'flexible': 'гнучке', 'glowing': 'світиться',
  '🛠 Craft ({cat}): {calc} vs {#dc} — {word}': '🛠 Крафт ({cat}): {calc} проти {dc} — {word}',
  '{line} · part of the materials spoilt': '{line} · частину матеріалів зіпсовано',
  'a masterpiece': 'шедевр', 'it works, but rough': 'вийшло, але грубо', 'failed': 'не вийшло',
  '@@(skill)': '(навичка)', '@@(her help)': '(її допомога)',
  'Not something the workbench can make.': 'Такого верстак не зробить.', 'That needs adult content (18+) switched on.': 'Для цього потрібен увімкнений контент 18+.',
  'At most {#n} things on the bench.': 'Не більше {n} речей на верстаку.', 'Missing materials.': 'Бракує матеріалів.',
});

// ---- 0.7.1: handmade gifts, decor ----
I18N.add('uk', {
  'You gave {name}: {item} — made by your hands.': 'Подарунок для {name}: {item} — зроблено твоїми руками.',
  '{name} gave it back: {item} — too intimate for now.': '{name} повернула: {item} — поки що надто інтимно.',
  'gift: {item}, too intimate for now': 'подарунок: {item}, поки що надто інтимно', 'gift: {item}, handmade': 'подарунок: {item}, саморобний',
  'Ore is for the market.': 'Руда — для ринку.', 'That is not something to put on display.': 'Таке не ставлять на видноті.',
  'No free place on display ({#n} places).': 'Немає вільного місця на видноті ({n} {n|місце|місця|місць}).',
  'Put on display': 'Поставити на видноті', 'Take down': 'Прибрати', 'on display': 'на видноті', 'makes the ship cosier': 'робить корабель затишнішим',
  'Cosiness {#a}/{#b}': 'Затишок {a}/{b}', 'on display {#c}/{#d}': 'на видноті {c}/{d}',
  'On display: {item}.': 'На видноті: {item}.', 'Taken down: {item}.': 'Прибрано: {item}.', 'She gave it back: {item}.': 'Вона повернула: {item}.',
  'jewellery': 'прикраса', 'cosy': 'затишне', 'art': 'мистецтво', 'drone': 'дрон', 'armour': 'броня', 'work': 'робоче', 'clothing': 'одяг', 'explicit': 'відверте', 'organic': 'органіка', 'music': 'музика', 'books': 'книжки', 'water': 'вода',
});

// ---- 0.8.0: wardrobe ----
I18N.add('uk', {
  'Wardrobe': 'Гардероб', 'You': 'Ти', 'Wear': 'Вдягнути', 'Take off': 'Зняти', 'wearing it': 'вдягнено', 'for later': 'на потім', 'not her style': 'не її стиль',
  'Ask her to wear it': 'Попросити вдягнути', 'an intimate ask: dice': 'інтимне прохання: кубик', 'a request: dice': 'прохання: кубик',
  'head': 'голова', 'bottom': 'низ', 'underwear': 'білизна', 'feet': 'взуття', 'accessory': 'аксесуар', 'suit / armour': 'костюм / броня',
  'Nothing to wear yet: clothes, shoes and jewellery are made at the workbench.': 'Поки нема що вдягнути: одяг, взуття й прикраси робляться на верстаку.',
  'Nothing of yours to wear.': 'Твоїх речей для вдягання немає.', 'She has nothing to wear from you yet. What you give her, she decides about herself.': 'Від тебе вона ще нічого не носить. Що вдягати з подарованого — вирішує сама.',
  'in danger: her work suit shows': 'у небезпеці: видно її робочий костюм', 'Wearing: {list}': 'Вдягнено: {list}', 'her work suit': 'її робочий костюм', '(danger)': '(небезпека)',
  'You put on {item}.': 'Вдягнено: {item}.', 'You took off {item}.': 'Знято: {item}.',
  '{name} put on {item}.': '{name} вдягла: {item}.', 'She put it on.': 'Вона одразу вдягла.', 'She kept it for later.': 'Вона залишила на потім.', 'She kept it, not her style.': 'Вона залишила собі, але це не її стиль.',
  '{line} · she puts on {item}': '{line} · вона вдягає: {item}',
  'That is not something to wear.': 'Це не вдягають.', 'Nothing to take off there.': 'Там нічого знімати.', 'What she wears is her choice.': 'Що вона носить — її вибір.', 'She is already wearing it.': 'Вона вже це носить.',
  'Your appearance (she sees it; later also for pictures)': 'Твоя зовнішність (її бачить вона; згодом — і для картинок)',
  'Request ({g})': 'Прохання ({g})', 'wear top': 'вдягнути верх', 'wear bottom': 'вдягнути низ', 'wear underwear': 'вдягнути білизну', 'wear feet': 'вдягнути взуття', 'wear accessory': 'вдягнути прикрасу', 'wear suit': 'вдягнути броню', 'wear head': 'вдягнути на голову',
  'she puts on {item}': 'вона вдягає: {item}',
});

// ---- 0.8.1: adult wardrobe, gear, dressing, her limits ----
I18N.add('uk', {
  'nightwear': 'нічне вбрання', 'intimate toy': 'інтимна іграшка', 'toy': 'іграшка', 'intimate': 'інтимне', 'revealing': 'відверте', 'sexy': 'спокусливе', 'lingerie': 'білизна', 'silk': 'шовк', 'lace': 'мереживо', 'romantic': 'романтичне', 'elegant': 'елегантне', 'warm': 'тепле', 'sturdy': 'міцне', 'cute': 'миле', 'playful': 'грайливе', 'simple': 'просте', 'bold': 'сміливе',
  'Her adult side (18+): what she likes (+) and her limits (never)': 'Її доросла сторона (18+): що їй подобається (+) і її межі (ніколи)',
  'likes': 'подобається', 'limit': 'межа',
  '{name} gave it back: {item} — past her limits ({l}).': '{name} повернула: {item} — це за її межами ({l}).',
  '{name}: that is past her limits ({l}) — no': '{name}: це за її межами ({l}) — ні',
  '{name} changed into {list}.': '{name} перевдяглась: {list}.',
  'that needs adult content (18+) switched on': 'для цього потрібен увімкнений контент 18+',
});

// ---- 0.9.0: the ship interior ----
I18N.add('uk', {
  "bridge": "місток",
  "galley": "камбуз",
  "your cabin": "твоя каюта",
  "her cabin": "її каюта",
  "workshop": "майстерня",
  "Bridge": "Місток",
  "Galley": "Камбуз",
  "Your cabin": "Твоя каюта",
  "Her cabin": "Її каюта",
  "Workshop": "Майстерня",
  "Coffee and a talk": "Кава й розмова",
  "Cook together": "Готувати разом",
  "Listen to music": "Слухати музику",
  "Fix her drones together": "Лагодити її дронів разом",
  "Watch the stars from the bridge": "Дивитися на зорі з містка",
  "coffee and a talk": "кава й розмова",
  "cook together": "готувати разом",
  "listen to music": "слухати музику",
  "fix her drones together": "лагодити її дронів",
  "watch the stars from the bridge": "зорі з містка",
  "together coffee": "кава разом",
  "together cook": "готувати разом",
  "together music": "музика разом",
  "together drones": "дрони разом",
  "together stars": "зорі разом",
  "Aboard the ship": "На борту",
  "Time together: it costs game time; she can say no": "Час разом: коштує ігрового часу; вона може відмовитись",
  "Back": "Назад",
  "Together with": "Разом з",
  "is here": "тут",
  "The ship is busy ({x}): activities wait until it is done.": "Корабель зайнятий ({x}): заняття почекають.",
  "travel": "політ",
  "drill": "буріння",
  "scan": "скан",
  "jump": "стрибок",
  "craft": "крафт",
  "Play it as a scene": "Зіграти сценою",
  "the AI plays the moment": "ШІ розіграє момент",
  "Just do it": "Просто зробити",
  "a short note, no AI call": "коротка нотатка, без запиту до ШІ",
  "{#p} she joins": "{p} що вона погодиться",
  "she loves this": "вона це любить",
  "done today ×{#n}": "сьогодні вже ×{n}",
  "Nobody aboard to share it with.": "Нема з ким розділити.",
  "Not yet: this comes when you are closer.": "Поки рано: це прийде, коли ви станете ближчими.",
  "Docked: the station blocks the view. Out in space.": "У доку станція закриває вид. У відкритому космосі.",
  "Needs something with {t} aboard.": "Потрібно щось із тегом «{t}» на борту.",
  "Needs {t} to use up.": "Потрібно витратити: {t}.",
  "Needs {a} or {b} to use up.": "Потрібно витратити: {a} або {b}.",
  "Ship interior": "Інтер'єр корабля",
  "rooms and time together": "кімнати й час разом",
  "Time together": "Час разом",
  "the ship interior": "інтер'єр корабля",
  "Time together aboard: how to show it": "Час разом на борту: як показувати",
  "Ask each time": "Питати щоразу",
  "Always a scene by the AI": "Завжди сценою від ШІ",
  "Always short, no AI call": "Завжди коротко, без запиту до ШІ",
  "{line} · uses {item}": "{line} · витрачається: {item}",
  "Time together: {act}.": "Час разом: {act}.",
  "Time together: {act}": "Час разом: {act}",
  "{name} went along, half-hearted": "{name} погодилась без особого бажання",
  "{name} loves this": "{name} це любить",
  "again today: less": "сьогодні вже було: менше",
  "{name} says not now": "{name}: не зараз",
  "time together: {act}": "час разом: {act}",
  "stars": "зорі",
});
I18N.add('uk', { 'Her space: only when she invites you.': 'Її простір: лише коли вона запросить.', '@@(light)': '(легке)', '@@(loves it)': '(вона це любить)' });

// ---- 0.9.1: rituals, rooms, Speed ----
I18N.add('uk', {
  "Play Speed": "Зіграти в «Спід»",
  "Tend the greenhouse together": "Доглядати оранжерею разом",
  "Dance": "Танцювати",
  "Tend her wound": "Доглянути її рану",
  "play speed": "«Спід»",
  "tend the greenhouse together": "оранжерея разом",
  "dance": "танець",
  "tend her wound": "догляд за її раною",
  "together cards": "карти разом",
  "together garden": "оранжерея разом",
  "together dance": "танець",
  "together tend": "турбота",
  "observation dome": "оглядовий купол",
  "greenhouse": "оранжерея",
  "music corner": "музичний куток",
  "med bay": "медпункт",
  "Observation dome": "Оглядовий купол",
  "Greenhouse": "Оранжерея",
  "Music corner": "Музичний куток",
  "Med bay": "Медпункт",
  "the stars from anywhere, and a little more from them": "зорі звідусіль, і трохи більше від них",
  "grow things together (seeds + ice): a harvest of spices": "вирощувати разом (насіння + лід): урожай спецій",
  "music means more; from \"friends\": dance": "музика важить більше; з «друзів» — танець",
  "her injury heals twice as fast; tend her wound": "її рана гоїться вдвічі швидше; догляд за раною",
  "Needs the {room} (a station upgrade).": "Потрібен {room} (покращення на станції).",
  "She is not hurt.": "Вона не поранена.",
  "Needs {ore} in the hold.": "Потрібен {ore} у трюмі.",
  "ice": "лід",
  "Already fitted.": "Вже встановлено.",
  "Speed": "«Спід»",
  "Tap a card one higher or one lower than a centre card. No turns: be quick.": "Тисни карту на одиницю вищу чи нижчу за центральну. Ходів немає — будь швидким.",
  "Leave": "Піти",
  "counts as a loss": "зарахується поразкою",
  ": {#n} cards left": ": лишилось карт: {n}",
  "You: {#n} cards left": "Ти: лишилось карт: {n}",
  "You won": "Твоя перемога",
  "{name} won": "{name} виграла",
  "Score {#a}:{#b} (you : her)": "Рахунок {a}:{b} (ти : вона)",
  "Your rituals: {list}": "Ваші ритуали: {list}",
  "{x} (missed)": "{x} (пропущено)",
  "Rooms to fit": "Кімнати для встановлення",
  "(at a station)": "(на станції)",
  "Fitted: {x}.": "Встановлено: {x}.",
  "Her drone skill": "Її навичка дронів",
  "you won": "перемога твоя",
  "score {#a}:{#b}": "рахунок {a}:{b}",
  "left in the middle: her win": "кинуто посеред гри: її перемога",
  "a ritual now": "тепер це ритуал",
  "your ritual": "ваш ритуал",
  "something new today": "щось нове сьогодні",
  "harvest: {x}": "урожай: {x}",
  "{name} misses your ritual: {x}.": "{name} сумує за вашим ритуалом: {x}.",
});

// ---- 0.9.2: watches, the drinks machine, projects, moments ----
I18N.add('uk', {
  "Drinks machine «Abyss Kiss»": "Автомат «Поцілунок Безодні»",
  "have a drink together, celebrate; being tipsy changes things": "випити разом, відсвяткувати; хміль дещо змінює",
  "bar": "бар",
  "Bar": "Бар",
  "Have a drink together": "Випити разом",
  "have a drink together": "випити разом",
  "together drink": "випити разом",
  "Build a drone from scratch": "Зібрати дрона з нуля",
  "build a drone from scratch": "дрон з нуля",
  "together project drone": "проєкт: дрон",
  "Restore an old record player": "Відновити старий програвач",
  "restore an old record player": "старий програвач",
  "together project player": "проєкт: програвач",
  "Lay out a real garden": "Закласти справжній сад",
  "lay out a real garden": "справжній сад",
  "together project garden": "проєкт: сад",
  "Not with her wound.": "Не з її раною.",
  "She is asleep.": "Вона спить.",
  "She says you have had enough for now.": "Вона каже, що тобі на сьогодні досить.",
  "Done: it is finished.": "Готово: завершено.",
  "her own drone (her help +0.03 for good)": "її власний дрон (її допомога +0.03 назавжди)",
  "a record player on display (music without a record)": "програвач на видноті (музика без платівки)",
  "the greenhouse harvest doubles": "урожай в оранжереї подвоюється",
  "the drone you built together from scratch": "дрон, який ви разом зібрали з нуля",
  "the old record player you brought back to life together": "старий програвач, який ви разом повернули до життя",
  "the garden you laid out together": "сад, який ви заклали разом",
  "the first time you watched the stars together": "перший раз, коли ви разом дивились на зорі",
  "your first dance together": "ваш перший танець",
  "your first drink together": "ваша перша чарка разом",
  "your first game of Speed": "ваша перша гра в «Спід»",
  "the first time you gardened together": "перший раз, коли ви разом поралися в оранжереї",
  "a big sale": "вдалий продаж",
  "a won fight": "виграний бій",
  "a new sector": "новий сектор",
  "the two of you growing closer": "те, що ви стали ближчими",
  "a finished project": "завершений проєкт",
  "Restored record player": "Відновлений програвач",
  "an old record player, polished and humming again": "старий програвач, начищений і знову гуде",
  "{name} is tipsy": "{name} напідпитку",
  "{name} is merry": "{name} навеселі",
  "{name} is drunk": "{name} п'яна",
  "{name} is wasted": "{name} зовсім п'яна",
  "a toast to {x}": "тост за {x}",
  "finished: {x}": "завершено: {x}",
  "a moment: {x}": "момент: {x}",
  "the morning watch suits it": "ранкова вахта — саме час",
  "the day watch suits it": "денна вахта — саме час",
  "the evening watch suits it": "вечірня вахта — саме час",
  "the night watch suits it": "нічна вахта — саме час",
  "Morning watch, day {#n}": "Ранкова вахта, день {n}",
  "Day watch, day {#n}": "Денна вахта, день {n}",
  "Evening watch, day {#n}": "Вечірня вахта, день {n}",
  "Night watch, day {#n}": "Нічна вахта, день {n}",
  "Morning watch, day {#n}: a new day in {t} of game time": "Ранкова вахта, день {n}: новий день через {t} ігрового часу",
  "Day watch, day {#n}: a new day in {t} of game time": "Денна вахта, день {n}: новий день через {t} ігрового часу",
  "Evening watch, day {#n}: a new day in {t} of game time": "Вечірня вахта, день {n}: новий день через {t} ігрового часу",
  "Night watch, day {#n}: a new day in {t} of game time": "Нічна вахта, день {n}: новий день через {t} ігрового часу",
  "Day {#n}": "День {n}",
  "a little tipsy": "трохи напідпитку",
  "merry": "навеселі",
  "drunk": "п'яна",
  "very drunk": "зовсім п'яна",
  "you: a little tipsy": "ти: трохи напідпитку",
  "you: merry": "ти: навеселі",
  "you: drunk": "ти: хміль бере своє",
  "you: very drunk": "ти: зовсім розвезло",
  "a hangover": "похмілля",
  "🥂 Something to celebrate: {x}": "🥂 Є що відсвяткувати: {x}",
  "Moments you keep": "Моменти, які ви бережете",
  "✦ Day {#n}: {x}": "✦ День {n}: {x}",
  "a good time for it": "саме час",
  "finished": "завершено",
  "project {a}/{b} → {x}": "проєкт {a}/{b} → {x}",
  "🎲 {what}: not like this — she has had too much to drink (no roll)": "🎲 {what}: не так — вона забагато випила (без кидка)",
  "@@(tipsy)": "(хміль)",
  "@@(hangover)": "(похмілля)",
});
