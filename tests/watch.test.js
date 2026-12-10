// Run: node tests/watch.test.js  — the watch-together page's rules (src/watch.js)
const assert = require('assert');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');
const W = require('../src/watch.js');

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const SRT = '﻿1\r\n00:00:01,000 --> 00:00:03,500\r\n<i>Hello there.</i>\r\n\r\n' +
  '2\r\n00:00:05,000 --> 00:00:06,000\r\n[door creaks]\r\n\r\n' +
  '3\r\n00:00:10,200 --> 00:00:12,000\r\n{\\an8}Who is it?\r\nOpen up!\r\n\r\n' +
  '4\r\n00:01:00,000 --> 00:01:02,000\r\nLater line.\r\n';

test('parseSrt reads SRT with BOM, CRLF, tags and two-line cues', () => {
  const cues = W.parseSrt(SRT);
  assert.strictEqual(cues.length, 4);
  assert.strictEqual(cues[0].text, 'Hello there.');
  assert.strictEqual(cues[0].start, 1);
  assert.strictEqual(cues[0].end, 3.5);
  assert.strictEqual(cues[2].text, 'Who is it? / Open up!');
  assert.strictEqual(cues[2].start, 10.2);
  assert.deepStrictEqual(cues.map(c => c.i), [0, 1, 2, 3]);
});
test('parseSrt reads WebVTT too', () => {
  const cues = W.parseSrt('WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n\n01:00:00.500 --> 01:00:01.000 align:start\nBye\n');
  assert.deepStrictEqual(cues.map(c => [c.start, c.text]), [[1, 'Hi'], [3600.5, 'Bye']]);
});
test('sdhShare tells SDH subtitles by the sound cues', () => {
  assert.ok(W.sdhShare(W.parseSrt(SRT)) > 0.2);
  assert.strictEqual(W.sdhShare(W.parseSrt('1\n00:00:01,000 --> 00:00:02,000\nHi\n')), 0);
});
test('gapAt: silence only between cues and with room before the next one', () => {
  const cues = W.parseSrt(SRT);
  assert.strictEqual(W.gapAt(cues, 2), false);          // inside cue 1
  assert.strictEqual(W.gapAt(cues, 4.5), false);        // cue 2 starts in 0.5 s
  assert.strictEqual(W.gapAt(cues, 7), true);           // 3.2 s to cue 3
  assert.strictEqual(W.gapAt(cues, 90), true);          // after the last cue
});
test('no spoilers: only cues that played are seen; a seek forward sees nothing', () => {
  const cues = W.parseSrt(SRT), s = W.newSession('x', cues.length);
  W.markSeen(s, cues, 0, 1.5, true);
  W.markSeen(s, cues, 1.5, 3, true);
  assert.deepStrictEqual(s.seen, [0]);
  W.markSeen(s, cues, 3, 61, true);                    // a jump: nothing
  assert.deepStrictEqual(s.seen, [0]);
  W.markSeen(s, cues, 61, 61.5, false);                 // paused: nothing
  assert.deepStrictEqual(s.seen, [0]);
  W.markSeen(s, cues, 61, 61.5, true);
  assert.deepStrictEqual(s.seen, [0, 3]);
  assert.deepStrictEqual(W.fresh(s), [0, 3]);
  W.give(s, [0]);
  assert.deepStrictEqual(W.fresh(s), [3]);
});
test('the prompt carries only seen cues, the no-spoiler rule, her language and her temperament', () => {
  const st = SD.newGame(5);
  st.companion.character = C.presetCharacter('rin');
  st.companion.memory = C.newMemory();
  st.companion.settings.lang = 'Ukrainian';
  const who = W.companionFromState(st);
  assert.strictEqual(who.rel.stage, st.companion.stage);
  const cues = W.parseSrt(SRT), s = W.newSession('x', cues.length);
  W.markSeen(s, cues, 0.5, 1.5, true);
  const lines = W.fresh(s).map(i => W.lineOf(cues[i]));
  const msgs = W.watchPrompt(C, who, s, cues, { kind: 'auto', lines, t: 2 });
  const all = msgs.map(m => m.content).join('\n');
  assert.ok(/know nothing about it beyond what has been on screen/.test(all));
  assert.ok(/in Ukrainian/.test(all));
  assert.ok(/Sarcasm: biting/.test(all), 'Rin is sarcastic');
  assert.ok(/Hello there\./.test(all));
  assert.ok(!/Later line|Who is it/.test(all), 'unseen cues never reach the model');
  assert.ok(/Never write sexual content involving minors/.test(all));
});
test('a reply prompt quotes the captain; the chat stays in the prompt', () => {
  const st = SD.newGame(6);
  st.companion.character = C.defaultCharacter(); st.companion.memory = C.newMemory();
  const who = W.companionFromState(st), cues = W.parseSrt(SRT), s = W.newSession('x', cues.length);
  s.log.push({ who: 'her', text: 'Creepy door.' });
  const all = W.watchPrompt(C, who, s, cues, { kind: 'reply', userText: 'Do you like it?', t: 8 }).map(m => m.content).join('\n');
  assert.ok(/The captain says to you now: "Do you like it\?"/.test(all));
  assert.ok(/Lyra: Creepy door\./.test(all));
});
test('cleanReply: silence, name prefix, meta, and the code-level safety filter', () => {
  assert.strictEqual(W.cleanReply(C, '…', 'Lyra'), null);
  assert.strictEqual(W.cleanReply(C, ' ... ', 'Lyra'), null);
  assert.strictEqual(W.cleanReply(C, 'Lyra: *grins* Nice.', 'Lyra'), '*grins* Nice.');
  assert.strictEqual(W.cleanReply(C, 'Wow.\n<meta>{"mood":"happy"}</meta>', 'Lyra'), 'Wow.');
  assert.strictEqual(W.cleanReply(C, 'a naked schoolgirl', 'Lyra'), null);
});
test('pace: she speaks on her own only after time and enough new lines; quiet never', () => {
  const cues = W.parseSrt(SRT), s = W.newSession('x', cues.length);
  s.seen = [0, 1];
  assert.strictEqual(W.wantsToTalk(s, cues, 20, 'normal'), false);   // 2 new lines < 3
  s.seen = [0, 1, 2];
  assert.strictEqual(W.wantsToTalk(s, cues, 20, 'normal'), true);
  assert.strictEqual(W.wantsToTalk(s, cues, 20, 'quiet'), false);
  W.spoke(s, 20, 'normal', 0.5);
  assert.strictEqual(s.nextAt, 20 + 120);
  assert.strictEqual(W.wantsToTalk(s, cues, 100, 'normal'), false);
});
test('folding: old given cues go into the notes in chunks', () => {
  const s = W.newSession('x', 200);
  for (let i = 0; i < 95; i++) s.given.push(i);
  assert.ok(W.needFold(s));
  assert.strictEqual(W.foldIds(s).length, W.WATCH.foldN);
  s.folded += W.WATCH.foldN;
  assert.ok(!W.needFold(s));
  assert.ok(/Use only the subtitles and the "on screen" descriptions given; never add outside knowledge/.test(W.foldPrompt('', ['a'])[0].content));
});
test('speech reads the words, not the *actions*; language codes', () => {
  assert.strictEqual(W.speechOf('*leans in* Look at him. *laughs*'), 'Look at him.');
  assert.strictEqual(W.langCode('Ukrainian'), 'uk');
  assert.strictEqual(W.langCode('Klingon'), 'en');
});

