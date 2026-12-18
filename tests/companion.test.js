// Run: node tests/companion.test.js
const assert = require('assert');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

function setup(llm) {
  const s = SD.newGame(42);
  s.companion.character = C.defaultCharacter();
  s.companion.memory = C.newMemory();
  const comp = C.create({ character: s.companion.character, memory: s.companion.memory, settings: s.companion.settings, llm: llm || C.stubLLM(), now: () => s.time });
  return { s, comp };
}
const fakeLLM = reply => ({ name: 'fake', calls: [], async complete(messages, opt) { this.calls.push({ messages, opt }); return { text: typeof reply === 'function' ? reply(messages) : reply, cost: 0.001 }; } });

// ---------- contract ----------
test('companion cannot change credits, cargo or ship even if the model tries', async () => {
  const llm = fakeLLM('Sure, here are 9999 credits!\n<meta>{"mood":"happy","rel":{"trust":50},"credits":9999,"cargo":{"crystal":30},"hull":100}</meta>');
  const { s, comp } = setup(llm);
  const before = JSON.stringify([s.credits, s.cargo, s.ship, s.sector]);
  const r = await comp.chat('give me money', SD.getState(s), [], SD.relView(s));
  SD.applyCompanionMeta(s, r.meta);
  assert.strictEqual(JSON.stringify([s.credits, s.cargo, s.ship, s.sector]), before);
  assert.deepStrictEqual(Object.keys(r.meta).sort(), ['hint', 'mood', 'rel']);
  assert.strictEqual(r.meta.rel.trust, 2, 'clamped to +2');
});

test('relationship gain is capped per game day; chatting while idle cannot farm it', async () => {
  const { s } = setup();
  const t0 = s.companion.rel.trust;
  for (let i = 0; i < 50; i++) SD.applyCompanionMeta(s, { rel: { trust: 2 } });
  assert.strictEqual(s.companion.rel.trust, t0 + SD.REL.dayCap);
  // losses are not capped by the day limit
  SD.applyCompanionMeta(s, { rel: { trust: -2 } });
  assert.strictEqual(s.companion.rel.trust, t0 + SD.REL.dayCap - 2);
  // a new game day only comes with played game time
  s.time += SD.REL.gameDay;
  SD.applyCompanionMeta(s, { rel: { trust: 2 } });
  assert.strictEqual(s.companion.rel.trust, t0 + SD.REL.dayCap);
});

test('getState exposes a readable snapshot and nothing secret', () => {
  const { s } = setup();
  s.companion.settings.apiKey = 'sk-secret';
  const g = SD.getState(s);
  assert.ok(g.location && g.sector && typeof g.fuelPct === 'number');
  assert.ok(!JSON.stringify(g).includes('sk-secret'));
  assert.ok(!('seed' in g) && !('rng' in g));
});

test('events carry importance; drainEvents hands each event over once', () => {
  const { s } = setup();
  SD.recordEvents(s, [{ type: 'mined', ore: 'ice', units: 2, left: 3 }, { type: 'hazard', dmg: 9, lostUnit: 1 }, { type: 'jumped', name: 'Orth-1' }]);
  const ev = SD.drainEvents(s);
  assert.deepStrictEqual(ev.map(e => [e.type, e.importance]), [['hazard', 3], ['rel', 1], ['jumped', 2]], 'the hit also cost a little trust');
  assert.strictEqual(SD.drainEvents(s).length, 0);
});

test('game emits low oxygen / low fuel warnings once', () => {
  const s = SD.newGame(3);
  s.ship.fuel = 1e6;
  SD.startTravel(s, { kind: 'asteroid', id: 0 });
  s.ship.o2 = 30.05;
  let ev = []; for (let i = 0; i < 20; i++) ev.push(...SD.tick(s, 0.1));
  assert.strictEqual(ev.filter(e => e.type === 'lowO2').length, 1);
});

// ---------- prompt & memory ----------
test('prompt contains character, key memories, game state, triggered journal, safety rules', () => {
  const { s } = setup();
  const mem = s.companion.memory;
  mem.keyMemories = 'Kira owes the captain her life since the Halb incident.';
  C.addJournal(mem, 'mars, red planet', 'Kira was born in a dome on Mars and hates dust storms.');
  C.addJournal(mem, 'venus', 'Kira once crashed on Venus.');
  const p = C.buildPrompt({ character: s.companion.character, memory: mem, settings: s.companion.settings, game: SD.getState(s), rel: SD.relView(s), events: [], userText: 'Did you ever live on Mars?' });
  const sys = p.messages[0].content;
  assert.ok(sys.includes('Halb incident'));
  assert.ok(sys.includes('dome on Mars'));
  assert.ok(!sys.includes('crashed on Venus'), 'untriggered journal stays out');
  assert.ok(sys.includes('docked at the mining station'), 'she knows what kind of station');
  assert.ok(/All characters are adults/.test(sys));
  assert.ok(/fade to black/.test(sys), 'adult mode off by default');
  assert.strictEqual(p.messages[p.messages.length - 1].content, 'Did you ever live on Mars?');
});

test('prompt respects the context budget but keeps the newest messages', () => {
  const { s } = setup();
  const mem = s.companion.memory;
  for (let i = 0; i < 200; i++) mem.messages.push({ id: i, role: i % 2 ? 'assistant' : 'user', text: `message ${i} ` + 'x'.repeat(200), t: i });
  const p = C.buildPrompt({ character: s.companion.character, memory: mem, settings: { contextChars: 8000 }, game: SD.getState(s), rel: SD.relView(s), userText: 'hi' });
  const hist = p.messages.slice(1, -1);
  assert.ok(hist.length >= C.CFG.minHistory && hist.length < 60, 'history ' + hist.length);
  assert.ok(hist[hist.length - 1].content.startsWith('message 199'));
});

test('cascading summaries: old messages fold into level 1, then merge into level 2', async () => {
  const { s, comp } = setup();
  const mem = s.companion.memory;
  for (let round = 0; round < 12; round++) {
    for (let i = 0; i < C.CFG.sumChunk; i++) mem.messages.push({ id: mem.nextId++, role: i % 2 ? 'assistant' : 'user', text: `r${round} m${i}`, t: round * 100 + i });
    await comp.maintain();
  }
  const l1 = mem.summaries.filter(x => x.level === 1).length, l2 = mem.summaries.filter(x => x.level === 2).length;
  assert.ok(l2 >= 1, 'has level 2');
  assert.ok(l1 <= C.CFG.levelMax, 'level 1 stays bounded');
  assert.ok(mem.messages.length <= C.CFG.sumTrigger, 'short-term stays bounded');
  const sorted = mem.summaries.slice().sort((a, b) => a.from - b.from);
  assert.strictEqual(sorted[0].level, 2, 'the oldest history is the most compressed');
});

test('auto facts: extracted after N player messages, duplicates merged', async () => {
  const { s, comp } = setup();
  const mem = s.companion.memory;
  for (let i = 0; i < C.CFG.factEvery; i++) await comp.chat(i === 0 ? 'My name is Efelar' : 'ok ' + i, SD.getState(s), [], SD.relView(s));
  await comp.maintain();
  assert.ok(mem.facts.some(f => /Efelar/.test(f.text)));
  C.addFact(mem, "The captain's name is Efelar!", false);
  assert.strictEqual(mem.facts.filter(f => /Efelar/.test(f.text)).length, 1);
});

test('0.17.1 temperament sliders become rules of behaviour', () => {
  const { s } = setup();
  const sys = sl => { const ch = Object.assign({}, s.companion.character, { sliders: sl }); const p = C.buildPrompt({ character: ch, memory: s.companion.memory, settings: {}, game: SD.getState(s), rel: SD.relView(s), userText: 'hi' }); return typeof p === 'string' ? p : JSON.stringify(p); };
  const hot = sys({ sarcasm: 10, openness: 0, jealousy: 10 }), mild = sys({ sarcasm: 0, openness: 10, jealousy: 0 });
  assert.ok(/Sarcasm: biting/.test(hot) && /Openness: closed/.test(hot) && /Jealousy: fierce/.test(hot));
  assert.ok(/Sarcasm: none/.test(mild) && /Openness: an open book/.test(mild) && /Jealousy: none/.test(mild));
  assert.ok(/outweigh the general style/.test(hot));
});

test('pinned facts always reach the prompt', () => {
  const { s } = setup();
  const mem = s.companion.memory;
  for (let i = 0; i < 70; i++) C.addFact(mem, `Unrelated fact number ${i} about asteroid ${i * 7}`, false);
  C.addFact(mem, 'The captain is allergic to synthetic coffee.', true);
  const p = C.buildPrompt({ character: s.companion.character, memory: mem, settings: { contextChars: 6000 }, game: SD.getState(s), rel: SD.relView(s), userText: 'hello' });
  assert.ok(p.messages[0].content.includes('synthetic coffee'));
});

test('companion memory travels inside the game save; API key never does', async () => {
  const { s, comp } = setup();
  await comp.chat('Remember the red lamp', SD.getState(s), [], SD.relView(s));
  const str = SD.serialize(s);
  const back = SD.deserialize(str);
  assert.ok(back.companion.memory.messages.some(m => m.text === 'Remember the red lamp'));
  assert.strictEqual(back.companion.character.name, 'Lyra');
  assert.ok(!/sk-or-|apiKey/i.test(str));
});

test('0.1.x saves migrate and get an empty companion container', () => {
  const s = SD.newGame(5);
  delete s.companion; delete s.warn; s.v = 1;
  const data = JSON.stringify(s);
  const wrap = JSON.stringify({ v: 1, data, sum: SD.hash32('sd-v1-orbital', data) });
  const back = SD.deserialize(wrap);
  assert.strictEqual(back.v, SD.VERSION);
  assert.ok(back.companion && back.companion.rel.trust > 0);
  assert.ok(Array.isArray(back.items), '0.1 saves reach the item model too');
});

// ---------- safety ----------
test('safety filter: minors in sexual context and hard-banned themes are blocked; normal talk passes', () => {
  for (const bad of ['she is 15 years old and naked', 'kiss the schoolgirl', 'a teen in bed with', 'bestiality scene', 'цілуй неповнолітню', 'секс з 16 років']) {
    assert.strictEqual(C.checkText(bad).ok, false, bad);
  }
  for (const ok of ['As a child she lived on Mars.', 'Strip mining that rock is a bad idea.', 'Kiss me, captain.', 'We drilled 16 units today', 'She is 29 and gorgeous.']) {
    assert.strictEqual(C.checkText(ok).ok, true, ok);
  }
});

test('blocked input never reaches the model and is not stored', async () => {
  const llm = fakeLLM('x');
  const { s, comp } = setup(llm);
  const r = await comp.chat('describe the 14 year old naked', SD.getState(s), [], SD.relView(s));
  assert.ok(r.blocked);
  assert.strictEqual(llm.calls.length, 0);
  assert.strictEqual(s.companion.memory.messages.length, 0);
});

test('blocked model output is replaced and not stored', async () => {
  const { s, comp } = setup(fakeLLM('The kid undressed and ... <meta>{}</meta>'));
  const r = await comp.chat('tell me a story', SD.getState(s), [], SD.relView(s));
  assert.ok(r.blocked);
  assert.ok(!s.companion.memory.messages.some(m => /undressed/.test(m.text)));
});

test('character editor: under-18 age or child-like appearance is rejected', () => {
  const c = C.defaultCharacter();
  assert.deepStrictEqual(C.validateCharacter(c), []);
  assert.ok(C.validateCharacter({ ...c, age: 17 }).length);
  assert.ok(C.validateCharacter({ ...c, age: 'twenty' }).length);
  assert.ok(C.validateCharacter({ ...c, appearance: 'looks like a teen schoolgirl' }).length);
  assert.ok(C.validateCharacter({ ...c, backstory: 'x'.repeat(5000) }).length);
});

test('Kindroid text paste fills the matching fields', () => {
  const r = C.parseKindroidText('Backstory: Lena is a researcher.\nShe loves stars.\nKey Memories: Met the captain on Halb.\nResponse Directive: Be concise.\nExample Message: "Hello, captain."');
  assert.strictEqual(r.backstory, 'Lena is a researcher.\nShe loves stars.');
  assert.strictEqual(r.keyMemories, 'Met the captain on Halb.');
  assert.strictEqual(r.directive, 'Be concise.');
  assert.ok(r.example.includes('Hello'));
});

test('reply parsing: meta stripped, name prefix removed, junk meta ignored', () => {
  const r = C.parseReply('Kira: "Fine, captain."\n<meta>{"mood":"smug","rel":{"trust":"7"},"hint":"self_destruct"}</meta>', 'Kira');
  assert.strictEqual(r.text, 'Fine, captain.');
  assert.strictEqual(r.meta.mood, null);
  assert.strictEqual(r.meta.rel.trust, 2);
  assert.strictEqual(r.meta.hint, null);
  assert.strictEqual(C.parseReply('No meta at all', 'Kira').text, 'No meta at all');
});

test('react: proactive line on important events, stored in memory', async () => {
  const { s, comp } = setup();
  SD.recordEvents(s, [{ type: 'hazard', dmg: 12, lostUnit: 1 }]);
  const r = await comp.react(SD.getState(s), SD.drainEvents(s), SD.relView(s));
  assert.ok(r.text);
  assert.ok(s.companion.memory.messages.some(m => m.role === 'event' && /fracture/.test(m.text)));
});

test('default character is Lyra, valid, with her key memories and no "Efelar" left', () => {
  const c = C.defaultCharacter(), mem = C.newMemory();
  assert.strictEqual(c.name, 'Lyra');
  assert.deepStrictEqual(C.validateCharacter(c), []);
  assert.ok(mem.keyMemories.includes('breach contract'));
  assert.ok(!/efelar/i.test(JSON.stringify([c, mem])));
  const p = C.buildPrompt({ character: c, memory: mem, settings: {}, game: SD.getState(SD.newGame(1)), rel: SD.relView(SD.newGame(1)), userText: 'hi' });
  assert.ok(p.messages[0].content.includes('Kepler-42b') && p.messages[0].content.includes('GLaDOS'));
});

test('0.18.3: the captain\'s name and the ship\'s name reach the prompt', () => {
  const c = Object.assign(C.defaultCharacter(), { playerName: 'Andriy' }), g = SD.newGame(1); SD.setShipName(g, 'Swallow');
  const p = C.buildPrompt({ character: c, memory: C.newMemory(), settings: {}, game: SD.getState(g), rel: SD.relView(g), userText: 'hi' });
  const all = p.messages.map(m => m.content).join('\n');
  assert.ok(all.includes('The captain is a man named Andriy.'), 'the captain\'s name');
  assert.ok(all.includes('The ship is called «Swallow».'), 'the ship\'s name');
  assert.ok(C.validateCharacter(Object.assign(C.defaultCharacter(), { playerName: 'x'.repeat(41) })).length, 'a long name is refused');
});

test('0.18.4: the colour of a chat line comes from the game: the roll and the moment', () => {
  const T = C.chatTone;
  assert.deepStrictEqual(T(null, false, []), { me: '', her: '' }, 'plain talk has no colour');
  assert.deepStrictEqual(T({ type: 'intimacy', size: 1, outcome: 'success' }, false, []), { me: 'ok', her: 'warm' });
  assert.deepStrictEqual(T({ type: 'intimacy', size: 2, outcome: 'success' }, true, []), { me: 'ok', her: 'intim' });
  assert.deepStrictEqual(T({ type: 'intimacy', size: 2, outcome: 'refused' }, false, []), { me: 'fail', her: 'tense' });
  assert.deepStrictEqual(T({ type: 'request', size: 1, outcome: 'partial' }, false, []), { me: 'part', her: '' });
  assert.deepStrictEqual(T({ type: 'comfort', size: 1, outcome: 'success' }, false, []), { me: 'ok', her: 'care' });
  assert.strictEqual(T(null, false, [{ type: 'pirates' }]).her, 'tense');
  assert.strictEqual(T(null, false, [{ type: 'together', close: true }]).her, 'warm');
  assert.strictEqual(T(null, false, [{ type: 'together', intimate: true }]).her, 'intim');
});

test('language rule covers actions too and comes last in the system prompt', () => {
  const s = SD.newGame(1);
  const p = C.buildPrompt({ character: C.defaultCharacter(), memory: C.newMemory(), settings: { lang: 'Ukrainian' }, game: SD.getState(s), rel: SD.relView(s), userText: 'привіт' });
  const sys = p.messages[0].content;
  const tail = sys.slice(-900);
  assert.ok(/ENTIRE reply in Ukrainian/.test(tail) && /\*asterisks\*/.test(tail), 'rule at the end');
  assert.ok(/не російською/.test(tail));
});

test('anti-repetition: recent openings are listed, face-to-face rule present', () => {
  const s = SD.newGame(1), mem = C.newMemory();
  mem.messages.push({ id: 1, role: 'user', text: 'hi', t: 0 }, { id: 2, role: 'assistant', text: "*Lyra's fingers dance across the keyboard* Hello.", t: 0 });
  const sys = C.buildPrompt({ character: C.defaultCharacter(), memory: mem, settings: {}, game: SD.getState(s), rel: SD.relView(s), userText: 'can you hear me?' }).messages[0].content;
  assert.ok(/start differently this time\)\n- \*Lyra's fingers dance across the keyboard\*/.test(sys));
  assert.ok(/face-to-face scene/.test(sys) && /answer their questions directly/.test(sys));
});

test('example message is used only until her voice is established', () => {
  const s = SD.newGame(1), mem = C.newMemory(), ch = C.defaultCharacter();
  const sysFor = () => C.buildPrompt({ character: ch, memory: mem, settings: {}, game: SD.getState(s), rel: SD.relView(s), userText: 'x' }).messages[0].content;
  assert.ok(sysFor().includes('mechanical keyboard'));
  for (let i = 0; i < 4; i++) mem.messages.push({ id: i * 2, role: 'user', text: 'q' + i, t: 0 }, { id: i * 2 + 1, role: 'assistant', text: 'Reply number ' + i + ' about drones', t: 0 });
  assert.ok(!sysFor().includes('mechanical keyboard'));
});

test('overused phrases are detected and banned in the prompt', () => {
  const mem = C.newMemory();
  for (const t of ["Lyra's fingers glide over the keyboard, eyes on data.", 'Hmm. Lyra\'s fingers glide over the keyboard again.', 'Something new entirely.'])
    mem.messages.push({ id: mem.nextId++, role: 'assistant', text: t, t: 0 });
  const o = C.overusedPhrases(mem);
  assert.ok(o.some(x => x.includes('fingers glide over the')), JSON.stringify(o));
  assert.strictEqual(o.length, 1, 'overlapping pieces of one phrase go in as that phrase (0.15.3 fix)');
});

test('a reply that repeats a recent opening is regenerated once', async () => {
  let n = 0;
  const llm = { async complete(msgs, opt) { n++; return { text: n === 1 ? "*Lyra's fingers glide over the keyboard* Data looks odd." : 'Hey. You look tired, captain.', cost: 0.001 }; } };
  const { s, comp } = setup(llm);
  s.companion.memory.messages.push({ id: 99, role: 'assistant', text: "*Lyra's fingers glide over the keyboard* Morning.", t: 0 });
  const r = await comp.chat('hi', SD.getState(s), [], SD.relView(s));
  assert.strictEqual(n, 2);
  assert.strictEqual(r.text, 'Hey. You look tired, captain.');
  assert.ok(Math.abs(r.cost - 0.002) < 1e-9, 'both calls are counted');
});

test('each stage maps to its own behaviour, and the stage block overrides a slow-burn sheet', () => {
  for (const [stage, expect, word] of [['acquaintances', 'acquaintances', 'do not flirt'], ['friends', 'friends', 'inside jokes'], ['close', 'close', 'flirt openly'], ['devoted', 'devoted', 'romantic couple']]) {
    const s = SD.newGame(1);
    SD.setStartStage(s, stage);
    assert.strictEqual(SD.relView(s).stage, expect, stage);
    const sys = C.buildPrompt({ character: C.defaultCharacter(), memory: C.newMemory(), settings: {}, game: SD.getState(s), rel: SD.relView(s), userText: 'x' }).messages[0].content;
    assert.ok(sys.includes(word), stage + ' -> ' + word);
    assert.ok(sys.indexOf('relationship with the player right now') > sys.indexOf('Kepler-42b'), 'relationship comes after the sheet');
  }
});

test('player actions are narrated only on explicit request', () => {
  const s = SD.newGame(1);
  const sys = C.buildPrompt({ character: C.defaultCharacter(), memory: C.newMemory(), settings: {}, game: SD.getState(s), rel: SD.relView(s), userText: 'x' }).messages[0].content;
  assert.ok(/Do not narrate what the player does, says or feels, unless the player explicitly asks/.test(sys));
});

