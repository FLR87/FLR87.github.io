/* SpaceDream - watch a film together with the companion (side page, not the game). No DOM.
   The film plays in the page's own player; subtitles (.srt) tell the model what has been on screen so far.
   No spoilers by construction: the model only ever gets cues that already played while the film was running
   (a cue skipped by seeking forward is never seen). Nothing here touches the game save. */
(function (root) {
  'use strict';

  const WATCH = {
    replyTokens: 320,       // a remark on the couch is short
    sumTokens: 700,
    recentMax: 40,          // the last cues given to the model verbatim
    foldAt: 90,             // more given cues than this outside the notes: fold the oldest into the story notes
    foldN: 60,
    storyMax: 1600,         // the story notes stay this short (chars)
    chatMax: 8,             // the last remarks of the chat the model sees
    gapNeed: 1.2,           // seconds of silence ahead of the playhead before she may speak over the film
    pause: 4,               // seconds of pause before she may say something about it
    pace: { quiet: 0, rare: 240, normal: 120, often: 60 },   // seconds of film between her own remarks (quiet = only when spoken to)
    minLines: 3,            // she comments on her own only after at least this many new cues
    skip: /^[\s.…·-]*$/,    // a reply of just "…" means she keeps quiet
    // her eyes: now and then a frame of the film is read into words by a vision model; only the words reach her
    // (owner 10.12: a quiet frame journal every 30 s, laid between the subtitles by time, and a fresh look before each remark)
    look: { every: { off: 0, rare: 90, normal: 30, often: 15 }, side: 640, keep: 240, tokens: 260, fresh: 6, stale: 12,
      earlier: 20, now: 10, foldAt: 80, foldN: 50,
      ask: /(look|see|screen|глян|дивис|бачиш|бачила|подивис|екран|смотри|видишь|видела|посмотри|экран)/i },
  };

  // ---------- subtitles ----------
  function srtTime(s) {
    const m = /(\d+):(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?/.exec(s) || /(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?/.exec(s);
    if (!m) return NaN;
    if (m.length === 5) return (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (m[4] ? +(m[4] + '00').slice(0, 3) / 1000 : 0);
    return (+m[1]) * 60 + (+m[2]) + (m[3] ? +(m[3] + '00').slice(0, 3) / 1000 : 0);
  }
  function cleanCue(t) {
    return String(t).replace(/\{\\[^}]*\}/g, '').replace(/<[^>]+>/g, '').replace(/[ \t]+/g, ' ').split('\n').map(s => s.trim()).filter(Boolean).join(' / ');
  }
  // SRT or WebVTT → [{ i, start, end, text }] sorted by start
  function parseSrt(text) {
    const src = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    const out = [];
    for (const block of src.split(/\n\s*\n/)) {
      const lines = block.split('\n');
      const k = lines.findIndex(l => /-->/.test(l));
      if (k < 0) continue;
      const [a, b] = lines[k].split('-->');
      const start = srtTime(a), end = srtTime(b);
      const body = cleanCue(lines.slice(k + 1).join('\n'));
      if (!isFinite(start) || !isFinite(end) || !body) continue;
      out.push({ start, end: Math.max(end, start + 0.3), text: body });
    }
    out.sort((x, y) => x.start - y.start);
    out.forEach((c, i) => { c.i = i; });
    return out;
  }
  // SDH subtitles describe sounds: [door creaks], (music)
  function sdhShare(cues) {
    if (!cues.length) return 0;
    return cues.filter(c => /[[(][^\])]{2,40}[\])]/.test(c.text)).length / cues.length;
  }
  function cueAt(cues, t) {
    for (const c of cues) { if (c.start > t) break; if (c.end >= t) return c; }
    return null;
  }
  // silence: nobody speaks now and the next cue is at least `need` seconds away
  function gapAt(cues, t, need) {
    if (cueAt(cues, t)) return false;
    const next = cues.find(c => c.start > t);
    return !next || next.start - t >= (need == null ? WATCH.gapNeed : need);
  }
  function clock(t) {
    t = Math.max(0, Math.floor(t));
    const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
  }

  // ---------- the session (what she has seen, what she said) ----------
  function newSession(key, count) {
    return { key: String(key || ''), count: count || 0, seen: [], given: [], folded: 0, story: '', log: [], nextAt: 0, pos: 0, cost: 0, frames: [], lookAt: 0 };
  }
  // Mark the cues that played between prevT and t. Only real playback counts: a jump (seek) marks nothing.
  function markSeen(s, cues, prevT, t, playing) {
    if (!playing || !(t > prevT) || t - prevT > 2) return 0;
    const seen = new Set(s.seen);
    let n = 0;
    for (const c of cues) {
      if (c.start > t) break;
      if (c.end >= prevT && !seen.has(c.i)) { seen.add(c.i); s.seen.push(c.i); n++; }
    }
    return n;
  }
  // cues seen but not yet told to the model
  function fresh(s) { const g = new Set(s.given); return s.seen.filter(i => !g.has(i)).sort((a, b) => a - b); }
  function give(s, ids) { for (const i of ids) if (!s.given.includes(i)) s.given.push(i); }
  const lineOf = c => `[${clock(c.start)}] ${c.text}`;
  function recentLines(s, cues) { return s.given.slice(s.folded).slice(-WATCH.recentMax).map(i => cues[i]).filter(Boolean).map(lineOf); }
  function needFold(s) { return s.given.length - s.folded > WATCH.foldAt; }
  function foldIds(s) { return s.given.slice(s.folded, s.folded + WATCH.foldN); }
  // ---------- the timeline: subtitles and frames by time ----------
  const frameLine = f => `[${clock(f.t)}] (on screen: ${f.desc})`;
  function timeline(cueList, frames) {
    return cueList.filter(Boolean).map(c => ({ t: c.start, line: lineOf(c) })).concat((frames || []).map(f => ({ t: f.t, line: frameLine(f) })))
      .sort((a, b) => a.t - b.t).map(x => x.line);
  }
  // What goes into the notes next: the oldest given cues and frames up to one moment T (by cues or by frames, whichever piled up).
  function foldPlan(s, cues) {
    const rest = s.given.slice(s.folded), fr = (s.frames || []).filter(f => f.t > (s.foldT || 0));
    const byCues = rest.length > WATCH.foldAt, byFrames = fr.length > WATCH.look.foldAt;
    if (!byCues && !byFrames) return null;
    let T = Infinity;
    if (byCues && cues[rest[WATCH.foldN - 1]]) T = cues[rest[WATCH.foldN - 1]].end;
    if (byFrames) T = Math.min(T, fr[WATCH.look.foldN - 1].t);
    if (T === Infinity) return null;
    let n = 0;
    while (n < rest.length && cues[rest[n]] && cues[rest[n]].start <= T) n++;
    const frames = fr.filter(f => f.t <= T);
    if (!n && !frames.length) return null;
    return { n, T, lines: timeline(rest.slice(0, n).map(i => cues[i]), frames) };
  }
  function foldDone(s, plan) {
    s.folded += plan.n; s.foldT = Math.max(s.foldT || 0, plan.T);
    s.frames = (s.frames || []).filter(f => f.t > s.foldT);
  }
  // Is the newest frame too old for a remark now? (then look first)
  function needsLook(s, t, rate) {
    if (!(WATCH.look.every[rate] > 0)) return false;
    const f = (s.frames || []).slice(-1)[0];
    return !f || Math.abs(t - f.t) > WATCH.look.stale;
  }

  // Should she say something on her own now? (the UI asks this on every time update while playing)
  function wantsToTalk(s, cues, t, pace) {
    const every = WATCH.pace[pace] == null ? WATCH.pace.normal : WATCH.pace[pace];
    if (!every) return false;
    if (t < s.nextAt) return false;
    return fresh(s).length >= WATCH.minLines;
  }
  function spoke(s, t, pace, rnd) {
    const every = WATCH.pace[pace] || WATCH.pace.normal;
    s.nextAt = t + every * (0.7 + 0.6 * (rnd == null ? Math.random() : rnd));
  }

  // ---------- her eyes ----------
  // Time for a look at the screen? (film seconds since the last look, by the chosen rate)
  function wantsToLook(s, t, rate) {
    const every = WATCH.look.every[rate] || 0;
    if (!every) return false;
    return t >= (s.lookAt || every / 2);   // the first look not on the opening logos
  }
  // A frame read into words: keep the description (never the picture), set the next look.
  function sawFrame(s, t, desc, rate, rnd) {
    s.frames = (s.frames || []).filter(f => Math.abs(f.t - t) > 2);
    s.frames.push({ t, desc: String(desc || '').slice(0, 420) });
    s.frames.sort((a, b) => a.t - b.t);
    if (s.frames.length > WATCH.look.keep) s.frames = s.frames.slice(-WATCH.look.keep);
    const every = WATCH.look.every[rate] || WATCH.look.every.normal;
    s.lookAt = t + every * (0.9 + 0.2 * (rnd == null ? Math.random() : rnd));
  }
  function framePrompt(src) {
    return [
      { role: 'system', content: '[TASK:FRAME] This is a frame from a film someone is watching. Describe what is visible for a friend who cannot see the screen. Answer only JSON: ' +
        '{"desc": one or two sentences in English, concrete: who is in the shot (never name or identify anyone, even a famous actor: say "a woman in a red coat", "an old man"), where, what they are doing, the mood, light and colours, any text on screen; ' +
        '"explicit": true if it shows nudity or sexual content, "minor": true if anyone in it may be under 18}. Describe only what is in this frame; never guess what film it is. If you cannot see a picture, answer {"desc": ""}.' },
      { role: 'user', content: [{ type: 'text', text: 'The frame:' }, { type: 'image_url', image_url: { url: src } }] },
    ];
  }
  // The vision model's answer → { desc } to keep, or { drop: why }. Code-level safety, as for any picture.
  function frameOf(C, text, adult) {
    const e = C.parseEyes(text);
    if (!e || !e.desc) return { drop: 'unread' };
    if (e.minor || (C.checkText && !C.checkText(e.desc).ok)) return { drop: 'blocked' };
    if (e.explicit && !adult) return { desc: 'An adult, intimate scene (you looked away; no details).' };
    return { desc: e.desc };
  }

  // ---------- who watches ----------
  // From a game state (already checked by SD.deserialize): her sheet, memory, settings and where the two of you are.
  function companionFromState(state) {
    const c = state && state.companion;
    if (!c || !c.character) return null;
    const r = c.rel || {};
    return {
      character: c.character, memory: c.memory || { keyMemories: '', facts: [], summaries: [] }, settings: c.settings || {},
      rel: { stage: c.stage || 'acquaintances', trust: Math.round(r.trust || 0), affinity: Math.round(r.affinity || 0), intimacy: Math.round(r.intimacy || 0), mood: c.mood || 'calm' },
      ship: state.ship && state.ship.name || '',
    };
  }

  // ---------- a friend for the couch: a profile of this page only, no game at all (owner 10.12) ----------
  const FRIEND = {
    name: 'Nika', age: 27, sex: 'woman',
    backstory: 'An ordinary young woman of today, living an ordinary life: a job she half likes, friends, a messy flat with good blankets. ' +
      'Warm and quick-witted: she notices small details on screen, laughs easily, teases lightly and never meanly, and says honestly what she feels about a scene. ' +
      'Loves films of every kind and watching them with someone more than alone. Curious about people: why they do what they do. ' +
      'Easy to be around; she never tries hard to be funny, the jokes just come. She can be quiet and simply enjoy the film.',
    directive: 'Talk about the film, the two of you and ordinary life. No made-up backstory dumps, no references to any game, job or world beyond everyday life unless he brings them up.',
    sliders: { sarcasm: 5, openness: 7, jealousy: 2, initiative: 5 },
    startStage: 'friends',
  };
  function friendWho(settings) {
    return { plain: true, character: Object.assign({}, FRIEND), memory: { keyMemories: '', facts: [], summaries: [] }, settings: settings || {}, rel: { stage: FRIEND.startStage, mood: 'calm' } };
  }
  const plainText = t => String(t || '').replace(/\bthe captain's\b/gi, 'his').replace(/\bthe captain\b/gi, 'him').replace(/\bcaptain\b/gi, 'him');

  // ---------- prompts ----------
  function charSheet(C, who) {
    const c = who.character, sex = C.compSex ? C.compSex(c) : 'woman';
    if (who.plain) return [
      `## ${c.name}`,
      `A ${sex}, age ${c.age}.`,
      c.backstory ? `About you: ${c.backstory}` : '',
      C.temperamentText ? plainText(C.temperamentText(c)) : '',
      c.directive ? `How to respond: ${c.directive}` : '',
      '## Him\nHe is a man, your friend; you are at ease with each other.',
      who.rel ? `## Your relationship right now\nStage: ${who.rel.stage}. ${plainText((C.STAGE_GUIDE || {})[who.rel.stage] || '').replace(/\bthe player\b/gi, 'him')}` : '',
    ].filter(Boolean).join('\n');
    const facts = ((who.memory && who.memory.facts) || []).filter(f => f && f.text).slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)).slice(0, 12).map(f => '- ' + f.text);
    return [
      `## ${c.name}`,
      `A ${sex}, age ${c.age}. Role aboard: ${c.role || 'crew'}.`,
      c.backstory ? `Backstory: ${String(c.backstory).slice(0, 1800)}` : '',
      C.temperamentText ? C.temperamentText(c) : '',
      c.directive ? `How to respond: ${c.directive}` : '',
      who.memory && who.memory.keyMemories && who.memory.keyMemories.trim() ? `## Key memories (always true)\n${who.memory.keyMemories.trim().slice(0, 1500)}` : '',
      facts.length ? `## Things you remember about the two of you\n${facts.join('\n')}` : '',
      `## The captain\nThe captain is a ${(C.captainSex ? C.captainSex(c) : c.playerSex) || 'man'}${String(c.playerName || '').trim() ? ` named ${String(c.playerName).trim()}` : ''}.${c.player ? ' ' + c.player : ''}`,
      who.rel ? `## Your relationship right now\nStage: ${who.rel.stage}. ${(C.STAGE_GUIDE || {})[who.rel.stage] || ''}` : '',
    ].filter(Boolean).join('\n');
  }
  // kind: 'auto' (her own remark), 'pause' (the captain paused the film), 'reply' (the captain said something)
  function watchPrompt(C, who, s, cues, o) {
    const c = who.character, name = c.name || 'Companion';
    const P = who.plain ? { the: 'he', The: 'He', him: 'him', label: 'Him', place: 'Evening at home: the two of you are on the couch watching a film together, under one blanket, snacks within reach.' }
      : { the: 'the captain', The: 'The captain', him: 'the captain', label: 'Captain', place: 'Downtime aboard the ship: you and the captain are watching a film together on the screen in the lounge, side by side.' };
    const lang = (who.settings && who.settings.lang) || 'English';
    const adult = !!(who.settings && who.settings.adult);
    const rules = [
      `You are ${name}. ${P.place} Never break character, never mention being an AI.`,
      'You have never seen this film and know nothing about it beyond what has been on screen so far (the subtitles below). Never guess its title, cast or ending from outside knowledge, never reveal or predict what comes later as a fact; you may wonder aloud, like anyone watching for the first time.',
      `The subtitles are what was said; lines in [brackets] or (parentheses) are sounds and music. ${P.The} may hear a dubbed voice-over in another language: that does not matter.`,
      `Talk like a person on the couch, not a critic: react, joke, wonder, feel, tease, sometimes turn to ${P.him}. Do not retell the scene. One to three short sentences; at most one short action between *asterisks*.`,
      'If nothing on screen is worth a word right now and nobody spoke to you, reply with just "…".',
      'All characters you talk about are adults in your eyes. Never write sexual content involving minors, animals, incest or non-consent. ' +
        (adult ? 'Adult mode is on: you may react to adult scenes frankly, as yourself.' : 'Adult mode is off: you may react to adult scenes, but keep your own words non-explicit.'),
      'You see the picture only through the "on screen" notes (a glance every half minute or so) and the subtitles; never invent visual details beyond them. Use both to follow who is who and what is going on; if something is unclear, you may wonder, but do not make things up.',
      `Language: write your whole reply (speech and *actions*) in ${lang}.`,
    ].join('\n');
    const sys = rules + '\n\n' + charSheet(C, who);
    const now = o.lines || [];
    const parts = [];
    if (s.story) parts.push(`## The film so far (your own notes)\n${s.story}`);
    const frames = s.frames || [], newest = frames[frames.length - 1], saidT = s.saidT || 0;
    const live = newest && Math.abs((o.t || 0) - newest.t) <= WATCH.look.fresh ? newest : null;
    const recent = s.given.slice(s.folded).slice(-WATCH.recentMax).map(i => cues[i]).filter(Boolean);
    const from = Math.max(s.foldT || 0, recent.length ? recent[0].start - 60 : 0);
    const seenFr = frames.filter(f => f !== live && f.t > from && f.t <= saidT).slice(-WATCH.look.earlier);
    const nowFr = frames.filter(f => f !== live && f.t > saidT && f.t <= (o.t || 0) + 2).slice(-WATCH.look.now);
    const before = timeline(recent, seenFr);
    if (before.length) parts.push(`## Earlier (you already reacted to these; "on screen" lines are what you saw)\n${before.join('\n')}`);
    const nowLines = (o.ids ? timeline(o.ids.map(i => cues[i]), nowFr) : now.concat(nowFr.map(frameLine)));
    parts.push(nowLines.length ? `## Just now (since your last remark)\n${nowLines.join('\n')}` : '## Just now\n(nothing new was said)');
    if (live) parts.push(`## What you see on the screen right now\n${live.desc}`);
    const chat = s.log.slice(-WATCH.chatMax).map(m => `${m.who === 'me' ? P.label : name}: ${m.text}`);
    if (chat.length) parts.push(`## What you two said while watching (oldest first)\n${chat.join('\n')}`);
    parts.push(`Film time: ${clock(o.t || 0)}.`);
    if (o.kind === 'reply') parts.push(`${P.The} says to you now: "${String(o.userText || '').slice(0, 600)}"\nAnswer ${P.him} in character.`);
    else if (o.kind === 'pause') parts.push(`${P.The} has just paused the film. Say something if you feel like it (about the film, or ask why), or reply "…".`);
    else if (o.kind === 'look') parts.push(`${P.The} asks you to look at the screen. React to what you see right now, in character.`);
    else parts.push('Say something about what just happened on screen if it moves you, or reply "…".');
    return [{ role: 'system', content: sys }, { role: 'user', content: parts.join('\n\n') }];
  }
  function foldPrompt(story, lines) {
    return [
      { role: 'system', content: 'You keep short notes about a film someone is watching. Use only the subtitles and the "on screen" descriptions given; never add outside knowledge about the film. English, plain prose, at most 1200 characters. ' +
        'Keep: who is who (match names from the subtitles to the people described on screen when the lines make it clear), where things happen, what happened, what the main characters want, and open questions.' },
      { role: 'user', content: `Notes so far:\n${story || '(none)'}\n\nNext subtitles and what was on screen:\n${lines.join('\n')}\n\nWrite the updated notes only.` },
    ];
  }
  // The model's reply → text she says, or null for silence. Code-level safety stays on.
  function cleanReply(C, raw, name) {
    let t = String(raw || '').replace(/<meta>[\s\S]*?(<\/meta>|$)/gi, '').trim();
    if (name) t = t.replace(new RegExp('^\\s*\\**' + String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\**\\s*:\\s*', 'i'), '');
    t = t.replace(/^["“]([\s\S]*)["”]$/, '$1').trim();
    if (!t || WATCH.skip.test(t)) return null;
    if (C && C.checkText && !C.checkText(t).ok) return null;
    return t;
  }
  // what the voice reads: the spoken words, not the *actions*
  function speechOf(text) { return String(text || '').replace(/\*[^*]*\*/g, ' ').replace(/\s+/g, ' ').trim(); }
  const LANG_CODE = { english: 'en', ukrainian: 'uk', russian: 'ru', polish: 'pl', german: 'de', french: 'fr', spanish: 'es', italian: 'it', portuguese: 'pt', czech: 'cs', japanese: 'ja' };
  function langCode(lang) { return LANG_CODE[String(lang || '').trim().toLowerCase()] || 'en'; }

  const api = { WATCH, parseSrt, sdhShare, cueAt, gapAt, clock, newSession, markSeen, fresh, give, recentLines, needFold, foldIds, foldPlan, foldDone, timeline, needsLook, lineOf, wantsToTalk, spoke, wantsToLook, sawFrame, framePrompt, frameOf,
    companionFromState, FRIEND, friendWho, watchPrompt, foldPrompt, cleanReply, speechOf, langCode };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Watch = api;
})(typeof window !== 'undefined' ? window : globalThis);