test('voice: the words are read word for word, *actions* become a manner, never read', () => {
  const m = C.voiceMessages('*laughs* Look at him. *whispers*', { lang: 'Ukrainian', sex: 'woman' });
  assert.strictEqual(m[1].content, '<read>Look at him.</read>');
  assert.ok(/only read aloud, word for word/.test(m[0].content));
  assert.ok(/manner \(do not read these words\): laughs; whispers/.test(m[0].content));
  assert.ok(/a warm young woman/.test(m[0].content) && /in Ukrainian/.test(m[0].content));
  assert.ok(/a warm young man/.test(C.voiceMessages('Hi.', { sex: 'man' })[0].content));
  assert.strictEqual(C.voiceMessages('*nods*'), null);   // nothing to say aloud
});
test('voice: the streamed answer gives pcm chunks, the transcript and the cost', () => {
  const sse = 'data: {"choices":[{"delta":{"audio":{"transcript":"Hi","data":"AAAA"}}}]}\n\n' +
    'data: {"choices":[{"delta":{"audio":{"transcript":" there","data":"BBBB"}}}]}\n\n' +
    'data: {"choices":[],"usage":{"cost":0.0004}}\n\ndata: [DONE]\n';
  const r = C.parseVoiceSse(sse);
  assert.deepStrictEqual(r.chunks, ['AAAA', 'BBBB']);
  assert.strictEqual(r.transcript, 'Hi there');
  assert.strictEqual(r.cost, 0.0004);
  assert.throws(() => C.parseVoiceSse('data: {"error":{"message":"no credits"}}\n'), /no credits/);
});