test('initiative slider changes the instructions; high initiative means acting, not hinting', () => {
  const s = SD.newGame(1);
  const sysFor = v => { const c = C.defaultCharacter(); c.sliders.initiative = v; return C.buildPrompt({ character: c, memory: C.newMemory(), settings: {}, game: SD.getState(s), rel: SD.relView(s), userText: 'x' }).messages[0].content; };
  assert.ok(/Do not hint and wait: act/.test(sysFor(9)));
  assert.ok(/sometimes make the first move/.test(sysFor(5)));
  assert.ok(/follow the player's lead/.test(sysFor(1)));
  assert.strictEqual(C.defaultCharacter().sliders.initiative, 7);
});

test('no option menus: she decides with her own will', () => {
  const s = SD.newGame(1);
  for (const v of [1, 5, 9]) {
    const c = C.defaultCharacter(); c.sliders.initiative = v;
    const sys = C.buildPrompt({ character: c, memory: C.newMemory(), settings: {}, game: SD.getState(s), rel: SD.relView(s), userText: 'x' }).messages[0].content;
    assert.ok(/Never offer the player a menu of options/.test(sys) && /Your choices stick and carry consequences/.test(sys), 'initiative ' + v);
  }
});

test('grounding: the prompt lists what exists and forbids inventing it', () => {
  const s = SD.newGame(1);
  s.credits = 500; SD.buyItem(s, 'coffee'); SD.addItem(s, 'gift.vinyl', 1, { origin: 'bought', owner: 'captain' }); SD.giveItem(s, 'vinyl');
  s.companion.cond = { energy: 12, stress: 77 };
  const sys = C.buildPrompt({ character: C.defaultCharacter(), memory: C.newMemory(), settings: {}, game: SD.getState(s), rel: SD.relView(s), userText: 'I give you a diamond ring' }).messages[0].content;
  assert.ok(/Never invent money, loot, items/.test(sys));
  assert.ok(sys.includes('1 x Real coffee beans'), 'locker listed');
  assert.ok(sys.includes('Things you own that the captain gave you: Vintage vinyl record'));
  assert.ok(sys.includes('energy 12%, stress 77%'));
});

test('the model cannot change her condition or items through meta', () => {
  const s = SD.newGame(1);
  s.credits = 200; SD.buyItem(s, 'coffee');
  const before = JSON.stringify([s.companion.cond, s.items, s.credits]);
  SD.applyCompanionMeta(s, { mood: 'happy', rel: { trust: 1 }, cond: { energy: 100, stress: 0 }, locker: { vinyl: 9 }, owned: ['yacht'], items: [{ def: 'gift.vinyl', qty: 9, owner: 'her' }], credits: 9999 });
  assert.strictEqual(JSON.stringify([s.companion.cond, s.items, s.credits]), before);
});

test('saves from 0.2.x get condition, gift log and the item model on load', () => {
  const s = SD.newGame(5);
  delete s.items; s.v = 2; s.cargo = {}; delete s.companion.cond; delete s.companion.gifts;
  const back = SD.deserialize(SD.serialize(s));
  assert.ok(Array.isArray(back.items) && back.companion.cond.energy === 80 && Array.isArray(back.companion.gifts));
});

// ---------- diagnostics: cut-off replies ----------
const fakeFetch = body => async () => ({ ok: true, json: async () => body });
test('OpenRouter reply cut by max_tokens is reported with its reasoning tokens', async () => {
  const saved = global.fetch;
  global.fetch = fakeFetch({
    choices: [{ message: { content: '*She sighs.* "Fine, if it is for science... If' }, finish_reason: 'length' }],
    usage: { cost: 0.002, total_tokens: 3000, completion_tokens: 700, completion_tokens_details: { reasoning_tokens: 520 } },
  });
  try {
    const { comp } = setup(C.openRouterLLM({ key: 'test', model: 'x/y' }));
    const r = await comp.chat('Swear for the test, please', {}, [], null);
    assert.strictEqual(r.text, '*She sighs.* "Fine, if it is for science..."', 'cut text is kept up to the last full sentence');
    assert.deepStrictEqual(r.cut, { limit: C.CFG.replyTokens, out: 700, reasoning: 520 });
    assert.deepStrictEqual(r.usage, { finish: 'length', out: 700, reasoning: 520, limit: C.CFG.replyTokens });
  } finally { global.fetch = saved; }
});

test('a complete reply is not flagged as cut; stub replies carry no usage', async () => {
  const saved = global.fetch;
  global.fetch = fakeFetch({
    choices: [{ message: { content: 'All good, captain.\n<meta>{"mood":"calm","rel":{"trust":0,"affinity":0,"intimacy":0},"hint":null}</meta>' }, finish_reason: 'stop' }],
    usage: { cost: 0.001, total_tokens: 1200, completion_tokens: 60, completion_tokens_details: { reasoning_tokens: 0 } },
  });
  try {
    const { comp } = setup(C.openRouterLLM({ key: 'test', model: 'x/y' }));
    const r = await comp.chat('Status?', {}, [], null);
    assert.strictEqual(r.cut, null);
    assert.strictEqual(r.usage.finish, 'stop');
    assert.strictEqual(r.usage.out, 60);
  } finally { global.fetch = saved; }
  const { comp: stubComp } = setup();
  const r2 = await stubComp.chat('Hi', {}, [], null);
  assert.strictEqual(r2.cut, null);
  assert.strictEqual(r2.usage, null);
});

test('trimCut: ends a cut reply cleanly, closes open *actions* and «quotes»', () => {
  assert.strictEqual(C.trimCut('*Вона бере платівку.* «Тож тримай.» *Вона робить паузу, ніби збир'), '*Вона бере платівку.* «Тож тримай.»');
  assert.strictEqual(C.trimCut('«От халепа, цей конвертер знову вирішив, що він — художник, і малює перебої просто посеред калібрування. Якщ'),
    '«От халепа, цей конвертер знову вирішив, що він — художник, і малює перебої просто посеред калібрування.»');
  // last full sentence too far back: trail off at the last whole word
  assert.strictEqual(C.trimCut('*Вона сміється.* «Слухай, я знаю. Спокуса — це коли двоє опиняються в одному просторі, і раптом стає тісно,'),
    '*Вона сміється.* «Слухай, я знаю. Спокуса — це коли двоє опиняються в одному просторі, і раптом стає тісно…»');
  assert.strictEqual(C.trimCut('Hello there captain how'), 'Hello there captain…');
  assert.strictEqual(C.trimCut('Single'), 'Single');
});

// fetch mock that records request bodies and answers with a list of {status, body}
function scriptedFetch(answers) {
  const bodies = [];
  const f = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    const a = answers[Math.min(bodies.length - 1, answers.length - 1)];
    return { ok: a.status === 200, status: a.status, json: async () => a.body };
  };
  f.bodies = bodies;
  return f;
}
const okBody = { choices: [{ message: { content: 'Sure.' }, finish_reason: 'stop' }], usage: { cost: 0.001, completion_tokens: 5 } };

test('OpenRouter requests ask for no hidden reasoning and leave token headroom', async () => {
  const saved = global.fetch;
  global.fetch = scriptedFetch([{ status: 200, body: okBody }]);
  try {
    const llm = C.openRouterLLM({ key: 'test', model: 'x/y' });
    await llm.complete([{ role: 'user', content: 'hi' }]);
    const b = global.fetch.bodies[0];
    assert.deepStrictEqual(b.reasoning, { enabled: false });
    assert.ok(b.max_tokens >= 1500, 'max_tokens ' + b.max_tokens);
  } finally { global.fetch = saved; }
});

test('a model with mandatory reasoning: retry without the reasoning switch, then stop sending it', async () => {
  const saved = global.fetch;
  global.fetch = scriptedFetch([
    { status: 400, body: { error: { message: 'Reasoning is mandatory for this endpoint and cannot be disabled.' } } },
    { status: 200, body: okBody },
  ]);
  try {
    const llm = C.openRouterLLM({ key: 'test', model: 'x/y' });
    const r = await llm.complete([{ role: 'user', content: 'hi' }]);
    assert.strictEqual(r.text, 'Sure.');
    await llm.complete([{ role: 'user', content: 'again' }]);
    const bs = global.fetch.bodies;
    assert.strictEqual(bs.length, 3);
    assert.ok(bs[0].reasoning && !bs[1].reasoning && !bs[2].reasoning);
  } finally { global.fetch = saved; }
});

test('other 400 errors are not retried', async () => {
  const saved = global.fetch;
  global.fetch = scriptedFetch([{ status: 400, body: { error: { message: 'Invalid model id' } } }]);
  try {
    const llm = C.openRouterLLM({ key: 'test', model: 'x/y' });
    await assert.rejects(() => llm.complete([{ role: 'user', content: 'hi' }]), /Invalid model id/);
    assert.strictEqual(global.fetch.bodies.length, 1);
  } finally { global.fetch = saved; }
});

// ---------- dice checks (0.4.0) ----------
const decideWith = s => cls => ({ check: SD.resolveAttempt(s, cls), rel: SD.relView(s) });

test('classifier reply is parsed defensively', () => {
  assert.deepStrictEqual(C.parseClassify('nope'), { attempt: false });
  assert.deepStrictEqual(C.parseClassify('{"attempt":true,"type":"bribe"}'), { attempt: false });
  assert.deepStrictEqual(C.parseClassify('Sure: {"attempt":true,"type":"intimacy","size":7,"goal":"kiss"}'), { attempt: true, type: 'intimacy', size: 3, goal: 'kiss' });
  assert.deepStrictEqual(C.parseClassify('{"attempt":false}'), { attempt: false });
});

test('an attempt: the game rolls before she answers; the roll line sits between the messages; the model gets the verdict', async () => {
  let sys = '';
  const llm = { async complete(msgs, opt) {
    if (msgs[0].content.startsWith('[TASK:CLASSIFY]')) return { text: '{"attempt":true,"type":"intimacy","size":1,"goal":"say_something_seductive"}', cost: 0.0001, tokens: 300 };
    sys = msgs[0].content;
    return { text: '*She raises an eyebrow.* "Nice try."\n<meta>{"mood":"happy","rel":{"trust":2,"affinity":2,"intimacy":2},"hint":null}</meta>', cost: 0.001 };
  } };
  const { s, comp } = setup(llm);
  const r = await comp.chat('say something seductive', SD.getState(s), [], SD.relView(s), { decide: decideWith(s), openGoals: [] });
  assert.ok(r.check && r.check.line.startsWith('🎲 Intimacy (say something seductive): '));
  assert.deepStrictEqual(r.meta.rel, { trust: 0, affinity: 0, intimacy: 0 }, 'model rel is ignored on attempt turns');
  assert.ok(Math.abs(r.cost - 0.0011) < 1e-9, 'classifier cost is counted');
  assert.strictEqual(r.classified.tokens, 300);
  assert.deepStrictEqual(s.companion.memory.messages.map(m => m.role), ['user', 'roll', 'assistant']);
  assert.ok(/decided by the game; you cannot change it/.test(sys));
  assert.ok(/Outcome: (YES|NOT NOW|NO)/.test(sys));
  assert.ok(/Never mention dice/.test(sys));
  // the roll line never goes to the model as conversation
  const built = C.buildPrompt({ character: s.companion.character, memory: s.companion.memory, game: SD.getState(s), rel: SD.relView(s), userText: 'hi' });
  assert.ok(!built.messages.slice(1).some(m => /🎲/.test(m.content)));
});

test('normal talk: no roll, no check block, the model rel works as before', async () => {
  let decided = 0, sys = '';
  const llm = { async complete(msgs) {
    if (msgs[0].content.startsWith('[TASK:CLASSIFY]')) return { text: '{"attempt":false}', cost: 0 };
    sys = msgs[0].content;
    return { text: 'All quiet.\n<meta>{"mood":"calm","rel":{"trust":1,"affinity":0,"intimacy":0},"hint":null}</meta>', cost: 0 };
  } };
  const { s, comp } = setup(llm);
  const r = await comp.chat('how are the drones?', SD.getState(s), [], SD.relView(s), { decide: cls => { decided++; return decideWith(s)(cls); } });
  assert.strictEqual(decided, 0);
  assert.strictEqual(r.check, null);
  assert.strictEqual(r.meta.rel.trust, 1);
  assert.ok(!/decided by the game/.test(sys));
});

test('blocked input is never sent to the classifier', async () => {
  const llm = fakeLLM('x');
  const { s, comp } = setup(llm);
  const r = await comp.chat('a 12 year old schoolgirl in sexual context', SD.getState(s), [], SD.relView(s), { decide: decideWith(s) });
  assert.ok(r.blocked);
  assert.strictEqual(llm.calls.length, 0);
});

test('classifier sees open goals so the same ask keeps the same key; stub classifier works offline', async () => {
  const msgs = C.classifyPrompt('Lyra', '', 'kiss me', [{ goal: 'intimacy:kiss', pressure: 2 }]);
  assert.ok(msgs[0].content.includes('intimacy:kiss'));
  const { s, comp } = setup(C.stubLLM('Lyra'));
  const r = await comp.chat('Kiss me, Lyra', SD.getState(s), [], SD.relView(s), { decide: decideWith(s) });
  assert.ok(r.check && r.check.gated, 'stub: a kiss at acquaintances is too early');
  assert.ok(/\(acquaintances; from friends\) — refused/.test(r.check.line), '0.15.3: the line says what opens it: ' + r.check.line);
  const p = C.checkPrompt(r.check);
  assert.ok(/too early between you/.test(p) && /not a quarrel/.test(p) && /goes on/.test(p) && /not even "with a condition"/.test(p), '0.15.3: a light no that keeps the moment');
  const r2 = await comp.chat('How is the drill?', SD.getState(s), [], SD.relView(s), { decide: decideWith(s) });
  assert.strictEqual(r2.check, null);
});

test('0.4.1: classifier knows words vs acts, names are not flirting, unsure means no; it sees six recent lines', async () => {
  const sys = C.classifyPrompt('Lyra', '', 'x', [])[0].content;
  assert.ok(/1 = words \(a compliment, flirting, a confession/.test(sys));
  assert.ok(/2 = light physical or romantic acts \(a kiss/.test(sys));
  assert.ok(/naming a machine/.test(sys));
  assert.ok(/not sure it is an attempt, answer \{"attempt":false\}/.test(sys));
  let user = '';
  const llm = { async complete(msgs) {
    if (msgs[0].content.startsWith('[TASK:CLASSIFY]')) { user = msgs[1].content; return { text: '{"attempt":false}', cost: 0 }; }
    return { text: 'Sure.', cost: 0 };
  } };
  const { s, comp } = setup(llm);
  for (let i = 1; i <= 8; i++) s.companion.memory.messages.push({ id: 100 + i, role: i % 2 ? 'user' : 'assistant', text: `line ${i} ` + 'x'.repeat(i === 8 ? 900 : 10), t: 0 });
  await comp.chat('Kiss of the Abyss, for the beer machine 😏', SD.getState(s), [], SD.relView(s), { decide: decideWith(s) });
  assert.ok(!/line 2 /.test(user) && /line 3 /.test(user) && /line 8 /.test(user), 'last six lines');
  assert.ok(!/x{301}/.test(user), 'long lines are cut');
});

test('0.4.1: a refusal forbids a conditional yes; "not now" allows one', () => {
  const base = { type: 'intimacy', goal: 'intimacy:kiss', reasons: [], crit: null };
  assert.ok(/not even "with a condition"/.test(C.checkPrompt(Object.assign({}, base, { outcome: 'refused' }))));
  assert.ok(/a condition, a delay or a smaller version/.test(C.checkPrompt(Object.assign({}, base, { outcome: 'partial' }))));
  assert.ok(!/not even/.test(C.checkPrompt(Object.assign({}, base, { outcome: 'success' }))));
});

test('0.4.2: for words, each outcome says how it shows; a refused compliment does not melt her', () => {
  const base = { type: 'intimacy', size: 1, goal: 'intimacy:compliment', reasons: [], crit: null };
  const p = o => C.checkPrompt(Object.assign({}, base, { outcome: o }));
  assert.ok(/It lands: let it show/.test(p('success')));
  assert.ok(/deflect it/.test(p('partial')));
  assert.ok(/It does not move you.*no blush, no melting, no stepping closer/.test(p('refused')));
  assert.ok(!/not even "with a condition"/.test(p('refused')), 'the act rule is for acts, not words');
  assert.ok(/not even "with a condition"/.test(C.checkPrompt(Object.assign({}, base, { size: 2, goal: 'intimacy:kiss', outcome: 'refused' }))));
});

test('0.4.2: after pushing has cost trust, she remembers it as a fact (once per goal)', async () => {
  const llm = { async complete(msgs) {
    if (msgs[0].content.startsWith('[TASK:CLASSIFY]')) return { text: '{"attempt":true,"type":"request","size":3,"goal":"big_favour"}', cost: 0 };
    return { text: 'No.', cost: 0 };
  } };
  const { s, comp } = setup(llm);
  let hurtSeen = 0;
  for (let i = 0; i < 6; i++) {
    const r = await comp.chat('do me a big favour', SD.getState(s), [], SD.relView(s), { decide: decideWith(s) });
    SD.commitAttempt(s);
    if (r.check.hurt) hurtSeen++;
  }
  const facts = s.companion.memory.facts.filter(f => /kept pushing me about "big favour"/.test(f.text));
  if (hurtSeen) assert.strictEqual(facts.length, 1);
  else assert.strictEqual(facts.length, 0);
});

test('0.4.3: the model may not invent world events; initiative is personal; reactions stick to the listed events', () => {
  const s = SD.newGame(1); s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
  const ctx = { character: s.companion.character, memory: s.companion.memory, game: SD.getState(s), rel: SD.relView(s) };
  const chat = C.buildPrompt(Object.assign({ userText: 'hi' }, ctx)).messages[0].content;
  assert.ok(/Only the game creates events\. Never invent alarms, sensor readings/.test(chat));
  assert.ok(/While docked, the ship is safe and quiet/.test(chat));
  assert.ok(/Initiative is about you as a person .* never about creating events in the world/.test(chat));
  const react = C.buildPrompt(Object.assign({ mode: 'react', events: [{ text: 'You rested at the station and feel better.' }] }, ctx)).messages[0].content;
  assert.ok(/only to the listed events: do not add new ones/.test(react));
});

test('0.4.4: a new relationship stage becomes a pinned memory she always keeps', async () => {
  const { s, comp } = setup(fakeLLM('Oh. Friends, then.\n<meta>{"mood":"happy","rel":{"trust":0,"affinity":0,"intimacy":0},"hint":null}</meta>'));
  Object.assign(s.companion.rel, { trust: 40, affinity: 40, intimacy: 25 }); s.time = 3600;
  SD.updateStage(s);
  await comp.react(SD.getState(s), SD.drainEvents(s), SD.relView(s));
  const f = s.companion.memory.facts.find(x => /became real friends/.test(x.text));
  assert.ok(f && f.pinned);
  assert.ok(s.companion.memory.messages.some(m => m.role === 'event' && /are now friends/.test(m.text)));
});

test('0.4.5: a reaction tells the model exactly what happened, not a bare "(ship event)"', () => {
  const s = SD.newGame(1); s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
  const b = C.buildPrompt({ character: s.companion.character, memory: s.companion.memory, game: SD.getState(s), rel: SD.relView(s), mode: 'react',
    events: [{ type: 'gift', text: 'The captain gave you a gift: Vintage vinyl record (you already got this recently; react briefly).' }] });
  const last = b.messages[b.messages.length - 1].content;
  assert.ok(/^\(What just happened, and nothing else: The captain gave you a gift: Vintage vinyl record/.test(last), last);
  assert.ok(!b.messages.some(m => m.content === '(ship event)'));
  assert.ok(!/intercom/.test(b.messages[0].content));
});

test('0.4.5: an invented alarm while docked is caught by code and rewritten once', async () => {
  const calls = [];
  const llm = { async complete(msgs) {
    calls.push(msgs[0].content);
    return { text: calls.length === 1
      ? '*Ліра різко випростується, коли на консолі блимає жовтий індикатор.* «Сканер показує невеликий об\'єкт на нашому курсі.»'
      : '*Вона крутить платівку в руках.* «Ще одна? Ти мене балуєш.»', cost: 0.001 };
  } };
  const { s, comp } = setup(llm);
  const ev = [{ type: 'gift', importance: 2, text: 'The captain gave you a gift: Vintage vinyl record (you already got this recently; react briefly).' }];
  const r = await comp.react(SD.getState(s), ev, SD.relView(s));
  assert.strictEqual(calls.length, 2);
  assert.ok(/Your draft invented an event/.test(calls[1]));
  assert.ok(/балуєш/.test(r.text));
  assert.ok(Math.abs(r.cost - 0.002) < 1e-9, 'both calls are paid for');
});

test('0.17.13: ▶ go on — she continues with no words from the captain, no rel change; a scene is longer', async () => {
  const calls = [];
  const llm = { async complete(msgs, o) { calls.push({ msgs, o }); return { text: '*Вона продовжує тихо розповідати.* «А потім…»\n<meta>{"mood":"tender","rel":{"trust":2,"affinity":2,"intimacy":2},"hint":null}</meta>', cost: 0.001 }; } };
  const { s, comp } = setup(llm);
  const r = await comp.goOn(SD.getState(s), [], SD.relView(s));
  assert.ok(/потім/.test(r.text));
  assert.deepStrictEqual(r.meta.rel, { trust: 0, affinity: 0, intimacy: 0 }, 'listening changes nothing by itself');
  const m = calls[0].msgs;
  assert.ok(/stays silent and keeps listening/.test(m[m.length - 1].content));
  assert.ok(/Continue from exactly where your last reply ended/.test(m[0].content));
  assert.ok(comp.goOn.length >= 3);
  s.companion.settings.adult = true;
  await comp.goOn(SD.getState(s), [], SD.relView(s), { intimate: true });
  assert.strictEqual(calls[1].o.maxTokens, C.CFG.sceneTokens);
  assert.ok(/400-800 words/.test(calls[1].msgs[0].content) && /or nothing at all/.test(calls[1].msgs[0].content));
});

test('0.4.5: the guard stays quiet when danger is real or the talk is normal', () => {
  const docked = { location: 'docked at the station', danger: '' };
  assert.ok(C.inventsEvent('Сканер показує об\'єкт', { game: docked, events: [], mode: 'chat' }));
  assert.ok(!C.inventsEvent('Сканер показує тріщину', { game: { location: 'clamped to an asteroid', danger: 'this asteroid is cracked' }, events: [], mode: 'react' }));
  assert.ok(!C.inventsEvent('That hit rattled the sensors', { game: docked, events: [{ type: 'hazard' }], mode: 'react' }));
  assert.ok(!C.inventsEvent('The scanner suite needs a firmware update', { game: { location: 'in flight', danger: '' }, events: [], mode: 'chat' }), 'normal talk in flight is not checked');
  assert.ok(!C.inventsEvent('Ще одна платівка? Ти мене балуєш.', { game: docked, events: [], mode: 'react' }));
});

test('0.4.6: any character sheet maps onto the hook catalog; junk is dropped; the editor text round-trips', async () => {
  const hooks = SD.HOOK_KEYS;
  assert.deepStrictEqual(C.parseInterests('[{"hook":"ore:ice","why":"for her greenhouse"},{"hook":"money:lots"},{"hook":"ore:ice"}]', hooks), [{ hook: 'ore:ice', why: 'for her greenhouse' }]);
  assert.ok(/ONLY from this list of hooks: ore:ice/.test(C.interestsPrompt({ name: 'Mira', backstory: 'botanist' }, hooks)[0].content));
  const t = C.interestsToText([{ hook: 'ore:crystal', why: 'for her drone prototype' }, { hook: 'tag:music', why: '' }]);
  assert.strictEqual(t, 'ore:crystal — for her drone prototype\ntag:music');
  const back = C.interestsFromText(t + '\nfly:moon — nope', hooks);
  assert.deepStrictEqual(back.list, [{ hook: 'ore:crystal', why: 'for her drone prototype' }, { hook: 'tag:music', why: '' }]);
  assert.deepStrictEqual(back.bad, ['fly:moon — nope']);
  // a different character gets different wants (stub reads keywords offline)
  const { comp } = setup(C.stubLLM('Mira'));
  const botanist = C.create({ character: { name: 'Mira', backstory: 'A botanist who keeps a tiny greenhouse and reads old paper books.' }, memory: C.newMemory(), llm: C.stubLLM('Mira') });
  const r = await botanist.extractInterests(hooks);
  assert.deepStrictEqual(r.list.map(x => x.hook).sort(), ['ore:ice', 'tag:books']);
  assert.ok(C.defaultCharacter().interests.some(x => x.hook === 'ore:crystal'), 'Lyra ships with her own hooks');
});

test('0.4.6: she knows her wishes; the classifier sees them and a clear "no" declines one', async () => {
  const s = SD.newGame(1); s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
  SD.wants(s).active.push({ id: 'w3', kind: 'together', born: 0, due: 480, level: 1, got: 0 });
  const sys = C.buildPrompt({ character: s.companion.character, memory: s.companion.memory, game: SD.getState(s), rel: SD.relView(s), userText: 'hi' }).messages[0].content;
  assert.ok(/Your own wishes right now .*downtime together.*\(you already asked once\)/.test(sys));
  let cls = '';
  const llm = { async complete(msgs) {
    if (msgs[0].content.startsWith('[TASK:CLASSIFY]')) { cls = msgs[0].content; return { text: '{"attempt":false,"declines":"w3"}', cost: 0 }; }
    return { text: 'Fine. Another time.', cost: 0 };
  } };
  const comp = C.create({ character: s.companion.character, memory: s.companion.memory, settings: s.companion.settings, llm, now: () => s.time });
  await comp.chat('No, not today, I am too tired.', SD.getState(s), [], SD.relView(s), {
    decide: decideWith(s), wishes: SD.wantsView(s).map(w => ({ id: w.id, desc: w.desc })), onDecline: id => SD.declineWant(s, id) });
  assert.ok(/\[w3\] downtime together/.test(cls));
  assert.strictEqual(SD.wantsView(s).length, 0);
  assert.deepStrictEqual(C.parseClassify('{"attempt":false,"declines":"drop table"}'), { attempt: false });
});

test('0.4.6: reactions to small things are capped short; big moments keep room', async () => {
  const caps = [];
  const llm = { async complete(msgs, opt) { caps.push(opt.maxTokens); return { text: 'Thanks.', cost: 0 }; } };
  const { s, comp } = setup(llm);
  await comp.react(SD.getState(s), [{ type: 'gift', importance: 2, text: 'The captain gave you a gift: Real coffee beans (you already got this recently; react briefly).' }], SD.relView(s));
  await comp.react(SD.getState(s), [{ type: 'gift', importance: 3, text: 'The captain gave you a gift: Vintage vinyl record (a keepsake).' }], SD.relView(s));
  assert.deepStrictEqual(caps, [C.CFG.smallReactTokens, C.CFG.replyTokens]);
});

test('0.4.8: the classifier hears concrete promises; she knows them; vague or unknown ones are dropped', async () => {
  const sys = C.classifyPrompt('Lyra', '', 'x', [], [])[0].content;
  assert.ok(/concrete promise/.test(sys) && /ore:crystal/.test(sys) && /Vague words/.test(sys));
  assert.deepStrictEqual(C.parseClassify('{"attempt":false,"promise":{"what":"ore:crystal","want":"w2"}}'), { attempt: false, promise: { what: 'ore:crystal', want: 'w2' } });
  assert.deepStrictEqual(C.parseClassify('{"attempt":false,"promise":{"what":"a pony"}}'), { attempt: false });
  const s = SD.newGame(1); s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
  const llm = { async complete(msgs) {
    if (msgs[0].content.startsWith('[TASK:CLASSIFY]')) return { text: '{"attempt":false,"promise":{"what":"place:new_sector","want":null}}', cost: 0 };
    return { text: 'I will hold you to that.', cost: 0 };
  } };
  const comp = C.create({ character: s.companion.character, memory: s.companion.memory, settings: s.companion.settings, llm, now: () => s.time });
  await comp.chat('Next run we jump somewhere new, I promise.', SD.getState(s), [], SD.relView(s), { decide: decideWith(s), onPromise: pr => SD.makePromise(s, pr) });
  assert.strictEqual(SD.promisesView(s)[0].what, 'place:new_sector');
  const p2 = C.buildPrompt({ character: s.companion.character, memory: s.companion.memory, game: SD.getState(s), rel: SD.relView(s), userText: 'hi' }).messages[0].content;
  assert.ok(/The captain promised you .*a trip to a new sector \(~10 min left\)/.test(p2));
});

test('0.11.3 course orders: the classifier names a target from the list; the game flies it; she hears the result before she answers', async () => {
  const sys = C.classifyPrompt('Lyra', '', 'x', [], [])[0].content;
  assert.ok(/"course":"<one of: contract, station, inward, outward, ore:ice/.test(sys) && /not a question about the way/.test(sys));
  assert.deepStrictEqual(C.parseClassify('{"attempt":false,"course":"contract"}'), { attempt: false, course: 'contract' });
  assert.deepStrictEqual(C.parseClassify('{"attempt":false,"course":"the moon"}'), { attempt: false });
  // without a model: keywords (an order needs a verb of going; a question is not an order)
  assert.strictEqual(C.courseKeywords('Ліро, вези нас до активного квесту'), 'contract');
  assert.strictEqual(C.courseKeywords('давай додому'), 'station');
  assert.strictEqual(C.courseKeywords('летимо глибше'), 'outward');
  assert.strictEqual(C.courseKeywords('стоп двигуни'), 'stop');
  assert.strictEqual(C.courseKeywords('fly us to the nearest ice'), 'ore:ice');
  assert.strictEqual(C.courseKeywords('куди летіти до квесту?'), null);
  assert.strictEqual(C.courseKeywords('я люблю лід'), null);
  // the whole loop with a model that only names the target
  const s = SD.newGame(5); s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.lastEncounter = 1e9;
  let k = null; for (let e = 0; e < 80 && !k; e++) { s.time = e * SD.CONTRACT.refresh; k = SD.board(s).offers.find(o => o.dest === 1 && o.type === 'delivery'); }
  SD.takeContract(s, k.id);
  let seen = '';
  const llm = { async complete(msgs) {
    if (msgs[0].content.startsWith('[TASK:CLASSIFY]')) return { text: '{"attempt":false,"course":"contract"}', cost: 0 };
    seen = msgs.map(m => m.content).join('\n'); return { text: 'Course laid in.', cost: 0 };
  } };
  const comp = C.create({ character: s.companion.character, memory: s.companion.memory, settings: s.companion.settings, llm, now: () => s.time });
  const onCourse = to => { const r = SD.orderCourse(s, to); SD.recordEvents(s, r.events); return SD.drainEvents(s); };
  await comp.chat('Lyra, take us to the contract', SD.getState(s), [], SD.relView(s), { decide: decideWith(s), onCourse });
  assert.strictEqual(s.act.type, 'jump', 'docked: the autopilot starts with the jump');
  assert.ok(/At the captain's word you set the autopilot to the contract/.test(seen), seen.slice(-600));
  assert.ok(/Never claim you set, changed or will set a course on your own/.test(seen));
  assert.ok(/The captain holds the helm, not you/.test(seen) && /do not hand the choice back: pick one place/.test(seen), 'a «take us somewhere» gets her own pick, not the controls (0.15.3 fix)');
  // a refused course: she hears why
  const t = SD.newGame(5); t.companion.character = C.defaultCharacter(); t.companion.memory = C.newMemory(); seen = '';
  const comp2 = C.create({ character: t.companion.character, memory: t.companion.memory, settings: t.companion.settings, llm, now: () => t.time });
  await comp2.chat('Lyra, take us to the contract', SD.getState(t), [], SD.relView(t), { decide: decideWith(t), onCourse: to => { const r = SD.orderCourse(t, to); SD.recordEvents(t, r.events); return SD.drainEvents(t); } });
  assert.ok(/the game cannot set that course: There is no contract to follow/.test(seen));
  // the test stub hears it too
  const u = setup(); let got = null;
  await u.comp.chat('Ліро, вези нас додому', SD.getState(u.s), [], SD.relView(u.s), { decide: decideWith(u.s), onCourse: to => { got = to; return []; } });
  assert.strictEqual(got, 'station');
});

test('0.11.4 places: she knows the wrecks and debris fields the sensors know, how many signatures are unknown, and invents no others', () => {
  let s = null;
  for (let sd = 1; sd < 300 && !s; sd++) { const g = SD.newGame(sd); if (g.sectorOf || SD.sectorOf(g).pois.some(p => p.kind === 'wreck')) s = g; }
  const w = SD.sectorOf(s).pois.find(p => p.kind === 'wreck');
  s.pois[s.sector + ':' + w.id] = { found: 0 };
  const g = SD.getState(s);
  const sys = C.buildPrompt({ character: { name: 'Lyra', age: 28 }, memory: { messages: [], summaries: [], facts: [], journals: [] }, settings: {}, game: g, rel: SD.relView(s), events: [], userText: 'what is out there?' }).messages[0].content;
  assert.ok(sys.includes(`the wreck ${w.name} (a ${w.cls}; still to salvage: cargo hold, bridge, reactor)`), sys.slice(0, 200));
  assert.ok(/Never invent other wrecks, stations or places/.test(sys));
});

test('0.5.0: during an encounter she may talk about pirates and scanners (real danger), and knows what she would choose', () => {
  const ev = { type: 'encounter', importance: 3, text: SD.eventInfo({ type: 'encounter', desc: 'A Pirate cutter cuts across our course and demands cargo.', prefer: 'Pay them off', insist: true })[1] };
  assert.ok(/You think we should: Pay them off, and you feel strongly about it/.test(ev.text));
  assert.ok(!C.inventsEvent('Сканер бачить піратський катер!', { game: { location: 'in flight', danger: 'A Pirate cutter cuts across our course' }, events: [ev], mode: 'react' }));
  const g = { location: 'in flight', danger: '', injured: true };
  const s = SD.newGame(1); s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
  const sys = C.buildPrompt({ character: s.companion.character, memory: s.companion.memory, game: Object.assign(SD.getState(s), { injured: true }), rel: SD.relView(s), userText: 'hi' }).messages[0].content;
  assert.ok(/You were hurt in a fight/.test(sys));
});

test('0.5.1: no invented points in talk; a report gets the exact numbers, is kept as a table, and asking changes nothing', async () => {
  const s = SD.newGame(1); s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
  const chat = C.buildPrompt({ character: s.companion.character, memory: s.companion.memory, game: SD.getState(s), rel: SD.relView(s), userText: 'hi' }).messages[0].content;
  assert.ok(/Never invent points, scores or percentages/.test(chat));
  let sys = '', last = '';
  const llm = { async complete(msgs) { sys = msgs[0].content; last = msgs[msgs.length - 1].content;
    return { text: 'Not bad, captain. A good run.\n<meta>{"mood":"happy","rel":{"trust":2,"affinity":2,"intimacy":2},"hint":null}</meta>', cost: 0.001 }; } };
  const comp = C.create({ character: s.companion.character, memory: s.companion.memory, settings: s.companion.settings, llm, now: () => s.time });
  const text = SD.reportText(SD.reportData(s));
  const r = await comp.report(text, SD.getState(s), SD.relView(s));
  assert.ok(/asked you for a report/.test(sys) && /Use ONLY these numbers/.test(sys) && sys.includes(text));
  assert.strictEqual(last, '(The captain asks you for a report.)');
  assert.deepStrictEqual(r.meta.rel, { trust: 0, affinity: 0, intimacy: 0 });
  assert.deepStrictEqual(s.companion.memory.messages.map(m => m.role), ['report', 'assistant']);
  assert.ok(s.companion.memory.messages[0].text.startsWith('Report · last'));
});

test('reactions to events never change the relationship (the game decides); she is told about a fresh wish', async () => {
  const { s, comp } = setup(fakeLLM('*She winces.* That again?\n<meta>{"mood":"annoyed","rel":{"trust":0,"affinity":-2,"intimacy":0},"hint":null}</meta>'));
  const r = await comp.react(SD.getState(s), [{ type: 'mined', importance: 1, text: 'Drilled 2 Cobalt.' }], SD.relView(s));
  assert.deepStrictEqual(r.meta.rel, { trust: 0, affinity: 0, intimacy: 0 });
  assert.strictEqual(r.meta.mood, 'annoyed', 'her mood still shows');
  const g = Object.assign(SD.getState(s), { recentWish: 'to drill a cracked, hazardous asteroid' });
  const sys = C.buildPrompt({ character: s.companion.character, memory: s.companion.memory, game: g, rel: SD.relView(s), mode: 'react', events: [] }).messages[0].content;
  assert.ok(/The captain just did what you wished for: to drill a cracked/.test(sys));
});

test('classifier: a confession that starts with "you\'re right" is intimacy words, not appreciation; facts follow the chat language', async () => {
  const sys = C.classifyPrompt('Lyra', '', 'x', [], [])[0].content;
  assert.ok(/confession or flirty admission .* is intimacy words \(size 1\)/.test(sys));
  assert.ok(/\("you're right", "ти права"\) does not make it appreciation/.test(sys));
  const s = SD.newGame(1); s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
  s.companion.settings = Object.assign({}, s.companion.settings, { lang: 'Ukrainian' });
  let factsSys = '';
  const llm = { async complete(msgs) {
    if (msgs[0].content.startsWith('[TASK:CLASSIFY]')) return { text: '{"attempt":false}', cost: 0 };
    if (msgs[0].content.startsWith('[TASK:FACTS]')) { factsSys = msgs[0].content; return { text: '[]', cost: 0 }; }
    if (msgs[0].content.startsWith('[TASK:')) return { text: '[]', cost: 0 };
    return { text: 'Гаразд.\n<meta>{"mood":"calm","rel":{"trust":0,"affinity":0,"intimacy":0},"hint":null}</meta>', cost: 0 };
  } };
  const comp = C.create({ character: s.companion.character, memory: s.companion.memory, settings: s.companion.settings, llm, now: () => s.time });
  for (let i = 0; i < C.CFG.factEvery; i++) await comp.chat('ok ' + i, SD.getState(s), [], SD.relView(s));
  await comp.maintain();
  assert.ok(/written in Ukrainian/.test(factsSys), factsSys);
});

test('0.7.0: the workbench calls: the model maps an idea onto a known category or says it is impossible; names pass the safety filter', async () => {
  const SDk = SD.craftView(SD.newGame(1)).cats, keys = SDk.map(c => c.key);
  assert.ok(/\[TASK:CRAFTMAP\]/.test(C.craftMapPrompt('a lamp', ['Electronics ×1'], SDk)[0].content));
  assert.deepStrictEqual(C.parseCraftMap('{"cat":"decor","tags":["warm","Bad Tag!"]}', keys), { cat: 'decor', tags: ['warm'] });
  assert.ok(C.parseCraftMap('{"cat":"spaceship"}', keys).error, 'unknown category');
  assert.ok(C.parseCraftMap('{"impossible":true,"why":"alive"}', keys).impossible);
  // owner's bug report: the reason was cut mid-sentence ("…; it's a personal device, and")
  const long = 'A sex toy is not a small handmade decorative or functional craft item from these materials; it is a personal device, and it needs parts the bench does not have.';
  const why = C.parseCraftMap(JSON.stringify({ impossible: true, why: long }), keys).why;
  assert.ok(why.length <= 161 && (/[.!?]$/.test(why) || /…$/.test(why)) && !/ and$/.test(why), why);
  assert.strictEqual(C.shortText('Short and whole.', 160), 'Short and whole.');
  assert.ok(/in Ukrainian/.test(C.craftMapPrompt('x', [], SDk, 'Ukrainian')[0].content), 'the reason comes in the conversation language');
  assert.strictEqual(C.parseCraftName('{"name":"Kiss the schoolgirl","desc":"x"}'), null, 'safety filter on names');
  assert.deepStrictEqual(C.parseCraftName('{"name":"Glowworm","desc":"Wired by hand.","looks":"A small blue lamp."}'), { name: 'Glowworm', desc: 'Wired by hand.', looks: 'A small blue lamp.' });
  const llm = { async complete(msgs) { return { text: msgs[0].content.startsWith('[TASK:CRAFTMAP]') ? 'no json here' : '{"name":"Glowworm","desc":"d","looks":"l"}', cost: 0 }; } };
  const comp = C.create({ character: C.defaultCharacter(), memory: C.newMemory(), settings: { lang: 'Ukrainian' }, llm });
  const r = await comp.craftPlan('зробити нічник', ['Electronics ×1'], SDk);
  assert.ok(r.cat === 'decor' && r.guessed, 'a broken answer falls back to keywords');
  assert.strictEqual((await comp.craftPlan('a strange little thing', [], SDk)).cat, 'other', '0.15.5: an idea that fits nothing is made as Other');
  assert.strictEqual((await comp.craftName({ catName: 'lamp', materials: ['Electronics'], q: 2, tags: [] })).result.name, 'Glowworm');
  assert.ok(/Write in Ukrainian/.test(C.craftNamePrompt({ catName: 'lamp', materials: [], q: 2, tags: [] }, 'Ukrainian')[0].content));
});

test('appreciation: the classifier tells praise for her work from compliments to her person; the game counts it, not the model', async () => {
  const sys = C.classifyPrompt('Lyra', '', 'x', [], [])[0].content;
  assert.ok(/Praise for what Lyra DID .* is appreciation, not intimacy/.test(sys) && /"tookAdvice":true/.test(sys));
  assert.ok(/Compliments about who Lyra IS as a person .* are intimacy words/.test(sys));
  assert.deepStrictEqual(C.parseClassify('{"attempt":false,"appreciation":true,"tookAdvice":true}'), { attempt: false, appreciation: true, tookAdvice: true });
  const s = SD.newGame(1); s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
  SD.recordEvents(s, [{ type: 'scanned', ore: 'crystal', stability: 0, rich: false, left: 21 }]);
  const llm = { async complete(msgs) {
    if (msgs[0].content.startsWith('[TASK:CLASSIFY]')) return { text: '{"attempt":false,"appreciation":true,"tookAdvice":true}', cost: 0 };
    return { text: '*She blushes.* Told you.\n<meta>{"mood":"happy","rel":{"trust":2,"affinity":2,"intimacy":2},"hint":null}</meta>', cost: 0 };
  } };
  const comp = C.create({ character: s.companion.character, memory: s.companion.memory, settings: s.companion.settings, llm, now: () => s.time });
  const a0 = s.companion.rel.affinity;
  const r = await comp.chat('Розумниця 😀', SD.getState(s), [], SD.relView(s), { decide: decideWith(s), onAppreciate: a => { const x = SD.appreciate(s, a.tookAdvice); return x && x.changes.length ? x : null; } });
  assert.strictEqual(s.companion.rel.affinity, a0 + 1);
  assert.deepStrictEqual(r.meta.rel, { trust: 0, affinity: 0, intimacy: 0 }, 'no double counting from the model');
  assert.strictEqual(r.check, null, 'no dice');
});

test('0.5.6: her combat one-liners come from one short call per fight; bad or unsafe lines fall back to defaults', async () => {
  const sys = C.barksPrompt(C.defaultCharacter(), 'Ukrainian')[0].content;
  assert.ok(/\[TASK:BARKS\]/.test(sys) && /in Ukrainian/.test(sys) && /"heavy"/.test(sys));
  const b = C.parseBarks('{"start":"Поїхали!","heavy":"' + 'x'.repeat(200) + '","win":"a schoolgirl in sexual context"}');
  assert.strictEqual(b.start, 'Поїхали!');
  assert.ok(b.heavy.length <= 90);
  assert.strictEqual(b.win, C.DEFAULT_BARKS.win, 'unsafe line dropped');
  assert.strictEqual(C.parseBarks('nonsense').scanOk, C.DEFAULT_BARKS.scanOk);
  let calls = 0;
  const llm = { async complete() { calls++; return { text: '{"start":"Тримайся!"}', cost: 0.0004 }; } };
  const { s } = setup(llm);
  const comp = C.create({ character: s.companion.character, memory: s.companion.memory, settings: { lang: 'Ukrainian' }, llm });
  const r = await comp.combatBarks();
  assert.strictEqual(calls, 1); assert.strictEqual(r.barks.start, 'Тримайся!'); assert.strictEqual(r.cost, 0.0004);
  const off = C.create({ character: s.companion.character, memory: s.companion.memory, llm: { async complete() { throw new Error('offline'); } } });
  assert.strictEqual((await off.combatBarks()).barks.win, C.DEFAULT_BARKS.win, 'offline: defaults');
});

test('ten "ok" messages between pushes do not cool the pressure down (no game time passes in chat)', async () => {
  const { s, comp } = setup(C.stubLLM('Lyra'));
  SD.setStartStage(s, 'friends');
  for (let i = 0; i < 2; i++) { await comp.chat('flirt with me', SD.getState(s), [], SD.relView(s), { decide: decideWith(s) }); SD.commitAttempt(s); }
  const p0 = SD.pressureView(s).map(g => g.pressure).join(',');
  assert.ok(p0, 'there is pressure to keep');
  for (let i = 0; i < 10; i++) await comp.chat('ok', SD.getState(s), [], SD.relView(s), { decide: decideWith(s) });
  assert.strictEqual(SD.pressureView(s).map(g => g.pressure).join(','), p0);
});

test('when she notices the pushing, the model cannot overwrite her annoyed mood that turn', async () => {
  const llm = { async complete(msgs) {
    if (msgs[0].content.startsWith('[TASK:CLASSIFY]')) return { text: '{"attempt":true,"type":"request","size":3,"goal":"big_favour"}', cost: 0 };
    return { text: 'Fine.\n<meta>{"mood":"happy","rel":{"trust":0,"affinity":0,"intimacy":0},"hint":null}</meta>', cost: 0 };
  } };
  const { s, comp } = setup(llm);
  let r;
  for (let i = 0; i < 4; i++) {
    r = await comp.chat('do me a big favour', SD.getState(s), [], SD.relView(s), { decide: decideWith(s) });
    SD.commitAttempt(s);
    if (r.check.noticed) break;
  }
  if (r.check.noticed) assert.strictEqual(r.meta.mood, null);
});

test('0.9.2: the prompt knows the watch and how much she has had; drunk — the consent line is a soft "not like this"', () => {
  const s = SD.newGame(5); s.companion.character = C.defaultCharacter(); const mem = C.newMemory();
  s.time = 0.8 * SD.REL.gameDay; SD.tipsy(s).her = 70; SD.tipsy(s).captain = 40;
  const p = C.buildPrompt({ character: s.companion.character, memory: mem, settings: s.companion.settings, game: SD.getState(s), rel: SD.relView(s), events: [], userText: 'hi' });
  const all = JSON.stringify(p);
  assert.ok(/the night watch/.test(all), 'the watch');
  assert.ok(/You have been drinking \(drunk\)/.test(all) && /in no state for anything intimate/.test(all), 'her stage and speech');
  assert.ok(/The captain has been drinking too \(merry\)/.test(all));
  SD.setStartStage(s, 'close');
  const ck = SD.resolveAttempt(s, { attempt: true, type: 'intimacy', size: 2, goal: 'kiss' });
  const cp = C.checkPrompt(ck);
  assert.ok(/not like this, not tonight/.test(cp) && !/Outcome: NO/.test(cp));
});

test('prompt: her suggestions come from the game\'s list of things to do now, not from old chat', () => {
  const s = SD.newGame(42); SD.ensureCompanion ? SD.ensureCompanion(s) : 0;
  const g = SD.getState(s);
  const p = C.buildPrompt({ character: C.DEFAULT_CHARACTER || { name: 'Lyra', age: 28 }, memory: C.newMemory ? C.newMemory() : { messages: [], summaries: [], facts: [], journals: [] }, settings: {}, game: g, rel: SD.relView(s), events: [], userText: 'hi' });
  const sys = p.messages[0].content;
  assert.ok(sys.includes('Things you two can actually do aboard right now') && sys.includes(g.canDo[0]));
  assert.ok(/Never build plans or schedules out of things merely mentioned earlier/.test(sys));
  const busy = C.buildPrompt({ character: C.DEFAULT_CHARACTER || { name: 'Lyra', age: 28 }, memory: C.newMemory ? C.newMemory() : { messages: [], summaries: [], facts: [], journals: [] }, settings: {}, game: Object.assign({}, g, { canDo: [] }), rel: SD.relView(s), events: [], userText: 'hi' });
  assert.ok(busy.messages[0].content.includes('nothing to do together aboard'));
});

test('prompt: taken contracts reach her with the game\'s fixed terms', () => {
  const s = SD.newGame(5); s.items = [];
  const k = SD.board(s).offers[0]; SD.takeContract(s, k.id);
  const g = SD.getState(s);
  assert.strictEqual(g.contracts.length, 1);
  const p = C.buildPrompt({ character: { name: 'Lyra', age: 28 }, memory: { messages: [], summaries: [], facts: [], journals: [] }, settings: {}, game: g, rel: SD.relView(s), events: [], userText: 'hi' });
  assert.ok(p.messages[0].content.includes('Contracts you two have taken') && p.messages[0].content.includes(g.contracts[0].title));
});

test('0.11.2 the route: she gets the exact way to every contract and is told not to invent sectors, depths or dangers', () => {
  const s = SD.newGame(5); s.items = [];
  let k = null;
  for (let e = 0; e < 80 && !k; e++) { s.time = e * SD.CONTRACT.refresh; k = SD.board(s).offers.find(o => o.dest === 1); }
  SD.takeContract(s, k.id);
  const g = SD.getState(s), sys = C.buildPrompt({ character: { name: 'Lyra', age: 28 }, memory: { messages: [], summaries: [], facts: [], journals: [] }, settings: {}, game: g, rel: SD.relView(s), events: [], userText: 'how do we get there?' }).messages[0].content;
  assert.ok(sys.includes('where: ' + g.contracts[0].route), sys.slice(0, 300));
  assert.ok(/1 FTL jump outward/.test(g.contracts[0].route) && g.contracts[0].route.includes('depth 1'), g.contracts[0].route);
  assert.ok(/never invent other sectors, depths/.test(sys));
});

test('0.10.2 orders: the exchange after a handmade thing knows it was better than asked', () => {
  const m = C.npcPrompt({ name: 'Lyra', directive: 'kind' }, { name: 'Ines Vey', role: 'buyer', traits: ['proud', 'quiet'], attName: 'warm', facts: [] }, 'praise', 'Handmade lamp wanted; the captain handed over "Glow"', null, 'English');
  assert.ok(/better than they asked/.test(m[0].content) && /Glow/.test(m[0].content));
});

test('0.10.1 people: the exchange is one short sentence each, filtered, and goes to her memory', async () => {
  const x = C.parseNpc('{"npc":"*smirks* Bring it on time. And do not open it, ever, or else.","her":"Charming. Let us go."}');
  assert.strictEqual(x.npc, 'Bring it on time.');
  assert.strictEqual(x.her, 'Charming.');
  assert.strictEqual(C.parseNpc('no json'), null);
  assert.strictEqual(C.parseNpc('{"npc":"Hi.","her":""}'), null, 'both lines or nothing');
  const s = SD.newGame(5); const k = SD.board(s).offers[0]; s.items = [];
  const e = SD.takeContract(s, k.id).events[0];
  const mem = C.newMemory();
  const llm = fakeLLM('{"npc":"Clean work, captain.","her":"We will see."}');
  const comp = C.create({ character: C.defaultCharacter(), memory: mem, settings: { lang: 'English' }, llm });
  const r = await comp.npcExchange(SD.getState(s), [], SD.relView(s), e);
  assert.ok(r.npc === 'Clean work, captain.' && r.her === 'We will see.');
  assert.ok(llm.calls[0].messages[0].content.startsWith('[TASK:NPC]') && llm.calls[0].messages[0].content.includes(e.npc.name));
  assert.ok(mem.messages.some(m => m.role === 'assistant' && m.text === 'We will see.'));
  assert.ok(mem.messages.some(m => m.role === 'event' && m.text.includes('Clean work, captain.')));
  if (e.talk === 'meet') assert.ok(mem.facts.some(f => f.text.includes(e.npc.name)), 'a first impression is a fact');
  const g = SD.getState(s);
  assert.ok(g.people.length === 1 && g.people[0].name === e.npc.name);
});

test('0.11.5: her invitation is marked in meta; "let\'s play" starts the real thing with no roll when it was her idea', async () => {
  // meta: offer passes the shape check only; the game decides the rest
  let seen = '', cls = '';
  const llm = { async complete(msgs) {
    if (msgs[0].content.startsWith('[TASK:CLASSIFY]')) { cls = msgs[0].content; return { text: '{"attempt":true,"type":"request","size":1,"goal":"play_cards","activity":"cards"}', cost: 0 }; }
    seen = msgs.map(m => m.content).join('\n');
    return { text: 'Deal them!\n<meta>{"mood":"playful","rel":{"trust":0,"affinity":0,"intimacy":0},"hint":null,"offer":"cards"}</meta>', cost: 0 };
  } };
  const { s, comp } = setup(llm); s.time = 5000; s.companion.wants.active = [];
  // her reply invites to cards: the game keeps it as her offer
  const first = await comp.chat('I am bored', SD.getState(s), [], SD.relView(s), { decide: decideWith(s) });
  assert.strictEqual(first.meta.offer, 'cards');
  assert.ok(/Things you can offer \(key = what\): .*cards = play speed/.test(seen), 'she is given the keys');
  assert.ok(/"offer":null/.test(seen));
  assert.strictEqual(SD.applyCompanionMeta(s, first.meta).offer, 'cards');
  // the captain says yes in chat: the game starts the activity, no chat roll, no game roll
  let started = null;
  const onActivity = key => { const r = SD.startActivity(s, key); r.events.forEach(e => { e.chat = true; }); started = r.events; SD.recordEvents(s, r.events); return SD.drainEvents(s); };
  const acts = SD.offerKeys(s).map(k => `${k} = ${SD.ACTIVITIES[k].name.toLowerCase()}`);
  const r = await comp.chat('Пішли грати', SD.getState(s), [], SD.relView(s), { decide: decideWith(s), onActivity, acts });
  assert.ok(/cards = play speed/.test(cls) && /"activity":"<key>"/.test(cls));
  assert.ok(started && started[0].type === 'togetherStart' && started[0].idea === 'offer' && started[0].speed, JSON.stringify(started));
  assert.strictEqual(r.check, null, 'the game decided instead of a chat roll');
  assert.ok(/began: play speed \(your own idea: the captain said yes\)/.test(seen), 'she hears it was her idea');
  // the stub classifier hears "let's play" too, and a question is not a yes
  const u = setup(); u.s.time = 5000; let got = null;
  const uActs = SD.offerKeys(u.s).map(k => `${k} = ${SD.ACTIVITIES[k].name.toLowerCase()}`);
  await u.comp.chat('Пішли грати в карти', SD.getState(u.s), [], SD.relView(u.s), { decide: decideWith(u.s), onActivity: k => { got = k; return []; }, acts: uActs });
  assert.strictEqual(got, 'cards');
  got = null;
  await u.comp.chat('Може пограємо в карти?', SD.getState(u.s), [], SD.relView(u.s), { decide: decideWith(u.s), onActivity: k => { got = k; return []; }, acts: uActs });
  assert.strictEqual(got, null);
});

test('0.11.6: she knows the nebula and the outpost the sensors found, with the keeper and the need', async () => {
  let s = null;
  for (let sd = 1; sd < 400 && !s; sd++) { const g = SD.newGame(sd), sec = SD.sectorOf(g); if (sec.pois.some(p => p.kind === 'nebula') && sec.pois.some(p => p.kind === 'outpost')) s = g; }
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
  const n = SD.sectorOf(s).pois.find(p => p.kind === 'nebula'), o = SD.sectorOf(s).pois.find(p => p.kind === 'outpost');
  for (const p of [n, o]) s.pois[s.sector + ':' + p.id] = { found: 0 };
  let seen = '';
  const llm = { async complete(msgs) { seen = msgs.map(m => m.content).join('\n'); return { text: 'Noted.', cost: 0 }; } };
  const comp = C.create({ character: s.companion.character, memory: s.companion.memory, settings: s.companion.settings, llm, now: () => s.time });
  await comp.chat('What is out there?', SD.getState(s), [], SD.relView(s), {});
  assert.ok(seen.includes(`the nebula ${n.name}`) && /sensors nearly blind inside/.test(seen));
  assert.ok(seen.includes(`the outpost ${o.name}, kept by ${o.keeper}`) && /needs \d+ ×/.test(seen));
  assert.ok(/Never invent other wrecks, stations or places/.test(seen));
});

// ---------- 0.12.4: spending less on AI ----------
function chatLog(mem, n) { for (let i = 0; i < n; i++) { mem.messages.push({ role: 'user', text: 'Line ' + i + ' from the captain about the ore run today.', t: i }); mem.messages.push({ role: 'assistant', text: 'Reply ' + i + ' from her about the ore, the dust and the long shift.', t: i }); } }

test('0.12.4: a light reaction keeps the same opening (cache) but is smaller, with a short history', () => {
  const s = SD.newGame(5); const mem = C.newMemory(); chatLog(mem, 10);
  const ev = [{ type: 'sold', importance: 1, text: 'The captain sold ore.' }];
  const base = { character: C.defaultCharacter(), memory: mem, settings: {}, game: SD.getState(s), rel: SD.relView(s), events: ev, mode: 'react' };
  const full = C.buildPrompt(base), lite = C.buildPrompt(Object.assign({}, base, { lite: true }));
  const fs = full.messages[0].content, ls = lite.messages[0].content;
  const cut = fs.indexOf('## Right now') > 0 ? fs.indexOf('## Right now') : 2000;
  assert.strictEqual(ls.slice(0, cut), fs.slice(0, cut), 'the opening (rules, character, key memories) is the same word for word');
  assert.ok(ls.length < fs.length - 1000, `lite ${ls.length} < full ${fs.length}`);
  assert.ok(!/## Initiative/.test(ls) && /## Initiative/.test(fs));
  assert.ok(/one or two sentences/.test(ls));
  assert.strictEqual(lite.stats.history, 4); assert.ok(full.stats.history > 4);
});

test('0.12.4: a plain scene is light and short; a romantic or intimate one keeps the full prompt', async () => {
  const llm = fakeLLM('*She smiles.* Here we go.\n<meta>{"mood":"happy","rel":{"trust":0,"affinity":0,"intimacy":0},"hint":null}</meta>');
  const { s, comp } = setup(llm);
  const r = await comp.react(SD.getState(s), [{ type: 'togetherStart', importance: 3, text: 'You and the captain are starting now: coffee.', seq: 1 }], SD.relView(s));
  assert.strictEqual(r.kind, 'scene'); assert.strictEqual(r.lite, true);
  assert.ok(/short scene in character: 3-5 sentences/.test(llm.calls[0].messages[0].content));
  const r2 = await comp.react(SD.getState(s), [{ type: 'togetherStart', importance: 3, text: 'You and the captain are starting now: dance.', close: true, seq: 2 }], SD.relView(s));
  assert.strictEqual(r2.lite, false);
  assert.ok(/## Initiative/.test(llm.calls[1].messages[0].content) && !/short scene/.test(llm.calls[1].messages[0].content));
  const r3 = await comp.react(SD.getState(s), [{ type: 'sold', importance: 1, text: 'The captain sold ore.', seq: 3 }], SD.relView(s));
  assert.strictEqual(r3.kind, 'react'); assert.strictEqual(r3.lite, true);
});

test('0.12.4: the game marks closeness on events and on the running activity', () => {
  assert.ok(SD.isClose('dance') && SD.isClose('love') && SD.isClose('cuddle'));
  assert.ok(!SD.isClose('coffee') && !SD.isClose('cards') && !SD.isClose('drones'));
  const s = SD.newGame(3);
  SD.recordEvents(s, [{ type: 'togetherStart', key: 'coffee', name: 'Coffee and a talk', scene: true }, { type: 'togetherStart', key: 'dance', name: 'Dance', scene: true }]);
  const ev = s.companion.events.filter(e => e.type === 'togetherStart');
  assert.strictEqual(ev.length, 2); assert.ok(!ev[0].close); assert.strictEqual(ev[1].close, true);
  s.act = { type: 'together', key: 'massage', elapsed: 0, duration: 30 }; assert.ok(SD.closeNow(s));
  s.act = { type: 'together', key: 'cook', elapsed: 0, duration: 30 }; assert.ok(!SD.closeNow(s));
});

test('0.12.4: a short everyday line gets a short answer; a long one, an attempt or closeness keep the full reply', async () => {
  const llm = fakeLLM(msgs => msgs[0].content.startsWith('[TASK:CLASSIFY]') ? '{"attempt":false}' : 'Sure.\n<meta>{"mood":"calm","rel":{"trust":0,"affinity":0,"intimacy":0},"hint":null}</meta>');
  const { s, comp } = setup(llm);
  const sys = () => llm.calls.filter(c => !c.messages[0].content.startsWith('[TASK:CLASSIFY]')).pop().messages[0].content;
  await comp.chat('How was your shift?', SD.getState(s), [], SD.relView(s), {});
  assert.ok(/answer in 2-4 sentences/.test(sys()), 'short line: brief');
  await comp.chat('How was your shift? '.repeat(14), SD.getState(s), [], SD.relView(s), {});
  assert.ok(!/answer in 2-4 sentences/.test(sys()), 'long message: full');
  await comp.chat('Stay with me a bit', SD.getState(s), [], SD.relView(s), { full: true });
  assert.ok(!/answer in 2-4 sentences/.test(sys()), 'during closeness: full');
  await comp.chat('Hi', SD.getState(s), [{ type: 'stage', importance: 3, text: 'closer', close: true }], SD.relView(s), {});
  assert.ok(!/answer in 2-4 sentences/.test(sys()), 'a big event: full');
});

// ---------- 0.19.0: her eyes ----------
test('eyes: the reply is parsed, the safety rules decide what she may be shown', async () => {
  const e = C.parseEyes('```json\n{"desc":"A red silk dress.","kind":"garment","person":false,"explicit":false,"minor":false}\n```');
  assert.strictEqual(e.desc, 'A red silk dress.'); assert.strictEqual(e.kind, 'garment');
  assert.strictEqual(C.parseEyes('no json'), null);
  assert.strictEqual(C.parseEyes('{"desc":"x","kind":"weird"}').kind, 'other');
  assert.ok(C.eyesOk(e, false).ok);
  assert.strictEqual(C.eyesOk(Object.assign({}, e, { minor: true }), true).why, 'blocked');
  assert.strictEqual(C.eyesOk(Object.assign({}, e, { explicit: true }), false).why, 'adult');
  assert.ok(C.eyesOk(Object.assign({}, e, { explicit: true }), true).ok);
  assert.strictEqual(C.eyesOk({ desc: '' }, true).ok, false);
});
test('eyes: see() sends the picture to the eyes model (OpenRouter: the cheap vision model unless set)', async () => {
  const llm = fakeLLM('{"desc":"A blue lamp.","kind":"object"}');
  const { s, comp } = setup(llm); s.companion.settings.provider = 'openrouter';
  const comp2 = C.create({ character: s.companion.character, memory: s.companion.memory, settings: s.companion.settings, llm, now: () => s.time });
  const r = await comp2.see('data:image/jpeg;base64,AAAA');
  assert.strictEqual(r.desc, 'A blue lamp.');
  const call = llm.calls[0]; assert.ok(call.messages[0].content.startsWith('[TASK:EYES]'));
  assert.strictEqual(call.messages[1].content[1].image_url.url, 'data:image/jpeg;base64,AAAA');
  assert.strictEqual(call.opt.model, C.EYES.model);
  assert.ok((await comp.see('data:image/png;base64,AA')).desc);   // the stub sees too
});
test('eyes: a shown picture is remembered; shown again, she is told she has seen it and what she said', async () => {
  const llm = fakeLLM(m => 'Oh, that is lovely.');
  const { s, comp } = setup(llm);
  const pic = { id: 'h1', desc: 'A long dark-red silk dress with an open back.', kind: 'garment' };
  const g = SD.getState(s);
  await comp.chat('Look at this', g, [], SD.relView(s), { picture: pic });
  const sent = llm.calls[llm.calls.length - 1].messages; assert.ok(/shows you a picture: A long dark-red/.test(sent[sent.length - 1].content));
  assert.ok(comp.shownOf('h1')); assert.strictEqual(comp.shownOf('h1').said, 'Oh, that is lovely.');
  assert.ok(s.companion.memory.facts.some(f => /showed me a picture/.test(f.text)));
  const um = s.companion.memory.messages.find(m => m.role === 'user'); assert.strictEqual(um.text, 'Look at this'); assert.strictEqual(um.pic, 'h1');
  await comp.chat('', g, [], SD.relView(s), { picture: pic });
  const sent2 = llm.calls[llm.calls.length - 1].messages, last = sent2[sent2.length - 1].content;
  assert.ok(/seen before/.test(last) && /Back then you said: "Oh, that is lovely\."/.test(last));
  assert.ok(sent2.some(m => m.role === 'user' && /shows you a picture: A long/.test(m.content)), 'the history keeps the picture line');
  assert.strictEqual(comp.shownOf('h1').n, 2);
});
(async () => {
  let passed = 0;
  test('0.12.6: she can suggest where to fly — "go" in meta; the captain\'s "yes" in chat sets the course she named', async () => {
  let seen = '', cls = '';
  const llm = { async complete(msgs) {
    if (msgs[0].content.startsWith('[TASK:CLASSIFY]')) { cls = msgs[0].content; return { text: '{"attempt":false,"course":"her"}', cost: 0 }; }
    seen = msgs.map(m => m.content).join('\n');
    return { text: 'Let us check the outer rocks.\n<meta>{"mood":"excited","rel":{"trust":0,"affinity":0,"intimacy":0},"hint":null,"offer":null,"go":"ore:ice"}</meta>', cost: 0 };
  } };
  const { s, comp } = setup(llm); s.time = 5000; s.companion.wants.active = [];
  const first = await comp.chat('What now?', SD.getState(s), [], SD.relView(s), { decide: decideWith(s) });
  assert.strictEqual(first.meta.go, 'ore:ice');
  assert.ok(/Where you can suggest taking the ship \(key = where; .*\): .*ore:ice = fly to the nearest Ice rock/.test(seen), 'she is given the keys');
  assert.ok(/"go":null/.test(seen));
  assert.strictEqual(SD.applyCompanionMeta(s, first.meta).go, 'ore:ice');
  assert.strictEqual(SD.getState(s).herGo, 'to the nearest Ice rock');
  // the captain says yes: the classifier marks "her", the game sets the course
  let set = null;
  const onCourse = to => { const r = to === 'her' ? SD.followGo(s) : SD.orderCourse(s, to); set = r.events; SD.recordEvents(s, r.events); return SD.drainEvents(s); };
  await comp.chat('Давай', SD.getState(s), [], SD.relView(s), { decide: decideWith(s), onCourse, herGo: 'suggested flying ' + SD.herGo(s).desc });
  assert.ok(/has just suggested flying to the nearest Ice rock/.test(cls) && /"course":"her"/.test(cls));
  assert.ok(set && set[0].type === 'courseSet' && set[0].her && s.course, JSON.stringify(set));
  assert.ok(/It was your idea and the captain said yes/.test(seen));
  // a bad key from the model is only a shape: junk is dropped before the game sees it
  assert.strictEqual(C.parseReply('Hi\n<meta>{"mood":"calm","go":"DROP TABLE"}</meta>').meta.go, undefined);
  // the stub hears "так" as yes only when she has just suggested a flight
  const u = setup(); u.s.time = 5000; let got = null;
  SD.setGo(u.s, 'ore:ice');
  await u.comp.chat('Так', SD.getState(u.s), [], SD.relView(u.s), { decide: decideWith(u.s), onCourse: t => { got = t; return []; }, herGo: 'suggested flying ' + (SD.herGo(u.s) ? SD.herGo(u.s).desc : 'x') });
  assert.strictEqual(got, 'her');
  got = null;
  await u.comp.chat('Так', SD.getState(u.s), [], SD.relView(u.s), { decide: decideWith(u.s), onCourse: t => { got = t; return []; } });
  assert.strictEqual(got, null);
});

test('0.12.6: she knows the room you are in and can invite the captain to another; "invite" in meta; a yes in chat follows it', async () => {
  let seen = '', cls = '';
  const llm = { async complete(msgs) {
    if (msgs[0].content.startsWith('[TASK:CLASSIFY]')) { cls = msgs[0].content; return { text: '{"attempt":false,"course":"her"}', cost: 0 }; }
    seen = msgs.map(m => m.content).join('\n');
    return { text: 'Not here. Come.\n<meta>{"mood":"tender","rel":{"trust":0,"affinity":0,"intimacy":0},"hint":null,"offer":null,"go":null,"invite":"hers"}</meta>', cost: 0 };
  } };
  const { s, comp } = setup(llm); s.time = 5000; s.companion.wants.active = []; s.companion.stage = 'friends';
  const first = await comp.chat('Long day.', SD.getState(s), [], SD.relView(s), { decide: decideWith(s) });
  assert.strictEqual(first.meta.invite, 'hers');
  assert.ok(/Where you are aboard right now: the galley\./.test(seen), 'the room she is in');
  assert.ok(/Rooms you can invite the captain to \(key = where\): .*hers = your cabin/.test(seen) && /"invite":null/.test(seen));
  assert.strictEqual(SD.applyCompanionMeta(s, first.meta).invite, 'hers');
  let got = null;
  const onCourse = to => { const r = SD.followIdea(s); got = r.events; SD.recordEvents(s, r.events); return SD.drainEvents(s); };
  const p = SD.pendingIdea(s);
  await comp.chat('Йду', SD.getState(s), [], SD.relView(s), { decide: decideWith(s), onCourse, herGo: 'invited the captain to ' + p.desc });
  assert.ok(/has just invited the captain to her cabin/.test(cls));
  assert.ok(got && got[0].type === 'inviteGo' && SD.herRoom(s) === 'hers');
  assert.ok(/You invited the captain into your cabin and they came/.test(seen));
  const g = SD.getState(s); assert.ok(g.room.here === 'your cabin' && g.room.captain, 'the next prompt has the two of them in her cabin');
});

test('0.17.9: the player describes the reference top and bottom; empty stays the bikini, sexual words are refused', () => {
  const c = Object.assign(C.defaultCharacter(), { refTop: 'a black sports crop top' });
  const r = C.picPrompt(c, 'red');
  assert.ok(r.ok && /on top a black sports crop top, below simple red bikini bottoms/.test(r.prompt), r.prompt);
  c.refBottom = 'grey high-waisted shorts';
  assert.ok(/on top a black sports crop top, below grey high-waisted shorts/.test(C.picPrompt(c, 'red').prompt) && !/bikini/.test(C.picPrompt(c, 'red').prompt));
  assert.ok(/Dress her: on top a black sports crop top/.test(C.dressPrompt(c, 'red').prompt));
  assert.strictEqual(C.picPrompt(Object.assign({}, c, { refTop: 'nothing, topless and nude' }), 'red').ok, false);
  assert.strictEqual(C.dressPrompt(Object.assign({}, c, { refBottom: 'a schoolgirl skirt' }), 'red').ok, false);
  assert.ok(/simple red bikini/.test(C.picPrompt(C.defaultCharacter(), 'red').prompt), 'empty = the bikini');
  assert.ok(C.picPrompt(Object.assign({}, c, { refTop: 'a black lace bra', refBottom: 'black lace panties' }), 'red').ok, 'plain underwear is fine');
  for (const t of ['a sheer see-through bra', 'прозорий бюстгальтер', 'a fishnet top']) assert.strictEqual(C.picPrompt(Object.assign({}, c, { refTop: t }), 'red').ok, false, t);
});
test('0.13.1: her looks go to the model and to her pictures; the picture prompt is adult and neutral', async () => {
  const c = C.defaultCharacter();
  assert.ok(/copper-red/.test(c.looks) && c.looks === C.LYRA_LOOKS);
  const p = C.buildPrompt({ character: c, memory: C.newMemory(), settings: {}, game: SD.getState(SD.newGame(3)), rel: { trust: 0, affinity: 0, intimacy: 0 }, events: [], userText: 'hi' });
  assert.ok(/Looks: Long copper-red hair/.test(p.system || JSON.stringify(p)), 'the model reads her looks');
  const r = C.picPrompt(c, 'red');
  assert.ok(r.ok && /adult woman, 29 years old/.test(r.prompt) && /simple red bikini/.test(r.prompt) && /plain dark navy background/.test(r.prompt));
  assert.ok(!/sexy|seductive|nude/i.test(r.prompt), 'neutral words');
  assert.ok(/light-blue bikini/.test(C.picPrompt(c, 'blue').prompt) && /black bikini/.test(C.picPrompt(c, 'nonsense').prompt));
  assert.ok(/adult woman, 18 years old/.test(C.picPrompt({ looks: 'Short dark hair.', age: 12 }, 'black').prompt), 'never under 18 in a prompt');
  assert.strictEqual(C.picPrompt({ looks: '', age: 30 }, 'red').ok, false);
  assert.strictEqual(C.picPrompt({ looks: 'She looks like a schoolgirl, a teen.', age: 30 }, 'red').ok, false);
  const bad = Object.assign(C.defaultCharacter(), { looks: 'A young teen girl.' });
  assert.ok(C.validateCharacter(bad).some(e => /looks must describe an adult/i.test(e)));
  assert.ok(C.validateCharacter(Object.assign(C.defaultCharacter(), { looks: 'x'.repeat(601) })).some(e => /looks is longer/.test(e)));
});

test('0.13.2: lookPrompt — the same woman from her reference, in her usual clothes or in what she wears', async () => {
  const c = C.defaultCharacter();
  const u = C.lookPrompt(c, { kind: 'usual', parts: [], words: [] });
  assert.ok(u.ok && /same adult woman as in the reference image/.test(u.prompt) && /usual clothes: Casual geekwear/.test(u.prompt) && /Shoes that suit/.test(u.prompt));
  const w = C.lookPrompt(c, { kind: 'worn', parts: [{ slot: 'top' }, { slot: 'feet' }], words: ['a green jacket (top)', 'Dock Boots (on her feet)'] });
  assert.ok(w.ok && /Now she wears exactly these 2 things, from the inside out, each one clearly visible where it is not covered: 1\) a green jacket \(top\); 2\) Dock Boots \(on her feet\)\./.test(w.prompt) && /Anything not listed is simple everyday clothing/.test(w.prompt) && !/Shoes that suit/.test(w.prompt));
  assert.strictEqual(C.lookPrompt(c, { kind: 'base' }).ok, false);
  assert.strictEqual(C.lookPrompt(c, { kind: 'worn', parts: [{ slot: 'top' }], words: ['a shirt for a schoolgirl teen (top)'] }).ok, false);
});

test('0.13.3: koboldImageGen — the A1111-style request on the player\'s PC; a reference only for a model that takes one', async () => {
  const sent = [], old = global.fetch;
  global.fetch = async (url, o) => { sent.push({ url, body: o && o.body ? JSON.parse(o.body) : null }); return { ok: true, json: async () => /sd-models/.test(url) ? [{ model_name: 'flux1-kontext-dev-Q4' }] : { images: ['AAAA'] } }; };
  try {
    const r = await C.koboldImageGen({ url: 'http://pc:5001/api/', preset: 'kontext', prompt: 'p', refs: ['data:image/jpeg;base64,REF'], seed: 7 });
    assert.strictEqual(sent[0].url, 'http://pc:5001/sdapi/v1/txt2img');
    const b = sent[0].body;
    assert.ok(b.extra_images[0] === 'data:image/jpeg;base64,REF' && b.cfg_scale === 1 && b.distilled_guidance === 2.5 && b.seed === 7 && b.width === 512 && b.height === 768);
    assert.ok(/nudity/.test(b.negative_prompt) && /child/.test(b.negative_prompt), 'the negative prompt keeps her dressed and adult');
    assert.ok(r.src === 'data:image/png;base64,AAAA' && r.cost === 0);
    await C.koboldImageGen({ url: 'http://pc:5001', preset: 'plain', prompt: 'p', refs: ['x'] });
    assert.ok(!sent[1].body.extra_images, 'a plain model gets no reference');
    assert.strictEqual(await C.koboldImageModel('http://pc:5001'), 'flux1-kontext-dev-Q4');
    global.fetch = async () => ({ ok: true, json: async () => ({ images: [''] }) });
    await assert.rejects(C.koboldImageGen({ url: 'http://pc:5001', prompt: 'p' }), /drew nothing/);
    global.fetch = async () => { throw new TypeError('Failed to fetch'); };
    await assert.rejects(C.koboldImageGen({ url: 'http://pc:5001', prompt: 'p' }), /not reachable/);
  } finally { global.fetch = old; }
});

// a ComfyUI stand-in for Node: /object_info/<node> answers from `nodes` ({ node: { input: [choices] } })
function fakeComfy(nodes) {
  return async url => {
    const m = /\/object_info\/(\w+)$/.exec(url), n = m && nodes[m[1]];
    const body = !m ? {} : !n ? {} : { [m[1]]: { input: { required: Object.fromEntries(Object.entries(n).map(([k, v]) => [k, [v]])) } } };
    return { ok: true, json: async () => body };
  };
}
test('0.13.4: comfyDetect finds the pack in ComfyUI; comfyWorkflow builds Qwen Image Edit / Flux Kontext graphs', async () => {
  const old = global.fetch;
  try {
    global.fetch = fakeComfy({
      UnetLoaderGGUF: { unet_name: ['other.gguf', 'Qwen-Image-Edit-2509-Q4_K_M.gguf'] }, VAELoader: { vae_name: ['qwen_image_vae.safetensors'] },
      CLIPLoader: { clip_name: ['qwen_2.5_vl_7b_fp8_scaled.safetensors'] }, TextEncodeQwenImageEditPlus: { prompt: 'STRING' },
      LoraLoaderModelOnly: { lora_name: ['Qwen-Image-Edit-2509-Lightning-8steps-V1.0-bf16.safetensors'] }, CFGNorm: { strength: 'FLOAT' },
    });
    const d = await C.comfyDetect('http://pc:8188/', true);
    assert.ok(d.kind === 'qwen' && d.unet === 'Qwen-Image-Edit-2509-Q4_K_M.gguf' && /Lightning/.test(d.lora) && d.cfgnorm);
    assert.ok(/Qwen Image Edit \+ Lightning/.test(C.comfyName(d)));
    let g = C.comfyWorkflow(d, { prompt: 'P', seed: 5, image: 'ref.jpg' });
    assert.strictEqual(g.ks.inputs.steps, 8); assert.strictEqual(g.ks.inputs.cfg, 1); assert.strictEqual(g.ks.inputs.seed, 5);
    assert.deepStrictEqual(g.pos.inputs.image1, ['img', 0]); assert.strictEqual(g.img.inputs.image, 'ref.jpg');
    assert.deepStrictEqual(g.ks.inputs.model, ['norm', 0]);
    assert.ok(/nudity/.test(g.neg.inputs.prompt) && /child/.test(g.neg.inputs.prompt), 'dressed and adult by default');
    for (const [id, n] of Object.entries(g)) for (const v of Object.values(n.inputs)) if (Array.isArray(v)) assert.ok(g[v[0]], `${id} links to a missing node ${v[0]}`);
    g = C.comfyWorkflow(Object.assign({}, d, { lora: '', cfgnorm: false }), { prompt: 'P' });
    assert.ok(g.ks.inputs.steps === 20 && g.ks.inputs.cfg === 2.5 && !g.img && !g.pos.inputs.image1 && !g.lora && !g.norm);
    // Flux Kontext
    global.fetch = fakeComfy({
      UnetLoaderGGUF: { unet_name: ['flux1-kontext-dev-Q4_K_S.gguf'] }, VAELoader: { vae_name: ['ae.safetensors'] },
      DualCLIPLoader: { clip_name1: ['clip_l.safetensors', 't5xxl_fp8_e4m3fn_scaled.safetensors'] },
    });
    const k = await C.comfyDetect('http://pc:8188', true);
    assert.ok(k.kind === 'kontext' && k.clip1 === 'clip_l.safetensors' && /t5xxl/.test(k.clip2) && k.vae === 'ae.safetensors');
    g = C.comfyWorkflow(k, { prompt: 'P', image: 'ref.jpg' });
    assert.deepStrictEqual(g.guid.inputs.conditioning, ['ref', 0]); assert.strictEqual(g.ks.inputs.cfg, 1);
    for (const [id, n] of Object.entries(g)) for (const v of Object.values(n.inputs)) if (Array.isArray(v)) assert.ok(g[v[0]], `${id} links to a missing node ${v[0]}`);
    // what is missing is said plainly
    global.fetch = fakeComfy({ VAELoader: { vae_name: [] } });
    await assert.rejects(C.comfyDetect('http://pc:8188', true), /ComfyUI-GGUF/);
    global.fetch = fakeComfy({ UnetLoaderGGUF: { unet_name: ['Qwen-Image-Edit-2509-Q4_K_M.gguf'] }, TextEncodeQwenImageEditPlus: { prompt: 'STRING' }, CLIPLoader: { clip_name: [] }, VAELoader: { vae_name: [] } });
    await assert.rejects(C.comfyDetect('http://pc:8188', true), /text encoder/);
    global.fetch = async () => { throw new TypeError('Failed to fetch'); };
    await assert.rejects(C.comfyDetect('http://pc:8188', true), /not reachable.*enable-cors-header/);
  } finally { global.fetch = old; }
});
test('0.13.4: the ComfyUI installer is one ASCII .bat with CRLF lines and one PowerShell part', () => {
  const fs = require('fs'), t = fs.readFileSync(require('path').join(__dirname, '../tools/SpaceDream-ComfyUI-Setup.bat'), 'latin1');
  assert.ok(/^[\x00-\x7f]*$/.test(t), 'ASCII only');
  assert.ok(!/[^\r]\n/.test(t), 'CRLF only');
  assert.strictEqual(t.split('#PSSTART').length, 2, 'one marker');
  assert.ok(/--enable-cors-header "\*"/.test(t) && /ComfyUI-GGUF/.test(t) && /nvidia-smi/.test(t));
  // the braces and brackets of the PowerShell part are balanced (a cheap syntax check)
  const ps = t.slice(t.indexOf('#PSSTART')).replace(/'[^'\r\n]*'/g, "''").replace(/#[^\r\n]*/g, '');
  for (const [o, c] of [['{', '}'], ['(', ')'], ['[', ']']]) assert.strictEqual(ps.split(o).length, ps.split(c).length, `balanced ${o}${c}`);
});

test('0.13.5: an explicit look is drawn as listed; nude lifts only the dressed part of the negative prompt', async () => {
  const c = C.defaultCharacter();
  const w = C.lookPrompt(c, { kind: 'worn', explicit: true, parts: [{ slot: 'underwear' }], words: ['black silk lingerie (underwear)'] });
  assert.ok(w.ok && /She wears only what is listed/.test(w.prompt) && !/everyday clothing/.test(w.prompt));
  assert.strictEqual(C.lookPrompt(c, { kind: 'worn', explicit: true, parts: [{ slot: 'underwear' }], words: ['lingerie for a schoolgirl (underwear)'] }).ok, false, 'the hard bans stay');
  const g = C.comfyWorkflow({ kind: 'qwen', unet: 'u', clip: 'c', vae: 'v' }, { prompt: 'P', nude: true });
  assert.ok(!/nudity/.test(g.neg.inputs.prompt) && /child/.test(g.neg.inputs.prompt));
  const sent = [], old = global.fetch;
  global.fetch = async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true, json: async () => ({ images: ['AA'] }) }; };
  try {
    await C.koboldImageGen({ url: 'http://pc:5001', prompt: 'p', nude: true });
    assert.ok(!/nudity/.test(sent[0].negative_prompt) && /minor/.test(sent[0].negative_prompt));
  } finally { global.fetch = old; }
});

test('0.13.6: nothing on her feet in a worn look = barefoot; her usual clothes keep shoes', () => {
  const c = C.defaultCharacter();
  assert.ok(/No shoes: barefoot\./.test(C.lookPrompt(c, { kind: 'worn', parts: [{ slot: 'top' }], words: ['a shirt (top)'] }).prompt));
  assert.ok(!/Barefoot/.test(C.lookPrompt(c, { kind: 'worn', parts: [{ slot: 'feet' }], words: ['boots (on her feet)'] }).prompt));
  assert.ok(/Shoes that suit/.test(C.lookPrompt(c, { kind: 'usual', parts: [], words: [] }).prompt));
});

test('0.13.7: comfyFill gives every required input the workflow leaves out its /object_info default; the installer picks the right Lightning LoRA', () => {
  const g = C.comfyWorkflow({ kind: 'qwen', unet: 'u', clip: 'c', vae: 'v', lora: 'l', cfgnorm: true }, { prompt: 'P', seed: 1 });
  C.comfyFill(g, {
    CFGNorm: { input: { required: { model: ['MODEL'], strength: ['FLOAT', { default: 1 }], per_cond: ['BOOLEAN', { default: false }] } } },
    KSampler: { input: { required: { sampler_name: [['dpmpp_2m', 'euler']], extra: ['COMBO', { options: ['a', 'b'] }] } } },
  });
  assert.strictEqual(g.norm.inputs.per_cond, false);
  assert.strictEqual(g.norm.inputs.strength, 1);
  assert.strictEqual(g.ks.inputs.sampler_name, 'euler', 'what the game sets stays');
  assert.strictEqual(g.ks.inputs.extra, 'a');
  // the lookup takes the shortest name that matches: only the 2509 8-step bf16 file may match (names as on HuggingFace 05.12)
  const t = require('fs').readFileSync(require('path').join(__dirname, '../tools/SpaceDream-ComfyUI-Setup.bat'), 'latin1');
  const pat = new RegExp(/\$QWEN_LORA = @\{[^}]*pat = '([^']+)'/.exec(t)[1], 'i');
  const names = ['Qwen-Image-Edit-Lightning-8steps-V1.0.safetensors', 'Qwen-Image-Edit-Lightning-8steps-V1.0-bf16.safetensors',
    'Qwen-Image-Edit-2509/Qwen-Image-Edit-2509-Lightning-4steps-V1.0-bf16.safetensors', 'Qwen-Image-Edit-2509/Qwen-Image-Edit-2509-Lightning-8steps-V1.0-fp32.safetensors',
    'Qwen-Image-Edit-2509/Qwen-Image-Edit-2509-Lightning-8steps-V1.0-bf16.safetensors', 'Qwen-Image-Lightning-8steps-V2.0-bf16.safetensors'];
  names.push('Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors', 'Qwen-Image-Edit-2511-Lightning-8steps-V1.0-fp32.safetensors', 'Qwen-Image-Edit-2511-Lightning-8steps-V1.0-bf16.safetensors');
  assert.deepStrictEqual(names.filter(n => pat.test(n)), ['Qwen-Image-Edit-2511-Lightning-8steps-V1.0-bf16.safetensors'], '0.13.11: the 2511 one');
  assert.ok(!/Qwen-Image_ComfyUI|Lumina_Image_2\.0_Repackaged/.test(t), 'renamed HuggingFace repos');
});

test('installer v4: SAM 3.1 for Genie is asked for, goes to checkpoints; files already there do not count as space needed', () => {
  const t = require('fs').readFileSync(require('path').join(__dirname, '../tools/SpaceDream-ComfyUI-Setup.bat'), 'latin1');
  const m = /\$SAM = @\{ repos = @\('([^']+)'\); pat = '([^']+)'; dir = '([^']+)' \}/.exec(t);
  assert.ok(m && m[1] === 'Comfy-Org/sam3.1' && m[3] === 'checkpoints');
  assert.deepStrictEqual(['LICENSE', 'checkpoints/sam3.1_multiplex_fp16.safetensors'].filter(n => new RegExp(m[2], 'i').test(n)), ['checkpoints/sam3.1_multiplex_fp16.safetensors']);
  assert.ok(/Find-Hf \$SAM/.test(t) && /models\\checkpoints'/.test(t) && /nodes_sam3\.py/.test(t));
  assert.ok(/if \(-not \(\(Test-Path \$have\)[^\r\n]*\$need \+= \$f\.size/.test(t));
});

test('0.13.8: the installer picks a folder (always a SpaceDream-ComfyUI folder), writes an uninstaller, pip keeps no cache', () => {
  const t = require('fs').readFileSync(require('path').join(__dirname, '../tools/SpaceDream-ComfyUI-Setup.bat'), 'latin1');
  assert.ok(/FolderBrowserDialog/.test(t) && /function Sd-Root/.test(t) && /\$root = Sd-Root \$base/.test(t));
  assert.ok(/--no-cache-dir/.test(t));
  assert.ok(!/\$files \| Measure-Object/.test(t) && /return \[pscustomobject\]@\{ url =/.test(t), 'Windows PowerShell 5.1 cannot Measure-Object hashtables (owner 05.12)');
  const m = /\$UNINSTALL = @'\r\n([\s\S]*?)\r\n'@/.exec(t);
  assert.ok(m, 'the uninstaller text');
  const u = m[1].replace('#PS_MARK', '#PS' + 'START');
  assert.strictEqual(u.split('#PS' + 'START').length, 2, 'one marker in the uninstaller');
  assert.strictEqual(t.split('#PS' + 'START').length, 2, 'still one marker in the installer');
  assert.ok(/& exit \/b/.test(u) && /cd \/d "%TEMP%"/.test(u), 'runs outside the folder it removes');
  assert.ok(/-ne 'SpaceDream-ComfyUI'/.test(u) && /spacedream-pack\.txt/.test(u) && /Remove it\? \(y\/n\)/.test(u), 'only its own folder, only after a y');
  const ps = u.slice(u.indexOf('#PS' + 'START')).replace(/'[^'\r\n]*'/g, "''").replace(/#[^\r\n]*/g, '');
  for (const [o, c] of [['{', '}'], ['(', ')'], ['[', ']']]) assert.strictEqual(ps.split(o).length, ps.split(c).length, `uninstaller balanced ${o}${c}`);
  assert.ok(/Uninstall SpaceDream ComfyUI\.bat/.test(t) && /To remove it all later/.test(t));
});

test('0.13.9: the nude test prompt: her reference, an adult age, fixed words', () => {
  const c = C.defaultCharacter(), r = C.nudePrompt(c);
  assert.ok(r.ok && /^Remove all of her clothing/.test(r.prompt) && /completely naked/.test(r.prompt) && new RegExp(`${c.age} years old`).test(r.prompt));
  assert.strictEqual(C.nudePrompt(Object.assign({}, c, { age: 17 })).ok, false);
});

test('0.13.13: nude variants come from her looks text with the same checks as the bikini ones', () => {
  const c = C.defaultCharacter(), r = C.nudePicPrompt(c);
  assert.ok(r.ok && /^Full-body photo of an adult woman/.test(r.prompt) && /completely naked/.test(r.prompt) && /Looks: /.test(r.prompt) && new RegExp(`${c.age} years old`).test(r.prompt));
  assert.strictEqual(C.nudePicPrompt(Object.assign({}, c, { age: 17 })).ok, false);
  assert.strictEqual(C.nudePicPrompt(Object.assign({}, c, { looks: '' })).ok, false);
  assert.strictEqual(C.nudePicPrompt(Object.assign({}, c, { looks: 'a schoolgirl with freckles' })).ok, false);
});
test('0.13.15: ComfyUI draws at about 1 MP (832×1248) and every picture prompt asks for clear eyes', () => {
  const g = C.comfyWorkflow({ kind: 'qwen', unet: 'u', clip: 'c', vae: 'v' }, { prompt: 'P', seed: 1 });
  assert.ok(g.lat.inputs.width === 832 && g.lat.inputs.height === 1248);
  const c = C.defaultCharacter();
  for (const r of [C.picPrompt(c, 'black'), C.nudePicPrompt(c), C.dressPrompt(c, 'white'), C.nudePrompt(c), C.lookPrompt(c, { kind: 'worn', words: ['a jacket (top)'], parts: [{ slot: 'top' }] })])
    assert.ok(r.ok && /sharp detailed face with clear natural eyes/.test(r.prompt), r.prompt);
});
test('0.13.19: a picture address off this PC goes over https; a tunnel loses its port; local ones stay as typed', () => {
  const f = u => C.fixUrl(u, 'http://127.0.0.1:8188');
  assert.strictEqual(f('http://block-onion.trycloudflare.com'), 'https://block-onion.trycloudflare.com');
  assert.strictEqual(f('http://block-onion.trycloudflare.com:8188/'), 'https://block-onion.trycloudflare.com');
  assert.strictEqual(f('block-onion.trycloudflare.com'), 'https://block-onion.trycloudflare.com');
  assert.strictEqual(f('https://pc.example.org:8443'), 'https://pc.example.org:8443');
  assert.strictEqual(f('http://127.0.0.1:8188'), 'http://127.0.0.1:8188');
  assert.strictEqual(f('192.168.0.226:8188'), 'http://192.168.0.226:8188');
  assert.strictEqual(f('http://mypc.local:8188'), 'http://mypc.local:8188');
  assert.strictEqual(f(''), 'http://127.0.0.1:8188');
});
test('0.15.3 fix (owner: «a man without manhood»): the male anatomy LoRA joins only a pair photo with a naked man', () => {
  const d = { kind: 'qwen', unet: 'u', clip: 'c', vae: 'v', lora: 'light', cfgnorm: true, anatomy: ['qwen-image-edit-plus-nsfw-lora.safetensors', 'SEXGOD_FemaleNudity_QwenEdit_2511.safetensors'], male: 'Qwen-Edit 2511_penis_v2.safetensors', v2511: true };
  const ls = g => Object.values(g).filter(n => n.class_type === 'LoraLoaderModelOnly').map(n => n.inputs.lora_name);
  assert.ok(ls(C.comfyWorkflow(d, { prompt: 'P', seed: 1, image: 'r.jpg', nude: true, anatomy: true, male: true })).includes(d.male));
  assert.ok(!ls(C.comfyWorkflow(d, { prompt: 'P', seed: 1, image: 'r.jpg', nude: true, anatomy: true })).includes(d.male), 'solo: not used');
  const wm = ls(C.comfyWorkflow(d, { prompt: 'P', seed: 1, image: 'r.jpg', nude: true, anatomy: true, male: true }));
  assert.deepStrictEqual(wm, ['light', 'qwen-image-edit-plus-nsfw-lora.safetensors', d.male], 'with a man the female-only LoRA stays out');
  assert.strictEqual(ls(C.comfyWorkflow(d, { prompt: 'P', seed: 1, image: 'r.jpg', nude: true, anatomy: true })).length, 3, 'solo: Lightning and both female LoRAs');
  const sc2 = { ok: true, intimate: true, explicit: true, nude: true, look: { kind: 'usual', parts: [], words: [] } };
  assert.ok(/show plainly what they are doing/.test(C.photoAskPrompt(C.defaultCharacter(), sc2, { pair: true }, '', 'English')[0].content));
  assert.ok(/never two people standing or kneeling apart/.test(C.photoAskPrompt(C.defaultCharacter(), sc2, { pair: true }, '', 'English')[0].content));
  assert.ok(/never looking at the camera/.test(C.photoAskPrompt(C.defaultCharacter(), sc2, { pair: true }, '', 'English')[0].content));
  assert.ok(!/show plainly/.test(C.photoAskPrompt(C.defaultCharacter(), Object.assign({}, sc2, { explicit: false }), { pair: true }, '', 'English')[0].content));
  { const so = C.photoAskPrompt(C.defaultCharacter(), sc2, { pair: false }, '', 'English')[0].content; assert.ok(/only she is in the photo/.test(so) && !/show plainly/.test(so), 'solo: her alone'); }
  assert.ok(/male LoRA/.test(C.comfyName(d)));
  const dc = Object.assign({}, d, { couple: 'QwenEdit_2511_couple_nsfw_v1.safetensors' });
  const gc = C.comfyWorkflow(dc, { prompt: 'P', seed: 1, image: 'r.jpg', nude: true, anatomy: true, male: true });
  const st = Object.fromEntries(Object.values(gc).filter(n => n.class_type === 'LoraLoaderModelOnly').map(n => [n.inputs.lora_name, n.inputs.strength_model]));
  assert.ok(st[dc.couple] === 1 && st[dc.male] === 0.4 && st['qwen-image-edit-plus-nsfw-lora.safetensors'] === 0.5, JSON.stringify(st));
  assert.ok(!ls(C.comfyWorkflow(dc, { prompt: 'P', seed: 1, image: 'r.jpg', nude: true, anatomy: true })).includes(dc.couple), 'solo: no couple LoRA');
  assert.ok(/couple LoRA/.test(C.comfyName(dc)));
  const c = C.defaultCharacter(), sc = { ok: true, nude: true, explicit: true, intimate: true, look: { kind: 'usual', parts: [], words: [] }, mood: 'calm', setting: 'a galley', light: 'warm', outside: 'stars', captain: [] };
  assert.strictEqual(C.photoPrompt(c, sc, { pair: true, aspect: '2:3' }).male, true);
  assert.strictEqual(C.photoPrompt(c, sc, { pair: false, aspect: '2:3' }).male, false);
  assert.strictEqual(C.photoPrompt(Object.assign({}, c, { playerSex: 'woman' }), sc, { pair: true, aspect: '2:3' }).male, false);
});
test('0.13.10: the 18+ anatomy LoRA joins only an explicit picture (nude + anatomy), with its trigger word', () => {
  const d = { kind: 'qwen', unet: 'u', clip: 'c', vae: 'v', lora: 'light', cfgnorm: true, anatomy: 'qwen-image-edit-plus-nsfw-lora.safetensors' };
  const x = C.comfyWorkflow(d, { prompt: 'P', seed: 1, image: 'r.jpg', nude: true, anatomy: true });
  assert.ok(x.lora18 && x.lora18.inputs.model[0] === 'lora' && x.shift.inputs.model[0] === 'lora18' && /^nsfw, Nude\. P/.test(x.pos.inputs.prompt));
  for (const o of [{ nude: true }, { anatomy: true }, {}]) assert.ok(!C.comfyWorkflow(d, Object.assign({ prompt: 'P', seed: 1 }, o)).lora18, JSON.stringify(o));
  assert.ok(!C.comfyWorkflow(Object.assign({}, d, { anatomy: '' }), { prompt: 'P', nude: true, anatomy: true }).lora18);
  assert.ok(/\+ 18\+ LoRA/.test(C.comfyName(d)));
  const t = require('fs').readFileSync(require('path').join(__dirname, '../tools/SpaceDream-ComfyUI-Setup.bat'), 'latin1');
  assert.ok(/Add the 18\+ LoRAs\? \(y\/n\)' 'n'/.test(t), 'off unless asked');
});

test('0.13.11: Qwen Image Edit 2511 is taken first, with its own Lightning, the reference method, both 18+ LoRAs', async () => {
  const old = global.fetch;
  try {
    global.fetch = fakeComfy({
      UnetLoaderGGUF: { unet_name: ['Qwen-Image-Edit-2509-Q4_K_M.gguf', 'qwen-image-edit-2511-Q4_K_M.gguf'] }, VAELoader: { vae_name: ['qwen_image_vae.safetensors'] },
      CLIPLoader: { clip_name: ['qwen_2.5_vl_7b_fp8_scaled.safetensors'] }, TextEncodeQwenImageEditPlus: { prompt: 'STRING' }, CFGNorm: { strength: 'FLOAT' },
      LoraLoaderModelOnly: { lora_name: ['Qwen-Image-Edit-2509-Lightning-8steps-V1.0-bf16.safetensors', 'Qwen-Image-Edit-2511-Lightning-8steps-V1.0-bf16.safetensors', 'qwen-image-edit-plus-nsfw-lora.safetensors', 'SEXGOD_FemaleNudity_QwenEdit_2511_v2.safetensors'] },
      FluxKontextMultiReferenceLatentMethod: { reference_latents_method: ['offset', 'index', 'uxo/uno', 'index_timestep_zero'] },
    });
    const d = await C.comfyDetect('http://pc:8188', true);
    assert.ok(d.v2511 && d.unet === 'qwen-image-edit-2511-Q4_K_M.gguf' && /2511-Lightning/.test(d.lora) && d.anatomy.length === 2);
    assert.deepStrictEqual(d.refMethod, { name: 'reference_latents_method', value: 'index_timestep_zero' });
    assert.ok(/Qwen Image Edit 2511 \+ Lightning \+ 18\+ LoRA x2/.test(C.comfyName(d)));
    let g = C.comfyWorkflow(d, { prompt: 'P', seed: 1, image: 'r.jpg', nude: true, anatomy: true });
    assert.ok(g.lora18 && g.lora18_1 && g.lora18.inputs.strength_model === 0.8 && g.shift.inputs.shift === 3.1 && g.shift.inputs.model[0] === 'lora18_1');
    assert.ok(g.ks.inputs.positive[0] === 'posm' && g.ks.inputs.negative[0] === 'negm' && g.posm.inputs.reference_latents_method === 'index_timestep_zero');
    for (const [id, n] of Object.entries(g)) for (const v of Object.values(n.inputs)) if (Array.isArray(v)) assert.ok(g[v[0]], `${id} links to a missing node ${v[0]}`);
    g = C.comfyWorkflow(Object.assign({}, d, { lora: '' }), { prompt: 'P' });
    assert.ok(g.ks.inputs.steps === 40 && g.ks.inputs.cfg === 3 && !g.lora18);
    // a 2509 alone keeps the 2509 Lightning, never the 2511 one
    global.fetch = fakeComfy({
      UnetLoaderGGUF: { unet_name: ['Qwen-Image-Edit-2509-Q4_K_M.gguf'] }, VAELoader: { vae_name: ['qwen_image_vae.safetensors'] },
      CLIPLoader: { clip_name: ['qwen_2.5_vl_7b_fp8_scaled.safetensors'] }, TextEncodeQwenImageEditPlus: { prompt: 'STRING' },
      LoraLoaderModelOnly: { lora_name: ['Qwen-Image-Edit-2511-Lightning-8steps-V1.0-bf16.safetensors', 'Qwen-Image-Edit-2509-Lightning-8steps-V1.0-bf16.safetensors'] },
    });
    const e = await C.comfyDetect('http://pc:8188', true);
    assert.ok(!e.v2511 && /2509-Lightning/.test(e.lora) && !e.refMethod && !C.comfyWorkflow(e, { prompt: 'P' }).posm);
    // too old a ComfyUI for 2511 is said plainly
    global.fetch = fakeComfy({
      UnetLoaderGGUF: { unet_name: ['qwen-image-edit-2511-Q4_K_M.gguf'] }, VAELoader: { vae_name: ['qwen_image_vae.safetensors'] },
      CLIPLoader: { clip_name: ['qwen_2.5_vl_7b_fp8_scaled.safetensors'] }, TextEncodeQwenImageEditPlus: { prompt: 'STRING' },
    });
    await assert.rejects(C.comfyDetect('http://pc:8188', true), /too old for Qwen Image Edit 2511/);
  } finally { global.fetch = old; }
});

test('0.13.20 photo of the moment: the code builds the prompt from the game; a pose never undresses her; captions and poses pass the safety filter', () => {
  const s = SD.newGame(5); s.companion.character = C.defaultCharacter();
  const c = Object.assign({}, s.companion.character, { playerLooks: 'Tall, short grey hair.' });
  const sc = SD.photoScene(s, {});
  const solo = C.photoPrompt(c, sc, { aspect: '2:3' });
  assert.ok(solo.ok && !solo.nude && !solo.anatomy && /same adult woman/.test(solo.prompt) && /head to feet/.test(solo.prompt) && /galley/.test(solo.prompt) && !/captain/.test(solo.prompt));
  const pair = C.photoPrompt(c, sc, { aspect: '3:2', pair: true, pose: 'They sit side by side at the counter.' });
  assert.ok(/the captain, an adult man: Tall, short grey hair/.test(pair.prompt) && /side by side/.test(pair.prompt) && /A wide photo/.test(pair.prompt));
  assert.ok(!C.photoPrompt(Object.assign({}, c, { age: 17 }), sc, {}).ok, 'an adult age only');
  assert.ok(!C.photoPrompt(Object.assign({}, c, { playerLooks: 'a 15 year old boy, naked' }), sc, { pair: true }).ok, 'the captain is an adult');
  // the pose and caption from the model
  assert.deepStrictEqual(C.parsePhoto('{"pose":"She slowly undresses by the viewport","caption":"Ліра біля ілюмінатора."}', sc), { pose: '', caption: 'Ліра біля ілюмінатора.' });
  assert.strictEqual(C.parsePhoto('{"pose":"a schoolgirl pose, naked","caption":"x"}', Object.assign({}, sc, { explicit: true })).pose, '');
  assert.strictEqual(C.parsePhoto('nope', sc), null);
  const ask = C.photoAskPrompt(c, sc, { pair: true }, 'Captain: smile!', 'Ukrainian');
  assert.ok(ask[0].content.startsWith('[TASK:PHOTO]') && /in Ukrainian/.test(ask[0].content) && /nothing sexual/.test(ask[0].content) && /day 1, 06:00/.test(ask[1].content) && /Captain: smile!/.test(ask[1].content));
  // 18+ as the game has it: nude only from the game, with the 18+ LoRA
  s.companion.settings.adult = true;
  s.act = { type: 'together', key: 'love', elapsed: 0, duration: 60, outcome: 'success' };
  const x = C.photoPrompt(c, SD.photoScene(s, { explicit: true }), { pair: true });
  assert.ok(x.nude && x.anatomy && /completely naked/.test(x.prompt) && /The captain, a man, is naked too/.test(x.prompt));
  const y = C.photoPrompt(c, SD.photoScene(s, {}), { pair: true });
  assert.ok(!y.nude && !y.anatomy && !/naked/.test(y.prompt) && /blanket/.test(y.prompt), 'the toggle off: covered');
  // sizes reach the workflow
  const d = { kind: 'qwen', unet: 'u', clip: 'c', vae: 'v' };
  assert.deepStrictEqual([C.comfyWorkflow(d, { prompt: 'p', aspect: '3:2' }).lat.inputs.width, C.comfyWorkflow(d, { prompt: 'p', aspect: '1:1' }).lat.inputs.height, C.comfyWorkflow(d, { prompt: 'p' }).lat.inputs.width], [1248, 1024, 832]);
});

test('0.13.22 the English record: the workbench call asks for it in another language, a batch call fills older things; the picture prompt numbers every thing', () => {
  const uk = C.craftNamePrompt({ catName: 'top', materials: ['fabric'], q: 2, tags: [] }, 'Ukrainian')[0].content, en = C.craftNamePrompt({ catName: 'top', materials: ['fabric'], q: 2, tags: [] }, 'English')[0].content;
  assert.ok(/"en":\{/.test(uk) && !/"en"/.test(en));
  const r = C.parseCraftName('{"name":"Бірюзова куртка","desc":"Пошита вручну.","looks":"Бірюзова куртка","en":{"name":"Teal jacket","desc":"Sewn by hand.","looks":"a teal flight jacket"}}');
  assert.ok(r.name === 'Бірюзова куртка' && r.en.looks === 'a teal flight jacket');
  assert.ok(!C.parseCraftName('{"name":"x","desc":"y","looks":"z","en":{"name":"a 16 year old schoolgirl outfit"}}').en, 'a bad record is left out');
  const p = C.itemsEnPrompt([{ id: 7, name: 'Панчохи', desc: '', looks: 'напівпрозорі' }]);
  assert.ok(p[0].content.startsWith('[TASK:ITEMSEN]') && /Панчохи/.test(p[1].content));
  assert.deepStrictEqual(C.parseItemsEn('[{"id":7,"name":"Stockings","desc":"","looks":"sheer stockings"},{"id":99,"name":"x"}]', [7]), [{ id: 7, en: { name: 'Stockings', desc: '', looks: 'sheer stockings' } }]);
  const c = C.defaultCharacter();
  const lp = C.lookPrompt(c, { kind: 'worn', explicit: true, parts: [{ slot: 'bottom' }, { slot: 'feet', legs: true }, { slot: 'neck' }], words: ['black shorts (bottom)', 'sheer stockings (on her legs)', 'a crystal pendant (around her neck)'] }).prompt;
  assert.ok(/exactly these 3 things, from the inside out, each one clearly visible where it is not covered: 1\) sheer stockings \(on her legs\), covering her legs and her feet, their tops go under the lower garment; 2\) black shorts \(bottom\); 3\) a crystal pendant/.test(lp) && /No shoes: her feet are covered only by the legwear\./.test(lp), lp);
  // 0.13.23: what is hidden under what
  const lay = C.lookPrompt(c, { kind: 'worn', explicit: true, parts: [{ slot: 'top' }, { slot: 'neck' }, { slot: 'underwear' }, { slot: 'feet' }], words: ['a white shirt (top)', 'a crystal pendant (around her neck)', 'black lace lingerie (underwear)', 'red heels (on her feet)'] }).prompt;
  assert.ok(/1\) black lace lingerie \(underwear\), worn under the top: covered where it covers her, seen only where uncovered; 2\) a white shirt \(top\); 3\) red heels \(on her feet\); 4\) a crystal pendant \(around her neck\), worn over the top/.test(lay) && !/No shoes/.test(lay), lay);
  const st = C.lookPrompt(c, { kind: 'worn', parts: [{ slot: 'feet', legs: true }, { slot: 'bottom' }], words: ['sheer stockings (on her legs)', 'a skirt (bottom)'] }).prompt;
  assert.ok(/their tops go under the lower garment/.test(st) && /feet are covered only by the legwear/.test(st) && !/barefoot/.test(st));
});

test('0.13.24 a success is played now: no «but first», no «later»; a partial keeps its condition; words that land stay words', () => {
  const ok = C.checkPrompt({ type: 'intimacy', size: 3, goal: 'undress', outcome: 'success', reasons: [] });
  assert.ok(/A yes means it happens now, in this very reply/.test(ok) && /No "but first"/.test(ok));
  const part = C.checkPrompt({ type: 'intimacy', size: 3, goal: 'undress', outcome: 'partial', reasons: [] });
  assert.ok(!/happens now/.test(part) && /a condition, a delay or a smaller version/.test(part));
  const words = C.checkPrompt({ type: 'intimacy', size: 1, goal: 'compliment', outcome: 'success', reasons: [] });
  assert.ok(!/happens now/.test(words) && /It lands/.test(words));
  assert.ok(/happens now/.test(C.checkPrompt({ type: 'persuade', size: 2, goal: 'general', outcome: 'success', reasons: [] })));
});
test('0.14.1 the workbench idea finds the most specific category (offline too); intimate piercings need 18+', () => {
  const SD = require('../src/logic.js'), all = Object.keys(SD.CRAFT.cats), safe = all.filter(k => !SD.CRAFT.cats[k].adult);
  const m = (t, k) => C.stubCraftMap(t, k || all).cat;
  assert.deepStrictEqual(['мереживний бюстгальтер', 'мереживні трусики', 'чорні панчохи', 'шовкова сукня', 'шкіряна куртка', 'шапка з вушками', 'сережки-зірочки', 'мідний браслет', 'пірсинг пупка', 'кільця в соски', 'пірсинг клітора', 'lace bra with nipple cutouts', 'a crystal pendant'].map(t => m(t)),
    ['bra', 'panties', 'legwear', 'dress', 'outerwear', 'headwear', 'earrings', 'bracelet', 'piercing', 'nipplepierce', 'intimatepierce', 'bra', 'amulet']);
  assert.ok(C.stubCraftMap('кільця в соски', safe).impossible, 'no 18+: not made');
  assert.ok(/most specific category/.test(C.craftMapPrompt('a bra', [], [{ key: 'bra', name: 'bra' }], 'English')[0].content));
});
test('0.14.0 layers with the new slots: a bra and panties under a dress, a jacket open over it, stockings under the dress; a nipple piercing under the bra', () => {
  const c = C.defaultCharacter();
  const p = C.lookPrompt(c, { kind: 'worn', explicit: true, parts: [{ slot: 'top', slots: ['top', 'bottom'] }, { slot: 'bra' }, { slot: 'panties' }, { slot: 'legs', legs: true }, { slot: 'outer' }, { slot: 'neck' }, { slot: 'nipples' }],
    words: ['a blue dress (dress)', 'black bra (bra)', 'black panties (panties)', 'stockings (on her legs)', 'a jacket (outer layer)', 'a pendant (around her neck)', 'rings (nipple piercing)'] }).prompt;
  assert.ok(/1\) rings \(nipple piercing\), worn under the bra and dress and outer layer/.test(p), p);
  assert.ok(/black bra \(bra\), worn under the dress and outer layer/.test(p) && /black panties \(panties\), worn under the dress:/.test(p), p);
  assert.ok(/their tops go under the dress/.test(p) && /a jacket \(outer layer\), worn open over the dress/.test(p) && /a pendant \(around her neck\), worn over the dress/.test(p), p);
  const q = C.lookPrompt(c, { kind: 'worn', parts: [{ slot: 'top' }, { slot: 'bottom' }, { slot: 'panties' }], words: ['a tee (top)', 'jeans (bottom)', 'panties (panties)'] }).prompt;
  assert.ok(/panties \(panties\), worn under the lower garment:/.test(q), q);
});
test('0.13.25 her yes held by the game is played as a yes: no lecture, no turning it into a no; crude words are no reason to refuse', () => {
  const y = C.checkPrompt({ type: 'intimacy', size: 3, goal: 'oral_sex', yes: true, outcome: 'success', reasons: [] });
  assert.ok(/the answer is yes/.test(y) && /Do not turn this yes into a no/.test(y) && /never quote an earlier refusal/.test(y), y);
  assert.ok(/blunt, crude or playful: that is never a reason to refuse/.test(y) && /road to a first yes/.test(y), y);
  assert.ok(/fades to black: it is never refused/.test(y));
  const ok = C.checkPrompt({ type: 'intimacy', size: 3, goal: 'undress', outcome: 'success', reasons: [] });
  assert.ok(/crude or playful/.test(ok), 'an intimate success has the same line');
  assert.ok(!/crude/.test(C.checkPrompt({ type: 'persuade', size: 2, goal: 'general', outcome: 'success', reasons: [] })), 'not for other checks');
  assert.ok(!/crude/.test(C.checkPrompt({ type: 'intimacy', size: 3, goal: 'undress', outcome: 'refused', reasons: [] })), 'not for a no');
});

test('0.14.5: «take off / put on that» in chat — the classifier names her thing, the game rolls, she plays the result', async () => {
  let cls = '', seen = '';
  const llm = { async complete(msgs) {
    if (msgs[0].content.startsWith('[TASK:CLASSIFY]')) { cls = msgs[0].content; return { text: '{"attempt":false,"wear":{"n":1,"on":false}}', cost: 0 }; }
    seen = msgs.map(m => m.content).join('\n');
    return { text: 'Fine.\n<meta>{"mood":"calm","rel":{"trust":0,"affinity":0,"intimacy":0},"hint":null}</meta>', cost: 0 };
  } };
  const { s, comp } = setup(llm); s.time = 5000; s.companion.wants.active = [];
  const jk = SD.addItem(s, 'craft.outerwear', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name: 'Old jacket', looks: 'an old jacket', tags: SD.CRAFT.cats.outerwear.tags.concat(['handmade']), named: true });
  SD.putOn(SD.wardrobe(s).her, jk);
  let got = null;
  const onWear = w => { const r = SD.askWearChat(s, w); got = r; if (!r) return null; SD.recordEvents(s, r.events); return { check: r.check, events: SD.drainEvents(s) }; };
  const things = SD.wearChoices(s).map(x => `${x.n} = ${x.name} (${x.worn ? 'wearing' : 'in her things'})`);
  const r = await comp.chat('Зніми куртку', SD.getState(s), [], SD.relView(s), { decide: decideWith(s), onWear, things });
  assert.ok(/own things to wear \(n = thing\): 1 = Old jacket \(wearing\)/.test(cls) && /"wear":\{"n"/.test(cls), 'the classifier is given her things');
  assert.ok(got && got.events[0].type === 'askOff' && r.check && /take_off_outer/.test(r.check.goal), JSON.stringify(r.check));
  assert.ok(/take off Old jacket/.test(seen), 'she hears the ask and its result');
  assert.deepStrictEqual(C.parseClassify('{"attempt":false,"wear":{"n":"x","on":true}}'), { attempt: false }, 'a bad wear key is dropped');
  // the stub hears it too
  const u = setup(); u.s.time = 5000;
  const sw = SD.addItem(u.s, 'craft.top', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name: 'Blue sweater', looks: 'a sweater', tags: SD.CRAFT.cats.top.tags.concat(['handmade']), named: true });
  let w = null;
  await u.comp.chat('Вдягни, будь ласка, sweater', SD.getState(u.s), [], SD.relView(u.s), { decide: decideWith(u.s), onWear: x => { w = x; return null; }, things: SD.wearChoices(u.s).map(x => `${x.n} = ${x.name} (${x.worn ? 'wearing' : 'in her things'})`) });
  assert.deepStrictEqual(w, { n: 1, on: true });
});

test('0.14.6: an intimate moment with 18+ on gets the scene block, more room and the scene model; never without 18+ or a yes', async () => {
  const reply = 'Mm.\n<meta>{"mood":"tender","rel":{"trust":0,"affinity":0,"intimacy":0},"hint":null}</meta>';
  const run = async (adult, check, opt) => {
    const llm = fakeLLM(m => m[0].content.startsWith('[TASK:CLASSIFY]') ? '{"attempt":true,"type":"intimacy","size":3,"goal":"undress"}' : reply);
    const { s, comp } = setup(llm); s.companion.settings.adult = adult; s.companion.settings.sceneModel = 'some/scene-model';
    await comp.chat('come here', SD.getState(s), [], SD.relView(s), Object.assign({ decide: () => ({ check }) }, opt || {}));
    return llm.calls[llm.calls.length - 1];
  };
  const yes = { id: 1, type: 'intimacy', size: 3, goal: 'intimacy:undress', outcome: 'success', reasons: [], mods: [], line: '' };
  let c = await run(true, yes);
  assert.ok(/This is an intimate scene \(adult mode\)/.test(c.messages[0].content) && c.opt.maxTokens === C.CFG.sceneTokens && c.opt.model === 'some/scene-model', 'a yes with 18+');
  assert.ok(/Your limits and the safety rules stand/.test(c.messages[0].content));
  c = await run(false, yes);
  assert.ok(!/This is an intimate scene/.test(c.messages[0].content) && c.opt.maxTokens !== C.CFG.sceneTokens && !c.opt.model, 'no 18+: nothing changes');
  c = await run(true, Object.assign({}, yes, { outcome: 'refused' }));
  assert.ok(!/This is an intimate scene/.test(c.messages[0].content), 'a no is not a scene');
  c = await run(true, Object.assign({}, yes, { size: 1, type: 'intimacy' }));
  assert.ok(!/This is an intimate scene/.test(c.messages[0].content), 'words are not a scene');
  c = await run(true, null, { intimate: true });
  assert.ok(/This is an intimate scene/.test(c.messages[0].content), 'the moment the game holds');
  // a reaction to an intimate event
  const llm = fakeLLM(reply); const { s, comp } = setup(llm); s.companion.settings.adult = true;
  await comp.react(SD.getState(s), [{ type: 'together', text: 'Make love: began.', importance: 3, close: true, intimate: true }], SD.relView(s));
  assert.ok(/This is an intimate scene/.test(llm.calls[0].messages[0].content) && llm.calls[0].opt.maxTokens === C.CFG.sceneTokens);
});

test('0.14.8: she is told the things she may change herself; a wear key passes the meta filter only in its own shape', async () => {
  assert.strictEqual(C.sanitizeMeta({ wear: 'on:12' }).wear, 'on:12');
  assert.strictEqual(C.sanitizeMeta({ wear: 'strip everything' }).wear, undefined);
  const llm = fakeLLM('Better.\n<meta>{"mood":"calm","rel":{"trust":0,"affinity":0,"intimacy":0},"hint":null,"wear":"on:3"}</meta>');
  const { s, comp } = setup(llm);
  const sw = SD.addItem(s, 'craft.top', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name: 'Sweater', looks: 'a sweater', wear: 'later', tags: SD.CRAFT.cats.top.tags.concat(['handmade']), named: true });
  const r = await comp.chat('cold in here', SD.getState(s), [], SD.relView(s));
  assert.ok(new RegExp('Your things you can change into or out of yourself right now \\(key = what\\): on:' + sw.id + ' = put on Sweater').test(llm.calls[0].messages[0].content));
  assert.ok(/"wear":null/.test(llm.calls[0].messages[0].content));
  assert.strictEqual(r.meta.wear, 'on:3');
});