test('voice: a clip that answers instead of reading is refused (it would not swear)', () => {
  const asked = 'Бля, ну нахуй такие кошики. Охуеть, он что, дышит?';
  assert.strictEqual(C.voiceRead(asked, 'Привет. Я понимаю, что ты раздражён. Может быть, имеет смысл сделать паузу.'), false);
  assert.strictEqual(C.voiceRead(asked, "I'm sorry, but I can't assist with that."), false);
  assert.strictEqual(C.voiceRead(asked, 'Ну такие кошики. Он что, дышит?'), false);   // the swearing dropped
  assert.strictEqual(C.voiceRead('*сміється* Ну й кошик. Він що, справді дихає?', '*сміється* Ну й кошик. Він що, справді дихає?'), true);
});

test('ElevenLabs: the text goes as written (swearing too); v3 turns *actions* into tags, the others drop them', () => {
  const v3 = C.elevenBody('*сміється* Бля, ну й кошик.', { model: 'eleven_v3' });
  assert.strictEqual(v3.text, '[сміється] Бля, ну й кошик.');
  const v2 = C.elevenBody('*сміється* Бля, ну й кошик.', { model: 'eleven_multilingual_v2', lang: 'Ukrainian' });
  assert.strictEqual(v2.text, 'Бля, ну й кошик.');
  assert.strictEqual(v2.language_code, undefined);
  assert.strictEqual(C.elevenBody('Ну.', { model: 'eleven_flash_v2_5', lang: 'Ukrainian' }).language_code, 'uk');
  assert.strictEqual(C.elevenBody('*киває*', { model: 'eleven_v3' }), null);   // nothing to say aloud
});