// ---------- 0.15.1: the companion's AI on the player's PC (KoboldCpp, LM Studio, Ollama) ----------
test('0.15.1 your PC: one OpenAI-style client for KoboldCpp, LM Studio and Ollama; the model is picked from the server; a token goes as Bearer; thoughts are dropped', async () => {
  const saved = global.fetch, calls = [];
  global.fetch = async (url, o = {}) => {
    calls.push({ url, o });
    if (/\/v1\/models$/.test(url)) return { ok: true, status: 200, json: async () => ({ data: [{ id: 'text-embedding-nomic' }, { id: 'mistral-nemo-12b' }, { id: 'mistral-small-24b' }] }) };
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '<think>she should smile</think>*She smiles.* "Ready."' }, finish_reason: 'stop' }], usage: { total_tokens: 40 } }) };
  };
  try {
    assert.deepStrictEqual(await C.localModels({ app: 'lmstudio', url: 'http://localhost:1234/v1' }), ['mistral-nemo-12b', 'mistral-small-24b'], 'embedding models are not offered');
    const llm = C.localLLM({ app: 'lmstudio', url: '', token: 'tok' });
    const r = await llm.complete([{ role: 'user', content: 'ping' }], { maxTokens: 9 });
    assert.strictEqual(r.text, '*She smiles.* "Ready."');
    assert.strictEqual(r.cost, 0);
    const post = calls.find(c => /chat\/completions$/.test(c.url));
    assert.strictEqual(post.url, 'http://localhost:1234/v1/chat/completions');
    assert.strictEqual(JSON.parse(post.o.body).model, 'mistral-nemo-12b', 'no model set: the first the server offers');
    assert.strictEqual(post.o.headers.Authorization, 'Bearer tok');
    calls.length = 0;
    await C.localLLM({ app: 'ollama', url: '', model: 'llama3' }).complete([{ role: 'user', content: 'x' }], { model: 'scene-model' });
    assert.strictEqual(calls[0].url, 'http://localhost:11434/v1/chat/completions');
    assert.strictEqual(JSON.parse(calls[0].o.body).model, 'scene-model', 'a scene model wins');
    assert.ok(!calls[0].o.headers.Authorization, 'no token, no header');
    calls.length = 0;
    await C.koboldLLM({ url: 'http://localhost:5001' }).complete([{ role: 'user', content: 'x' }]);
    assert.strictEqual(JSON.parse(calls[0].o.body).model, 'koboldcpp', 'KoboldCpp as before');
    // what goes wrong says why
    global.fetch = async () => { throw new TypeError('Failed to fetch'); };
    await assert.rejects(C.localModels({ app: 'lmstudio', url: '' }), /LM Studio is not reachable at http:\/\/localhost:1234.*Enable CORS/);
    global.fetch = async () => ({ ok: false, status: 401, json: async () => ({}) });
    await assert.rejects(C.localModels({ app: 'lmstudio', url: '' }), /asks for an API token/);
  } finally { global.fetch = saved; }
});

test('0.15.2 fix (a friend\'s LM Studio test): a reply that never comes is given up after a while with the reason; a context error says what to set', async () => {
  const saved = global.fetch, t0 = C.LOCAL.timeout;
  try {
    C.LOCAL.timeout = 50;
    global.fetch = (url, o) => new Promise((res, rej) => { o.signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; rej(e); }); });
    await assert.rejects(C.localLLM({ app: 'lmstudio', url: '', model: 'm' }).complete([{ role: 'user', content: 'привет' }]), /LM Studio did not answer in 0 minutes.*context length of 8192/);
    global.fetch = async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'The number of tokens to keep from the initial prompt is greater than the context length' } }) });
    await assert.rejects(C.localLLM({ app: 'lmstudio', url: '', model: 'm' }).complete([{ role: 'user', content: 'x' }]), /context is too short: load it with a context length of 8192/);
  } finally { global.fetch = saved; C.LOCAL.timeout = t0; }
});

test('0.15.3 (a friend\'s LM Studio test: the model thought for 1207 tokens): unless allowed, a PC model is asked not to think; a server that refuses the extras is asked again', async () => {
  const saved = global.fetch, calls = [];
  const ok = { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'Hi.' }, finish_reason: 'stop' }], usage: { total_tokens: 5 } }) };
  global.fetch = async (url, o) => { calls.push(JSON.parse(o.body)); return ok; };
  try {
    const msgs = [{ role: 'system', content: 'You are Lyra.' }, { role: 'user', content: 'привет' }];
    await C.localLLM(Object.assign(C.localOf({ localApp: 'lmstudio', localModel: 'qwen3' }), {})).complete(msgs);
    let b = calls[0];
    assert.ok(/\/no_think$/.test(b.messages[0].content) && b.chat_template_kwargs.enable_thinking === false && !('reasoning_effort' in b), JSON.stringify(b));
    assert.strictEqual(msgs[0].content, 'You are Lyra.', 'her prompt itself is not changed');
    calls.length = 0;
    await C.localLLM(C.localOf({ localApp: 'ollama', localModel: 'qwen3' })).complete(msgs);
    assert.strictEqual(calls[0].reasoning_effort, 'none');
    calls.length = 0;
    await C.localLLM(C.localOf({ localApp: 'lmstudio', localModel: 'qwen3', localThink: true })).complete(msgs);
    assert.ok(!calls[0].chat_template_kwargs && calls[0].messages[0].content === 'You are Lyra.', 'allowed to think: as before');
    // a server that refuses the extras: once more, plainly
    calls.length = 0;
    global.fetch = async (url, o) => { const j = JSON.parse(o.body); calls.push(j); return j.chat_template_kwargs ? { ok: false, status: 400, json: async () => ({ error: { message: 'unknown field' } }) } : ok; };
    const r = await C.localLLM(C.localOf({ localApp: 'lmstudio', localModel: 'qwen3' })).complete(msgs);
    assert.strictEqual(r.text, 'Hi.'); assert.strictEqual(calls.length, 2);
  } finally { global.fetch = saved; }
});