test('eyes: a frame journal every 30 s; only the words reach her, the newest one as "right now"', () => {
  const st = SD.newGame(7); st.companion.character = C.presetCharacter('mira'); st.companion.memory = C.newMemory(); st.companion.settings.adult = false;
  const who = W.companionFromState(st), cues = W.parseSrt(SRT), s = W.newSession('x', cues.length);
  assert.strictEqual(W.WATCH.look.every.normal, 30);
  assert.strictEqual(W.wantsToLook(s, 1, 'off'), false);
  assert.strictEqual(W.wantsToLook(s, 1, 'normal'), false);
  assert.strictEqual(W.wantsToLook(s, 15, 'normal'), true);
  assert.ok(W.needsLook(s, 11, 'normal') && !W.needsLook(s, 11, 'off'));
  W.sawFrame(s, 10, 'A woman in a red coat stands by a wicker basket in the rain.', 'normal', 0.5);
  assert.strictEqual(s.lookAt, 10 + W.WATCH.look.every.normal);
  assert.ok(!W.needsLook(s, 11, 'normal') && W.needsLook(s, 30, 'normal'));
  const msgs = W.watchPrompt(C, who, s, cues, { kind: 'look', t: 11, ids: [] });
  assert.ok(/see on the screen right now\nA woman in a red coat/.test(msgs[1].content));
  assert.ok(/asks you to look at the screen/.test(msgs[1].content));
  // the journal is laid between the subtitles by time: just now, then earlier once she spoke
  W.sawFrame(s, 4, 'A wooden door in a dark corridor.', 'normal', 0.5);
  W.markSeen(s, cues, 0.5, 2, true); W.markSeen(s, cues, 2, 3.9, true); W.markSeen(s, cues, 3.9, 5.5, true);
  const ids = W.fresh(s);
  const p1 = W.watchPrompt(C, who, s, cues, { kind: 'auto', t: 30, ids })[1].content;
  assert.ok(/Just now[^\n]*\n\[0:01\] Hello there\.\n\[0:04\] \(on screen: A wooden door[^\n]*\n\[0:05\] \[door creaks\]\n\[0:10\] \(on screen: A woman in a red coat/.test(p1), p1);
  assert.ok(!/right now\n/.test(p1));
  W.give(s, ids); s.saidT = 30;
  const p2 = W.watchPrompt(C, who, s, cues, { kind: 'auto', t: 70, ids: [] })[1].content;
  assert.ok(/## Earlier[^\n]*\n\[0:01\] Hello there\.\n\[0:04\] \(on screen: A wooden door/.test(p2), p2);
  for (let i = 0; i < 300; i++) W.sawFrame(s, 100 + i * 30, 'frame ' + i, 'normal', 0);
  assert.strictEqual(s.frames.length, W.WATCH.look.keep);
  const fp = W.framePrompt('data:image/jpeg;base64,xx');
  assert.ok(/never name or identify/.test(fp[0].content) && fp[1].content[1].image_url.url.startsWith('data:image'));
});

test('eyes: frames go into the story notes with the subtitles, then leave the session', () => {
  const cues = [];
  for (let i = 0; i < 10; i++) cues.push({ i, start: i * 100, end: i * 100 + 2, text: 'line ' + i });
  const s = W.newSession('x', cues.length);
  for (let i = 0; i < 10; i++) s.given.push(i);
  assert.strictEqual(W.foldPlan(s, cues), null);
  for (let k = 0; k < 90; k++) W.sawFrame(s, 5 + k * 10, 'shot ' + k, 'normal', 0);
  const plan = W.foldPlan(s, cues);
  assert.ok(plan && plan.T === 5 + 49 * 10, JSON.stringify(plan && plan.T));
  assert.strictEqual(plan.n, 5);   // cues at 0..400 are before T = 495
  assert.strictEqual(plan.lines[0], '[0:00] line 0');
  assert.ok(plan.lines.some(l => /on screen: shot 0\)/.test(l)));
  W.foldDone(s, plan);
  assert.strictEqual(s.folded, 5);
  assert.ok(s.frames.every(f => f.t > plan.T));
  assert.ok(/on screen/.test(W.foldPrompt('', plan.lines)[0].content) && /who is who/.test(W.foldPrompt('', plan.lines)[0].content));
});

test('eyes: code safety on a frame — a minor is never kept, an explicit frame only with 18+', () => {
  const j = o => JSON.stringify(Object.assign({ desc: 'Two people in bed.', kind: 'person', person: true, explicit: false, minor: false }, o));
  assert.deepStrictEqual(W.frameOf(C, j({}), false), { desc: 'Two people in bed.' });
  assert.strictEqual(W.frameOf(C, j({ minor: true }), true).drop, 'blocked');
  assert.ok(/no details/.test(W.frameOf(C, j({ explicit: true }), false).desc));
  assert.strictEqual(W.frameOf(C, j({ explicit: true }), true).desc, 'Two people in bed.');
  assert.strictEqual(W.frameOf(C, 'I cannot see', true).drop, 'unread');
});

test('PC voice: the OpenAI speech route, words only (swearing kept), nothing to say → no call', () => {
  const b = C.pcVoiceBody('*сміється* Бля, ну й кошик.', { voice: 'female_01.wav', lang: 'uk' });
  assert.deepStrictEqual(b, { model: 'tts-1', input: 'Бля, ну й кошик.', voice: 'female_01.wav', response_format: 'wav', language: 'uk' });
  assert.strictEqual(C.pcVoiceBody('*киває*', {}), null);
  assert.strictEqual(C.pcVoice({ url: 'localhost:7851/' }).base, 'http://localhost:7851');
});

test('the couch friend: a profile of this page only, with no game, ship or captain in her prompt', () => {
  const who = W.friendWho({ lang: 'Russian', adult: false }), s = W.newSession('x', 0);
  s.log.push({ who: 'me', text: 'Ну как тебе?', t: 90 });
  const m = W.watchPrompt(C, who, s, [], { kind: 'reply', userText: 'Ну как тебе?', t: 100, ids: [] });
  const all = m[0].content + '\n' + m[1].content;
  assert.ok(/You are Nika\. Evening at home/.test(all));
  assert.ok(!/captain|aboard|\bship\b|space|crew|\bplayer\b/i.test(all), all.match(/.{20}(captain|aboard|\bship\b|space|crew|\bplayer\b).{20}/i));
  assert.ok(/Him: Ну как тебе\?/.test(all) && /He says to you now/.test(all) && /in Russian/.test(all));
  assert.strictEqual(who.rel.stage, 'friends');
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log('  ok  ' + name); }
    catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
  }
  console.log(`\n${passed}/${tests.length} passed`);
})();