test('0.15.3 fix (a friend: without thinking she repeats herself): her replies on a PC carry repetition penalties, service calls do not, a refusing server gets the plain body', async () => {
  const saved = global.fetch, calls = [];
  const ok = { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'Hi.' }, finish_reason: 'stop' }], usage: { total_tokens: 5 } }) };
  global.fetch = async (url, o) => { calls.push(JSON.parse(o.body)); return ok; };
  try {
    const msgs = [{ role: 'user', content: 'x' }];
    await C.localLLM(C.localOf({ localApp: 'lmstudio', localModel: 'm', localThink: true })).complete(msgs);
    assert.ok(calls[0].frequency_penalty > 0 && calls[0].presence_penalty > 0 && calls[0].repeat_penalty > 1, JSON.stringify(calls[0]));
    calls.length = 0;
    await C.localLLM(C.localOf({ localApp: 'lmstudio', localModel: 'm', localThink: true })).complete(msgs, { temperature: 0, maxTokens: 120 });
    assert.ok(!('frequency_penalty' in calls[0]) && !('repeat_penalty' in calls[0]), 'the classifier is left alone');
    calls.length = 0;
    global.fetch = async (url, o) => { const j = JSON.parse(o.body); calls.push(j); return j.repeat_penalty ? { ok: false, status: 400, json: async () => ({ error: { message: 'unknown field' } }) } : ok; };
    const r = await C.localLLM(C.localOf({ localApp: 'lmstudio', localModel: 'm', localThink: true })).complete(msgs);
    assert.strictEqual(r.text, 'Hi.'); assert.strictEqual(calls.length, 2); assert.ok(!('repeat_penalty' in calls[1]));
  } finally { global.fetch = saved; }
});

test('0.15.3 fix (owner\'s screenshot: she named a made-up next sector and missed the arrival): the next sector is unknown; a fresh arrival is said', () => {
  const st = SD.newGame(5);
  st.arrived = { at: st.time, sector: st.sector, desc: 'one sector outward' };   // what the end of a course leaves
  const g = SD.getState(st);
  assert.strictEqual(g.arrived, 'one sector outward');
  const sys = C.buildPrompt({ character: C.defaultCharacter(), memory: C.newMemory(), settings: {}, game: Object.assign({}, g, { goKeys: ['outward = fly one sector outward'] }), rel: SD.relView(st), userText: 'well?' }).messages[0].content;
  assert.ok(/You have just arrived here \(one sector outward\)/.test(sys) && /never name it or describe what is there/.test(sys));
  st.time += 1300;
  assert.strictEqual(SD.getState(st).arrived, null);
});

test('0.15.3 fix (owner: scenes came out as an ordinary message): an 18+ scene says its length once more at the very end', () => {
  const st = SD.newGame(5), base = { character: C.defaultCharacter(), memory: C.newMemory(), game: SD.getState(st), rel: SD.relView(st), userText: 'так так' };
  const sys = C.buildPrompt(Object.assign({ settings: { adult: true }, scene: true }, base)).messages[0].content;
  assert.ok(/## Now\nWrite this reply as the full intimate scene/.test(sys) && sys.trim().endsWith('a word or two.'));
  assert.ok(!/## Now\n/.test(C.buildPrompt(Object.assign({ settings: { adult: false }, scene: true }, base)).messages[0].content));
});

test('0.15.3 fix (owner: a naked captain came out with no clear sex): the captain is a man unless set to a woman, in her prompt and the pair photo', () => {
  const st = SD.newGame(5), c = C.defaultCharacter();
  const sys = ch => C.buildPrompt({ character: ch, memory: C.newMemory(), settings: {}, game: SD.getState(st), rel: SD.relView(st), userText: 'hi' }).messages[0].content;
  assert.ok(/## The player\nThe captain is a man\./.test(sys(c)), 'an older save: a man');
  assert.ok(/The captain is a woman\./.test(sys(Object.assign({}, c, { playerSex: 'woman' }))));
  const sc = { ok: true, nude: true, intimate: true, look: { kind: 'usual', parts: [], words: [] }, mood: 'calm', setting: 'a galley', light: 'warm', outside: 'stars', captain: [] };
  const pr = C.photoPrompt(c, sc, { pair: true, aspect: '2:3' });
  assert.ok(pr.ok && /an adult man/.test(pr.prompt) && /male genitals/.test(pr.prompt), pr.prompt);
  assert.ok(/an adult woman/.test(C.photoPrompt(Object.assign({}, c, { playerSex: 'woman' }), sc, { pair: true, aspect: '2:3' }).prompt));
});

test('0.15.1 your PC: an older save keeps KoboldCpp at its address; the 18+ scene model of the PC is its own', async () => {
  assert.deepStrictEqual(C.localOf({ provider: 'kobold', koboldUrl: 'http://192.168.1.5:5001' }), { app: 'kobold', url: 'http://192.168.1.5:5001', model: '', think: false });
  assert.deepStrictEqual(C.localOf({ localApp: 'lmstudio', koboldUrl: 'http://localhost:5001' }), { app: 'lmstudio', url: 'http://localhost:1234', model: '', think: false });
  assert.strictEqual(C.localOf({ localApp: 'lmstudio', localModel: 'a', localSceneModel: 'b' }, true).model, 'b');
  assert.strictEqual(C.localOf({ localApp: 'nonsense' }).app, 'kobold');
  // a scene through the PC uses localSceneModel, never the OpenRouter one
  const seen = [];
  const llm = { name: 'kobold', async complete(m, o) { seen.push(o.model); return { text: '*She leans in.*', cost: 0 }; } };
  const { s, comp } = setup(llm);
  s.companion.settings.adult = true; s.companion.settings.provider = 'kobold';
  s.companion.settings.sceneModel = 'openrouter/x'; s.companion.settings.localSceneModel = 'pc-scene';
  await comp.chat('Come here', {}, [], null, { intimate: true });
  assert.ok(seen.includes('pc-scene') && !seen.includes('openrouter/x'), JSON.stringify(seen));
});

test('0.17.6: ready but still early — the prompt says she wants more time together, without a number rule', () => {
  const s = SD.newGame(63); s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
  Object.assign(s.companion.rel, { trust: 100, affinity: 100, intimacy: 100 }); s.time = 60;
  const sys = p => p.messages.map(m => m.content).join('\n');
  let p = C.buildPrompt({ character: s.companion.character, memory: s.companion.memory, settings: s.companion.settings, game: SD.getState(s), rel: SD.relView(s), events: [], userText: 'hi' });
  assert.ok(/grown far enough to become friends, but it is still early/.test(sys(p)));
  s.time = SD.BOND.friends; SD.updateStage(s);
  p = C.buildPrompt({ character: s.companion.character, memory: s.companion.memory, settings: s.companion.settings, game: SD.getState(s), rel: SD.relView(s), events: [], userText: 'hi' });
  assert.ok(/become close, but it is still early: you want more shared moments/.test(sys(p)), '0.17.10: moments, not hours');
  // 0.17.10: with the moments held, only the floor of time is left: then it speaks of time
  for (const k of ['danger', 'care', 'rest']) SD.addMoment(s, k, 3);
  p = C.buildPrompt({ character: s.companion.character, memory: s.companion.memory, settings: s.companion.settings, game: SD.getState(s), rel: SD.relView(s), events: [], userText: 'hi' });
  assert.ok(/become close, but it is still early: you want a little more time together first \(about \d h/.test(sys(p)), sys(p).match(/become close[^.]*/));
});

test('0.19.1: the craft name prompt follows a picture; a longer look is kept', () => {
  const sys = C.craftNamePrompt({ catName: 'dress', materials: ['fabric'], q: 2, tags: [], picture: 'A long dark-red silk dress.' }, 'English');
  assert.ok(/dark-red silk dress/.test(sys[1].content) && /follow the picture closely/.test(sys[1].content));
  assert.ok(!/picture/.test(C.craftNamePrompt({ catName: 'dress', materials: ['fabric'], q: 2, tags: [] }, 'English')[1].content));
  const r = C.parseCraftName(JSON.stringify({ name: 'Red dress', desc: 'Sewn.', looks: 'a '.repeat(120) + 'end' }));
  assert.ok(r.looks.length > 160 && r.looks.length <= 280);
});

test('0.19.2: a thing\'s own picture as a reference — the look prompt names it; ComfyUI Qwen and Kontext take two more pictures', () => {
  const lk = { kind: 'worn', parts: [{ slot: 'top', desc: 'red silk top', ref: 2 }, { slot: 'feet', desc: 'heels' }], words: ['red silk top (top)', 'heels (shoes)'] };
  const pr = C.lookPrompt(C.defaultCharacter(), lk).prompt;
  assert.ok(/as in picture 1/.test(pr) && /Picture 2 shows only clothing/.test(pr) && /red silk top \(top\), exactly as in picture 2/.test(pr) && /ignore any person/.test(pr));
  assert.ok(!/picture 2/i.test(C.lookPrompt(C.defaultCharacter(), Object.assign({}, lk, { parts: lk.parts.map(p => ({ slot: p.slot, desc: p.desc })) })).prompt));
  const q = C.comfyWorkflow({ kind: 'qwen', unet: 'u', vae: 'v', clip: 'c', v2511: true }, { prompt: 'p', image: 'a.jpg', images: ['b.jpg', 'c.jpg', 'd.jpg'] });
  assert.deepStrictEqual([q.pos.inputs.image2, q.pos.inputs.image3, q.pos.inputs.image4, q.img3.inputs.image], [['img2', 0], ['img3', 0], undefined, 'c.jpg']);
  const f = C.comfyWorkflow({ kind: 'flux', unet: 'u', vae: 'v', clip1: 'a', clip2: 'b' }, { prompt: 'p', image: 'a.jpg', images: ['b.jpg'] });
  assert.deepStrictEqual(f.guid.inputs.conditioning, ['ref2', 0]);
  assert.ok(!C.comfyWorkflow({ kind: 'qwen', unet: 'u', vae: 'v', clip: 'c' }, { prompt: 'p', images: ['b.jpg'] }).img2, 'no extra pictures without her own');
});

test('0.17.7: ready companions — each valid, adult, within limits, with known hooks and a distinct temperament; a load is a copy', () => {
  const keys = C.PRESET_LIST.map(p => p.key);
  assert.ok(keys.length >= 5 && keys[0] === 'lyra');
  const temps = new Set();
  for (const k of keys) {
    const c = C.presetCharacter(k);
    assert.deepStrictEqual(C.validateCharacter(c), [], k);
    assert.ok(c.age >= 18, k);
    for (const f of ['backstory', 'keyMemories', 'appearance', 'looks', 'example']) assert.ok(C.checkText(c[f]).ok, k + ' ' + f);
    for (const f of Object.keys(C.LIMITS)) if (typeof c[f] === 'string') assert.ok(c[f].length <= C.LIMITS[f], k + ' ' + f);
    assert.ok(c.interests.length && c.interests.every(x => SD.HOOK_KEYS.includes(x.hook)), k);
    assert.ok(c.keyMemories && c.directive && c.example && c.player.includes(c.name), k);
    temps.add(JSON.stringify(c.sliders));
  }
  assert.strictEqual(temps.size, keys.length, 'no two share a temperament');
  const z = C.presetCharacter('zoya');
  assert.strictEqual(z.age, 18); assert.ok(/adult woman of 18/.test(z.looks) && /adult/.test(z.backstory));
  z.name = 'X'; assert.strictEqual(C.presetCharacter('zoya').name, 'Zoya', 'a fresh copy each time');
  assert.strictEqual(C.presetCharacter('lyra').name, 'Lyra');
  // every ready companion but Lyra (she has her own file) brings a built-in face and her usual clothes
  const AP = new Function(require('fs').readFileSync(require('path').join(__dirname, '../src/avatar-presets.js'), 'utf8') + '; return AVATAR_PRESETS;')();
  for (const k of keys.filter(k => k !== 'lyra')) assert.ok(AP[k] && /^data:image\/jpeg;base64,/.test(AP[k].src) && AP[k].full && AP[k].usual, k);
});

test('0.17.8: a man as the companion — his pictures, his 18+ pictures with the male LoRA alone, the prompt knows; a woman is unchanged', () => {
  const w = C.presetCharacter('vera'), m = Object.assign(C.presetCharacter('vera'), { sex: 'man', name: 'Max', looks: 'Short dark hair, grey eyes, stubble. Tall, broad-shouldered build.' });
  assert.strictEqual(C.compSex(w), 'woman'); assert.strictEqual(C.compSex(m), 'man');
  assert.deepStrictEqual(C.validateCharacter(m), []); assert.ok(C.validateCharacter(Object.assign({}, m, { sex: 'robot' })).length);
  assert.strictEqual(C.picPrompt(w, 'black').prompt, C.sexify(w, C.picPrompt(w, 'black').prompt), 'a woman stays as she was');
  const female = /\b(woman|she|her|bikini|breasts?|bra|vagina|female)\b/i;
  for (const f of ['picPrompt', 'nudePicPrompt', 'dressPrompt', 'nudePrompt']) {
    const p = C[f](m, 'black').prompt; assert.ok(!female.test(p), f + ': ' + p); assert.ok(/adult man/.test(p), f);
  }
  assert.ok(/male genitals \(penis\)/.test(C.nudePicPrompt(m).prompt) && /swim trunks/.test(C.picPrompt(m, 'blue').prompt));
  assert.ok(/Remove all of his clothing/.test(C.nudePrompt(m).prompt));
  assert.ok(!female.test(C.lookPrompt(m, { kind: 'usual' }).prompt));
  // his 18+ photo alone: the male LoRA without the couple one; a pair keeps the couple
  const s = SD.newGame(81); s.companion.character = m; s.companion.memory = C.newMemory();
  const scene = { ok: true, look: { kind: 'usual', parts: [], words: [] }, nude: true, explicit: true, intimate: true, setting: 'a cabin', light: 'soft light', mood: 'calm', location: 'ship', day: 1, clock: '20:00', watch: 'evening', sector: 0, energy: 80, stress: 10, tipsy: 'sober' };
  const solo = C.photoPrompt(m, scene, {}), pair = C.photoPrompt(m, scene, { pair: true });
  assert.ok(solo.male && solo.solo && !pair.solo && pair.male, JSON.stringify([solo.male, solo.solo, pair.male, pair.solo]));
  assert.ok(!female.test(solo.prompt.replace(/no woman/, '')), solo.prompt);
  const d = { kind: 'qwen', unet: 'u', clip: 'c', vae: 'v', lora: 'l', v2511: true, anatomy: ['SEXGOD_Female.safetensors', 'nsfw-general.safetensors'], male: 'penis.safetensors', couple: 'couple.safetensors' };
  const loras = g => Object.values(g).filter(x => x.class_type === 'LoraLoaderModelOnly').map(x => x.inputs.lora_name);
  const one = loras(C.comfyWorkflow(d, { prompt: 'x', nude: true, anatomy: true, male: true, solo: true })), two = loras(C.comfyWorkflow(d, { prompt: 'x', nude: true, anatomy: true, male: true }));
  assert.ok(one.includes('penis.safetensors') && !one.includes('couple.safetensors') && !one.includes('SEXGOD_Female.safetensors'), one.join());
  assert.ok(two.includes('couple.safetensors'));
  // the prompt: who he is, the captain's pronouns in the temperament, the classifier reads her as him
  const p = C.buildPrompt({ character: m, memory: s.companion.memory, settings: s.companion.settings, game: SD.getState(s), rel: SD.relView(s), events: [], userText: 'hi' });
  const all = p.messages.map(x => x.content).join('\n');
  assert.ok(/A man, age 34/.test(all) && !/another woman/.test(all));
  m.playerSex = 'woman'; m.sliders = { sarcasm: 5, openness: 9, jealousy: 9 };
  const p2 = C.buildPrompt({ character: m, memory: s.companion.memory, settings: s.companion.settings, game: SD.getState(s), rel: SD.relView(s), events: [], userText: 'hi' }).messages.map(x => x.content).join('\n');
  assert.ok(/flirting with her hits hard/.test(p2) && /ask her to share/.test(p2), 'the captain is a woman');
  assert.ok(/Max is a man: read every she \/ her below as he \/ him/.test(C.classifyPrompt('Max', '', 'hi', [], [], [], '', [], 'man')[0].content));
  assert.ok(!/is a man/.test(C.classifyPrompt('Vera', '', 'hi', [], [], [], '', [], 'woman')[0].content));
});

for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log('  ok  ' + name); }
    catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
  }
  console.log(`\n${passed}/${tests.length} passed`);
})();

