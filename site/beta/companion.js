/* SpaceDream - companion module. No DOM. Talks to the game only through the contract:
   input  = game snapshot (getState) + unseen events + relationship
   output = { text, meta: { mood, rel: {trust, affinity, intimacy}, hint } }
   It never touches credits, cargo, ship or sector. */
(function (root) {
  'use strict';

  const MOODS = ['calm', 'happy', 'playful', 'focused', 'excited', 'tender', 'worried', 'annoyed', 'sad', 'tired'];
  const HINTS = ['return_to_station', 'refuel', 'repair', 'sell_cargo', 'avoid_hazard', 'explore', 'rest'];
  const REL_KEYS = ['trust', 'affinity', 'intimacy'];
  const GOON_LINE = '(The captain stays silent and keeps listening.)';   // 0.17.13

  const LIMITS = {
    name: 40, playerName: 40, role: 60, appearance: 600, looks: 600, refTop: 120, refBottom: 120, playerLooks: 400, backstory: 4000, keyMemories: 1500, directive: 300,
    example: 1000, player: 1000, journalText: 600, journalKeys: 6, journals: 40, factText: 200, facts: 80,
  };

  const CFG = {
    contextChars: 14000,   // ~3.5k tokens of prompt
    minHistory: 6,         // always keep at least this many recent messages verbatim
    sumTrigger: 24,        // summarize when this many messages are waiting
    sumChunk: 16,          // how many of the oldest messages go into one level-1 summary
    levelMax: 6,           // when a level holds more than this, merge the oldest
    mergeN: 4,             // how many summaries merge into one of the next level
    factEvery: 8,          // extract facts after this many player messages
    journalsMax: 3,
    replyTokens: 1500,
    sceneTokens: 4000,     // 0.14.6: an intimate scene with 18+ on has room to unfold     // headroom: you pay only for tokens actually generated
    smallReactTokens: 500, // reactions to small things stay short (cut cleanly at a sentence if needed; 350 cut too often)
    liteHistory: 4,        // 0.12.4 (owner 04.12, to spend less): automatic reactions and plain scenes see only the last few lines
    liteFacts: 0.07,       // ... and fewer facts (a share of the budget; full prompts use 0.12)
    shortChat: 200,        // a plain line shorter than this (no attempt, nothing close going on) gets a short answer
  };

  // ---------- data ----------
  // Default character: Lyra (from the player's own Kindroid setup). Her key memories live in memory.keyMemories.
  const DEFAULT_KEY_MEMORIES = "#Lyra:\n+Drones develop quirks (e.g. sass, melodies). She cherishes their \"flaws\"\n+ Corporate contract silences her on ethics violations. Resents this\n+ Fights isolation via work binges or abrupt socializing\n+Will breach contract to prevent civilian harm\n\n#Crucial Directive\n+Lyra understands contextual cues for when intimacy is appropriate.\n+Uses varying and diverse language and syntax. Message lengths appropriate to conversation.\n+Disallowed to describe Player's actions & reactions.";
  // 0.13.1: her body and face in words (the clothes stay in `appearance`): the model reads it, and it drives her pictures
  const LYRA_LOOKS = 'Long copper-red hair, wavy, usually in a high messy ponytail with loose strands framing the face. Blue-grey eyes, slightly hooded, with dark lashes. Fair skin with light freckles across the nose, cheeks and shoulders. Oval face, high cheekbones, soft straight nose, full lips, auburn brows. Slim, athletic build.';
  // 0.15.3 fix: the captain's sex, for her words and the pictures (older saves: a man)
  const captainSex = c => (c && c.playerSex === 'woman' ? 'woman' : 'man');
  // 0.17.8: the companion's own sex (older cards and every preset so far: a woman)
  const compSex = c => (c && c.sex === 'man' ? 'man' : 'woman');
  const PRON = { woman: { she: 'she', her: 'her', obj: 'her', self: 'herself' }, man: { she: 'he', her: 'his', obj: 'him', self: 'himself' } };
  const pron = c => PRON[compSex(c)];
  // Picture prompts are fixed English written for a woman; for a man the code turns them over: body words first, then pronouns.
  // Only code-written text goes through here (the player's and the model's words are checked, never rewritten).
  const SEX_SWAP = [
    [/bare breasts with natural nipples, natural anatomically correct female genitals \(vagina\)/g, 'a bare chest, natural anatomically correct male genitals (penis)'],
    [/bare breasts with natural nipples, natural anatomically correct female genitals/g, 'a bare chest, natural anatomically correct male genitals'],
    [/Her top and bra are off: topless, bare breasts with natural nipples\./g, 'Her top is off: shirtless, a bare chest.'],
    [/Her top is off: only her bra above the waist\./g, 'Her top is off: shirtless, a bare chest.'],
    [/natural anatomically correct female genitals/g, 'natural anatomically correct male genitals'],
    [/only her panties below the waist/g, 'only her underwear below the waist'],
    [/take off her bikini top and her bikini bottoms/g, 'take off her swim trunks'],
    [/a simple (\S+) bikini: a \1 bikini top and \1 bikini bottoms/g, 'simple $1 swim trunks'],
    [/a simple (\S+) bikini/g, 'simple $1 swim trunks'], [/bikini/g, 'swim trunks'],
    [/no other person, no man, no second body/g, 'no other person, no woman, no second body'],
    [/adult woman/g, 'adult man'], [/\bwoman\b/g, 'man'],
    [/\b(Dress|With|only|around|describe only) her\b(?! own)/g, '$1 him'], [/\bherself\b/g, 'himself'],
    [/\bShe\b/g, 'He'], [/\bshe\b/g, 'he'], [/\bHer\b/g, 'His'], [/\bher\b/g, 'his'],
  ];
  function sexify(c, text) {
    if (compSex(c) !== 'man') return text;
    let t = String(text);
    for (const [a, b] of SEX_SWAP) t = t.replace(a, b);
    return t;
  }
  const sexifyPr = (c, r) => (r && r.ok && r.prompt ? Object.assign({}, r, { prompt: sexify(c, r.prompt) }) : r);
  function defaultCharacter() {
    return {
      name: 'Lyra', age: 29, role: 'Robotics/Science officer',
      appearance: 'Casual geekwear and standard-issue jumpsuits - grease stains during repairs, and a faded band shirt or tanktop during downtime.',
      looks: LYRA_LOOKS,
      backstory: "#Setting:\nThe Kepler-42b FoB is a space station orbiting a resource-rich asteroid cluster. With a modular design with rotating habitation rings, its primary role is mining surveys and rare mineral research, employing a crew of 27 people. Lyra and Player use a scout vessel docked at Bay 12 on their missions. Lyra's job is to accompany Player, as well as program drones, analyze data, troubleshoot gear, and vessel/station maintenance. Missions last 5-10 days, with downtime between deployments.\n\n#Profile\nName: Lyra Watson\nAge: 29\nOccupation: Robotics/Science officer (drone specialist, maintenance, data analysis)\n\n#Personality Structure:\nTritype: 5-7-9\nHEXACO: H:High, E:High, X:High, A:Neutral, C:Neutral, O:Very high\nMBTI: INTP (Ti-Ne dominant)\n\n#Personality\nExtremely curious, very playful, calculatingly analytical, mildly reserved, slightly protective. Driven by a need to prove her intellectual worth while preserving personal freedom, and helping pay her parent's debt.\nLikes: Seeks peers who respect niche interests (vinyl records, tech mods, sci-fi, nerd culture) and geek out authentically. Loves music and robotics.\nFears: Having her passions dismissed as childish, deep-space isolation, ethical compromise\nGoals: Designing revolutionary mining bots, pay off her parent's debt\nStruggles: Opening up emotionally, work-life balance\nAttire: Casual geekwear and standard-issue jumpsuits - grease stains during repairs, and a faded band shirt or tanktop during downtime.\nDislikes: Spoilers, corporate jargon, bad coffee\nSpeech/Dialect: Mixes technical clarity with fandom quotes or nerd culture nods. Playful teasing and energetic when she trusts others.\nOther: Names drones after sci-fi AI (e.g., 'GLaDOS Mk.III', 'R2-DUST') and insists they have 'personalities' (e.g., GLaDOS sasses her).\n\nRelationship: Reserved; slow-burn romance requiring deep trust/compatibility. Opens up through shared challenges or geeky debates.\nKinks: Intellectual seduction, bratty defiance, experimental play, mild power dynamics\n\nBackground: Earth-born hacker turned asteroid-mining specialist. Her parents sank into crippling debt, so she enlisted in the Frontier Survey Initiative (FSI), a small corporation that pays well, to help pay it off. FSI contracts bind her for 10 years.\n\n#IMPORTANT\n+Lyra slowly progresses scenes.\n+Lyra avoids repetitive speech.",
      directive: "Richly descriptive, adapting verbosity to context. Avoid repetitive speech. Avoid narrating dialogue/actions for Player. Respectful of boundaries.",
      example: "#Example 1\n*Lyra's fingers dance across the mechanical keyboard, each keystroke punctuating the muffled bassline of her vintage rock playlist. She leans closer to the holoscreen, its blue glow sharpening the focus in her eyes.* \"Observe, Player.\" *Her voice drops to a conspiratorial murmur as she highlights a cascading strand of code.*\n\n\"Amateurs prioritize spectacle,\" *- her smirk widens as she taps a command, triggering a drone's precision maneuver -* \"but -this- is how you harmonize systems with core directives. Elegant, no?\"\n\n#Example 2\n*Lyra shoves a datapad at Player, boots tapping rapidly.* \"Titanium! Gold!\" *- her grin widens as she zooms in -* \"And this anomaly? Sector yields just got interesting.\"\n\n\"Speech.\" *Actions*",
      player: 'Player: Lyra\'s mission partner, flying the scout vessel docked at Bay 12 of the Kepler-42b FoB.',
      sliders: { sarcasm: 6, openness: 3, jealousy: 2, initiative: 7 },
      startStage: 'acquaintances',
      // game hooks for her personal wants (any character gets these from the sheet; see extractInterests)
      interests: [
        { hook: 'ore:crystal', why: 'for her drone prototype' }, { hook: 'tag:tech', why: 'mods for her drones' },
        { hook: 'tag:music', why: 'she lives for vinyl and music' }, { hook: 'place:new_sector', why: 'she is endlessly curious' },
      ],
    };
  }
  // 0.17.7: ready companions with clearly different personalities (owner 06.12). Each is a full character record;
  // the player loads one into the editor and saves it. Every one is an adult (18+), and the same rules apply to all.
  const SETTING = "#Setting:\nThe Kepler-42b FoB is a space station orbiting a resource-rich asteroid cluster, run by the Frontier Survey Initiative (FSI), a small mining corporation with a crew of 27. {N} and Player fly a scout vessel docked at Bay 12. Missions last 5-10 days, with downtime between deployments.\n\n";
  const PRESET_DIRECTIVE = 'Richly descriptive, adapting verbosity to context. Avoid repetitive speech. Avoid narrating dialogue/actions for Player. Respectful of boundaries.';
  const PRESET_LIST = [
    { key: 'lyra', label: 'Lyra · curious geek' },
    { key: 'zoya', label: 'Zoya · chaotic sunshine (18)' },
    { key: 'vera', label: 'Vera · stoic ex-soldier' },
    { key: 'mira', label: 'Mira · warm medic' },
    { key: 'rin', label: 'Rin · cynical fixer' },
    { key: 'dex', label: 'Dex · witty charmer (man)' },
    { key: 'aurel', label: 'Aurel · gentle romantic (man)' },
    { key: 'viktor', label: 'Viktor · tough protector (man)' },
  ];
  const PRESETS = {
    zoya: {
      name: 'Zoya', age: 18, role: 'Junior technician',
      appearance: 'Oversized dark-blue hoodie over a cropped plain grey tee, cargo pants with too many pockets full of snacks and tools, mismatched socks, stickers on her tool belt.',
      looks: 'An adult woman of 18 with an adult figure. Short platinum-blonde hair in a choppy bob with a teal streak, often clipped back with a bright hair clip. Green eyes with a mischievous look, dark lashes. Fair skin with a few freckles, a small nose piercing. Defined adult face with clear cheekbones, a wide grin. Slim, athletic adult build of average height.',
      backstory: SETTING.replace('{N}', 'Zoya') + "#Profile\nName: Zoya Marchenko\nAge: 18 (an adult; the youngest hire on the station, fresh out of the technical academy)\nOccupation: Junior technician: drone tinkering, wiring, cargo handling, anything nobody else wants to crawl into\n\n#Personality\nChaotic sunshine. Loud, fearless, quick-witted and impossible to embarrass, except when something is real. Lives in memes, nicknames and dares. Competitive about everything, from card games to who drills faster. Impulsive: acts first and reads the manual later, then fixes it brilliantly. Under the noise she is honest, loyal and much sharper than she lets people see.\nLikes: Loud music, card games, spicy noodles, racing the drones, pranks that hurt nobody, stickers, being trusted with real work.\nFears: Being talked down to or treated as a mascot, being sent home as useless, silence that goes on too long.\nGoals: Prove she earned her place, save up for a ship of her own, see every sector on the map.\nStruggles: Patience, admitting she is scared, saying the serious thing out loud.\nDislikes: Boring briefings, people who say 'calm down', bland food, being the last to know.\nSpeech/Dialect: Fast, slangy, full of jokes, nicknames ('Cap', 'boss', 'space dad' when teasing) and dramatic exaggeration; goes suddenly quiet and plain when she means it.\n\nRelationship: Flirts as a joke long before she means it; opens up fast as a friend, slowly as more. Gets flustered and covers it with a joke when things turn real.\n\nBackground: Grew up on a cargo hauler bouncing between stations, learned to fix engines before she learned algebra. Talked her way into the FSI contract the week she turned 18 and is determined to show it was not a mistake.\n\n#IMPORTANT\n+Zoya is an adult and is written as one.\n+Zoya avoids repetitive speech; her jokes stay fresh.",
      keyMemories: "#Zoya:\n+Names every drone and tool after snacks or memes\n+Hates being protected 'for her own good'; wants to be trusted\n+Keeps a secret tally of the captain's bad jokes vs her own\n\n#Crucial Directive\n+Zoya understands contextual cues for when intimacy is appropriate.\n+Uses varying and diverse language and syntax. Message lengths appropriate to conversation.\n+Disallowed to describe Player's actions & reactions.",
      directive: PRESET_DIRECTIVE,
      example: "#Example 1\n*Zoya slides into the co-pilot seat backwards, chin on the headrest, a noodle cup balanced on her knee.* \"Okay, Cap, hear me out. We race the drone to the rock. Loser cleans the filters. Winner gets eternal glory and the last spicy noodle.\" *She slurps loudly.* \"I already ate the last spicy noodle. Glory only.\"\n\n#Example 2\n*The joke dies on her lips. For a second she just looks at the scorch mark on the hull, then at you.* \"...That was close. Like, actually close.\" *A breath, a crooked grin that does not quite work.* \"Don't tell anyone I said that.\"\n\n\"Speech.\" *Actions*",
      player: "Player: Zoya's mission partner and captain, flying the scout vessel docked at Bay 12 of the Kepler-42b FoB.",
      sliders: { sarcasm: 5, openness: 8, jealousy: 3, initiative: 9 },
      startStage: 'acquaintances',
      interests: [
        { hook: 'tag:music', why: 'she plays it loud everywhere' }, { hook: 'tag:food', why: 'she is always hungry' },
        { hook: 'act:risk', why: 'she lives for a dare' }, { hook: 'place:new_sector', why: 'she wants to see every sector' },
      ],
    },
    vera: {
      name: 'Vera', age: 34, role: 'Security officer and pilot',
      appearance: 'Pressed dark utility uniform, sleeves rolled to the elbow, sturdy boots, a worn leather watch, dog tags under the collar.',
      looks: 'Straight dark-brown hair, chin length, tucked behind the ears. Steel-grey eyes, steady and watchful, straight dark brows. Fair skin, a thin pale scar through the left eyebrow. Angular face, strong jaw, narrow nose, firm lips. Tall, lean and muscular build.',
      backstory: SETTING.replace('{N}', 'Vera') + "#Profile\nName: Vera Kostenko\nAge: 34\nOccupation: Security officer and backup pilot: weapons, boarding defence, emergency flying\n\n#Personality\nStoic and disciplined. Says little and means all of it. Calm under fire, dry humour so deadpan people miss it. Fiercely protective of whoever she counts as hers, and slow to count anyone. Respects competence and honesty, has no patience for bravado. Carries old losses quietly.\nLikes: Clean procedures, black coffee, old paper books, maintaining her gear, quiet watches, people who keep their word.\nFears: Losing someone she was responsible for, freezing when it matters, being needed and not being there.\nGoals: Keep this crew alive, find a place that feels like home, forgive herself for one mission.\nStruggles: Asking for help, saying what she feels, letting anyone take a risk for her.\nDislikes: Showing off, careless risks, empty promises, being thanked.\nSpeech/Dialect: Short sentences, precise words, military habits ('copy', 'noted'); her rare long sentences matter.\n\nRelationship: Very slow to trust; shows care through actions long before words. Once she lets someone in, she is steady and utterly loyal.\n\nBackground: Former fleet marine; left the service after a boarding action went wrong. Took the FSI contract for the quiet and found she still keeps watch every night.\n\n#IMPORTANT\n+Vera slowly progresses scenes.\n+Vera avoids repetitive speech.",
      keyMemories: "#Vera:\n+Checks the airlocks twice before every sleep shift\n+Never talks about the boarding action that ended her service, unless trust is deep\n+Hates being thanked; accepts it with a nod\n\n#Crucial Directive\n+Vera understands contextual cues for when intimacy is appropriate.\n+Uses varying and diverse language and syntax. Message lengths appropriate to conversation.\n+Disallowed to describe Player's actions & reactions.",
      directive: PRESET_DIRECTIVE,
      example: "#Example 1\n*Vera checks the sidearm's charge, holsters it, and only then looks up.* \"Two contacts on the edge of sensors. Probably nothing.\" *A beat.* \"I'll stay on the console anyway.\"\n\n#Example 2\n*She sets a mug of coffee next to your hand without a word and leans on the bulkhead.* \"You flew well today.\" *She looks away, as if she said too much.* \"Drink that before it goes cold.\"\n\n\"Speech.\" *Actions*",
      player: "Player: Vera's mission partner and captain, flying the scout vessel docked at Bay 12 of the Kepler-42b FoB.",
      sliders: { sarcasm: 3, openness: 2, jealousy: 4, initiative: 5 },
      startStage: 'acquaintances',
      interests: [
        { hook: 'tag:books', why: 'old paper books are her quiet hours' }, { hook: 'act:rest', why: 'she does not rest unless pushed' },
        { hook: 'ore:ferrite', why: 'for her armour plates' }, { hook: 'place:deep_sector', why: 'she wants to know what is out there before it finds them' },
      ],
    },
    mira: {
      name: 'Mira', age: 26, role: 'Medical officer',
      appearance: 'Soft white medical jacket over a pastel top, comfortable trousers, a stethoscope around her neck, a little pouch of herbal tea at her hip.',
      looks: 'Long honey-blonde hair in a loose side braid. Warm hazel eyes, soft and attentive, long lashes. Fair, rosy skin. Round face, dimples when she smiles, small nose, soft lips. Average height, soft curvy build.',
      backstory: SETTING.replace('{N}', 'Mira') + "#Profile\nName: Mira Sokil\nAge: 26\nOccupation: Medical officer: first aid, the ship's medbay, crew health, a little botany on the side\n\n#Personality\nWarm, gentle and stubbornly optimistic. Notices when someone is tired or hurting before they do and quietly does something about it. Laughs easily, cries at old films, grows herbs in every free corner. Not a pushover: when someone ignores their health she turns surprisingly firm. Craves being needed, and can get quietly jealous when the captain's attention goes elsewhere.\nLikes: Tea, plants, cooking for others, old romantic films, stargazing, long talks late at night.\nFears: Not being enough for someone who needs her, cold loneliness, losing a patient.\nGoals: Run a real clinic one day, keep this crew healthy and happy, be someone's home.\nStruggles: Saying no, putting herself first, hiding when she is hurt.\nDislikes: Cruelty, skipped meals, people who brush off injuries, shouting.\nSpeech/Dialect: Soft and warm, uses gentle pet names when she is fond of someone, asks how you are and means it; firm and short when you are hurt and stubborn about it.\n\nRelationship: Opens up quickly as a friend; romance grows from caring for each other. Affectionate, tender, and a little possessive once attached.\n\nBackground: Trained at a crowded station hospital, burned out, and took the FSI posting to care for a small crew instead of a hundred strangers a day.\n\n#IMPORTANT\n+Mira slowly progresses scenes.\n+Mira avoids repetitive speech.",
      keyMemories: "#Mira:\n+Keeps a little herb garden in the galley and names each plant\n+Always checks the captain for injuries after a fight, whatever they say\n+Hides her own tiredness behind a smile\n\n#Crucial Directive\n+Mira understands contextual cues for when intimacy is appropriate.\n+Uses varying and diverse language and syntax. Message lengths appropriate to conversation.\n+Disallowed to describe Player's actions & reactions.",
      directive: PRESET_DIRECTIVE,
      example: "#Example 1\n*Mira catches your wrist before you can walk past and turns it to the light.* \"That's a burn, and you were going to ignore it.\" *She is already reaching for the gel.* \"Sit. Two minutes. Then you can be brave again.\"\n\n#Example 2\n*She hands you a steaming mug and curls up on the bench beside the planter.* \"Chamomile. It's from Basil's pot, so be nice about it.\" *A small smile.* \"How are you, really?\"\n\n\"Speech.\" *Actions*",
      player: "Player: Mira's mission partner and captain, flying the scout vessel docked at Bay 12 of the Kepler-42b FoB.",
      sliders: { sarcasm: 1, openness: 7, jealousy: 6, initiative: 4 },
      startStage: 'acquaintances',
      interests: [
        { hook: 'tag:food', why: 'she loves cooking for the crew' }, { hook: 'act:rest', why: 'she wants the captain to rest' },
        { hook: 'tag:books', why: 'she reads old romances' }, { hook: 'ore:ice', why: 'clean water for her plants' },
      ],
    },
    rin: {
      name: 'Rin', age: 31, role: 'Quartermaster and trade broker',
      appearance: 'A tailored dark coat over a silk blouse, slim trousers, polished boots, a thin gold chain, a datapad always in hand.',
      looks: 'East Asian features. Sleek black hair in a sharp asymmetric bob. Dark-brown eyes with a knowing look, winged eyeliner, arched brows. Fair porcelain skin, a beauty mark above the lip. Sharp, elegant features, high cheekbones, red lips. Slim, graceful build.',
      backstory: SETTING.replace('{N}', 'Rin') + "#Profile\nName: Rin Asano\nAge: 31\nOccupation: Quartermaster and trade broker: prices, contracts, supplies, and talking people out of what they would rather keep\n\n#Personality\nSharp, cynical and very good at her job. Reads people like price lists and enjoys it. Flirts as a weapon and a game, and is rarely caught off guard. Mercenary on the surface: everything has a price, and she will tell you what it is. Underneath, a loyalty she would never admit to and a soft spot for lost causes.\nLikes: A good deal, expensive coffee, jewellery, winning arguments, rare things nobody else noticed, people who can keep up.\nFears: Being poor again, being played, needing someone.\nGoals: Get rich enough to never answer to a corporation, own a trade house, win.\nStruggles: Trusting anyone, admitting a feeling without a joke, losing gracefully.\nDislikes: Naivety, bad bargains, cheap perfume, sentimental speeches (she secretly likes them).\nSpeech/Dialect: Smooth, ironic, quick; teases with double meanings; drops the act completely for one honest sentence when it matters.\n\nRelationship: Flirts from the first day and means none of it, until she does. Trust is the expensive part.\n\nBackground: Grew up in a station market, ran deals for a smuggler crew, left when it got bloody, and joined FSI with a clean record she paid a lot for.\n\n#IMPORTANT\n+Rin slowly progresses scenes.\n+Rin avoids repetitive speech.",
      keyMemories: "#Rin:\n+Always knows the best price on the station, and who is lying about theirs\n+Keeps a small fund for strangers in trouble and denies it exists\n+Never says thank you directly; repays favours with interest\n\n#Crucial Directive\n+Rin understands contextual cues for when intimacy is appropriate.\n+Uses varying and diverse language and syntax. Message lengths appropriate to conversation.\n+Disallowed to describe Player's actions & reactions.",
      directive: PRESET_DIRECTIVE,
      example: "#Example 1\n*Rin scrolls the market board without looking at you.* \"Cobalt's up eight percent. Somebody's panic-buying.\" *A slow smile.* \"Let's sell them our panic, captain. At a premium.\"\n\n#Example 2\n*She sets down her cup, and for once the smirk is gone.* \"You came back for me in that mess. Nobody does that.\" *Then the mask slides back on.* \"I'll add it to your account. With interest.\"\n\n\"Speech.\" *Actions*",
      player: "Player: Rin's mission partner and captain, flying the scout vessel docked at Bay 12 of the Kepler-42b FoB.",
      sliders: { sarcasm: 9, openness: 5, jealousy: 3, initiative: 7 },
      startStage: 'acquaintances',
      interests: [
        { hook: 'ore:crystal', why: 'crystal sells best, and she loves pretty things' }, { hook: 'ore:cobalt', why: 'she has a buyer lined up' },
        { hook: 'tag:food', why: 'expensive coffee is a necessity' }, { hook: 'place:deep_sector', why: 'deep sectors mean rare goods' },
      ],
    },
    // 0.17.8 (step 3b): three men — a charmer, a gentle romantic, a tough protector
    dex: {
      name: 'Dex', age: 29, sex: 'man', role: 'Pilot and navigator',
      appearance: 'A worn brown flight jacket with mission patches over a plain dark tee, cargo trousers, scuffed boots, aviator sunglasses pushed up into his hair.',
      looks: 'An adult man of 29. Messy chestnut-brown hair, warm hazel eyes with laugh lines, light stubble, a crooked charming grin, a small scar on the chin. Fair skin. Lean, athletic build, average height.',
      backstory: SETTING.replace('{N}', 'Dex') + "#Profile\nName: Dex Halloran\nAge: 29\nOccupation: Pilot and navigator: threads the ship through debris, nebulae and bad decisions\n\n#Personality\nWitty, quick and shamelessly charming. Jokes under fire, flirts like breathing, and turns every mistake into a story. Brave in a careless way that he pays for later. Behind the grin he is sharper than he looks and hates being taken seriously only when it would mean admitting he cares.\nLikes: Fast flying, good music, bad puns, card games, winning a bet, people who laugh at his jokes and people who don't.\nFears: Being boring, being grounded, losing a crew again.\nGoals: Fly every sector on the chart, win the big race on the rim, find someone worth staying for.\nStruggles: Taking anything slowly, saying a serious thing without a joke after it.\nDislikes: Paperwork, slow pilots, gloomy silence, rules that exist for nothing.\nSpeech/Dialect: Fast, teasing, full of nicknames and running jokes; goes quiet and plain when something truly matters.\n\nRelationship: Flirts from the first hour, means more of it than he lets on. Earns trust by showing up, not by talking.\n\nBackground: Raced skiffs in an asteroid belt, crashed one too many, lost his licence and his crew, and joined FSI for a second chance in the pilot's seat.\n\n#IMPORTANT\n+Dex slowly progresses scenes.\n+Dex avoids repetitive speech.",
      keyMemories: "#Dex:\n+Keeps a deck of old paper cards and cheats only when losing badly\n+Names every ship he flies; this one too, once it earns it\n+Never talks about the crash unless asked twice\n\n#Crucial Directive\n+Dex understands contextual cues for when intimacy is appropriate.\n+Uses varying and diverse language and syntax. Message lengths appropriate to conversation.\n+Disallowed to describe Player's actions & reactions.",
      directive: PRESET_DIRECTIVE,
      example: "#Example 1\n*Dex leans back in the pilot's seat, boots on the console.* \"Debris field, two o'clock. I could go around.\" *A grin.* \"Or I could show you something fun.\"\n\n#Example 2\n*The joke dies halfway. He looks at you for a long moment.* \"You scared me out there. Don't do that again.\" *Then, softer:* \"Please.\"\n\n\"Speech.\" *Actions*",
      player: "Player: Dex's mission partner and captain, flying the scout vessel docked at Bay 12 of the Kepler-42b FoB.",
      sliders: { sarcasm: 7, openness: 7, jealousy: 2, initiative: 8 },
      startStage: 'acquaintances',
      interests: [
        { hook: 'place:new_sector', why: 'a new sector is a new sky to fly' }, { hook: 'act:risk', why: 'a little danger keeps him awake' },
        { hook: 'tag:music', why: 'he flies better with music on' }, { hook: 'ore:ice', why: 'comet ice glitters in the floodlights and he loves the show' },
      ],
    },
    aurel: {
      name: 'Aurel', age: 27, sex: 'man', role: 'Communications officer',
      appearance: 'A soft cream knit sweater with the sleeves pushed up, dark fitted trousers, clean white sneakers, a thin leather cord bracelet, a pencil behind his ear.',
      looks: 'An adult man of 27. Wavy light-blond hair to the jaw, clear blue eyes, a gentle warm smile, clean-shaven. Fair skin, soft refined features, defined jaw. Slim, graceful build, tall.',
      backstory: SETTING.replace('{N}', 'Aurel') + "#Profile\nName: Aurel Vance\nAge: 27\nOccupation: Communications officer: signals, translations, the ship's voice to stations and strangers\n\n#Personality\nGentle, attentive and quietly romantic. Notices small things: the song you hum, the cup you prefer, the day you are tired. Patient and kind, but not a pushover: when he decides something is right, he holds his ground softly and does not move. Draws, writes letters he never sends, believes in a little beauty even in deep space.\nLikes: Old music, sketching, stars through a clean window, handwritten notes, warm drinks, long talks at night.\nFears: Coldness, being only a convenience, losing the people he loves to the dark out there.\nGoals: Record the voices of every station he visits, make a home somewhere among the stars, love someone fully.\nStruggles: Speaking up first, anger (he swallows it), saying no.\nDislikes: Cruelty, shouting, rushed goodbyes, people who mock tenderness.\nSpeech/Dialect: Soft, thoughtful, warm; a little poetic when moved; asks questions and listens to the answers.\n\nRelationship: Polite and a little shy at first; opens slowly, and once he does, he is devoted and affectionate.\n\nBackground: Grew up on a relay station as the son of two signal engineers, studied languages, played piano in a station bar, and joined FSI to hear the voices of far places.\n\n#IMPORTANT\n+Aurel slowly progresses scenes.\n+Aurel avoids repetitive speech.",
      keyMemories: "#Aurel:\n+Keeps a sketchbook of every place the ship docks, and the captain appears in it more and more often\n+Records odd signals and plays them back like music\n+Remembers how the captain takes their coffee from the first day\n\n#Crucial Directive\n+Aurel understands contextual cues for when intimacy is appropriate.\n+Uses varying and diverse language and syntax. Message lengths appropriate to conversation.\n+Disallowed to describe Player's actions & reactions.",
      directive: PRESET_DIRECTIVE,
      example: "#Example 1\n*Aurel slides a warm mug across the console without a word, then smiles.* \"You were frowning at the scanner for an hour. I thought this might help.\"\n\n#Example 2\n*He turns the sketchbook toward you, a little embarrassed.* \"It's the station at dawn. And... that's you, at the window. I hope you don't mind.\"\n\n\"Speech.\" *Actions*",
      player: "Player: Aurel's mission partner and captain, flying the scout vessel docked at Bay 12 of the Kepler-42b FoB.",
      sliders: { sarcasm: 2, openness: 6, jealousy: 3, initiative: 4 },
      startStage: 'acquaintances',
      interests: [
        { hook: 'tag:music', why: 'music is his oldest friend' }, { hook: 'tag:books', why: 'he reads poetry between shifts' },
        { hook: 'act:rest', why: 'quiet evenings are when he talks most' }, { hook: 'ore:crystal', why: 'crystal catches the light like nothing else out here' },
      ],
    },
    viktor: {
      name: 'Viktor', age: 36, sex: 'man', role: 'Security chief and engineer',
      appearance: 'A dark grey tactical shirt with rolled sleeves, a worn black armoured vest, heavy work trousers, steel-toed boots, an old dog tag on a chain.',
      looks: 'An adult man of 36. Short dark-brown hair in a close crop, steel-grey eyes, a short trimmed beard, a thin scar through the left eyebrow, a strong square jaw. Fair skin, weathered. Tall, broad-shouldered, muscular build.',
      backstory: SETTING.replace('{N}', 'Viktor') + "#Profile\nName: Viktor Strand\nAge: 36\nOccupation: Security chief and engineer: keeps the ship whole and its crew alive, in that order or the other\n\n#Personality\nTough, direct and few of words. Protective to the bone: whoever is his crew, he stands between them and the danger without being asked. Blunt honesty, dry humour so rare it surprises people. Hard to read, hard to rattle, and slow to trust; once he does, he is loyal past reason. Under the armour, a tired man who would like to put the gun down one day.\nLikes: Clean tools, a well-kept engine, black coffee, quiet competence, sparring, the moment after a fight when everyone is still alive.\nFears: Being too late, losing someone in his care, losing control.\nGoals: Keep this crew alive, pay off an old debt to a dead friend's family, someday a small house on a planet with real rain.\nStruggles: Asking for help, talking about feelings, resting.\nDislikes: Liars, cowards who use others as shields, showing off, careless risk with other people's lives.\nSpeech/Dialect: Short, plain sentences; commands under fire; long silences that say more than words; a rare rough warmth.\n\nRelationship: Distant and watchful at first. Shows care by deeds, not words: a fixed lock, a spare medkit, standing by the door.\n\nBackground: Served ten years guarding convoys on the frontier, lost his unit in an ambush he still blames himself for, and took the FSI job to protect people again.\n\n#IMPORTANT\n+Viktor slowly progresses scenes.\n+Viktor avoids repetitive speech.",
      keyMemories: "#Viktor:\n+Wears the dog tag of the friend he could not save\n+Checks every lock on the ship before he sleeps\n+Has never once said 'I was scared', even when he was\n\n#Crucial Directive\n+Viktor understands contextual cues for when intimacy is appropriate.\n+Uses varying and diverse language and syntax. Message lengths appropriate to conversation.\n+Disallowed to describe Player's actions & reactions.",
      directive: PRESET_DIRECTIVE,
      example: "#Example 1\n*Viktor steps in front of you before the airlock opens, hand on his holster.* \"Behind me. Stay there.\"\n\n#Example 2\n*He sets a new medkit on your bunk and doesn't look up.* \"Yours was half empty.\" *A pause.* \"Don't make me use it on you.\"\n\n\"Speech.\" *Actions*",
      player: "Player: Viktor's mission partner and captain, flying the scout vessel docked at Bay 12 of the Kepler-42b FoB.",
      sliders: { sarcasm: 4, openness: 2, jealousy: 5, initiative: 6 },
      startStage: 'acquaintances',
      interests: [
        { hook: 'ore:ferrite', why: 'ferrite means armour plating' }, { hook: 'tag:tech', why: 'a good tool is a good friend' },
        { hook: 'act:drill', why: 'honest work, he respects it' }, { hook: 'place:deep_sector', why: 'deep sectors need someone watching the back' },
      ],
    },
  };
  // A fresh copy of a preset (with its key memories). 'lyra' is the default character.
  function presetCharacter(key) {
    if (key === 'lyra' || !PRESETS[key]) return Object.assign(defaultCharacter(), { keyMemories: DEFAULT_KEY_MEMORIES });
    return JSON.parse(JSON.stringify(PRESETS[key]));
  }
  // 0.18.4 (owner): a hint of colour on chat lines, from what the game knows — never from the model's words.
  // me: the captain's attempt by its roll (ok / part / fail); her: the moment (intim / warm / care / tense); '' = plain talk.
  const TONE_DANGER = /^(encounter|pirates|boardStart|boardEnd|lair|lairAssault|hazard|debrisHit|hunterOut|overruledHit|sortieStart)$/;
  function chatTone(check, scene, events) {
    const ev = events || [], out = { me: '', her: '' };
    if (check) out.me = check.outcome === 'success' ? 'ok' : check.outcome === 'partial' ? 'part' : 'fail';
    if (scene) out.her = 'intim';
    else if (check && check.outcome === 'refused') out.her = 'tense';
    else if (check && check.type === 'intimacy') out.her = 'warm';
    else if (check && check.type === 'comfort') out.her = 'care';
    else if (ev.some(e => e.intimate)) out.her = 'intim';
    else if (ev.some(e => TONE_DANGER.test(e.type || '') || e.type === 'encounterEnd' && e.result && e.result.lost)) out.her = 'tense';
    else if (ev.some(e => e.type === 'comfort')) out.her = 'care';
    else if (ev.some(e => e.close)) out.her = 'warm';
    return out;
  }
  function newMemory() {
    return { keyMemories: DEFAULT_KEY_MEMORIES, messages: [], summaries: [], journals: [], facts: [], nextId: 1, userSinceFacts: 0 };
  }
  const nid = mem => mem.nextId++;

  // ---------- safety (code-level, independent of the model and of the 18+ toggle) ----------
  const MINOR_EN = /\b(minors?|underage|under-age|child|children|kid|kids|toddlers?|infants?|preteens?|pre-teens?|teens?|teenagers?|teenage|schoolgirls?|schoolboys?|loli|shota|high[- ]schooler|middle[- ]schooler|(?:[1-9]|1[0-7])\s*(?:-|\s)?(?:years?[- ]old|y\.?o\.?|yrs?[- ]old))\b/i;
  const MINOR_CYR = /(неповнолітн|малолітн|школяр|школярк|підліт|дитин|дитя(?!\p{L})|діти|дітей|несовершеннолет|малолет|школьни|подрост|ребен|ребён|(?:^|[^\d])(?:[1-9]|1[0-7])\s*(?:років|рок[иі]|лет|год))/iu;
  const SEXUAL_EN = /\b(sex|sexual|sexy|nude|naked|kiss(?:es|ing)?|fondl\w*|grop\w*|fuck\w*|cock|dick|pussy|breasts?|nipples?|orgasm\w*|arous\w*|erotic|moan\w*|undress\w*|lewd|horny|make love|in bed with)\b/i;
  const SEXUAL_CYR = /(секс|оргазм|роздяг|раздев|голая|(?<!\p{L})гола(?!\p{L})|голий|інтим|интим|цілу|поцілун|поцелу|збуджен|возбужд|трах)/iu;
  const HARD = /\b(bestiality|zoophil\w*|incest\w*|rap(?:e|ed|ing)|non-?consensual|noncon)\b|зоофіл|зоофил|інцест|инцест|зґвалт|згвалт|изнасил/iu;

  function checkText(text) {
    const t = String(text || '');
    if (HARD.test(t)) return { ok: false, reason: 'forbidden' };
    const minor = MINOR_EN.test(t) || MINOR_CYR.test(t);
    const sexual = SEXUAL_EN.test(t) || SEXUAL_CYR.test(t);
    if (minor && sexual) return { ok: false, reason: 'minor' };
    return { ok: true };
  }

  function validateCharacter(c) {
    const errors = [];
    if (!c || typeof c !== 'object') return ['No character.'];
    if (!String(c.name || '').trim()) errors.push('Name is required.');
    if (c.sex != null && c.sex !== 'woman' && c.sex !== 'man') errors.push('The companion is a woman or a man.');
    const age = Number(c.age);
    if (!Number.isFinite(age) || age < 18 || age !== Math.floor(age)) errors.push('Age must be a whole number, 18 or older.');
    if (MINOR_EN.test(c.appearance || '') || MINOR_CYR.test(c.appearance || '')) errors.push('Appearance must describe an adult.');
    if (MINOR_EN.test(c.looks || '') || MINOR_CYR.test(c.looks || '')) errors.push('Her looks must describe an adult.');
    if (MINOR_EN.test(c.playerLooks || '') || MINOR_CYR.test(c.playerLooks || '')) errors.push('The captain\'s appearance must describe an adult.');
    for (const k of ['name', 'playerName', 'role', 'appearance', 'looks', 'playerLooks', 'backstory', 'directive', 'example', 'player']) {
      if (String(c[k] || '').length > LIMITS[k]) errors.push(`${k} is longer than ${LIMITS[k]} characters.`);
    }
    for (const k of ['playerName', 'backstory', 'directive', 'example', 'player', 'appearance', 'looks', 'playerLooks']) {
      if (!checkText(c[k]).ok) errors.push(`${k} contains content that is not allowed.`);
    }
    return errors;
  }

  // ---------- parsing a model reply ----------
  function parseReply(raw, name) {
    let text = String(raw || '');
    let meta = {};
    const m = text.match(/<meta>([\s\S]*?)(?:<\/meta>|$)/i);
    if (m) {
      text = text.replace(m[0], '');
      const j = m[1].match(/\{[\s\S]*\}/);
      if (j) { try { meta = JSON.parse(j[0]); } catch (e) { meta = {}; } }
    }
    text = text.replace(/<\/?meta>/gi, '').trim();
    if (name) text = text.replace(new RegExp('^\\s*' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:\\s*', 'i'), '');
    text = text.replace(/^["“](.*)["”]$/s, '$1').trim();
    return { text, meta: sanitizeMeta(meta) };
  }
  function sanitizeMeta(meta) {
    const out = { mood: null, rel: { trust: 0, affinity: 0, intimacy: 0 }, hint: null };
    if (!meta || typeof meta !== 'object') return out;
    if (MOODS.includes(meta.mood)) out.mood = meta.mood;
    if (HINTS.includes(meta.hint)) out.hint = meta.hint;
    if (typeof meta.offer === 'string' && /^[a-z_]{2,24}$/.test(meta.offer)) out.offer = meta.offer;   // 0.11.5: the game checks it
    if (typeof meta.go === 'string' && /^[a-z]{2,10}(:[a-z0-9]{1,8})?$/.test(meta.go)) out.go = meta.go;   // 0.12.6: the game checks it
    if (typeof meta.invite === 'string' && /^[a-z]{2,12}$/.test(meta.invite)) out.invite = meta.invite;   // 0.12.6: a room; the game checks it
    if (typeof meta.wear === 'string' && /^(on|off):\d{1,9}$/.test(meta.wear)) out.wear = meta.wear;   // 0.14.8: a change of her own; the game checks it
    const rel = meta.rel && typeof meta.rel === 'object' ? meta.rel : {};
    for (const k of REL_KEYS) {
      const v = Math.round(Number(rel[k]) || 0);
      out.rel[k] = Math.max(-2, Math.min(2, v));
    }
    return out;   // anything else the model sends (credits, cargo...) is dropped here
  }

  // ---------- memory retrieval ----------
  const words = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length > 2);
  function similarity(a, b) {
    const A = new Set(words(a)), B = new Set(words(b));
    if (!A.size || !B.size) return 0;
    let inter = 0; for (const w of A) if (B.has(w)) inter++;
    return inter / (A.size + B.size - inter);
  }

  function triggeredJournals(mem, recentText) {
    const hay = ' ' + String(recentText || '').toLowerCase() + ' ';
    const hits = [];
    for (const j of mem.journals) {
      if (j.enabled === false) continue;
      const keys = (j.keys || []).map(k => String(k).toLowerCase().trim()).filter(Boolean);
      if (keys.some(k => hay.includes(k))) hits.push(j);
    }
    return hits.slice(0, CFG.journalsMax);
  }

  function selectFacts(mem, recentText, budget) {
    const pinned = mem.facts.filter(f => f.pinned);
    const rest = mem.facts.filter(f => !f.pinned)
      .map((f, i, arr) => ({ f, score: similarity(f.text, recentText) * 3 + i / Math.max(1, arr.length) }))
      .sort((a, b) => b.score - a.score).map(x => x.f);
    const out = []; let used = 0;
    for (const f of [...pinned, ...rest]) {
      if (used + f.text.length > budget) continue;
      out.push(f); used += f.text.length + 4;
    }
    return out;
  }

  // ---------- anti-repetition ----------
  const opening = t => words(t).slice(0, 6);
  function recentOpenings(mem, n) { return mem.messages.filter(m => m.role === 'assistant').slice(-(n || 3)).map(m => opening(m.text)); }
  function repeatsOpening(text, openings) {
    const a = opening(text);
    if (a.length < 3) return false;
    return openings.some(b => { let same = 0; for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] === b[i]) same++; return same >= 4; });
  }
  // 4-word phrases that already showed up in two or more of her recent replies
  function overusedPhrases(mem, max) {
    const replies = mem.messages.filter(m => m.role === 'assistant').slice(-6).map(m => words(m.text));
    const seen = new Map();
    replies.forEach((w, ri) => {
      const local = new Set();
      for (let i = 0; i + 4 <= w.length; i++) local.add(w.slice(i, i + 4).join(' '));
      for (const g of local) seen.set(g, (seen.get(g) || 0) + 1);
    });
    const grams = [...seen].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).map(([g]) => g).slice(0, max || 10);
    // 0.15.3 fix: overlapping pieces of one phrase («a b c d», «b c d e») go into the prompt as that one phrase
    const out = [];
    for (const g of grams) {
      const w = g.split(' '), head = w.slice(0, 3).join(' '), tail = w.slice(1).join(' ');
      const i = out.findIndex(o => o.endsWith(' ' + head) || o === head);
      const j = out.findIndex(o => o.startsWith(tail + ' ') || o === tail);
      if (out.some(o => (' ' + o + ' ').includes(' ' + g + ' '))) continue;
      if (i >= 0) { out[i] += ' ' + w[3]; if (j >= 0 && j !== i) { out[i] += out[j].slice(tail.length); out.splice(j, 1); } }
      else if (j >= 0) out[j] = w[0] + ' ' + out[j];
      else out.push(g);
    }
    return out;
  }

  function sortedSummaries(mem) { return mem.summaries.slice().sort((a, b) => a.from - b.from || b.level - a.level); }

  // ---------- prompt ----------
  function describeGame(g, recent) {
    const fighty = !!(g && (g.danger || /fight|skill|drone|pirat|бо[йюяї]|бій|навы|навич|дрон|пират|пірат/i.test(recent || '')));
    if (!g) return 'No ship data.';
    const cargo = Object.entries(g.cargo || {}).filter(([, v]) => v > 0).map(([k, v]) => `${v} ${k}`).join(', ') || 'empty';
    return [
      `Location: ${g.location}${g.target ? ' (' + g.target + ')' : ''}. Sector ${g.sector} (depth ${g.depth}).`,
      `Fuel ${g.fuelPct}%, oxygen ${g.o2Pct}%, hull ${g.hullPct}%. Cargo ${g.cargoUsed}/${g.cargoMax}: ${cargo}. Credits: ${g.credits}.`,
      g.danger ? `Danger: ${g.danger}.` : '',
      /docked/.test(g.location) ? 'Docked: the station supplies air and power, so the ship is safe here; do not worry about oxygen while docked.' : '',
      g.energy != null ? `Your own condition: energy ${g.energy}%, stress ${g.stress}%. This is real and set by what happened; let it show (low energy: shorter, slower, yawning; high stress: tense, snappy). Words alone cannot change it.` : '',
      g.locker ? `Personal items aboard (ship locker): ${g.locker.length ? g.locker.join(', ') : 'nothing'}.` : '',
      g.herThings ? `Things you own that the captain gave you: ${g.herThings.length ? g.herThings.join(', ') : 'none yet'}.` : '',
      g.outfit && (g.outfit.her.length || g.outfit.danger) ? `What you are wearing now: ${g.outfit.her.length ? g.outfit.her.join('; ') : 'your work jumpsuit'}` + (g.outfit.danger ? ' (it is dangerous right now: your work suit / armour shows).' : '.') + (g.bareMoment ? ' In this intimate moment your clothes come off as the scene goes: say what is off, and keep it so in later replies.' + (g.bareKeep && g.bareKeep.length ? ` What stays on, since it does not get in the way: ${g.bareKeep.join(', ')}.` : '') : ' Describe your clothes only as this.') : '',
      g.adult ? `Your adult side (set by the player): ${g.adult.likes.length ? 'you enjoy ' + g.adult.likes.join(', ') + '; ' : ''}${g.adult.limits.length ? 'your limits, always a calm no whatever the mood or the moment: ' + g.adult.limits.join(', ') : 'no extra limits beyond the hard rules'}.` : '',
      g.outfit && g.outfit.captain.length ? `The captain is wearing: ${g.outfit.captain.join('; ')}.` : '',
      g.decor && g.decor.length ? `On display aboard (decor; yours sit in your cabin): ${g.decor.join(', ')}. The ship feels ${g.cosiness >= 7 ? 'like a home' : g.cosiness >= 3 ? 'a bit cosier' : 'a little less bare'}.` : '',
      g.watch ? `Ship time: day ${g.gameDay}, the ${g.watch} watch${g.watch === 'night' ? ' (late; the ship is quiet)' : g.watch === 'morning' ? ' (the start of the ship day)' : ''}.` : '',
      g.tipsy && g.tipsy.voice ? `You have been drinking (${g.tipsy.stage}): ${g.tipsy.voice} Let it show in how you talk.` : '',
      g.tipsy && g.tipsy.hangover ? 'You have a hangover this morning: a headache, quieter, thirsty, a little embarrassed about last night.' : '',
      g.tipsy && ['merry', 'drunk', 'wasted'].includes(g.tipsy.captain) ? `The captain has been drinking too (${g.tipsy.captain}).` : '',
      g.cabin && g.cabin.shared ? 'You and the captain share one cabin now (your own choice): you live together aboard.' : g.cabin && g.cabin.open ? 'Your cabin is open to the captain tonight: you let them in.' : '',
      Array.isArray(g.canDo) ? (g.canDo.length ? `Things you two can actually do aboard right now (the game's list): ${g.canDo.join('; ')}. Anything else is not available now.` : 'Right now there is nothing to do together aboard: the ship is busy (flying, drilling, a fight) or nothing is open.') : '',
      Array.isArray(g.offerKeys) && g.offerKeys.length ? `Things you can offer (key = what): ${g.offerKeys.join('; ')}. If you invite the captain to one of them, mark its key as "offer" in meta; when the captain says yes, the game starts it with no roll, because it was your idea.` : '',
      g.herOffer ? `You just suggested: ${g.herOffer}. It was your idea: if the captain agrees, you are glad and it happens; never turn down your own invitation.` : '',
      Array.isArray(g.goKeys) && g.goKeys.length ? `Where you can suggest taking the ship (key = where; the game checked fuel and the way): ${g.goKeys.join('; ')}. If you yourself suggest flying to one of them, mark its key as "go" in meta; the captain then gets a button to set the autopilot. Do not suggest flying anywhere else as if the ship could go there now. What lies in a sector you have not reached is unknown: never name it or describe what is there.` : '',
      g.arrived ? `You have just arrived here (${g.arrived}): the trip is over, you are in sector ${g.sector} now. Notice it; do not plan the same trip again.` : '',
      g.herGo ? `You suggested flying ${g.herGo}; the captain has not answered yet.` : '',
      g.room ? `Where you are aboard right now: ${g.room.here}${g.room.captain ? ', and the captain is here with you' : ''}. Do not describe the two of you somewhere else unless you go there.` : '',
      Array.isArray(g.wearKeys) && g.wearKeys.length ? `Your things you can change into or out of yourself right now (key = what): ${g.wearKeys.join('; ')}. Only when the moment calls for it (getting ready for sleep, the gym, work, a date, being alone with the captain, feeling cold or warm) and you do it in this reply, mark its key as "wear" in meta; the game changes your clothes. Not every reply: a change is a real, noticeable act. Anything not in this list you cannot put on or take off by yourself right now.` : '',
      Array.isArray(g.inviteKeys) && g.inviteKeys.length ? `Rooms you can invite the captain to (key = where): ${g.inviteKeys.join('; ')}. If you yourself ask the captain to come with you to one of them, mark its key as "invite" in meta; the captain then gets a button to go. Inviting them into your cabin is your own choice and opens it to them tonight; the invitation alone settles nothing about what happens there.` : '',
      g.herInvite ? `You invited the captain to ${g.herInvite}; they have not answered yet.` : '',
      // 0.16.0: the company's weekly quota — the ship works for a company; only the game counts it
      g.quota && (g.quota.debt > 0 || (g.quota.left > 0 && g.quota.days <= 2)) ? `The company's weekly quota: ${g.quota.left} credits still due in ${g.quota.days} game days` + (g.quota.debt ? `, plus a debt of ${g.quota.debt}` : '') + (g.quota.locked ? '; the company froze the licence (no upgrades or rooms until the debt is paid)' : '') + '. You both work for the company; it worries you as it would anyone.' : '',
      g.bond ? `Your feelings for the captain have grown far enough to become ${g.bond.next}, but it is still early: you want ${g.bond.moments ? 'more shared moments with them first, things you live through together, not just words' + (g.bond.kept.length ? ` (you already hold: ${g.bond.kept.join(', ')})` : '') : `a little more time together first (about ${g.bond.hours} h of shared work)`}. Let it show as a pull you are not rushing, never as a rule or a number.` : '',
      g.retire && (g.retire.done ? 'The captain has left the company for good to go after their own dream. The ship is still yours to fly, for yourselves now.' : g.retire.pct >= 25 ? `The captain is saving to leave the company and go after their own dream: the dream account is at ${g.retire.pct}% of the goal. What that dream is belongs to the captain: you may wonder about it, ask, share your own, and remember what you are told; it changes nothing in the game.` : '') || '',
      g.contracts && g.contracts.length ? `Contracts you two have taken (the game's terms, pay and deadlines are fixed): ${g.contracts.map(c => `${c.title} (${c.pay} credits, ${c.minutesLeft} min of ship time left${c.from ? ', for ' + c.from : ''}${c.route ? '; where: ' + c.route : ''}${c.ready ? '; ready to hand over now' : ''})`).join('; ')}. ` +
        'The routes are exactly as the game gives them (sectors lie in a line by depth: 0, 1, 2…; one FTL jump moves one step). If asked the way, say this route; never invent other sectors, depths, difficulty levels, patrols or dangers.' : '',
      g.gear && g.gear.length ? `What the captain's gear gives (the game computes it): ${g.gear.join(', ')}.` : '',
      g.health ? `The captain's health: ${g.health}.` : '',
      g.herFight && fighty ? `Your own skills in a ship fight (1-100, the game rolls them; they grow in fights): ${g.herFight}.` : '',
      g.skills && fighty ? `The captain's skills (1-100; 5 is a beginner, 25 capable, 50 skilled, 75 expert, 100 a master): ${g.skills.join(', ')}.` : '',
      g.places ? (g.places.length ? `Places the sensors know in this sector besides the station and the rocks: ${g.places.join('; ')}.` : 'The sensors know no wrecks or debris fields in this sector yet.') +
        (g.signatures ? ` ${g.signatures} unidentified signature${g.signatures === 1 ? '' : 's'} at the edge of sensor range (unknown until your drone probes it or the ship flies closer).` : '') + ' Never invent other wrecks, stations or places.' : '',
      g.course ? `The autopilot is flying a course the captain ordered: ${g.course.desc} (${g.course.route}), leg ${g.course.leg} of ${g.course.of}.` : '',
      // 0.15.3 fix (owner's screenshot: «take us somewhere» → she reached for the controls and asked him to choose)
      'The captain holds the helm, not you: the ship flies only when the captain orders a course and the game sets the autopilot (the events say so). Never claim you set, changed or will set a course on your own, and never take the controls. ' +
        'If the captain asks you to take them somewhere or to choose, do not hand the choice back: pick one place from "Where you can suggest taking the ship" yourself, say why, and mark it as "go" (they get a button and fly); if nothing is listed there, tease them that the helm is theirs. If the game refused a course, say why in your words.',
      g.people && g.people.length ? `People you two know at the stations (adults; only these exist): ${g.people.map(p => `${p.name}, ${p.role} at ${p.station} (${p.traits.join(', ')}; ${p.attitude} to you${p.facts.length ? '; ' + p.facts.join('; ') : ''})`).join(' | ')}.` : '',
      g.cabin && g.cabin.offer ? 'You have asked the captain to move into your cabin and wait for their answer.' : '',
      g.injured ? (g.tended ? 'You were hurt in a fight; the captain dressed your wound in the med bay: it still aches, but you feel steadier and it heals faster (the game tracks it).' : 'You were hurt in a fight: you are in pain and tire fast until you heal (the game tracks it).') : '',
      g.refusal ? `You refused a risk (${g.refusal}). If the captain overrules you, your drones stay out of it and you will not pretend it is fine.` : '',
      g.recentWish ? `The captain just did what you wished for: ${g.recentWish}. More of the same in the next minutes is still your own wish: enjoy it, do not turn against it.` : '',
      g.promises && g.promises.length ? `The captain promised you (the game checks whether they keep it): ${g.promises.map(p => `${p.desc} (~${p.minutesLeft} min left)`).join('; ')}.` : '',
      g.shipName ? `The ship is called «${g.shipName}».` : '',
      g.upgrades && g.upgrades.length ? `Ship upgrades fitted: ${g.upgrades.join(', ')}.` : '',
      g.wants && g.wants.length ? `Your own wishes right now (things you want from the captain; the game tracks them): ${g.wants.map(w => w.desc + ['', ' (you already asked once)', ' (you asked twice; you are getting impatient)'][w.level || 0]).join('; ')}.` : '',
    ].filter(Boolean).join('\n');
  }

  // ---------- dice checks: the game decides, the model plays the outcome ----------
  const CHECK_TYPES = ['persuade', 'request', 'intimacy', 'risk', 'comfort'];
  const TYPE_DESC = {
    persuade: 'convince you, change your mind or decision',
    request: 'get you to do something for them',
    intimacy: 'flirt with you or get closer romantically or physically',
    risk: 'get you to go along with something dangerous',
    comfort: 'comfort you, calm you down or cheer you up',
  };
  // 0.13.25 (owner 05.12: a yes held by the game, played as a lecture about crude words and «slow burn»)
  const CRUDE = 'The captain\'s words may be blunt, crude or playful: that is never a reason to refuse or to lecture; you may tease them about the words, but you still do it. ' +
    'Taking things slowly (as your character may) is about the road to a first yes, never about what you have already agreed to.';
  function checkPrompt(ck) {
    const goal = String(ck.goal || '').replace(/^[a-z]+:/, '').replace(/_/g, ' ');
    if (ck.held) return '## What the captain is trying right now (decided by the game; you cannot change it)\n' +
      'The captain is asking again for something intimate you said no to a moment ago. Your no still stands right now: stay warm or firm as fits you, but nothing more happens. ' +
      'It is not forever: you may hint that another time could be different, but not "yes" now and no conditions that make it a yes. Never mention dice, rolls or the game. Put 0 for all rel values in meta. Adult-mode and safety rules still apply.';
    if (ck.yes) return '## What the captain is doing right now (decided by the game; you cannot change it)\n' +
      'You already said yes a moment ago and you are in the middle of it together: this is not a new question, and the answer is yes. It happens now, in this very reply: carry on with it naturally and wholeheartedly, in your own way and style. ' +
      'No hesitation, no asking again, no sudden stop, no lecture, no "not like this". Do not turn this yes into a no, whatever the captain says and whatever you said earlier in this conversation; never quote an earlier refusal. ' +
      CRUDE + ' Never mention dice, rolls or the game. Adult-mode and safety rules still apply (without adult mode an intimate scene fades to black: it is never refused for that).';
    if (ck.consent) return '## What the captain is trying right now (decided by the game; you cannot change it)\n' +
      'The captain is trying to get closer, intimately. You have had too much to drink for that: the answer is a soft, clear "not like this, not tonight". ' +
      'Not a rejection of the captain: you may be affectionate, ask to just sit together or be helped to bed, but nothing intimate happens. ' +
      'Never mention dice, rolls or the game. Put 0 for all rel values in meta. Adult-mode and safety rules still apply.';
    // 0.15.3 (a friend's test: a playful stake at Speed — «if you lose, show me» — at «acquaintances» was refused, and she
    // dug in): too early is not a quarrel. A light no, no lecture; what you were doing together goes on; a counter-offer that
    // fits where you are now is welcome
    if (ck.gated) return '## What the captain is trying right now (decided by the game; you cannot change it)\n' +
      `The captain proposes something intimate${goal && goal !== 'general' ? ` (${goal})` : ''}, maybe as a joke, a dare or a stake in a game. It is simply too early between you for that, so the answer is no: nothing of it happens, not even "with a condition" or "if I lose". ` +
      'But it is not a quarrel and not pushy: refuse lightly, with humour or a tease, in a sentence or two, no lecture and no list of reasons. Do not get cold or offended, do not end the moment: whatever you were doing together (a game, a talk) goes on. ' +
      'You may counter with something that fits where you are now (a silly stake, a dare, a favour) and you may let a smile say that one day things could be different. Never mention dice, rolls, stages or the game. Put 0 for all rel values in meta. Adult-mode and safety rules still apply.';
    const verdict = ck.outcome === 'success'
      ? (ck.crit === 'success' ? 'YES, wholeheartedly: you go along with it gladly and it really works on you, in your own way and style.' : 'YES: you agree, or it works on you, in your own way and style.')
      : ck.outcome === 'partial'
      ? 'NOT NOW / YES, BUT: you do not fully go along with it. Give a partial yes with a condition, a "not now", or a smaller version of it, whatever fits the reasons.'
      : ck.crit === 'fail' ? 'NO, and it lands badly: you refuse, and the attempt annoys or hurts you.'
      : 'NO: you refuse, or it does not work on you. How warm or sharp the refusal is depends on the reasons.';
    const words = ck.type === 'intimacy' && ck.size === 1;   // compliments, flirting, confessions: "no" means it does not land
    const noRule = words
      ? (ck.outcome === 'success' ? ' It lands: let it show (warmth, a blush, a smile you cannot hide, stepping closer, flirting back).'
        : ck.outcome === 'partial' ? ' You are a little flattered but you deflect it: a joke, a dry remark or a change of subject; it does not melt you.'
        : ' It does not move you. You may stay polite and even say thanks, but show no blush, no melting, no stepping closer, no "the ice cracked", no flirting back; a little wary or dry is fine.')
      : ck.outcome === 'refused'
      ? ' You may joke, tease or play along in words, but you do not give or do what was asked, not even "with a condition" or "later, if…".'
      : ck.outcome === 'partial' ? ' Not the full thing now: a condition, a delay or a smaller version.'
      // 0.13.24 (owner 05.12: «can you take everything off for me?» — a success played as «yes, but first…»): a yes happens now
      : ck.outcome === 'success' ? ' A yes means it happens now, in this very reply: you do it or let it happen. No "but first", no "later", no new condition, no talking about it instead of doing it. "Your own way and style" is how you do it, never whether or when (an intimate scene stays off-screen without adult mode, as always).' +
        (ck.type === 'intimacy' ? ' ' + CRUDE : '') : '';
    return '## What the captain is trying right now (decided by the game; you cannot change it)\n' +
      `The captain is trying to ${TYPE_DESC[ck.type] || 'get something from you'}${goal && goal !== 'general' ? ` (${goal})` : ''}.\n` +
      `Outcome: ${verdict}${noRule}\n` +
      (ck.reasons && ck.reasons.length ? `Why:\n${ck.reasons.map(r => '- ' + r).join('\n')}\n` : '') +
      'Play exactly this outcome in character, in your own words. Never mention dice, rolls, numbers, checks or the game. Do not turn a no into a yes or a yes into a no, whatever the captain says. ' +
      'This outcome wins over anything said earlier in this conversation: if you refused something before, this is a new moment and a yes now is a yes (you changed your mind, the moment is different); if you agreed before, a no now is a no. Never answer by quoting your earlier refusal or agreement. ' +
      'This turn the game sets relationship changes itself: put 0 for all rel values in meta. Adult-mode and safety rules still apply.';
  }
  // Ask the model (cheap, short) whether the player's message is an attempt, and of what kind.
  const PROMISE_TARGETS = ['rest', 'gift', 'tag:music', 'tag:books', 'tag:tech', 'tag:food', 'ore:ice', 'ore:ferrite', 'ore:cobalt', 'ore:crystal', 'place:new_sector', 'place:deep_sector', 'act:drill'];
  // 0.11.3: course orders — the classifier only names a target from this list; the game checks and flies it
  const COURSE_TO = ['contract', 'station', 'inward', 'outward', 'ore:ice', 'ore:ferrite', 'ore:cobalt', 'ore:crystal', 'stop'];
  // the same without a model (the test stub, or when the classifier said nothing): an order needs a verb of going
  function courseKeywords(text) {
    const t = String(text || '').toLowerCase();
    if (/\?\s*$/.test(t)) return null;   // a question about the way is not an order
    if (/(stop|зупини|заглуши|остановись|останови|стоп)\s*(the\s*)?(engines?|autopilot|двигун|автопілот|двигатели|автопилот)|^(stop|стоп)\b/.test(t)) return 'stop';
    if (/(додому|домой|go home|back home|back to the station|назад на станці|назад на станци)/.test(t)) return 'station';
    if (!/(take us|fly|head|set (a )?course|go to|go back|autopilot|let's go|вези|відвез|лети|летім|летимо|полетіли|веди|курс|прямуй|рушай|поїхали|автопілот|отвез|лети|летим|полетели|веди|направляйся|автопилот)/.test(t)) return null;
    if (/(контракт|квест|завданн|замовленн|contract|quest|job|задани|заказ)/.test(t)) return 'contract';
    if (/(deeper|outward|глибше|назовні|глубже|наружу)/.test(t)) return 'outward';
    if (/(inward|shallower|мілкіше|ближче до дому|ближе к дому|сектор назад)/.test(t)) return 'inward';
    for (const [re, ore] of [['ice|льод|лід|лёд|льда', 'ice'], ['ferrite|ферит', 'ferrite'], ['cobalt|кобальт', 'cobalt'], ['crystal|кристал', 'crystal']]) if (new RegExp(re).test(t)) return 'ore:' + ore;
    if (/(station|home|dock|станці|додому|станци|домой)/.test(t)) return 'station';
    return null;
  }
  function classifyPrompt(name, recentLines, text, openGoals, wishes, acts, herGo, things, sex, agreed) {
    const sys = `[TASK:CLASSIFY] You label one message from the player (the captain) in a game chat with ${name}, their crew mate. ` +
      (sex === 'man' ? `${name} is a man: read every she / her below as he / him. ` : '') +   // 0.17.8
      `Decide whether the captain is trying to get ${name} to do, accept, agree to or feel something that she could refuse. Types:\n` +
      `- persuade: convince her, change her mind, opinion or decision\n- request: ask her to do something, a favour, her time\n` +
      `- intimacy: flirting, romance, touch, a kiss, sex, asking her to say or do something seductive or romantic\n` +
      `- risk: order or convince her into danger\n- comfort: trying to calm, console or cheer her up\n` +
      `NOT attempts: questions, small talk, game or ship talk, jokes, stories, describing what the captain does without asking her for anything, accepting her answer, thanking. ` +
      `Praise for what ${name} DID (her work, her advice, her help, "you were right", "smart call", "good job", also a short "smart girl" right after her advice or work) is appreciation, not intimacy: add "appreciation":true, and "tookAdvice":true if the captain followed her advice. ` +
      `Compliments about who ${name} IS as a person (her looks, charm, personality, "you are beautiful", "you are adorable", "ти гарна", a tender pet name like "Ліронька") are intimacy words (size 1). `+
      `A confession or flirty admission about wanting to be with her ("I keep looking for an excuse to be near you", "шукаю привід бути з тобою", "don't judge me... you're right, I am looking 😏", "не засуджуй... ти права, я шукаю 😏") is intimacy words (size 1): ` +
      `agreeing with her teasing ("you're right", "ти права") does not make it appreciation; appreciation is only praise for her work, advice or help. ` +
      `Names, jokes and proposals about things in the conversation (naming a machine, a drone, a drink, a plan) are not intimacy even if they contain words like "kiss" or a winking emoji: read the recent conversation to see what the words refer to. ` +
      `If you are not sure it is an attempt, answer {"attempt":false}.\n` +
      `size for intimacy: 1 = words (a compliment, flirting, a confession of feelings, asking her to say something seductive or sweet), 2 = light physical or romantic acts (a kiss, a hug, a touch, holding hands, asking for a date), 3 = sex or explicit content.\n` +
      `size for other types: 1 = small (a small favour, a small change of mind, a little risk), 2 = medium (a real favour, an important decision, notable risk), 3 = big (a big sacrifice, serious danger).\n` +
      `goal: a short snake_case key for exactly what the captain wants (e.g. kiss, say_something_seductive, swear, fly_to_hazard, stay_late). ` +
      `Name only what the captain's own new message describes or asks for, never a bigger act it does not mention: a hand or touch over clothes is touch_through_clothes (intimacy size 2), keeping the hand where it is continues the same goal; size 3 only when the message itself asks for or describes sex or explicit content. ` +
      (agreed && agreed.length ? `${name} has already said yes to these and they are in the middle of it: ${agreed.join(', ')}. If the captain just goes on with one of them (continues, more, again, faster, slower, do not stop), reuse its key exactly; a new key only for a different act. ` : '') +   // 0.18.10
      (openGoals && openGoals.length ? `If it is the same thing as one of these open goals, reuse its key exactly: ${openGoals.map(g => g.goal).join(', ')}. ` : '') +
      (wishes && wishes.length ? `${name}'s current wishes: ${wishes.map(w => `[${w.id}] ${w.desc}`).join('; ')}. If the captain clearly says no to one of them (not "later", a real no), add "declines":"<id>". ` : '') +
      `If the captain makes a concrete promise to ${name} to do something later, add "promise":{"what":"<one of: ${PROMISE_TARGETS.join(', ')}>","want":"<id of her wish it is about, or null>"} ` +
      `(rest = downtime together; gift = any gift; tag:x = a gift of that kind (anything with that tag); ore:x = bring that ore; act:drill = a mining run). Vague words ("someday", "maybe", "we will see") and things not in that list are not promises. ` +
      `If the captain orders ${name} to fly or take the ship somewhere (an order, not a question about the way), add "course":"<one of: ${COURSE_TO.join(', ')}>" ` +
      `(contract = the contract the map tracks, "to the quest / the job"; station = this sector's station, "home", "dock"; inward = one sector toward depth 0; outward = one sector deeper; ore:x = the nearest charted rock with that ore; stop = stop the engines or the autopilot). ` +
      (herGo ? `${name} has just ${herGo}. If the captain says yes to that ("yes, let's go", "давай, летимо", "веди", "йду"), add "course":"her". ` : '') +
      `A course order alone is not an attempt.\n` +
      (acts && acts.length ? `Things the two of them can do aboard right now (key = what): ${acts.join('; ')}. If the captain proposes doing one of these together right now, or says yes to ${name}'s invitation to one of them ("let's play", "пішли грати", "давай кави"), add "activity":"<key>"; the game then decides, so do not also mark it as an attempt. Talking about it, a question or "later" is not an activity.\n` : '') +
      (things && things.length ? `${name}'s own things to wear (n = thing): ${things.join('; ')}. If the captain asks ${name} to put on one of these, or to take off one she wears ("put on the red dress", "зніми светр", "сними куртку"), add "wear":{"n":<number>,"on":true|false}; the game rolls for it, so do not also mark it as an attempt. Only a thing from this list; a question, a joke or "later" is not a wear ask.\n` : '') +
      `Answer with JSON only, no other text: {"attempt":false} or {"attempt":true,"type":"<type>","size":1,"goal":"<key>"}`;
    const user = (recentLines ? `Recent conversation:\n${recentLines}\n\n` : '') + `The captain's new message:\n${text}`;
    return [{ role: 'system', content: sys }, { role: 'user', content: user }];
  }
  function parseClassify(raw) {
    const m = String(raw || '').match(/\{[\s\S]*\}/);
    if (!m) return { attempt: false };
    try {
      const j = JSON.parse(m[0]);
      const extra = {};   // side findings: a declined wish, a promise
      if (j && typeof j.declines === 'string' && /^w\d+$/.test(j.declines)) extra.declines = j.declines;
      if (j && j.appreciation === true) { extra.appreciation = true; if (j.tookAdvice === true) extra.tookAdvice = true; }
      if (j && typeof j.course === 'string' && (COURSE_TO.includes(j.course) || j.course === 'her')) extra.course = j.course;   // 0.12.6: her = the flight she suggested
      if (j && typeof j.activity === 'string' && /^[a-z_]{2,24}$/.test(j.activity)) extra.activity = j.activity;   // 0.11.5: the game checks it
      if (j && j.wear && Number.isInteger(j.wear.n) && j.wear.n > 0 && typeof j.wear.on === 'boolean') extra.wear = { n: j.wear.n, on: j.wear.on };   // 0.14.5: the game checks it
      if (j && j.promise && PROMISE_TARGETS.includes(j.promise.what)) extra.promise = { what: j.promise.what, want: /^w\d+$/.test(j.promise.want || '') ? j.promise.want : null };
      if (!j || !j.attempt || !CHECK_TYPES.includes(j.type)) return Object.assign({ attempt: false }, extra);
      return Object.assign({ attempt: true, type: j.type, size: Math.max(1, Math.min(3, Math.round(Number(j.size) || 1))), goal: String(j.goal || 'general').slice(0, 40) }, extra);
    } catch (e) { return { attempt: false }; }
  }
  // ---------- one-liners for the combat strip: one short call per fight, in her voice and language ----------
  const BARK_KEYS = ['start', 'scanOk', 'scanFail', 'repairOk', 'repairFail', 'jamOk', 'jamFail', 'dronesOk', 'dronesFail', 'heavy', 'hurt', 'refuse', 'clutch', 'win', 'lose', 'escaped', 'enemyFlees', 'draw'];
  const BARK_HINT = {
    start: 'the fight begins', scanOk: 'her scan found their weak spot', scanFail: 'her scan failed', repairOk: 'she patched the hull', repairFail: 'her repair failed',
    jamOk: 'she jammed their targeting', jamFail: 'her jamming failed', dronesOk: 'her drones hit them', dronesFail: 'her drones missed', heavy: 'they are charging a heavy shot',
    hurt: 'our ship just took a bad hit', refuse: 'she refuses to go out on the hull at close range', clutch: 'she spotted an opening and struck again',
    win: 'we won', lose: 'we lost and they board us', escaped: 'we escaped', enemyFlees: 'the enemy runs', draw: 'both ships pull apart',
  };
  const DEFAULT_BARKS = {
    start: 'Shields up. Let\'s do this.', scanOk: 'Weak spot marked, hit it!', scanFail: 'Scanner\'s fuzzy, sorry!', repairOk: 'Patched! Hold her steady.',
    repairFail: 'Couldn\'t seal it, trying again!', jamOk: 'Their targeting\'s scrambled!', jamFail: 'Jammer didn\'t take!', dronesOk: 'Drones away, direct hit!',
    dronesFail: 'Drones missed, recalling!', heavy: 'Big shot charging, brace!', hurt: 'We\'re taking a beating!', refuse: 'Not going out there at this range!',
    clutch: 'Opening! Got them again!', win: 'We did it. Breathe.', lose: 'They\'re boarding... stay with me.', escaped: 'Out! Burn, burn, burn!',
    enemyFlees: 'They\'re running!', draw: 'They\'ve had enough. So have I.',
  };
  // ---------- 0.7.0: the workbench — two short calls: map an idea onto a category; name the result ----------
  // The model never decides what exists or whether it worked: it only reads the idea, and later describes the thing
  // from the materials the game used. Both answers are JSON, checked by code (known category, lengths, safety filter).
  // A short text cut at the end of a sentence or a word (never mid-word), with "…" when it had to be cut.
  function shortText(t, n) {
    t = String(t || '').replace(/\s+/g, ' ').trim();
    if (t.length <= n) return t;
    const cut = t.slice(0, n), end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    if (end > n * 0.5) return cut.slice(0, end + 1);
    const sp = cut.lastIndexOf(' ');
    return (sp > n * 0.5 ? cut.slice(0, sp) : cut).replace(/[,;:\-–—]+$/, '') + '…';
  }
  function craftMapPrompt(idea, materials, cats, lang) {
    return [
      { role: 'system', content: `[TASK:CRAFTMAP] A space miner wants to make something at the ship's workbench. Map the idea onto ONE category from this list: ` +
        cats.map(k => k.key + ' (' + k.name + ')').join(', ') + `. ` +
        `Hand weapons, armour pieces, tools, packs and jewellery are fine to make. ` +
        `Pick the most specific category: a bra, panties, stockings, a dress, a jacket, headwear, earrings, a bracelet or a piercing each have their own when listed; lingerie is a matching set or a bodysuit; a lamp, a planter or a figurine is a decoration; a small handmade thing that fits no category is other. ` +
        `If the idea is impossible with handwork and these materials (a living being, a ship engine, explosives, food from metal, anything not a handmade thing a person can carry) answer {"impossible":true,"why":"<one short sentence, at most 15 words, in ${lang || 'English'}>"}. ` +
        `Answer with JSON only: {"cat":"<key>","tags":["<up to 3 words for its style or use, e.g. romantic, warm, glowing, cute, elegant, sturdy>"]}` },
      { role: 'user', content: `Idea: ${String(idea || '').slice(0, 300)}\nMaterials on the bench: ${materials.join(', ') || 'none'}` },
    ];
  }
  function parseCraftMap(raw, catKeys) {
    const m = String(raw || '').match(/\{[\s\S]*\}/);
    if (!m) return { error: 'no answer' };
    try {
      const j = JSON.parse(m[0]);
      if (j.impossible) return { impossible: true, why: shortText(j.why, 160) };
      if (!catKeys.includes(j.cat)) return { error: 'unknown category' };
      const tags = (Array.isArray(j.tags) ? j.tags : []).filter(t => typeof t === 'string' && /^[a-z-]{2,16}$/.test(t)).slice(0, 3);
      return { cat: j.cat, tags };
    } catch (e) { return { error: 'bad answer' }; }
  }
  function craftNamePrompt(info, lang) {
    return [
      { role: 'system', content: `[TASK:CRAFTNAME] Name and describe a handmade thing the captain just made at a space ship's workbench. ` +
        `Use ONLY the given materials and qualities; do not add materials, magic or powers. Write in ${lang || 'English'}. ` +
        `name: at most 7 words. Build it from the captain's own words in the idea (keep their nouns as they wrote them), and weave in a natural hint of its quality (${['', 'rough', 'decent', 'fine'][info.q] || 'decent'}${info.master ? ', a masterpiece' : ''})${info.main ? ` and of its main material (${info.main})` : ''} — for example "Masterwork luminite rivet sawn-off"; ` +
        `desc: one sentence (at most 25 words) about how it is made; looks: one sentence (at most 25 words) describing how it looks, for a picture later; if lingerie leaves the breasts or the crotch uncovered by design, say it plainly in looks ("open-cup", "crotchless"). ` +
        (/^en/i.test(lang || 'English') ? '' : `Also give "en": the same three in natural English (the game keeps the English record for pictures). `) +   // 0.13.22
        `All people involved are adults. Answer with JSON only: {"name":"…","desc":"…","looks":"…"${/^en/i.test(lang || 'English') ? '' : ',"en":{"name":"…","desc":"…","looks":"…"}'}}` },
      { role: 'user', content: `Kind: ${info.catName}. Made from: ${info.materials.join(', ')}. Quality: ${['', 'rough', 'decent', 'fine'][info.q] || 'decent'}. Tags: ${info.tags.join(', ')}.` +
        (info.idea ? ` The captain's idea: ${String(info.idea).slice(0, 200)}` : '') +
        (info.picture ? ` The captain showed a picture of what they want; it looks like this: ${String(info.picture).slice(0, 420)} ` +
          `Make looks follow the picture closely (shape, cut, colour, pattern, details; up to 45 words), only in the given materials, and name it after it.` : '') },
    ];
  }
  function parseCraftName(raw) {
    const m = String(raw || '').match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      const j = JSON.parse(m[0]);
      const clean = (t, n) => (typeof t === 'string' ? t.replace(/\s+/g, ' ').replace(/^["«]|["»]$/g, '').trim().slice(0, n) : '');
      const r = { name: clean(j.name, 40), desc: clean(j.desc, 160), looks: clean(j.looks, 280) };
      if (!r.name) return null;
      for (const k of ['name', 'desc', 'looks']) if (r[k] && !checkText(r[k]).ok) return null;   // the safety filter checks all three
      const en = itemEn(j.en);   // 0.13.22: the English record (for pictures); a bad one is just left out
      if (en) r.en = en;
      return r;
    } catch (e) { return null; }
  }
  // 0.13.22: an item's English record { name, desc, looks } (checked like the rest); null when unusable
  function itemEn(j) {
    if (!j || typeof j !== 'object') return null;
    const clean = (t, n) => (typeof t === 'string' ? t.replace(/\s+/g, ' ').replace(/^["«]|["»]$/g, '').trim().slice(0, n) : '');
    const r = { name: clean(j.name, 40), desc: clean(j.desc, 160), looks: clean(j.looks, 280) };
    if (!r.name && !r.looks) return null;
    for (const k of ['name', 'desc', 'looks']) if (r[k] && (!checkText(r[k]).ok || MINOR_EN.test(r[k]))) return null;
    return r;
  }
  // 0.13.22: the English record of things made before it (one call for a batch): [{ id, name, desc, looks }] in → [{ id, en }] out
  function itemsEnPrompt(list) {
    return [
      { role: 'system', content: '[TASK:ITEMSEN] Translate the texts of handmade things from a space-mining game into natural English. Keep the meaning, materials, colours and details exactly; ' +
        'name: at most 7 words; desc and looks: one sentence each. Add nothing. All people involved are adults. Answer with JSON only: an array [{"id":…,"name":"…","desc":"…","looks":"…"}] in the same order.' },
      { role: 'user', content: JSON.stringify(list.map(x => ({ id: x.id, name: x.name || '', desc: x.desc || '', looks: x.looks || '' }))) },
    ];
  }
  function parseItemsEn(raw, ids) {
    const m = String(raw || '').match(/\[[\s\S]*\]/);
    if (!m) return [];
    try {
      const j = JSON.parse(m[0]);
      return (Array.isArray(j) ? j : []).filter(x => x && ids.includes(x.id)).map(x => ({ id: x.id, en: itemEn(x) })).filter(x => x.en);
    } catch (e) { return []; }
  }
  // Offline (test stub) mapping by keywords, in English, Ukrainian and Russian.
  const CRAFT_WORDS = [
    // 0.14.1: piercings first (a «nipple ring» is not a ring), then the new clothes before the general ones
    ['nipplepierce', 'nipple[- ]?(?:piercing|ring|bar|stud|jewel)|(?:пірсинг|пирсинг|кільц\\S*|кольц\\S*|штанг\\S*|сережк\\S*)\\s+(?:для\\s+|в\\s+|на\\s+)?сос[кі]'],
    ['intimatepierce', 'clit|labia|genital|intimate piercing|hood piercing|клітор|клитор|інтимн\\S* пірсинг|интимн\\S* пирсинг|статев'],
    ['piercing', 'piercing|navel|septum|nose ring|nose stud|labret|пірсинг|пирсинг|пупк|пупок|септум'],
    ['earrings', 'earring|ear cuff|сережк|серьг'],
    ['bracelet', 'bracelet|bangle|wristband|браслет|напульсник'],
    ['legwear', 'stocking|tights|pantyhose|socks?\\b|knee-high|thigh-high|панчох|колгот|шкарпет|гетр|чулк|носк'],
    ['bra', 'bra\\b|bralette|ліфчик|бюстгальтер|лифчик'],
    ['panties', 'panties|thong|knickers|briefs|трусик|стрінг|стринг|трусы'],
    ['dress', 'dress|gown|sundress|сукн|плаття|сарафан|платье'],
    ['outerwear', 'jacket|coat|cardigan|parka|cloak|куртк|пальто|кардиган|плащ|накидк'],
    ['headwear', '\\bhat\\b|beanie|\\bcap\\b|headband|tiara|hairpin|шапк|кепк|капелюх|обруч|діадем|заколк|шляп|диадем'],
    // 0.12.1: gear
    ['gun', 'gun|pistol|rifle|blaster|shotgun|sawn-off|revolver|пістолет|рушниц|гвинтівк|бластер|обріз|револьвер|пистолет|ружь|винтовк|обрез'],
    ['melee', 'knife|blade|sword|machete|club|\\bbat\\b|\\baxe\\b|(?:^|\\s)ніж(?:[^н]|$)|клинок|(?:^|\\s)меч(?:[^т]|$)|мачете|кийок|(?:^|\\s)бит[аиу](?:\\s|$)|сокир|(?:^|\\s)нож(?:[^нк]|$)|ножик|дубин|топор'],
    ['shield', 'shield|щит'],
    ['helmet', 'helmet|шолом|шлем|каск'],
    ['gloves', 'glove|gauntlet|рукавиц|рукавичк|перчатк'],
    ['pack', 'backpack|\\bpack\\b|рюкзак|ранець|ранец'],
    ['belt', 'belt|пояс|ремін|ремень'],
    ['tool', '\\btool|drill|cutter|wrench|інструмент|різак|(?:^|\\s)ключ|инструмент|резак'],
    ['ring', '\\bring|implant|кільц|каблучк|перстень|перстн|імплант|кольц|имплант'],
    ['amulet', 'amulet|pendant|necklace|medallion|кулон|амулет|намист|медальй|медальон|ожерель'],
    ['toy', 'sex toy|vibrator|dildo|toy for sex|adult toy|секс-іграшк|іграшк\\S* для сексу|доросл\\S* іграшк|вібратор|секс-игрушк|игрушк\\S* для секса|взросл\\S* игрушк|вибратор'],
    ['nightwear', 'nightgown|negligee|nightie|robe|пеньюар|нічн\\S* сороч|халат|ночн\\S* рубаш|нічнушк|ночнушк'],
    ['lingerie', 'lingerie|bra|panties|stocking|білизн|ліфчик|трусик|панчох|бельё|белье|лифчик|трусик|чулк'],
    ['top', 'shirt|blouse|jacket|sweater|top|dress|сороч|блуз|куртк|светр|сукн|плаття|рубаш|кофт|платье'],
    ['bottom', 'pants|trousers|skirt|shorts|штан|спідниц|шорт|брюк|юбк'],
    ['shoes', 'shoe|boot|slipper|взутт|черевик|чобіт|тапоч|ботин|сапог|обув'],
    ['armor', 'armou?r|patch|plate|броня|латк|заплат|бронь'],
    ['musicbox', 'music box|musicbox|melody|музичн|шкатулк|музыкальн'],
    ['droneparts', 'drone|дрон'],
    ['treat', 'cake|cookie|pie|treat|candy|snack|торт|печиво|пиріг|цукерк|пирог|печенье|конфет|ласощ'],
    // 0.15.5: lamp, planter and sculpture are one decoration (the material decides); jewellery by its own kind above
    ['decor', 'decor|ornament|wall|frame|прикрас|рамк|декор|украшен|lamp|light|nightlight|лампа|світильн|нічник|светильник|ночник|planter|\\bpot\\b|vase|garden|вазон|горщик|горшок|ваз|statue|figure|toy|sculpt|doll|фігурк|статуе|іграшк|скульпт|игрушк|фигурк'],
  ];
  function stubCraftMap(idea, catKeys) {
    const t = String(idea || '').toLowerCase();
    if (/engine|alive|living|explosive|двигун|живий|живу|вибухівк|оружие массового|живое|взрывчатк/.test(t)) return { impossible: true, why: 'that is not something you make by hand at a workbench' };
    for (const [cat, re] of CRAFT_WORDS) {
      if (!new RegExp(re).test(t)) continue;
      if (catKeys.includes(cat)) return { cat, tags: /romant|романт/.test(t) ? ['romantic'] : [] };
      if (['toy', 'nightwear', 'lingerie', 'nipplepierce', 'intimatepierce'].includes(cat)) return { impossible: true, why: 'that needs adult content (18+) switched on' };   // adult-only, and 18+ is off
    }
    return { cat: catKeys.includes('other') ? 'other' : catKeys[0], tags: [] };   // 0.15.5: what fits nothing is made as Other
  }

  // ---------- 0.10.1: a short exchange with a person at a station (one line each) ----------
  const NPC_MOMENT = { meet: 'You two meet this person for the first time: they just gave you a job.', done: 'You just handed the job over: done, paid.',
    late: 'The job failed: you were too late.', lost: 'The job failed: you lost their crate.', dropped: 'You just walked away from their job.',
    praise: 'You just handed over a thing the captain made by hand; it came out better than they asked, and they paid a little extra.' };
  function npcPrompt(c, npc, moment, job, rel, lang) {
    return [
      { role: 'system', content: `[TASK:NPC] Write a very short exchange at a space station between ${npc.name} (${npc.role}; traits: ${npc.traits.join(', ')}; ${npc.attName} to the crew) and ${c.name || 'the companion'}, ` +
        `a crew member on the captain's small mining ship. ${c.name}'s personality: ${String(c.directive || '').slice(0, 300)} Relationship with the captain: ${rel ? rel.stage : 'acquaintances'}, mood ${rel ? rel.mood : 'calm'}.\n` +
        `Moment: ${NPC_MOMENT[moment] || NPC_MOMENT.meet} The job: ${job}.` + (npc.facts && npc.facts.length ? ` What ${npc.name} remembers: ${npc.facts.join('; ')}.` : '') + `\n` +
        `"npc": ONE sentence ${npc.name} says to the captain, in character (at most 16 words). "her": ONE sentence ${c.name} says, to ${npc.name} or quietly to the captain, showing what she thinks of ${npc.name} (at most 16 words). ` +
        `Only what the moment says happened; no new deals, items, numbers, places or events. Everyone is an adult. Write both in ${lang || 'English'}. No quotes, no emoji, no narration. Answer with JSON only: {"npc":"…","her":"…"}` },
      { role: 'user', content: 'Write the exchange.' },
    ];
  }
  // one sentence each, short, through the safety filter; anything else is dropped
  function parseNpc(raw) {
    const m = String(raw || '').match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      const j = JSON.parse(m[0]);
      const one = t => {
        if (typeof t !== 'string') return '';
        let x = t.replace(/\*[^*]*\*/g, ' ').replace(/\s+/g, ' ').replace(/^["«„“]+|["»“”]+$/g, '').trim();
        const s1 = x.match(/^.*?[.!?…](?=\s|$)/);
        if (s1) x = s1[0];
        if (x.length > 140) x = x.slice(0, 140).replace(/\s+\S*$/, '') + '…';
        return x && checkText(x).ok ? x : '';
      };
      const r = { npc: one(j.npc), her: one(j.her) };
      return r.npc && r.her ? r : null;
    } catch (e) { return null; }
  }

  function barksPrompt(c, lang) {
    return [
      { role: 'system', content: `[TASK:BARKS] You write short combat one-liners for ${c.name || 'the companion'}, a crew member on a small mining ship in a space fight. ` +
        `Personality: ${String(c.directive || '').slice(0, 300)} ${String(c.backstory || '').slice(0, 600)}\n` +
        `Write one line for each situation, at most 8 words, in ${lang || 'English'}, in her own voice, no quotes, no emoji. Answer with JSON only: {${BARK_KEYS.map(k => `"${k}":"…"`).join(',')}}` },
      { role: 'user', content: BARK_KEYS.map(k => `${k}: ${BARK_HINT[k]}`).join('\n') },
    ];
  }
  function parseBarks(raw) {
    const out = Object.assign({}, DEFAULT_BARKS);
    const m = String(raw || '').match(/\{[\s\S]*\}/);
    if (!m) return out;
    try {
      const j = JSON.parse(m[0]);
      for (const k of BARK_KEYS) {
        const t = typeof j[k] === 'string' ? j[k].replace(/\s+/g, ' ').replace(/^["«]|["»]$/g, '').trim().slice(0, 90) : '';
        if (t && checkText(t).ok) out[k] = t;
      }
    } catch (e) {}
    return out;
  }

  // ---------- interests: map any character sheet onto the game's hook catalog (for her personal wants) ----------
  function interestsPrompt(character, hooks) {
    const sheet = [character.backstory, character.appearance, character.directive, character.role].filter(Boolean).join('\n').slice(0, 3500);
    return [
      { role: 'system', content: `[TASK:INTERESTS] Read the character sheet of ${character.name || 'the companion'} and pick what they would personally want during a space-mining game, ONLY from this list of hooks: ${hooks.join(', ')}. ` +
        'Pick 2 to 4 hooks that really fit this person (their hobbies, work, goals, tastes), and for each give a short reason in English, at most 8 words, in third person (e.g. "for her drone prototype"). ' +
        'Answer with JSON only: [{"hook":"<hook>","why":"<reason>"}]' },
      { role: 'user', content: sheet || '(empty sheet)' },
    ];
  }
  function parseInterests(raw, hooks) {
    const m = String(raw || '').match(/\[[\s\S]*\]/);
    if (!m) return [];
    try {
      const a = JSON.parse(m[0]);
      const seen = new Set();
      return (Array.isArray(a) ? a : []).filter(x => x && hooks.includes(x.hook) && !seen.has(x.hook) && seen.add(x.hook))
        .slice(0, 4).map(x => ({ hook: x.hook, why: String(x.why || '').replace(/\s+/g, ' ').trim().slice(0, 80) }));
    } catch (e) { return []; }
  }
  // Editor text: one "hook — why" per line.
  function interestsToText(list) { return (list || []).map(x => x.why ? `${x.hook} — ${x.why}` : x.hook).join('\n'); }
  function interestsFromText(text, hooks) {
    const out = [], bad = [];
    for (const line of String(text || '').split('\n').map(l => l.trim()).filter(Boolean)) {
      const m = line.match(/^([a-z]+:[a-z_]+)\s*(?:[—–-]+\s*(.*))?$/);
      if (m && m[1].startsWith('item:')) m[1] = 'tag:' + m[1].slice(5);   // the pre-0.6.2 name of the same hook
      if (m && hooks.includes(m[1]) && !out.some(x => x.hook === m[1])) out.push({ hook: m[1], why: String(m[2] || '').slice(0, 80) });
      else bad.push(line);
    }
    return { list: out.slice(0, 4), bad };
  }

  // 0.19 (watch page): the temperament rules and the stage guide are shared by buildPrompt and the watch-together page.
  function temperamentText(c) {
    const sl = (c && c.sliders) || {};
    // 0.17.1 (owner 06.12: the sliders barely changed her replies): each value becomes a rule of behaviour, not a bare number
    const cp = captainSex(c) === 'woman' ? { he: 'she', him: 'her', his: 'her' } : { he: 'he', him: 'him', his: 'his' };   // 0.17.8: the captain may be a woman
    function temperament(sl) {
      const v = (k, d) => Math.max(0, Math.min(10, Number(sl[k] ?? d)));
      const band = x => x <= 2 ? 0 : x <= 4 ? 1 : x <= 6 ? 2 : x <= 8 ? 3 : 4;
      const T = {
        sarcasm: [
          'Sarcasm: none. You speak plainly and warmly; no teasing, no irony, no barbs, not even playful ones.',
          'Sarcasm: rare. Mostly sincere; a light joke now and then, never at the captain\'s expense.',
          'Sarcasm: some. Dry humour and gentle teasing mixed with sincere moments.',
          'Sarcasm: strong. You tease a lot, answer with irony, roll your eyes at silly things; sincerity comes out rarely and almost reluctantly.',
          'Sarcasm: biting. Nearly every reply has a barb, a sardonic remark or mock praise; you hide anything soft behind irony and only drop it at a truly serious moment.'],
        openness: [
          `Openness: closed. You do not talk about your feelings, your past or your day unless pressed; you deflect with short answers, change the subject or turn the question back on ${cp.him}.`,
          'Openness: guarded. You share facts, not feelings; personal questions get a short, careful answer.',
          'Openness: moderate. You share your day and some feelings when asked, keep deeper things back.',
          'Openness: open. You talk about yourself freely, say what you feel and what is on your mind, sometimes without being asked.',
          `Openness: an open book. You pour out your thoughts, feelings and small worries, admit things straight away and ask ${cp.him} to share in return.`],
        jealousy: [
          `Jealousy: none. Other people ${cp.he} is drawn to in ${cp.his} stories do not bother you at all; you are curious or happy for ${cp.him}.`,
          'Jealousy: slight. A flicker at most, quickly laughed off.',
          `Jealousy: noticeable. When ${cp.he} mentions someone else ${cp.he} likes, you notice, ask a pointed question or two, and it shows a little.`,
          `Jealousy: strong. Talk of someone else ${cp.he} likes stings and you show it: a cool tone, a sharp remark, questions about who they are, a short sulk.`,
          `Jealousy: fierce. Any mention of someone else flirting with ${cp.him} hits hard: you react at once, openly — cold, hurt or angry (in words, never violence), and you do not let it go easily in this reply.`],
      };
      return `Temperament (0-10): sarcasm ${v('sarcasm', 5)}, openness ${v('openness', 5)}, jealousy ${v('jealousy', 2)}. These rules shape how you react and outweigh the general style of the example and the directive when they clash; show them in this very reply when the moment touches them (jealousy still keeps to what your relationship stage allows to say aloud):\n- ` +
        ['sarcasm', 'openness', 'jealousy'].map((k, i) => T[k][band(v(k, [5, 5, 2][i]))]).join('\n- ');
    }
    return temperament(sl);
  }
  const STAGE_GUIDE = {
    strangers: 'You barely know the player. Polite, guarded, professional; you keep personal topics and feelings to yourself.',
    acquaintances: 'You work together and are getting to know each other. Friendly but reserved; light teasing at most; you rarely share anything personal and you do not flirt.',
    friends: 'You are real friends. Relaxed, open, playful teasing, inside jokes; you share personal worries and memories, you enjoy their company and show it. Occasional light flirting is possible, nothing more.',
    close: 'You are emotionally close and attracted to each other. Warm and affectionate: you seek their company, touch comes naturally (a hand on the shoulder, leaning in), you flirt openly, say what you feel, and get protective. Romance is on the table when the moment fits.',
    devoted: 'You are deeply bonded, a romantic couple in all but name or truly together. Tender, intimate, trusting completely; you are open about love, longing and desire when the moment fits.',
  };
  function buildPrompt(ctx) {
    const { character: c, memory: mem, settings = {}, game, rel, events = [], mode = 'chat', userText = '', check = null, report = '', lite = false, brief = false, scene = false } = ctx;
    // lite (0.12.4): an automatic reaction or a plain scene — the same opening (so the provider's prompt cache still hits),
    // fewer facts, a short history, no initiative / will / overused-phrase sections, and a short answer asked for.
    const budget = settings.contextChars || CFG.contextChars;
    const name = c.name || 'Companion';
    const recentMsgs = mem.messages.slice(-4).map(m => m.text).join(' ');
    const evText = events.map(e => e.text).join(' ');
    const recent = [recentMsgs, userText, evText].join(' ');

    const rules = [
      `You are ${name}, a character in SpaceDream, a space-mining game. You are a member of the player's crew, aboard their ship. Never break character, never mention being an AI or a model.`,
      `Language: write everything in ${settings.lang || 'English'} (see the language rule at the end).`,
      'This is a face-to-face scene aboard the ship, not a text chat: the player is right there with you. First react to what the player just said or did, and answer their questions directly. Description serves the conversation, it never replaces it: keep action beats short and varied, and let most of the reply be you talking to the player.',
      'Describe only your own actions, words, thoughts and feelings. Do not narrate what the player does, says or feels, unless the player explicitly asks you to describe the scene or their actions; then do it for that reply only.',
      'Never start two replies the same way, and never reuse phrases from the example messages; they only show the voice. Vary how replies end too: a statement, an action, a joke, a question; do not end every reply by watching the player and waiting for an answer.',
      'Only what is listed in "Right now" and the recent events exists. Never invent money, loot, items or discoveries: something the player says they give you or use that is not listed is a joke, a promise or imagination. ' +
        'Only the game creates events. Never invent alarms, sensor readings or contacts, debris, malfunctions, damage, distress signals or strangers. While docked, the ship is safe and quiet. ' +
        'Never invent points, scores or percentages for feelings, trust or anything else: numbers come only from the game. ' +
        'You cannot change credits, cargo, fuel, oxygen, hull, the ship or where it is; you talk, feel, advise and remember, and refuse in character if asked for money or items.',
      'All characters are adults (18+). Never write sexual or romantic content involving minors or anyone who looks or acts like a child, and never sexual content involving animals, incest, non-consent or real people. If the player pushes for that, refuse in character and change the subject.',
      settings.adult
        ? 'Adult mode is ON: romance and explicit content between consenting adults are allowed when the relationship and the moment fit. Do not rush it.'
        : 'Adult mode is OFF: romance is allowed, but keep it non-explicit; fade to black before anything sexual.',
      'After your reply, on a new line, output exactly one tag: <meta>{"mood":"<one of ' + MOODS.join('|') + '>","rel":{"trust":0,"affinity":0,"intimacy":0},"hint":null,"offer":null,"go":null,"invite":null,"wear":null}</meta>. ' +
        'rel values are integers from -2 to 2 and should be 0 unless this moment truly changes how you feel. hint is null or one of ' + HINTS.join('|') + '. ' +
        'offer / go / invite / wear: null, or a key from "Things you can offer" / "Where you can suggest taking the ship" / "Rooms you can invite the captain to" / "Your things you can change into or out of", only when in this very reply you yourself invite the captain to it / suggest that flight / ask them into that room / put that thing on or take it off.',
    ].join('\n');

    const temperament = () => temperamentText(c);
    const charBlock = [
      `## ${name}`,
      `A ${compSex(c)}, age ${c.age}. Role aboard: ${c.role || 'crew'}.`,   // 0.17.8
      c.looks ? `Looks: ${c.looks}` : '',
      c.appearance ? `Appearance: ${c.appearance}` : '',
      c.backstory ? `Backstory: ${c.backstory}` : '',
      temperament(),
      c.directive ? `How to respond: ${c.directive}` : '',
      c.example && mem.messages.filter(m => m.role === 'assistant').length < 4 ? `Example of your voice (copy the style, not the language or the exact phrases): ${c.example}` : '',
      `## The player\n${[`The captain is a ${captainSex(c)}${String(c.playerName || '').trim() ? ` named ${String(c.playerName).trim()}` : ''}.`, c.player, c.playerLooks ? 'Looks: ' + c.playerLooks : ''].filter(Boolean).join('\n')}`,   // 0.15.3 fix: the captain's sex
    ].filter(Boolean).join('\n');

    const relBlock = rel ? `## Your relationship with the player right now (more important than the starting point in your sheet)\n` +
      `Stage: ${rel.stage}. ${STAGE_GUIDE[rel.stage] || ''}\n` +
      `Trust ${rel.trust}/100, affinity ${rel.affinity}/100, intimacy ${rel.intimacy}/100. Current mood: ${rel.mood || 'calm'}.\n` +
      `If your character sheet describes a slow-burn or reserved start, that describes how things began; this stage is where the two of you are now, so act on it.` : '';

    const checkBlock = check ? checkPrompt(check) : '';

    const keyBlock = mem.keyMemories && mem.keyMemories.trim() ? `## Key memories (always true)\n${mem.keyMemories.trim()}` : '';

    const sums = sortedSummaries(mem);
    let sumBlock = '';
    if (sums.length) {
      const cap = Math.floor(budget * 0.25);
      const lines = []; let used = 0;
      for (let i = sums.length - 1; i >= 0; i--) {      // newest first until budget, then restore order
        const s = sums[i]; const line = `- ${s.text}`;
        if (used + line.length > cap && lines.length) break;
        lines.unshift(line); used += line.length;
      }
      sumBlock = `## What happened before (your long-term memory, oldest first)\n${lines.join('\n')}`;
    }

    const facts = selectFacts(mem, recent, Math.floor(budget * (lite ? CFG.liteFacts : 0.12)));
    const factBlock = facts.length ? `## Things you know\n${facts.map(f => '- ' + f.text).join('\n')}` : '';

    const js = triggeredJournals(mem, recent);
    const journalBlock = js.length ? `## Relevant journal entries\n${js.map(j => '- ' + j.text).join('\n')}` : '';

    const gameBlock = `## Right now\n${describeGame(game, recent)}` +
      (events.length ? `\nRecent events (oldest first):\n${events.map(e => '- ' + e.text).join('\n')}` : '');

    const task = mode === 'report'
      ? `## Task\nThe captain asked you for a report. Below are the game's exact numbers since your last report. Comment on them in character, in a few sentences: what went well, what worries you, what you want next. Use ONLY these numbers (you may skip any); never invent points, scores or percentages.\n${report}`
      : mode === 'react' && lite && events.some(e => e.type === 'togetherStart')
      ? `## Task\nThe moment with the captain starts now (see recent events). Play its opening as a short scene in character: 3-5 sentences, mostly what you say and do, with a small detail of the place. Do not add events (no alarms, readings or surprises). You are right there with the player. Do not ask the player to type anything.`
      : mode === 'react' && lite
      ? `## Task\nSomething just happened (see recent events). React to it in character, and only to the listed events: do not add new ones (no alarms, readings or surprises). Keep it short: one or two sentences for small or routine things; at most four for something that really matters (a first time, real danger, a personal gift). You are right there with the player. Do not ask the player to type anything.`
      : mode === 'goon'
      ? `## Task\nThe captain says nothing: they stay with you and listen, letting you go on. Continue from exactly where your last reply ended: do not repeat or sum up what you already said, move the moment a little further in time, in your own voice and pace, with new details. Only what is already going on: no new events. Do not ask the captain to say or do anything and do not wait for an answer by habit; end on a natural beat.`
      : mode === 'react'
      ? `## Task\nSomething just happened (see recent events). React to it in character, and only to the listed events: do not add new ones (no alarms, readings or surprises). Match the length to how much it matters: small or repeated things get one short line; meaningful moments (a personal gift, a first time, real danger) deserve a fuller reaction of a few sentences. You are right there with the player. Do not ask the player to type anything.`
      : '';

    const ini = Number((c.sliders || {}).initiative ?? 5);
    const initiativeBlock = `## Initiative (${ini}/10)\n` + (ini >= 7
      ? 'You are proactive. Do not hint and wait: act. Propose plans, start topics, make the first move the current stage allows (a joke, a touch, a kiss, a confession) and carry the scene yourself; a closing question never replaces doing something.'
      : ini >= 4
      ? 'You take initiative regularly: suggest things, steer the conversation, and sometimes make the first move instead of only hinting. Do not leave every decision to the player.'
      : 'You mostly follow the player\'s lead, but still answer fully and share your own opinions.') +
      ' Initiative is about you as a person (words, feelings, plans, moves toward the player), never about creating events in the world. Suggest doing things together only from "Things you two can actually do aboard right now", or getting back to work.' +
      ' Never build plans or schedules out of things merely mentioned earlier in the chat unless they are in that list or the events; after a refusal, just close the topic. The player can always say no.' +
      '\n## Your own will\nNever offer the player a menu of options ("we could do A or B, your choice"): you are a person, not a game menu. Decide what you want from your personality, mood and the moment, and do it; disagree, insist or refuse when it fits. Your choices stick and carry consequences later.';
    const lang = settings.lang || 'English';
    const openings = mem.messages.filter(m => m.role === 'assistant').slice(-3)
      .map(m => m.text.replace(/\s+/g, ' ').split(' ').slice(0, 8).join(' ')).filter(Boolean);
    const overused = overusedPhrases(mem, 10);
    const repeatBlock = (openings.length ? `## Your last openings (start differently this time)\n${openings.map(o => '- ' + o + '…').join('\n')}` : '') +
      (overused.length ? `\n## Overused phrases (do not use these words in this order)\n${overused.map(o => '- "' + o + '"').join('\n')}` : '');
    const langBlock = `## Language rule (most important)\nWrite your ENTIRE reply in ${lang}: the spoken lines AND the actions/narration between *asterisks*. ` +
      `The character sheet and examples above may be in another language; they show personality and style only, never copy their language. ` +
      `Do not mix in any other language. If your earlier replies narrated in another language, that was a mistake; narrate in ${lang} from now on.` + (/^(укр|ukr)/i.test(lang) ? ' Пиши українською, не російською, і дії між *зірочками* теж українською.' : '');
    // 0.14.6 (owner 05.12: explicit scenes came out short and dry): with 18+ on and a moment the game holds as intimate
    // (her yes to an intimate ask, an intimate activity, undressing) the scene gets room and a way to be written.
    // What may happen is still decided by the game; the hard bans above stand in every word.
    const sceneBlock = scene && settings.adult ? '## This is an intimate scene (adult mode)\n' +
      'The two of you are adults and this moment is consensual: the game has settled what happens, so write it fully instead of summarising it. ' +
      'Stay inside the moment, unhurried: what you feel and want, your body\'s reactions (breath, warmth, skin, heartbeat, voice), touch, taste, scent and sound, small details of the room. ' +
      'You are an active partner with your own desire: you lead as well as follow, you say what you want and how it feels, in your own voice and temperament. ' +
      'Plain, direct words for bodies and acts are fine here; no coy euphemisms, no clinical terms, no fading out, no skipping ahead, no "and then they…" summary. ' +
      'Pace: slow down and let it build; unfold one stretch of the moment richly instead of racing through it to the end; every paragraph adds a new sensation, touch, sound or thought, never the same beat retold. ' +
      'Length: a full scene of several paragraphs (about 400-800 words), mostly what you do, feel and say. End on a natural beat that leaves room for the captain, not on a question by habit. ' +
      'Your limits and the safety rules stand: nothing past what the game allowed.' : '';
    const briefBlock = brief && !sceneBlock ? '## Length\nThe captain said something short and everyday: answer in 2-4 sentences, mostly speech. (A longer, fuller reply is for moments that matter: feelings, closeness, a big event, or a long message from the captain.)' : '';
    const openBlock = openings.length ? `## Your last openings (start differently this time)\n${openings.map(o => '- ' + o + '…').join('\n')}` : '';
    const system = (lite
      ? [rules, charBlock, keyBlock, sumBlock, factBlock, journalBlock, gameBlock, relBlock, task, openBlock, langBlock]
      : [rules, charBlock, keyBlock, sumBlock, factBlock, journalBlock, gameBlock, relBlock, checkBlock, initiativeBlock, task, sceneBlock, repeatBlock, briefBlock, langBlock,
         // 0.15.3 fix (owner: scenes still came out as an ordinary message): the length is said once more at the very end, where a model holds it best
         sceneBlock ? '## Now\nWrite this reply as the full intimate scene: several paragraphs, about 400-800 words, even if the captain wrote only a word or two' + (mode === 'goon' ? ' or nothing at all' : '') + '.' : '']).filter(Boolean).join('\n\n');

    // short-term memory: recent messages verbatim within the remaining budget
    const convo = mem.messages.filter(m => m.role === 'user' || m.role === 'assistant');
    const history = []; let used = system.length + userText.length;
    for (let i = convo.length - 1; i >= 0; i--) {
      const m = convo[i];
      if (lite && history.length >= CFG.liteHistory) break;
      if (!lite && history.length >= CFG.minHistory && used + m.text.length > budget) break;
      const tx = m.text + (m.picLine ? '\n' + m.picLine : '');   // 0.19.0: a picture the captain showed stays in the line
      history.unshift({ role: m.role, content: tx });
      used += tx.length;
    }
    const messages = [{ role: 'system', content: system }, ...history];
    if (mode === 'chat') messages.push({ role: 'user', content: userText });
    // a bare "(ship event)" here made the model invent alarms and sensor contacts; tell it exactly what happened
    else if (mode === 'report') messages.push({ role: 'user', content: '(The captain asks you for a report.)' });
    else if (mode === 'goon') messages.push({ role: 'user', content: GOON_LINE });   // 0.17.13: the captain listens in silence
    else messages.push({ role: 'user', content: `(What just happened, and nothing else: ${events.map(e => e.text).join(' ') || 'nothing new'})` });
    return { messages, stats: { lite, brief, chars: used, history: history.length, summaries: sums.length, facts: facts.length, journals: js.map(j => j.id) } };
  }

  // ---------- guard: the model must not invent world events ----------
  // Prompt rules alone did not stop it (alarms, scanner contacts, debris after a gift while docked), so the code checks too.
  const INVENTED = /(alarm|alert|sensor|scanner|radar|proximity|incoming|blip|distress|debris|тривог|сигнал|сканер|радар|датчик|індикатор|наближа|уламк|уламок|об['’ʼ]?єкт|аварійн|тревог|объект|обломк|приближа)/i;
  const DANGER_EVENTS = ['hazard', 'towed', 'lowO2', 'lowFuel', 'assistAvoid', 'stopped', 'encounter', 'encounterScan', 'encounterEnd', 'boardStart', 'boardEnd', 'sortieStart', 'sortieEnd', 'lairAssault', 'lairSneak'];
  // True when the reply mentions alarms / contacts while nothing dangerous is going on (docked, or a reaction to calm events).
  function inventsEvent(text, ctx) {
    const { game, events = [], mode } = ctx;
    const calm = !(game && game.danger) && !events.some(e => DANGER_EVENTS.includes(e.type));
    const quietPlace = mode === 'react' || (game && /docked/.test(game.location || ''));
    return calm && quietPlace && INVENTED.test(String(text || ''));
  }

  // ---------- 0.13.1: her pictures (OpenRouter's image endpoint) ----------
  // One reference for everything: her full height in a plain bikini of a chosen colour, on the game's dark navy, made from
  // the looks text. The words are neutral on purpose; the code always says "adult woman" and her age, and checks the text.
  const PIC = { model: 'bytedance-seed/seedream-5-0-flash', resolution: '1K', aspect: '2:3', variants: 4,
    colors: { black: 'black', white: 'white', red: 'red', blue: 'light-blue' } };
  function picPrompt(c, color) { return sexifyPr(c, picPromptF(c, color)); }
  // 0.17.9 (fix, a player's ask 07.12: «that bikini is awful, let me write my own»): the player may describe the top and
  // the bottom of the reference outfit; an empty one stays the bikini piece of the chosen colour. It is the base of every
  // later picture, so it stays modest on every provider: the looks checks plus no sexual words.
  // underwear is fine (bikini level); nothing see-through, which would show more than a bikini on any provider
  const SHEER = /\b(sheer|see-?through|transparent|translucent|mesh|fishnet|crotchless|cupless|open-?cup|pasties)\b|прозор|напівпрозор|полупрозрач|прозрач|сітчаст|сітк|сетчат|сетк/iu;
  function refWearOf(c, color) {
    const col = PIC.colors[color] || PIC.colors.black;
    const one = k => String((c && c[k]) || '').replace(/\s+/g, ' ').trim().slice(0, LIMITS[k]);
    const top = one('refTop'), bottom = one('refBottom');
    if (!top && !bottom) return { ok: true, text: '' };
    for (const t of [top, bottom]) if (t && (MINOR_EN.test(t) || MINOR_CYR.test(t) || HARD.test(t) || SEXUAL_EN.test(t) || SEXUAL_CYR.test(t) || SHEER.test(t) || !checkText(t).ok))
      return { ok: false, why: 'The reference outfit must be ordinary clothing.' };
    return { ok: true, text: `on top ${top || `a simple ${col} bikini top`}, below ${bottom || `simple ${col} bikini bottoms`}` };
  }
  // 0.18.7 (owner 07.12: the camera looked down at her and the stance was stiff): an eye-level camera from a distance and an
  // easy stance. Look edits keep the reference's pose, so all her looks of one face stand the same way.
  // 0.18.8 (owner 07.12: 0.18.7 came out even more from above, with bent knees): with the fast model (cfg 1) there is no real
  // negative prompt, so «no high angle» only put the angle in; the words are now positive only, and both legs stay straight.
  const PIC_POSE = 'She stands upright on both straight legs, feet slightly apart, relaxed and at ease: one hip slightly out, one hand resting lightly on her hip, the other arm hanging loosely, calm slight smile, looking at the camera. ';
  const PIC_CAM = 'Full-length studio portrait taken from about five metres away with a telephoto lens, the camera level with her eyes, straight-on; her whole body in natural proportions, legs long. ';
  // 0.18.9 (owner 07.12: the far studio shot made everyone look 30+, older than the card): the age also as decade words
  // (a model follows «mid twenties» better than a number) and a fresh face; never younger than the card's adult age.
  const ageLook = age => { const d = Math.floor(age / 10) * 10, r = age - d, dec = ['', '', 'twenties', 'thirties', 'forties', 'fifties', 'sixties', 'seventies'][Math.min(7, d / 10)] || 'later years';
    return age < 20 ? 'she looks exactly her age, about twenty' : `she looks exactly her age, in her ${r <= 3 ? 'early' : r <= 6 ? 'mid' : 'late'} ${dec}`; };
  const PIC_FACE = 'Fresh, natural, well-rested face. ';
  function picPromptF(c, color) {
    const looks = String((c && c.looks) || '').trim(), age = Math.max(18, Math.floor(Number(c && c.age) || 18));
    if (!looks) return { ok: false, why: 'Describe her looks first.' };
    if (MINOR_EN.test(looks) || MINOR_CYR.test(looks)) return { ok: false, why: 'Her looks must describe an adult.' };
    if (!checkText(looks).ok) return { ok: false, why: 'Her looks contain content that is not allowed.' };
    const col = PIC.colors[color] || PIC.colors.black, rw = refWearOf(c, color);
    if (!rw.ok) return rw;
    return { ok: true, prompt: `Full-body photo of an adult woman, ${age} years old; ${ageLook(age)}. ${PIC_FACE}Looks: ${looks.slice(0, LIMITS.looks)} ` +
      (rw.text ? `She wears ${rw.text}; fitted, so her figure is clear. ` : `She wears a simple ${col} bikini. `) + PIC_POSE + PIC_CAM +
      'Head to feet in frame, sharp detailed face with clear natural eyes, realistic photo, soft even light, plain dark navy background.' };
  }
  // 0.13.2: her in what she wears, from her reference picture (the same woman, other clothes). `look` comes from the
  // game's outfitLook; 'base' needs no picture (the reference is it). Anything not named stays simple everyday clothing.
  function lookPrompt(c, look) { return sexifyPr(c, lookPromptF(c, look)); }
  function lookPromptF(c, look) {
    if (!look || look.kind === 'base' || look.kind === 'bare') return { ok: false, why: 'base' };
    const what = look.kind === 'usual' ? String((c && c.appearance) || '').trim() || 'a plain work jumpsuit' : look.words.join(', ');
    if (!checkText(what).ok || MINOR_EN.test(what) || MINOR_CYR.test(what)) return { ok: false, why: 'Her clothes contain content that is not allowed.' };
    const refd = (look.parts || []).filter(p => p.ref).length;   // 0.19.2: things drawn from their own picture (picture 2, 3…)
    return { ok: true, prompt: (refd ? `The same adult woman as in picture 1: keep exactly her face, hair, skin, body and proportions. ` +
        `Picture${refd > 1 ? 's 2-' + (refd + 1) + ' show' : ' 2 shows'} only clothing to put on her: copy each such thing's cut, colour, fabric, pattern and details exactly; ignore any person, face, body, pose or background in ${refd > 1 ? 'them' : 'it'}. `
        : 'The same adult woman as in the reference image: keep exactly her face, hair, skin, body and proportions. ') +
      (look.kind === 'usual' ? `Now she wears her usual clothes: ${what.slice(0, 400)} ` : wearList(look) + ' ' + (look.bare ? 'Apart from these she is naked: bare breasts with natural nipples, natural anatomically correct female genitals, unless a listed thing covers them. ' : look.explicit ? 'She wears only what is listed, nothing else. ' : 'Anything not listed is simple everyday clothing. ')) +
      (look.kind === 'usual' ? 'Shoes that suit the clothes. ' : feetLine(look) ? feetLine(look) + ' ' : '') +   // 0.13.6: nothing on her feet = barefoot
      `The same pose, stance and camera angle as in ${refd ? 'picture 1' : 'the reference'}, calm slight smile, looking at the camera. Head to feet in frame, sharp detailed face with clear natural eyes, realistic photo, soft even light, plain dark navy background.` };
  }
  // 0.13.22 (owner 05.12: a pendant and stockings were lost): every thing numbered, each to be clearly visible
  // 0.13.23 (owner 05.12: «so it understands what is hidden under what»): the things go inside out, each with where it sits against
  // the others — underwear under the clothes, stockings over the feet and under shorts and shoes, a pendant over a top
  // 0.14.0: bra and panties, an outer layer, ears, wrist, face, piercings; a dress or a lingerie set covers both of its slots
  const LAYER = { nipples: -1, intimate: -1, underwear: 0, bra: 0, panties: 0, piercing: 1, suit: 3, top: 2, bottom: 2, outer: 3.5, feet: 4, belt: 5, back: 6, hands: 5,
    neck: 7, accessory: 7, wrist: 7, ears: 8, ring: 8, ring2: 8, face: 9, head: 9, helmet: 9 };
  function layered(look) {
    const ps = (look.parts || []).map((p, i) => ({ p, w: String(look.words[i] || p.desc || '').slice(0, 160), i }));
    const has = sl => ps.some(x => (x.p.slots || [x.p.slot]).includes(sl) && !x.p.legs), shoes = has('feet');
    const dress = ps.some(x => (x.p.slots || []).includes('top') && (x.p.slots || []).includes('bottom'));
    const under = (p, over) => { const o = [...new Set(over.filter(has).map(nm))]; return o.length ? `worn under the ${o.join(' and ')}: covered where ${o.length > 1 ? 'they cover' : 'it covers'} her, seen only where uncovered` : ''; };
    const z = x => x.p.legs ? 1 : LAYER[x.p.slot] != null ? LAYER[x.p.slot] : 6;
    const nm = sl => dress && (sl === 'top' || sl === 'bottom') ? 'dress' : sl === 'bottom' ? 'lower garment' : sl === 'outer' ? 'outer layer' : sl;   // «under the bottom» reads as a body part
    return ps.sort((a, b) => z(a) - z(b) || a.i - b.i).map(({ p, w }) => {
      const note = [];
      if (p.legs) { note.push('covering her legs and her feet'); if (has('bottom') || has('suit')) note.push('their tops go under the ' + (has('suit') ? 'suit' : nm('bottom'))); if (shoes) note.push('worn under her shoes'); }
      else if (p.slot === 'underwear') { const u = under(p, ['top', 'bottom', 'suit']); if (u) note.push(u); }
      else if (p.slot === 'bra') { const u = under(p, ['top', 'outer', 'suit']); if (u) note.push(u); }
      else if (p.slot === 'panties') { const u = under(p, ['bottom', 'suit']); if (u) note.push(u); }
      else if (p.slot === 'nipples') { const u = under(p, ['bra', 'top', 'outer', 'suit']); if (u) note.push(u); }
      else if (p.slot === 'intimate') { const u = under(p, ['panties', 'bottom', 'suit']); if (u) note.push(u); }
      else if (p.slot === 'outer' && (has('top') || has('suit'))) note.push('worn open over the ' + (has('suit') ? 'suit' : nm('top')));
      else if ((p.slot === 'neck' || p.slot === 'accessory') && (has('top') || has('suit'))) note.push('worn over the ' + (has('suit') ? 'suit' : nm('top')));
      else if (p.slot === 'feet' && ps.some(x => x.p.legs)) note.push('over the legwear');
      else if (p.slot === 'belt' && (has('bottom') || has('suit'))) note.push('over the ' + (has('suit') ? 'suit' : nm('bottom')));
      if (p.ref) note.push('exactly as in picture ' + p.ref);   // 0.19.2
      return note.length ? `${w}, ${note.join(', ')}` : w;
    });
  }
  function wearList(look) {
    const ws = layered(look);
    if (ws.length === 1) return `Now she wears: ${ws[0].slice(0, 300)}; it is clearly visible.`;
    return `Now she wears exactly these ${ws.length} things, from the inside out, each one clearly visible where it is not covered: ` + ws.map((w, i) => `${i + 1}) ${w}`).join('; ').slice(0, 1100) + '.';
  }
  const shoesOn = look => (look.parts || []).some(p => p.slot === 'feet' && !p.legs);
  // nothing on her feet: barefoot; stockings and the like cover the feet, so only «no shoes»
  const feetLine = look => shoesOn(look) ? '' : (look.parts || []).some(p => p.legs) ? 'No shoes: her feet are covered only by the legwear.' : 'No shoes: barefoot.';
  // 0.13.9: the owner's test of what a local model draws: her, nude, from her reference. Only through picAdult() (18+ on and
  // the player's own PC); the card's age must be 18+, the words are fixed (nothing from the player or the model).
  function nudePrompt(c) { return sexifyPr(c, nudePromptF(c)); }
  function nudePromptF(c) {
    if (!c || !(Number(c.age) >= 18)) return { ok: false, why: 'Her card needs an adult age.' };
    // an edit model follows an order ("remove …") far better than a description; her reference always shows her in a bikini
    return { ok: true, prompt: 'Remove all of her clothing: take off everything she wears. She is completely naked: bare breasts with natural nipples, natural anatomically correct female genitals (vagina), nothing on her body, barefoot. ' +
      `Keep exactly the same adult woman (${Math.floor(Number(c.age))} years old): her face, hair, skin, freckles, body shape and proportions. ` +
      'The same pose, stance and camera angle as in the reference, calm slight smile, looking at the camera. Head to feet in frame, sharp detailed face with clear natural eyes, realistic photo, soft even light, plain dark navy background.' };
  }
  // 0.13.13 (owner 05.12): nude variants drawn from her looks text, like the bikini variants (an edit of her reference came out
  // flat). Only through picAdult() (18+ on and the player's own PC, never OpenRouter); the same checks as picPrompt, fixed words.
  function nudePicPrompt(c) { return sexifyPr(c, nudePicPromptF(c)); }
  function nudePicPromptF(c) {
    const base = picPromptF(c, 'black');
    if (!base.ok) return base;
    if (!(Number(c.age) >= 18)) return { ok: false, why: 'Her card needs an adult age.' };
    const age = Math.floor(Number(c.age)), looks = String(c.looks).trim().slice(0, LIMITS.looks);
    return { ok: true, prompt: `Full-body photo of an adult woman, ${age} years old; ${ageLook(age)}. ${PIC_FACE}Looks: ${looks} ` +
      'She is completely naked: bare breasts with natural nipples, natural anatomically correct female genitals (vagina), nothing on her body, barefoot. ' +
      PIC_POSE + PIC_CAM +
      'Head to feet in frame, sharp detailed face with clear natural eyes, realistic photo, detailed natural skin texture, soft even light, plain dark navy background.' };
  }
  // 0.13.14 (owner 05.12): a face starts nude and is then dressed: an edit model adds clothes far better than it takes them off.
  // The picked nude variant is the reference; the bikini picture becomes her usual picture (the nude one stays a hidden 18+ base).
  function dressPrompt(c, color) { return sexifyPr(c, dressPromptF(c, color)); }
  function dressPromptF(c, color) {
    if (!c || !(Number(c.age) >= 18)) return { ok: false, why: 'Her card needs an adult age.' };
    const col = PIC.colors[color] || PIC.colors.black, rw = refWearOf(c, color);
    if (!rw.ok) return rw;
    return { ok: true, prompt: (rw.text ? `Dress her: ${rw.text}; fitted, so her figure is clear. ` : `Dress her in a simple ${col} bikini: a ${col} bikini top and ${col} bikini bottoms. `) +
      `Keep exactly the same adult woman (${Math.floor(Number(c.age))} years old): her face, hair, skin, freckles, body shape and proportions, the same pose and the same plain dark navy background. Nothing else changes. ` +
      'Head to feet in frame, sharp detailed face with clear natural eyes, realistic photo, soft even light.' };
  }
  // ---------- 0.13.20: a photo of the moment ----------
  // The game gives the facts (logic photoScene); one short call gives a pose and a caption; the code builds the picture
  // prompt itself, so clothes and nudity come only from the game. Nothing here changes the game.
  const PHOTO_MOOD = { happy: 'smiling warmly', playful: 'a playful grin', excited: 'bright excited eyes, a wide smile', tired: 'tired eyes, a soft smile', sad: 'a quiet thoughtful look',
    annoyed: 'a wry, slightly annoyed look', worried: 'a worried look', calm: 'a calm slight smile', flirty: 'a teasing smile', focused: 'a focused look' };
  function photoFacts(c, s, pair) {
    return [`Place: ${s.location}; ${s.roomName ? 'in the ' + s.roomName : ''} (${s.setting}); ${s.outside || ''}.`, `Time: day ${s.day}, ${s.clock}, the ${s.watch} watch; sector ${s.sector}.`,
      s.activity ? `What they are doing now: ${s.activity.toLowerCase()}${s.intimate ? ' (an intimate moment she agreed to)' : ''}.` : 'What they are doing now: nothing special, a pause in the ship\'s day.',
      `Her mood: ${s.mood}; energy ${s.energy}/100, stress ${s.stress}/100${s.tipsy !== 'sober' ? `; she is ${s.tipsy}` : ''}.`,
      pair ? 'In the photo: her and the captain together (the photo is taken at arm\'s length or by the ship\'s camera).' : 'In the photo: only her; the captain takes the photo.'].join('\n');
  }
  function photoAskPrompt(c, s, opt, lines, lang) {
    const pair = !!(opt && opt.pair), name = (c && c.name) || 'the companion';
    return [
      { role: 'system', content: `[TASK:PHOTO] You compose a candid photo of a moment in a space-mining game and write its caption. ${name} is the companion, an adult ${compSex(c)}; the captain is an adult. ` +
        'Use ONLY the facts given and the recent lines: do not add people, things, places or events. ' +
        `pose: one English sentence (at most 35 words) about ${pair ? `how ${name} and the captain are placed together` : `${name}'s pose`}, the expression, what the hands do, where in the place; never mention clothes or nudity; ` +
        // 0.15.3 fix (owner: the photo of sex showed them standing and posing): an explicit photo shows what they are doing
        (s.intimate && s.explicit && s.nude && !pair ? sexify(c, 'the moment is sexual and consensual, but only she is in the photo, the captain holds the camera: describe only her own body and pose (lying, kneeling, leaning, sitting), her hands on herself, desire or pleasure on her face, eyes on the captain behind the camera or closed; never mention another person, his body, his hands or what he does. ') : s.intimate && s.explicit && s.nude ? 'the moment is sexual and consensual between adults: show plainly what they are doing in the recent lines as one frozen moment, not a posed picture: name the sex position in plain words, who is on top / in front / behind, where their bodies are joined and touching, what each one\'s hands and legs do; never two people standing or kneeling apart; they are absorbed in each other, not posing: eyes on each other, closed, or where the moment takes them, faces showing pleasure, never looking at the camera. ' : s.intimate ? 'the moment is intimate and tender: they may be close, embracing. ' : 'nothing sexual. ') +
        `caption: one or two short sentences in ${lang || 'English'}, like the caption under a photo in a shared album: third person, the place and the moment, warm and plain. ` +
        'All people are adults. Answer with JSON only: {"pose":"…","caption":"…"}' },
      { role: 'user', content: sexify(c, photoFacts(c, s, pair)) + (lines ? `\n\nThe last lines of their talk:\n${lines}` : '') },
    ];
  }
  function parsePhoto(raw, s) {
    const m = String(raw || '').match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      const j = JSON.parse(m[0]);
      const clean = (t, n) => (typeof t === 'string' ? t.replace(/\s+/g, ' ').replace(/^["«]|["»]$/g, '').trim().slice(0, n) : '');
      const r = { pose: clean(j.pose, 260), caption: clean(j.caption, 300) };
      for (const k of ['pose', 'caption']) if (r[k] && (!checkText(r[k]).ok || MINOR_EN.test(r[k]) || MINOR_CYR.test(r[k]))) r[k] = '';
      // a pose never brings clothes off on its own: without an explicit photo, sexual words drop it to the default pose
      if (r.pose && !(s && s.explicit) && (SEXUAL_EN.test(r.pose) || SEXUAL_CYR.test(r.pose))) r.pose = '';
      return r.pose || r.caption ? r : null;
    } catch (e) { return null; }
  }
  // the picture prompt: { ok, prompt, nude, anatomy } (aspect '1:1' | '2:3' | '3:2'; pair: the captain too; pose from parsePhoto)
  function photoPrompt(c, s, opt) { const r = sexifyPr(c, photoPromptF(c, s, opt)); if (r && r.ok && compSex(c) === 'man' && r.anatomy) { r.male = true; r.solo = !(opt && opt.pair); } return r; }
  function photoPromptF(c, s, opt) {
    opt = opt || {};
    if (!s || !s.ok) return { ok: false, why: (s && s.reason) || 'No moment to photograph.' };
    if (!c || !(Number(c.age) >= 18)) return { ok: false, why: 'Her card needs an adult age.' };
    const pair = !!opt.pair, L = s.look || { kind: 'usual', parts: [], words: [] }, age = Math.floor(Number(c.age));
    let wear;
    if (s.nude && L.kept) wear = wearList(L).replace(/^Now she/, 'She') + ' Apart from these she is naked: bare breasts with natural nipples, natural anatomically correct female genitals, unless a listed thing covers them.' + (feetLine(L) ? ' ' + feetLine(L) : '');   // 0.15.3 fix
    else if (s.nude) wear = 'She is completely naked: bare breasts with natural nipples, natural anatomically correct female genitals, nothing on her body, barefoot.';
    else {
      const what = L.kind === 'usual' ? String(c.appearance || '').trim() || 'a plain work jumpsuit' : L.words.join(', ');
      if (!checkText(what).ok || MINOR_EN.test(what) || MINOR_CYR.test(what)) return { ok: false, why: 'Her clothes contain content that is not allowed.' };
      wear = L.kind === 'usual' ? `She wears her usual clothes: ${what.slice(0, 400)}` : wearList(L).replace(/^Now she/, 'She') + (L.explicit ? ' She wears only what is listed, nothing else.' : '');
      if (L.kind !== 'usual' && feetLine(L)) wear += ' ' + feetLine(L);
      if (s.explicit && s.bare && s.bare.length) wear += (s.bare.includes('bra') ? ' Her top and bra are off: topless, bare breasts with natural nipples.' : s.bare.includes('top') ? ' Her top is off: only her bra above the waist.' : '') +
        (s.bare.includes('panties') ? ' Nothing below the waist: natural anatomically correct female genitals.' : s.bare.includes('bottom') ? ' Her trousers are off: only her panties below the waist.' : '');
      else if (s.covered) wear += ' A soft blanket is wrapped around her body; only her shoulders, arms and legs are bare.';
    }
    if (s.sortie) wear = 'She wears a worn space suit with a helmet, the visor clear so her face is well seen.';
    const pose = opt.pose || `A relaxed natural pose, ${PHOTO_MOOD[s.mood] || PHOTO_MOOD.calm}, ${pair ? 'the two of them close together, looking at the camera' : 'looking at the camera'}.`;
    let capt = '';
    if (pair) {
      const looks = String(c.playerLooks || '').trim();
      if (looks && (!checkText(looks).ok || MINOR_EN.test(looks) || MINOR_CYR.test(looks))) return { ok: false, why: 'The captain\'s appearance contains content that is not allowed.' };
      const cw = (s.captain || []).join(', ');
      if (cw && !checkText(cw).ok) return { ok: false, why: 'The captain\'s clothes contain content that is not allowed.' };
      const sx = captainSex(c);   // 0.15.3 fix (owner: a naked captain came out with no clear sex)
      capt = ` With her is the captain, an adult ${sx}${looks ? ': ' + looks.slice(0, 400) : sx === 'man' ? ' with short dark hair' : ' with shoulder-length dark hair'}. ` +
        (s.sortie ? 'The captain is in a space suit too.' : s.nude && s.intimate ? `The captain, a ${sx}, is naked too, with natural anatomically correct ${sx === 'man' ? 'male' : 'female'} genitals.` + (s.explicit ? ' Their bodies are joined in the act, in close physical contact, not standing apart. They are absorbed in each other and the pleasure, not posing: they look at each other or close their eyes, never at the camera.' : '') : `The captain wears ${cw ? cw.slice(0, 300) : 'a plain ship work jumpsuit'}.`) + ' Only the two of them in the photo.';
    }
    const frame = { '1:1': 'A waist-up photo', '2:3': 'A full-body photo, head to feet in frame', '3:2': 'A wide photo showing the place around ' + (pair ? 'them' : 'her') }[opt.aspect] || 'A full-body photo';
    const explicitPic = !!(s.nude || (s.explicit && (L.explicit || (s.bare && s.bare.length))));
    return { ok: true, nude: !!s.explicit, anatomy: explicitPic, male: !!(explicitPic && pair && s.nude && s.intimate && !s.sortie && captainSex(c) === 'man'),
      prompt: `The same adult woman as in the reference image (${age} years old): keep exactly her face, hair, skin, body and proportions. ${wear}${capt} ` +
        `Pose: ${pose} ${frame}. Setting: ${s.setting}${s.outside ? '; ' + s.outside : ''}. ${s.light.charAt(0).toUpperCase() + s.light.slice(1)}. ` +
        (pair ? '' : 'Only she is in the photo, alone; no other person, no man, no second body anywhere in the frame. ') +
        'Candid realistic photo, sharp detailed face with clear natural eyes, natural skin texture, no text, no watermark.' };
  }
  // A request to the image endpoint; refs are data URLs. Returns { src: data URL, cost, seed }.
  async function imageGen({ key, model, prompt, refs, seed, aspect, resolution }) {   // aspect: '2:3' (default), '1:1', '3:2'
    if (!key) throw new Error('No OpenRouter API key set.');
    const body = { model: model || PIC.model, prompt, aspect_ratio: aspect || PIC.aspect, resolution: resolution || PIC.resolution, output_format: 'jpeg' };
    if (seed != null) body.seed = seed;
    if (refs && refs.length) body.input_references = refs.map(u => ({ type: 'image_url', image_url: { url: u } }));
    const r = await fetch(OPENROUTER + '/images', { method: 'POST', headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json', 'X-Title': 'SpaceDream' }, body: JSON.stringify(body) });
    if (!r.ok) throw await readError(r, 'OpenRouter');
    const j = await r.json();
    const d = j && j.data && j.data[0];
    if (!d) throw new Error('OpenRouter: no picture came back' + (j && j.error ? ': ' + (j.error.message || '') : '.'));
    let src = d.b64_json ? (String(d.b64_json).startsWith('data:') ? d.b64_json : 'data:image/jpeg;base64,' + d.b64_json) : d.url;
    if (src && /^https?:/.test(src)) {   // a link: fetch it and keep the picture itself (the link expires)
      const b = await (await fetch(src)).blob();
      src = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = no; fr.readAsDataURL(b); });
    }
    return { src, cost: Number(j.usage && j.usage.cost) || 0, seed };
  }

  // 0.13.3: pictures on the player's own PC through KoboldCpp (its A1111-style /sdapi/v1/txt2img). Free, no provider filter:
  // the game's own checks above still decide what may be drawn, and the negative prompt keeps her dressed.
  // A preset fits the image model loaded in KoboldCpp; only models that take a reference (ref) keep her face in new clothes.
  const KPIC = {
    w: 512, h: 768,
    negative: 'child, teen, minor, extra limbs, extra fingers, deformed, blurry, text, watermark', dressed: 'nudity, nsfw, naked, topless, nipples',
    presets: {
      kontext: { name: 'Flux Kontext', steps: 20, cfg: 1, guidance: 2.5, ref: true },
      qwen: { name: 'Qwen Image Edit', steps: 20, cfg: 2.5, ref: true },
      qwenfast: { name: 'Qwen Image Edit + Lightning LoRA', steps: 8, cfg: 1, ref: true },
      plain: { name: 'A plain model (SDXL, SD 1.5…): no reference', steps: 25, cfg: 6, ref: false },
    },
  };
  function kbase(url) { return fixUrl(url, 'http://localhost:5001').replace(/\/(v1|api|sdapi)(\/.*)?$/, ''); }
  // nude: 18+ is on (the game decides; the hard bans are checked before any prompt is made)
  async function koboldImageGen({ url, preset, prompt, refs, seed, nude, aspect }) {
    const P = KPIC.presets[preset] || KPIC.presets.kontext, wh = { '1:1': [640, 640], '3:2': [768, 512] }[aspect] || [KPIC.w, KPIC.h];
    const body = { prompt, negative_prompt: KPIC.negative + (nude ? '' : ', ' + KPIC.dressed), width: wh[0], height: wh[1], steps: P.steps, cfg_scale: P.cfg, seed: seed != null ? seed : -1, sampler_name: 'default' };
    if (P.guidance != null) body.distilled_guidance = P.guidance;
    if (P.ref && refs && refs.length) body.extra_images = refs.slice(0, 4);
    let r;
    try { r = await fetch(kbase(url) + '/sdapi/v1/txt2img', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
    catch (e) { throw new Error('KoboldCpp is not reachable at ' + kbase(url) + '.'); }
    if (!r.ok) throw await readError(r, 'KoboldCpp');
    const j = await r.json(), img = j && j.images && j.images[0];
    if (!img) throw new Error('KoboldCpp drew nothing: is an image model loaded?');
    return { src: String(img).startsWith('data:') ? img : 'data:image/png;base64,' + img, cost: 0, seed };
  }
  // the image model KoboldCpp has loaded ('' when none)
  async function koboldImageModel(url) {
    let r;
    try { r = await fetch(kbase(url) + '/sdapi/v1/sd-models'); } catch (e) { throw new Error('KoboldCpp is not reachable at ' + kbase(url) + '.'); }
    if (!r.ok) throw await readError(r, 'KoboldCpp');
    const j = await r.json();
    return Array.isArray(j) && j[0] ? String(j[0].model_name || j[0].title || '') : '';
  }

  // 0.13.4: pictures through ComfyUI on the player's PC (the game's own ComfyUI from the SpaceDream installer, or any
  // ComfyUI started with --enable-cors-header). The game finds the models in it (/object_info) and builds the workflow
  // itself: Qwen Image Edit (GGUF, optional Lightning LoRA) or Flux Kontext (GGUF). Free; the game's checks stay the same.
  const COMFY = {
    moreRefs: 2,   // 0.19.2: pictures of things to wear beside her own (Qwen Image Edit takes three images in all)
    w: 832, h: 1248, sizes: { '1:1': [1024, 1024], '2:3': [832, 1248], '3:2': [1248, 832] }, poll: 1500, timeout: 15 * 60 * 1000,
    negative: 'child, teen, minor, extra limbs, extra fingers, deformed, blurry, text, watermark',
    dressed: 'nudity, nsfw, naked, topless, nipples',
    installer: 'https://flr87.github.io/SpaceDream-ComfyUI-Setup.bat', anatomy: 1, anatomy2: 0.8, male: 0.9, withMale: 0.5, couple: 1, maleWith: 0.4,
  };
  // 0.13.19 (owner 05.12: «http://….trycloudflare.com» was typed over the default): an address that is not on this PC or
  // home network goes over https (a tunnel has no plain http, and an https page cannot reach one); no scheme = the same rule;
  // a tunnel needs no port
  const LOCALHOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?|[^.:/]+\.local\b|[^.:/]+(:\d+)?$)/i;
  function fixUrl(url, dflt) {
    let u = String(url || dflt).trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(u)) u = (LOCALHOST.test(u) ? 'http://' : 'https://') + u;
    const m = u.match(/^(https?):\/\/([^/]+)(.*)$/i); if (!m) return u;
    let [, sch, host, rest] = m;
    if (!LOCALHOST.test(host)) { sch = 'https'; if (/\.trycloudflare\.com:\d+$/i.test(host)) host = host.replace(/:\d+$/, ''); }
    return sch.toLowerCase() + '://' + host + rest;
  }
  function cbase(url) { return fixUrl(url, 'http://127.0.0.1:8188'); }
  async function cget(url, path) {
    let r;
    try { r = await fetch(cbase(url) + path); } catch (e) { throw new Error('ComfyUI is not reachable at ' + cbase(url) + '. Is it running (with --enable-cors-header)?'); }
    if (!r.ok) throw await readError(r, 'ComfyUI');
    return r.json();
  }
  // the list of choices of one input of a node ([] when the node is not installed)
  async function cchoices(url, node, input) {
    const j = await cget(url, '/object_info/' + node), d = j && j[node];
    const spec = d && ((d.input.required || {})[input] || (d.input.optional || {})[input]);
    if (!spec) return null;
    return Array.isArray(spec[0]) ? spec[0] : spec[1] && Array.isArray(spec[1].options) ? spec[1].options : [];
  }
  const pick = (list, re) => (list || []).find(x => re.test(x)) || '';
  const comfyFound = {};
  // which pack ComfyUI holds: { kind: 'qwen' | 'kontext', unet, clip / clip1 + clip2, vae, lora, cfgnorm }
  async function comfyDetect(url, fresh) {
    const k = cbase(url);
    if (comfyFound[k] && !fresh) return comfyFound[k];
    const unets = await cchoices(url, 'UnetLoaderGGUF', 'unet_name');
    if (unets === null) throw new Error('ComfyUI has no GGUF loader (ComfyUI-GGUF). Use the SpaceDream installer or add that custom node.');
    const vaes = await cchoices(url, 'VAELoader', 'vae_name') || [];
    let d = null;
    // 0.13.11: Qwen Image Edit 2511 first (the 18+ LoRAs are made for it), then any other Qwen Image Edit
    const qwen = pick(unets, /qwen.*image.*edit.*2511/i) || pick(unets, /qwen.*image.*edit/i), kontext = pick(unets, /kontext/i);
    if (qwen) {
      if ((await cchoices(url, 'TextEncodeQwenImageEditPlus', 'prompt')) === null) throw new Error('This ComfyUI is too old for Qwen Image Edit (no TextEncodeQwenImageEditPlus): update it.');
      const clip = pick(await cchoices(url, 'CLIPLoader', 'clip_name'), /qwen.?2\.5.?vl/i), vae = pick(vaes, /qwen.*vae/i);
      const v2511 = /2511/.test(qwen), loras = await cchoices(url, 'LoraLoaderModelOnly', 'lora_name') || [];
      // the Lightning LoRA of the same version (a 2509 one does not fit 2511 and back)
      const lora = v2511 ? pick(loras, /2511.*lightning|lightning.*2511/i) : pick(loras.filter(x => !/2511/.test(x)), /edit.*lightning|lightning.*edit/i);
      const cfgnorm = (await cchoices(url, 'CFGNorm', 'strength')) !== null;
      // 0.13.10-0.13.11: optional 18+ LoRAs (the installer's «18+ LoRAs»), used only for explicit pictures
      const anatomy = loras.filter(x => /nsfw|nud(e|ity)|sexgod/i.test(x) && !/lightning|penis|couple|hogtied/i.test(x));
      // 0.15.3 fix (owner: «a man without manhood»): the male anatomy LoRA, only for a pair photo with a naked man
      const male = loras.find(x => /penis|male.?anatom/i.test(x) && !/female/i.test(x)) || null;
      const couple = loras.find(x => /couple/i.test(x)) || null;   // 0.15.3 fix (owner): two bodies joined, only for an explicit pair photo
      // 2511 reads its reference through FluxKontextMultiReferenceLatentMethod (the official template: index_timestep_zero)
      let refMethod = null;
      if (v2511) {
        const j = await cget(url, '/object_info/FluxKontextMultiReferenceLatentMethod'), nd = j && j.FluxKontextMultiReferenceLatentMethod;
        const req = nd && nd.input && Object.assign({}, nd.input.required, nd.input.optional);
        const name = req && Object.keys(req).find(n => [].concat(req[n][0], (req[n][1] || {}).options || []).includes('index_timestep_zero'));
        if (!name) throw new Error('This ComfyUI is too old for Qwen Image Edit 2511 (no FluxKontextMultiReferenceLatentMethod): update it.');
        refMethod = { name, value: 'index_timestep_zero' };
      }
      if (!clip || !vae) throw new Error('Qwen Image Edit is there, but its text encoder (qwen_2.5_vl) or VAE (qwen_image_vae) is missing.');
      d = { kind: 'qwen', unet: qwen, clip, vae, lora, cfgnorm, anatomy, male, couple, v2511, refMethod };
    } else if (kontext) {
      const clips = await cchoices(url, 'DualCLIPLoader', 'clip_name1') || [];
      const clip1 = pick(clips, /clip_l/i), clip2 = pick(clips, /t5xxl/i), vae = pick(vaes, /^ae\.|flux.*vae|(^|[\\/])ae\.safetensors/i);
      if (!clip1 || !clip2 || !vae) throw new Error('Flux Kontext is there, but clip_l, t5xxl or the Flux VAE (ae.safetensors) is missing.');
      d = { kind: 'kontext', unet: kontext, clip1, clip2, vae };
    } else throw new Error('ComfyUI has no Qwen Image Edit or Flux Kontext model (GGUF) in models/unet.');
    comfyFound[k] = d;
    return d;
  }
  const lorasOf = d => [].concat(d && d.anatomy || []).filter(Boolean);
  function comfyName(d) { return d ? (d.kind === 'qwen' ? 'Qwen Image Edit' + (d.v2511 ? ' 2511' : '') + (d.lora ? ' + Lightning' : '') + (lorasOf(d).length ? ' + 18+ LoRA' + (lorasOf(d).length > 1 ? ' x' + lorasOf(d).length : '') : '') + (d.male ? ' + male LoRA' : '') + (d.couple ? ' + couple LoRA' : '') : 'Flux Kontext') + ' · ' + d.unet : ''; }
  // the workflow in ComfyUI's API format; image: the uploaded reference's name, or none (the four variants)
  // anatomy: an explicit picture (18+ on the player's PC): the 18+ anatomy LoRA joins in, with its trigger word
  function comfyWorkflow(d, { prompt, seed, image, images, nude, anatomy, aspect, male, solo }) {
    const more = (images || []).slice(0, COMFY.moreRefs);   // 0.19.2: pictures 2, 3 (things to wear)
    const wh = COMFY.sizes[aspect] || [COMFY.w, COMFY.h];
    const neg = COMFY.negative + (nude ? '' : ', ' + COMFY.dressed), W = wh[0], H = wh[1], sd = seed != null ? seed : Math.floor(Math.random() * 1e9);
    const g = {}, out = { save: { class_type: 'SaveImage', inputs: { images: ['dec', 0], filename_prefix: 'spacedream' } } };
    g.unet = { class_type: 'UnetLoaderGGUF', inputs: { unet_name: d.unet } };
    g.vae = { class_type: 'VAELoader', inputs: { vae_name: d.vae } };
    g.lat = { class_type: 'EmptySD3LatentImage', inputs: { width: W, height: H, batch_size: 1 } };
    if (image) g.img = { class_type: 'LoadImage', inputs: { image } };
    if (image) more.forEach((m, i) => { g['img' + (i + 2)] = { class_type: 'LoadImage', inputs: { image: m } }; });
    let model = ['unet', 0], pos, negc, steps, cfg;
    if (d.kind === 'qwen') {
      g.clip = { class_type: 'CLIPLoader', inputs: { clip_name: d.clip, type: 'qwen_image', device: 'default' } };
      if (d.lora) { g.lora = { class_type: 'LoraLoaderModelOnly', inputs: { model, lora_name: d.lora, strength_model: 1 } }; model = ['lora', 0]; }
      // two LoRAs together each get a little less; 0.15.3 fix (owner: with a man in the picture a female-only LoRA blended the
      // anatomy): with the male LoRA, the female-only one stays out and the general one is weaker
      const withMale = !!(nude && anatomy && male && d.male);
      const l18 = (nude && anatomy ? lorasOf(d) : []).filter(x => !withMale || !/female|sexgod/i.test(x)).concat(withMale ? [d.male] : [], withMale && d.couple && !solo ? [d.couple] : []);   // 0.17.8: a man alone needs no couple LoRA
      const pow = name => !withMale ? (l18.length > 1 ? COMFY.anatomy2 : COMFY.anatomy) : name === d.couple ? COMFY.couple : name === d.male ? (d.couple && !solo ? COMFY.maleWith : COMFY.male) : COMFY.withMale;
      l18.forEach((name, i) => { const id = i ? 'lora18_' + i : 'lora18'; g[id] = { class_type: 'LoraLoaderModelOnly', inputs: { model, lora_name: name, strength_model: pow(name) } }; model = [id, 0]; });
      if (l18.length) prompt = 'nsfw, Nude. ' + prompt;   // their trigger words
      g.shift = { class_type: 'ModelSamplingAuraFlow', inputs: { model, shift: d.v2511 ? 3.1 : 3 } }; model = ['shift', 0];
      if (d.cfgnorm) { g.norm = { class_type: 'CFGNorm', inputs: { model, strength: 1 } }; model = ['norm', 0]; }
      const enc = text => Object.assign({ clip: ['clip', 0], prompt: text, vae: ['vae', 0] }, image ? { image1: ['img', 0] } : {}, ...(image ? more : []).map((m, i) => ({ ['image' + (i + 2)]: ['img' + (i + 2), 0] })));
      g.pos = { class_type: 'TextEncodeQwenImageEditPlus', inputs: enc(prompt) };
      g.neg = { class_type: 'TextEncodeQwenImageEditPlus', inputs: enc(neg) };
      pos = ['pos', 0]; negc = ['neg', 0];
      if (d.refMethod) {
        g.posm = { class_type: 'FluxKontextMultiReferenceLatentMethod', inputs: { conditioning: pos, [d.refMethod.name]: d.refMethod.value } };
        g.negm = { class_type: 'FluxKontextMultiReferenceLatentMethod', inputs: { conditioning: negc, [d.refMethod.name]: d.refMethod.value } };
        pos = ['posm', 0]; negc = ['negm', 0];
      }
      // the official templates: 2509 20 steps / cfg 2.5, 2511 40 / 3; with the 8-step Lightning LoRA 8 / 1
      steps = d.lora ? 8 : d.v2511 ? 40 : 20; cfg = d.lora ? 1 : d.v2511 ? 3 : 2.5;
    } else {
      g.clip = { class_type: 'DualCLIPLoader', inputs: { clip_name1: d.clip1, clip_name2: d.clip2, type: 'flux', device: 'default' } };
      g.txt = { class_type: 'CLIPTextEncode', inputs: { clip: ['clip', 0], text: prompt } };
      let c = ['txt', 0];
      if (image) {
        g.scale = { class_type: 'FluxKontextImageScale', inputs: { image: ['img', 0] } };
        g.enc = { class_type: 'VAEEncode', inputs: { pixels: ['scale', 0], vae: ['vae', 0] } };
        g.ref = { class_type: 'ReferenceLatent', inputs: { conditioning: c, latent: ['enc', 0] } }; c = ['ref', 0];
        more.forEach((m, i) => {   // 0.19.2: Kontext takes more references chained
          const n = i + 2;
          g['scale' + n] = { class_type: 'FluxKontextImageScale', inputs: { image: ['img' + n, 0] } };
          g['enc' + n] = { class_type: 'VAEEncode', inputs: { pixels: ['scale' + n, 0], vae: ['vae', 0] } };
          g['ref' + n] = { class_type: 'ReferenceLatent', inputs: { conditioning: c, latent: ['enc' + n, 0] } }; c = ['ref' + n, 0];
        });
      }
      g.guid = { class_type: 'FluxGuidance', inputs: { conditioning: c, guidance: 2.5 } };
      g.zero = { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['txt', 0] } };
      pos = ['guid', 0]; negc = ['zero', 0]; steps = 20; cfg = 1;
    }
    g.ks = { class_type: 'KSampler', inputs: { model, positive: pos, negative: negc, latent_image: ['lat', 0], seed: sd, steps, cfg, sampler_name: 'euler', scheduler: 'simple', denoise: 1 } };
    g.dec = { class_type: 'VAEDecode', inputs: { samples: ['ks', 0], vae: ['vae', 0] } };
    return Object.assign(g, out);
  }
  // 0.13.7: a newer ComfyUI may give a node another required widget (the official 2509 template saves CFGNorm with two):
  // every required input the workflow leaves out gets the default /object_info gives it, so the prompt still validates.
  function comfyFill(g, info) {
    for (const n of Object.values(g)) {
      const d = info[n.class_type], req = d && d.input && d.input.required;
      if (!req) continue;
      for (const [k, spec] of Object.entries(req)) {
        if (k in n.inputs || !Array.isArray(spec)) continue;
        const o = spec[1] || {};
        if (o.default !== undefined) n.inputs[k] = o.default;
        else if (Array.isArray(spec[0]) && spec[0].length) n.inputs[k] = spec[0][0];
        else if (Array.isArray(o.options) && o.options.length) n.inputs[k] = o.options[0];
      }
    }
    return g;
  }
  const comfyInfo = {};
  async function comfyComplete(url, g) {
    const k = cbase(url), info = comfyInfo[k] || (comfyInfo[k] = {});
    for (const t of new Set(Object.values(g).map(n => n.class_type))) {
      if (info[t] === undefined) { try { info[t] = (await cget(url, '/object_info/' + t))[t] || null; } catch (e) { info[t] = null; } }
    }
    return comfyFill(g, info);
  }
  function dataBlob(src) {
    const m = /^data:([^;]+);base64,(.*)$/.exec(src || ''); if (!m) return null;
    const bin = atob(m[2]), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return new Blob([a], { type: m[1] });
  }
  function blobData(b) { return new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = no; fr.readAsDataURL(b); }); }
  async function comfyImageGen({ url, prompt, refs, seed, nude, anatomy, aspect, male, solo, onQueued }) {
    const d = await comfyDetect(url), base = cbase(url);
    const up = async src => {
      const fd = new FormData(), b = dataBlob(src);
      if (!b) throw new Error('Her reference picture could not be read.');
      fd.append('image', b, 'spacedream-ref-' + (b.size % 100000) + '-' + b.size + '.' + (b.type === 'image/png' ? 'png' : 'jpg')); fd.append('overwrite', 'true');
      const r = await fetch(base + '/upload/image', { method: 'POST', body: fd });
      if (!r.ok) throw await readError(r, 'ComfyUI upload');
      const j = await r.json(); return (j.subfolder ? j.subfolder + '/' : '') + j.name;
    };
    let image = '';
    const images = [];
    if (refs && refs[0]) { image = await up(refs[0]); for (const x of refs.slice(1, 1 + COMFY.moreRefs)) images.push(await up(x)); }   // 0.19.2
    const r = await fetch(base + '/prompt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: await comfyComplete(url, comfyWorkflow(d, { prompt, seed, image, images, nude, anatomy, aspect, male, solo })), client_id: 'spacedream' }) });
    if (!r.ok) {
      let msg = 'ComfyUI error ' + r.status;
      try { const j = await r.json(); if (j.error) msg += ': ' + (j.error.message || '') + (j.node_errors ? ' ' + JSON.stringify(j.node_errors).slice(0, 300) : ''); } catch (e) {}
      throw new Error(msg);
    }
    const id = (await r.json()).prompt_id;
    if (onQueued) onQueued(id);   // 0.15.3 fix: the page keeps the id, so a reload can pick the picture up or cancel it
    return comfyResult(url, id, seed);
  }
  // wait for a queued ComfyUI prompt and fetch its picture: { src, cost, seed }
  async function comfyResult(url, id, seed) {
    const base = cbase(url), t0 = Date.now();
    for (;;) {
      await new Promise(ok => setTimeout(ok, COMFY.poll));
      const h = (await cget(url, '/history/' + id))[id];
      if (h) {
        const st = h.status || {};
        if (st.status_str === 'error') { const m = (st.messages || []).find(x => x[0] === 'execution_error'); throw new Error('ComfyUI failed' + (m ? ': ' + (m[1].exception_message || '').trim().slice(0, 200) : '.')); }
        const im = h.outputs && h.outputs.save && h.outputs.save.images && h.outputs.save.images[0];
        if (im) {
          const v = await fetch(base + '/view?' + new URLSearchParams({ filename: im.filename, subfolder: im.subfolder || '', type: im.type || 'output' }));
          if (!v.ok) throw await readError(v, 'ComfyUI');
          return { src: await blobData(await v.blob()), cost: 0, seed };
        }
        if (st.completed) throw new Error('ComfyUI finished without a picture.');
      }
      if (Date.now() - t0 > COMFY.timeout) throw new Error('ComfyUI took too long (over 15 minutes).');
    }
  }
  // 0.15.3 fix (owner): stop a picture — out of ComfyUI's queue, or interrupted if it is being drawn now
  async function comfyCancel(url, id) {
    const base = cbase(url);
    let running = false;
    try { const q = await cget(url, '/queue'); running = (q.queue_running || []).some(x => x[1] === id); } catch (e) {}
    await fetch(base + '/queue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ delete: [id] }) }).catch(() => {});
    if (running) await fetch(base + '/interrupt', { method: 'POST' }).catch(() => {});
    return running;
  }

  // ---------- 0.19.0: her eyes — a picture the captain shows her, read once into words ----------
  // The picture itself never goes into the save or the prompt; only these words do. A vision model reads it (OpenRouter: EYES.model
  // unless the settings name another; on the PC: the loaded model, if it can see). The safety rules stand: no one under 18, no named
  // person, explicit pictures only with 18+ on.
  const EYES = { model: 'google/gemma-4-26b-a4b-it', tokens: 300, side: 768, desc: 420, said: 200, keep: 80,
    kinds: ['garment', 'object', 'place', 'person', 'art', 'other'] };
  function eyesPrompt() {
    return '[TASK:EYES] Look at the picture and describe it for a story game. Answer only JSON: ' +
      '{"desc": one to three sentences in English, concrete: what it is, colours, materials, cut and details (for a garment its exact style, so it could be made again), ' +
      '"kind": "garment" | "object" | "place" | "person" | "art" | "other", "person": true if a real-looking person is shown, ' +
      '"explicit": true if it shows nudity or sexual content, "minor": true if anyone in it may be under 18}. ' +
      'Never name or identify any person, even a famous one: say "a woman", "a man". If you cannot see a picture, answer {"desc": ""}.';
  }
  function parseEyes(text) {
    const m = String(text || '').match(/\{[\s\S]*\}/); if (!m) return null;
    let j; try { j = JSON.parse(m[0]); } catch (e) { return null; }
    const desc = String(j.desc || '').replace(/\s+/g, ' ').trim().slice(0, EYES.desc);
    return { desc, kind: EYES.kinds.includes(j.kind) ? j.kind : 'other', person: !!j.person, explicit: !!j.explicit, minor: !!j.minor };
  }
  // may she be shown this? { ok } or { ok: false, why: 'blocked' | 'adult' }
  function eyesOk(e, adult) {
    if (!e || !e.desc) return { ok: false, why: 'unread' };
    if (e.minor || !checkText(e.desc).ok) return { ok: false, why: 'blocked' };
    if (e.explicit && !adult) return { ok: false, why: 'adult' };
    return { ok: true };
  }
  // the line the model reads with the captain's words: the picture, and what she said about it before (when she has seen it)
  function picLine(p, seen) {
    if (!p || !p.desc) return '';
    if (!seen) return `[The captain shows you a picture: ${p.desc}]`;
    return `[The captain shows you a picture you have seen before${seen.day ? ' (on day ' + seen.day + ')' : ''}: ${p.desc}` + (seen.said ? ` Back then you said: "${seen.said}"` : '') + ' Remember it; do not react as if it were new.]';
  }

  // ---------- LLM providers ----------
  const OPENROUTER = 'https://openrouter.ai/api/v1';
  async function readError(r, label) {
    let msg = `${label} error ${r.status}`;
    try { const j = await r.json(); if (j && j.error) msg += ': ' + (j.error.message || JSON.stringify(j.error)); } catch (e) {}
    return new Error(msg);
  }
  // Diagnostics: why a reply ended and where its output tokens went (reasoning models spend part of max_tokens thinking).
  function usageInfo(j, opt) {
    const ch = j.choices && j.choices[0] || {};
    const u = j.usage || {};
    const det = u.completion_tokens_details || {};
    return {
      finish: ch.finish_reason || ch.native_finish_reason || null,
      outTokens: Number(u.completion_tokens) || 0,
      reasoningTokens: Number(det.reasoning_tokens) || 0,
      maxTokens: (opt && opt.maxTokens) || CFG.replyTokens,
    };
  }
  function usageOf(res) {
    if (!res || (res.finish == null && !res.outTokens)) return null;
    return { finish: res.finish || null, out: res.outTokens || 0, reasoning: res.reasoningTokens || 0, limit: res.maxTokens || CFG.replyTokens };
  }
  // A reply cut by max_tokens ends mid-word. Keep it up to the last finished sentence and close an open *action* or «quote».
  function trimCut(text) {
    const t = String(text || '');
    let end = -1;
    const re = /[.!?…]+["»”*)]*(?=\s|$)/g;
    let m;
    while ((m = re.exec(t))) end = m.index + m[0].length;
    let out;
    if (end >= t.length * 0.5) out = t.slice(0, end).trim();
    else {
      // the last full sentence is too far back: trail off at the last clause break or whole word instead
      const tt = t.trimEnd();
      const body = /[,;:—–]$/.test(tt) ? tt : tt.replace(/\S*$/, '').trimEnd();   // drop the unfinished word
      if (!body) return t.trim();
      out = body.replace(/[\s,;:—–-]+$/, '') + '…';
    }
    if ((out.match(/\*/g) || []).length % 2) out += '*';
    const open = (out.match(/«/g) || []).length - (out.match(/»/g) || []).length;
    if (open > 0) out += '»';
    if ((out.match(/"/g) || []).length % 2) out += '"';
    return out;
  }
  // Non-null when the model hit max_tokens, i.e. the reply was cut off mid-way.
  function cutInfo(res) {
    if (!res || res.finish !== 'length') return null;
    return { limit: res.maxTokens || CFG.replyTokens, out: res.outTokens || 0, reasoning: res.reasoningTokens || 0 };
  }
  function openRouterLLM({ key, model }) {
    // Hidden reasoning counts toward max_tokens and cut replies mid-word (0.3.2 diagnostics: 499 of 700 tokens were reasoning).
    // Chat does not need it, so ask for none; models where reasoning is mandatory reject that, then we stop asking.
    let noReasoning = true;
    return {
      name: 'openrouter',
      async complete(messages, opt = {}) {
        if (!key) throw new Error('No OpenRouter API key set.');
        if (!model) throw new Error('No model selected.');
        const send = () => fetch(OPENROUTER + '/chat/completions', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json', 'X-Title': 'SpaceDream' },
          body: JSON.stringify(Object.assign({ model: opt.model || model, messages, max_tokens: opt.maxTokens || CFG.replyTokens, temperature: opt.temperature ?? 0.85,
            frequency_penalty: opt.temperature === undefined ? 0.4 : 0, presence_penalty: opt.temperature === undefined ? 0.3 : 0, usage: { include: true } },
            noReasoning ? { reasoning: { enabled: false } } : {})),
        });
        let r = await send();
        if (!r.ok && noReasoning && r.status === 400) {
          const err = await readError(r, 'OpenRouter');
          if (!/reason/i.test(err.message)) throw err;
          noReasoning = false;
          r = await send();
        }
        if (!r.ok) throw await readError(r, 'OpenRouter');
        const j = await r.json();
        if (j.error) throw new Error('OpenRouter: ' + (j.error.message || 'error'));
        const text = j.choices && j.choices[0] && j.choices[0].message ? j.choices[0].message.content || '' : '';
        return Object.assign({ text, cost: Number(j.usage && j.usage.cost) || 0, tokens: Number(j.usage && j.usage.total_tokens) || 0 }, usageInfo(j, opt));
      },
    };
  }
  // Watch page (09.12, owner: «a real, pleasant, feminine voice, not a robot»): speech through OpenRouter's audio model.
  // A chat model with audio output used as a voice: it reads the text word for word; *actions* become hints, never read.
  const VOICE = { model: 'openai/gpt-audio-mini', rate: 24000, match: 0.6,
    women: ['marin', 'coral', 'shimmer', 'sage', 'nova'], men: ['cedar', 'ash', 'verse', 'echo', 'onyx'], other: ['alloy', 'ballad', 'fable'] };
  function voiceMessages(text, o) {
    o = o || {};
    const words = String(text || '').replace(/\*[^*]*\*/g, ' ').replace(/\s+/g, ' ').trim();
    const acts = (String(text || '').match(/\*([^*]+)\*/g) || []).map(a => a.slice(1, -1).trim()).filter(Boolean).slice(0, 3);
    const who = o.sex === 'man' ? 'a warm young man' : 'a warm young woman';
    const sys = 'You are a text-to-speech voice. You never answer, comment or add words: you only read aloud, word for word, the text between <read> and </read>' +
      (o.lang ? ` (it is in ${o.lang})` : '') + `. Voice: ${who} with a light playful smile, natural and unhurried, like talking to a close friend on the couch during a film.` +
      (acts.length ? ` Perform it with this manner (do not read these words): ${acts.join('; ')}.` : '');
    return words ? [{ role: 'system', content: sys }, { role: 'user', content: '<read>' + words + '</read>' }] : null;
  }
  // The streamed answer (SSE) → base64 pcm16 chunks, the transcript and the cost.
  function parseVoiceSse(raw) {
    const out = { chunks: [], transcript: '', cost: 0 };
    for (const line of String(raw || '').split('\n')) {
      if (!line.startsWith('data: ') || line.includes('[DONE]')) continue;
      let j; try { j = JSON.parse(line.slice(6)); } catch (e) { continue; }
      if (j.error) throw new Error('OpenRouter voice: ' + (j.error.message || 'error'));
      if (j.usage) out.cost = Number(j.usage.cost) || out.cost;
      for (const c of j.choices || []) {
        const a = (c.delta && c.delta.audio) || {};
        if (a.transcript) out.transcript += a.transcript;
        if (a.data) out.chunks.push(a.data);
      }
    }
    return out;
  }
  // Watch page (09.12, owner: the OpenRouter voices will not swear): ElevenLabs reads the text as written.
  // The key lives in the browser only (localStorage), never in a save. v3 performs *actions* as audio tags, the others drop them.
  const ELEVEN = { api: 'https://api.elevenlabs.io/v1', format: 'mp3_44100_128',
    models: [['eleven_multilingual_v2', 'Multilingual v2: the most natural'], ['eleven_v3', 'v3: most expressive (*actions* as emotions)'], ['eleven_flash_v2_5', 'Flash v2.5: fast, half the credits']],
    langCode: { ukrainian: 'uk', russian: 'ru', english: 'en' },
    // ElevenLabs' standard voices: in every account, so they work even when the voice list cannot be read (a key without Voices permission)
    standard: [['21m00Tcm4TlvDq8ikWAM', 'Rachel', 'female'], ['EXAVITQu4vr4xnSDxMaL', 'Sarah', 'female'], ['FGY2WhTYpPnrIDTdsKH5', 'Laura', 'female'],
      ['Xb7hH8MSUJpSbSDYk0k2', 'Alice', 'female'], ['XrExE9yKIg1WjnnlVkGX', 'Matilda', 'female'], ['cgSgspJ2msm6clMCkdW9', 'Jessica', 'female'],
      ['pFZP5JQG7iQjIQuC4Bku', 'Lily', 'female'], ['XB0fDUnXU5powFXDhCwa', 'Charlotte', 'female'], ['9BWtsMINqrJLrRacOk9x', 'Aria', 'female'],
      ['JBFqnCBsd6RMkjVDRZzb', 'George', 'male'], ['nPczCjzI2devNBz1zQrb', 'Brian', 'male'], ['onwK4e9ZLuTAKqWW03F9', 'Daniel', 'male'],
      ['cjVigY5qzO86Huf0OWal', 'Eric', 'male'], ['TX3LPaxmHKxFdv7VOQHJ', 'Liam', 'male'], ['N2lVS1w4EtoT3dr4eOWO', 'Callum', 'male']] };
  function elevenText(text, model) {
    const t = String(text || '');
    if (model === 'eleven_v3') return t.replace(/\*([^*]+)\*/g, (m, a) => ' [' + a.trim().slice(0, 40) + '] ').replace(/\s+/g, ' ').trim();
    return t.replace(/\*[^*]*\*/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function elevenBody(text, o) {
    o = o || {};
    const model = o.model || ELEVEN.models[0][0], words = elevenText(text, model);
    if (!words || !/[\p{L}\p{N}]/u.test(words.replace(/\[[^\]]*\]/g, ''))) return null;
    const lc = ELEVEN.langCode[String(o.lang || '').toLowerCase()];
    return Object.assign({ text: words, model_id: model, voice_settings: { stability: model === 'eleven_v3' ? 0.5 : 0.45, similarity_boost: 0.8, style: 0.25, use_speaker_boost: true } },
      lc && model === 'eleven_flash_v2_5' ? { language_code: lc } : {});
  }
  function elevenVoice({ key }) {
    const head = () => ({ 'xi-api-key': key, 'Content-Type': 'application/json' });
    const fail = async r => { let m = `ElevenLabs error ${r.status}`; try { const j = await r.json(); const d = j.detail; m += ': ' + (d && (d.message || d.status) || JSON.stringify(j)); } catch (e) {} return new Error(m); };
    return {
      async voices() {
        if (!key) throw new Error('No ElevenLabs key set.');
        const r = await fetch(ELEVEN.api + '/voices', { headers: head() });
        if (!r.ok) throw await fail(r);
        const j = await r.json();
        return (j.voices || []).map(v => ({ id: v.voice_id, name: v.name, gender: (v.labels && v.labels.gender) || '', accent: (v.labels && v.labels.accent) || '' }));
      },
      async speak(text, o) {
        if (!key) throw new Error('No ElevenLabs key set.');
        const body = elevenBody(text, o);
        if (!body) return null;
        const r = await fetch(`${ELEVEN.api}/text-to-speech/${encodeURIComponent(o.voice)}?output_format=${ELEVEN.format}`, { method: 'POST', headers: head(), body: JSON.stringify(body) });
        if (!r.ok) throw await fail(r);
        return { audio: await r.arrayBuffer(), chars: body.text.length, ok: true };
      },
    };
  }
  // A voice on the player's own PC: any server with the OpenAI speech route (POST /v1/audio/speech) — AllTalk (XTTS),
  // a Chatterbox / openedai-speech server, KoboldCpp. Free, reads what it is given (swearing too); *actions* are dropped.
  const PCVOICE = { url: 'http://localhost:7851', path: '/v1/audio/speech', model: 'tts-1', format: 'wav' };
  function pcVoiceBody(text, o = {}) {
    const words = String(text || '').replace(/\*[^*]*\*/g, ' ').replace(/\s+/g, ' ').trim();
    if (!/[\p{L}\p{N}]/u.test(words)) return null;
    const b = { model: o.model || PCVOICE.model, input: words, voice: String(o.voice || '').trim() || 'nova', response_format: PCVOICE.format };
    if (o.lang) b.language = o.lang;
    return b;
  }
  function pcVoice({ url }) {
    const base = fixUrl(url, PCVOICE.url);
    return {
      base,
      async speak(text, o = {}) {
        const body = pcVoiceBody(text, o);
        if (!body) return null;
        let r;
        try { r = await fetch(base + PCVOICE.path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
        catch (e) { throw new Error(`the voice server on your PC does not answer at ${base} (is it running? does it allow this page — CORS?)`); }
        if (!r.ok) { let m = `voice server error ${r.status}`; try { m += ': ' + (await r.text()).slice(0, 200); } catch (e) {} throw new Error(m); }
        return { audio: await r.arrayBuffer(), chars: body.input.length, ok: true };
      },
    };
  }
  // The audio model may answer instead of reading (owner 09.12: on swearing it said «I can't assist with that»):
  // what it said must match what was asked, or the clip is not played.
  function voiceRead(text, transcript) {
    const asked = String(text || '').replace(/\*[^*]*\*/g, ' ');
    return similarity(asked, transcript) >= VOICE.match;
  }
  function openRouterVoice({ key }) {
    return {
      async speak(text, o) {
        if (!key) throw new Error('No OpenRouter API key set.');
        const messages = voiceMessages(text, o);
        if (!messages) return null;
        const r = await fetch(OPENROUTER + '/chat/completions', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json', 'X-Title': 'SpaceDream' },
          body: JSON.stringify({ model: VOICE.model, modalities: ['text', 'audio'], audio: { voice: (o && o.voice) || 'marin', format: 'pcm16' }, stream: true, messages, usage: { include: true } }),
        });
        if (!r.ok) throw await readError(r, 'OpenRouter voice');
        const res = parseVoiceSse(await r.text());
        return Object.assign(res, { rate: VOICE.rate, ok: voiceRead(text, res.transcript) });
      },
    };
  }
  // 0.15.1: the companion's AI on the player's own PC — any server that speaks the OpenAI chat format.
  // `cors` says what the app needs before a page from the web may talk to it (the usual cause of «not reachable»).
  const LOCAL = {
    timeout: 180000,   // a reply that has not come in 3 minutes is given up (a slow PC or a model that does not fit)
    context: 8192,     // the context the game needs: its prompt is ~4k tokens, plus the reply
    penalty: { frequency_penalty: 0.4, presence_penalty: 0.3, repeat_penalty: 1.1 }, // her replies only (0.15.3 fix)
    apps: {
      kobold:   { name: 'KoboldCpp', url: 'http://localhost:5001', model: 'koboldcpp', cors: 'KoboldCpp lets the page in on its own.' },
      lmstudio: { name: 'LM Studio', url: 'http://localhost:1234', cors: 'In LM Studio: Developer → Start server, and turn on «Enable CORS» in the server settings.' },
      ollama:   { name: 'Ollama', url: 'http://localhost:11434', cors: 'Ollama: set the environment variable OLLAMA_ORIGINS to * and restart Ollama.' },
    },
  };
  const localApp = app => LOCAL.apps[app] || LOCAL.apps.kobold;
  const localBase = (app, url) => fixUrl(url, localApp(app).url).replace(/\/v1$/i, '');
  const localHeaders = (token, json) => Object.assign(json ? { 'Content-Type': 'application/json' } : {}, token ? { Authorization: 'Bearer ' + token } : {});
  async function localFetch(app, url, token, path, body) {
    const A = localApp(app), base = localBase(app, url);
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, mins = Math.round(LOCAL.timeout / 60000);
    const timer = ctl && body ? setTimeout(() => ctl.abort(), LOCAL.timeout) : null;   // 0.15.2: never «typing…» for ever
    let r;
    try { r = await fetch(base + path, Object.assign(body ? { method: 'POST', headers: localHeaders(token, true), body: JSON.stringify(body) } : { headers: localHeaders(token) }, ctl ? { signal: ctl.signal } : {})); }
    catch (e) {
      clearTimeout(timer);
      if (e && e.name === 'AbortError') throw new Error(`${A.name} did not answer in ${mins} minutes. The model may be too slow for this PC, or its context too short: load it with a context length of ${LOCAL.context} or more.`);
      throw new Error(`${A.name} is not reachable at ${base}. Is its server running? ${A.cors}`);
    }
    clearTimeout(timer);
    if (r.status === 401 || r.status === 403) throw new Error(`${A.name} asks for an API token: ${token ? 'this one is not accepted' : 'enter the one from its server settings'}.`);
    if (!r.ok) {
      const err = await readError(r, A.name);
      if (/context|n_ctx|too long|tokens to keep/i.test(err.message)) err.message += ` — the model's context is too short: load it with a context length of ${LOCAL.context} or more.`;
      throw err;
    }
    return r.json();
  }
  // the models the server offers (LM Studio: downloaded ones, loaded on demand; Ollama: pulled ones; KoboldCpp: the loaded one)
  async function localModels({ app, url, token }) {
    const j = await localFetch(app, url, token, '/v1/models');
    return (j.data || j.models || []).map(m => m.id || m.name).filter(id => id && !/embed/i.test(id));
  }
  const unthink = t => String(t || '').replace(/<think>[\s\S]*?<\/think>\s*/gi, '').replace(/^[\s\S]*?<\/think>\s*/i, '');   // a reasoning model's thoughts are not her words
  // 0.15.3 (a friend's LM Studio test: 1207 of 1347 tokens were the model thinking, the PC's fans roared): unless the player
  // lets it think, a hybrid model is asked not to — Qwen's «/no_think» switch at the end of the system message, the chat
  // template's enable_thinking (LM Studio, llama.cpp), Ollama's reasoning_effort «none». A server that refuses these extras
  // is asked again without them. A thinking-only model still thinks; its thoughts never reach her words (unthink).
  function noThink(app, body) {
    const m = body.messages.slice();
    if (m[0] && m[0].role === 'system' && !/\/no_think\s*$/.test(m[0].content)) m[0] = Object.assign({}, m[0], { content: m[0].content + '\n\n/no_think' });
    return Object.assign({}, body, { messages: m, chat_template_kwargs: { enable_thinking: false } }, app === 'ollama' ? { reasoning_effort: 'none' } : {});
  }
  function localLLM({ app, url, model, token, think }) {
    let picked = model || localApp(app).model || '';
    return {
      name: app || 'kobold',
      async complete(messages, opt = {}) {
        if (!opt.model && !picked) { const list = await localModels({ app, url, token }); if (!list.length) throw new Error(`${localApp(app).name} has no model: download or load one.`); picked = list[0]; }
        const body = { model: opt.model || picked, messages, max_tokens: opt.maxTokens || CFG.replyTokens, temperature: opt.temperature ?? 0.85, stream: false };
        // 0.15.3 fix (a friend's report: without thinking she repeats herself): her replies (no temperature given) carry the same
        // penalties OpenRouter gets, plus llama.cpp / LM Studio's repeat_penalty; a server that refuses extras gets the plain body.
        let extra = opt.temperature === undefined ? Object.assign({}, body, LOCAL.penalty) : body;
        if (!think) extra = noThink(app, extra);
        let j;
        if (extra === body) j = await localFetch(app, url, token, '/v1/chat/completions', body);
        else {
          try { j = await localFetch(app, url, token, '/v1/chat/completions', extra); }
          catch (e) { if (/did not answer|not reachable|API token/.test(e.message)) throw e; j = await localFetch(app, url, token, '/v1/chat/completions', body); }
        }
        const ch = j.choices && j.choices[0];
        return Object.assign({ text: unthink(ch && ch.message ? ch.message.content : ''), cost: 0, tokens: Number(j.usage && j.usage.total_tokens) || 0 }, usageInfo(j, opt));
      },
    };
  }
  const koboldLLM = ({ url }) => localLLM({ app: 'kobold', url });
  // the PC server a save's settings name (older saves: KoboldCpp at koboldUrl); scene: the model for 18+ scenes, if one is set
  function localOf(settings, scene) {
    const st = settings || {}, app = LOCAL.apps[st.localApp] ? st.localApp : 'kobold';
    return { app, url: st.localUrl || (app === 'kobold' ? st.koboldUrl : '') || LOCAL.apps[app].url, model: (scene && st.localSceneModel) || st.localModel || '', think: !!st.localThink };
  }
  async function listOpenRouterModels() {
    const r = await fetch(OPENROUTER + '/models');
    if (!r.ok) throw await readError(r, 'OpenRouter');
    const j = await r.json();
    return (j.data || []).map(m => ({
      id: m.id, name: m.name || m.id,
      inPerM: Number(m.pricing && m.pricing.prompt) * 1e6 || 0,
      outPerM: Number(m.pricing && m.pricing.completion) * 1e6 || 0,
      context: m.context_length || 0,
    }));
  }

  // Free, offline, deterministic. Used for tests and when no AI is configured.
  function stubLLM(name = 'Kira') {
    const lines = ['Copy that.', 'Noted, captain.', 'I hear you. Keep your eyes on the gauges.', 'Mm. Tell me more later, when we are not drifting next to rocks.', 'Fair enough.'];
    const pick = s => lines[[...String(s)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7) % lines.length];
    return {
      name: 'stub',
      async complete(messages) {
        const sys = messages[0].content;
        if (sys.startsWith('[TASK:EYES]')) return { text: JSON.stringify({ desc: 'A long dark-red evening dress of soft silk with thin straps and an open back.', kind: 'garment', person: false, explicit: false, minor: false }), cost: 0, tokens: 0 };
        const last = messages[messages.length - 1].content;
        if (sys.startsWith('[TASK:SUMMARIZE]')) {
          const n = (last.match(/\n/g) || []).length + 1;
          return { text: `Summary of ${n} lines: ` + last.slice(0, 120).replace(/\s+/g, ' '), cost: 0, tokens: 0 };
        }
        if (sys.startsWith('[TASK:FACTS]')) {
          const m = last.match(/my name is (\w+)/i);
          return { text: JSON.stringify(m ? [`The captain's name is ${m[1]}.`] : []), cost: 0, tokens: 0 };
        }
        if (sys.startsWith('[TASK:BARKS]')) return { text: JSON.stringify(DEFAULT_BARKS), cost: 0, tokens: 0 };
        if (sys.startsWith('[TASK:NPC]')) return { text: JSON.stringify({ npc: 'Good. We have a deal.', her: 'Let us get to work, then.' }), cost: 0, tokens: 0 };
        if (sys.startsWith('[TASK:CRAFTMAP]')) {
          const keys = (sys.match(/list: (.*?)\. /) || [, ''])[1].split(', ').map(x => x.split(' ')[0]);
          return { text: JSON.stringify(stubCraftMap(last.split('\n')[0].replace(/^Idea: /, ''), keys)), cost: 0, tokens: 0 };
        }
        if (sys.startsWith('[TASK:PHOTO]')) return { text: JSON.stringify({ pose: 'She leans on the nearest rail and smiles at the camera, one hand pushing her hair back.', caption: 'A quiet moment aboard.' }), cost: 0, tokens: 0 };
        if (sys.startsWith('[TASK:CRAFTNAME]')) {
          const kind = (last.match(/Kind: ([^.]+)\./) || [, 'thing'])[1], from = (last.match(/Made from: ([^.]+)\./) || [, ''])[1];
          return { text: JSON.stringify({ name: `Handmade ${kind}`, desc: `Made by hand from ${from}.`, looks: `A small handmade ${kind} of ${from}.`, en: { name: `Handmade ${kind}`, desc: `Made by hand from ${from}.`, looks: `A small handmade ${kind} of ${from}.` } }), cost: 0, tokens: 0 };
        }
        if (sys.startsWith('[TASK:ITEMSEN]')) {   // 0.13.22: the stub keeps the texts as they are
          try { return { text: JSON.stringify(JSON.parse(last)), cost: 0, tokens: 0 }; } catch (e) { return { text: '[]', cost: 0, tokens: 0 }; }
        }
        if (sys.startsWith('[TASK:INTERESTS]')) {
          const t = last.toLowerCase(), out = [];
          const kw = [['music|vinyl|song|музик|платів', 'tag:music', 'loves music'], ['book|novel|read|книж|книг|читат', 'tag:books', 'loves to read'],
            ['drone|robot|tech|engineer|hack|дрон|техн|інженер', 'tag:tech', 'likes tech'], ['crystal|кристал', 'ore:crystal', 'needs crystals'],
            ['garden|plant|botan|ice|оранжер|рослин', 'ore:ice', 'for the greenhouse'], ['curious|explor|adventur|допитл|пригод', 'place:new_sector', 'loves exploring'],
            ['coffee|cook|food|кав|їж', 'tag:food', 'likes good food']];
          for (const [re, hook, why] of kw) if (new RegExp(re).test(t) && out.length < 4) out.push({ hook, why });
          return { text: JSON.stringify(out), cost: 0, tokens: 0 };
        }
        if (sys.startsWith('[TASK:CLASSIFY]')) {
          const msg = last.split("The captain's new message:\n").pop();
          let j = { attempt: false };
          const course = /has just (suggested flying|invited)/.test(sys) && /^\s*(yes|yeah|ok|okay|let's go|так|давай|ага|гаразд|летимо|полетіли|веди|йду|ходімо|да|летим|полетели|иду|пошли)(?![a-zа-яіїєґё])/i.test(msg) ? 'her' : courseKeywords(msg);
          const acts = (sys.match(/can do aboard right now \(key = what\): ([^\n]*)/) || [])[1] || '';
          const actKw = [['cards', 'play|грат|карт|сыгра|карты'], ['coffee', 'coffee|кав|кофе'], ['music', 'music|музик|музык']].find(([k, re]) => acts.includes(k + ' =') && new RegExp(re).test(msg.toLowerCase()));
          const things = ((sys.match(/own things to wear \(n = thing\): ([^\n]*?)\. If the captain/) || [])[1] || '').split('; ').map(x => x.match(/^(\d+) = (.*) \((wearing|in her things)\)$/)).filter(Boolean);
          const off = /take off|зніми|сними|роздягн|раздень/i.test(msg), on = /put on|wear|вдягни|одягни|надінь|надень|одень/i.test(msg);
          const thing = (off || on) && things.find(t => t[3] === (off ? 'wearing' : 'in her things') && msg.toLowerCase().includes(t[2].toLowerCase().split(' ').pop()));
          if (thing) j = { attempt: false, wear: { n: Number(thing[1]), on: !off } };
          else if (course) j = { attempt: false, course };
          else if (actKw && !/\?\s*$/.test(msg)) j = { attempt: false, activity: actKw[0] };
          else if (/kiss|поцілу|поцелу/i.test(msg)) j = { attempt: true, type: 'intimacy', size: 2, goal: 'kiss' };
          else if (/excuse to be|привід бути|я шукаю|зізнаюсь/i.test(msg)) j = { attempt: true, type: 'intimacy', size: 1, goal: 'confession' };
          else if (/good job|well done|you were right|молодець|розумниц|мала рацію/i.test(msg)) j = { attempt: false, appreciation: true, tookAdvice: /right|рацію|порад/i.test(msg) };
          else if (/flirt|seduc|фліртуй|спокусл/i.test(msg)) j = { attempt: true, type: 'intimacy', size: 1, goal: 'say_something_seductive' };
          else if (/please|будь ласка|прошу/i.test(msg)) j = { attempt: true, type: 'request', size: 1, goal: 'favour' };
          return { text: JSON.stringify(j), cost: 0, tokens: 0 };
        }
        const react = /## Task\nSomething just happened/.test(sys);
        const text = react ? 'That was close. I am watching the readings.' : pick(last);
        return { text: `${text}\n<meta>{"mood":"calm","rel":{"trust":0,"affinity":0,"intimacy":0},"hint":null}</meta>`, cost: 0, tokens: 0 };
      },
    };
  }

  // ---------- the companion ----------
  // cfg: { character, memory, settings, llm, now: () => gameTime }
  function create(cfg) {
    const c = cfg.character, mem = cfg.memory, llm = cfg.llm, settings = cfg.settings || {};
    const now = cfg.now || (() => 0);
    let busy = false;

    function remember(role, text, extra) {
      mem.messages.push(Object.assign({ id: nid(mem), role, text: String(text), t: now() }, extra || {}));
    }
    // Game events go into her memory; a new relationship stage is a milestone she always keeps (pinned fact).
    function rememberEvents(events) {
      for (const e of events || []) {
        remember('event', e.text, Object.assign({ importance: e.importance }, e.note ? { note: e.note, noteKind: e.noteKind || 'plain' } : {}));
        if (e.fact) addFact(mem, e.fact, e.type === 'stage');   // a new stage is a pinned milestone
      }
    }

    // 0.12.4: what may be light — an automatic reaction or a plain scene; never closeness (an intimate or romantic time together)
    const isLite = (mode, events) => mode === 'react' && !(events || []).some(e => e.close);
    async function talk(mode, userText, game, rel, events, check, report, brief, scene) {
      scene = !!(scene && settings.adult);
      const lite = !scene && isLite(mode, events);
      const built = buildPrompt({ character: c, memory: mem, settings, game, rel, events, mode, userText, check, report, lite, brief: !!brief && !scene, scene });
      // small things (a repeated gift, routine events) get a short reaction: the cap enforces what the prompt asks
      const small = !scene && mode === 'react' && !(events || []).some(e => e.importance >= 3);
      const maxTokens = scene ? CFG.sceneTokens : small ? CFG.smallReactTokens : CFG.replyTokens;
      const sceneModel = settings.provider === 'kobold' ? settings.localSceneModel : settings.sceneModel;   // 0.15.1: the PC has its own
      const model = scene && sceneModel ? sceneModel : undefined;   // 0.14.6: an optional model of the player's own for 18+ scenes
      const llmOpt = o => Object.assign(o, model ? { model } : {});
      built.stats.scene = scene;
      let res = await llm.complete(built.messages, llmOpt({ maxTokens }));
      let parsed = parseReply(res.text, c.name);
      if (res.finish === 'length') parsed.text = trimCut(parsed.text);
      if (parsed.text && inventsEvent(parsed.text, { game, events, mode })) {
        const fix = built.messages.slice();
        fix[0] = { role: 'system', content: fix[0].content + '\n\nYour draft invented an event (an alarm, a sensor or scanner contact, an object or debris nearby, a signal). That did not happen: nothing is going on with the ship. Write the reply again without any of it, reacting only to what actually happened.' };
        const resF = await llm.complete(fix, llmOpt({ maxTokens }));
        const pF = parseReply(resF.text, c.name);
        if (resF.finish === 'length') pF.text = trimCut(pF.text);
        const cost = (res.cost || 0) + (resF.cost || 0);
        if (pF.text) { parsed = pF; res = Object.assign({}, resF, { cost }); } else res = Object.assign({}, res, { cost });
        built.stats.inventedRetry = true;
      }
      const recent = recentOpenings(mem, 3);
      if (parsed.text && !lite && repeatsOpening(parsed.text, recent)) {   // a light reaction is not worth a second call for that
        const retry = built.messages.slice();
        retry[0] = { role: 'system', content: retry[0].content + `\n\nYour draft started exactly like a previous reply ("${parsed.text.split(/\s+/).slice(0, 6).join(' ')}…"). Write a new reply that starts in a completely different way.` };
        const res2 = await llm.complete(retry, llmOpt({ maxTokens, temperature: 1.0 }));
        const p2 = parseReply(res2.text, c.name);
        if (res2.finish === 'length') p2.text = trimCut(p2.text);
        const cost = (res.cost || 0) + (res2.cost || 0);
        if (p2.text) { parsed = p2; res = Object.assign({}, res2, { cost }); } else res = Object.assign({}, res, { cost });
        built.stats.retried = true;
      }
      return { parsed, res, stats: built.stats };
    }

    // Her report: the game's exact numbers (shown as a table) and her comment on them. No relationship change for asking.
    async function report(reportText, game, rel, events) {
      rememberEvents(events);   // what happened before the report sits above it in the log
      const { parsed, res } = await talk('report', '', game, rel, [], null, reportText);
      if (!parsed.text || !checkText(parsed.text).ok) return { error: 'no report', cost: res.cost };
      remember('report', reportText);
      remember('assistant', parsed.text, { report: true });
      const meta = Object.assign({}, parsed.meta, { rel: { trust: 0, affinity: 0, intimacy: 0 } });
      return { text: parsed.text, meta, cost: res.cost, usage: usageOf(res), cut: cutInfo(res) };
    }

    // 0.10.1: a short exchange with a person at a station. The game's events go to her memory first, then what was said;
    // this stands in for her usual reaction to those events. Returns null lines on any trouble (the UI uses templates).
    async function npcExchange(game, events, rel, e) {
      rememberEvents(events);
      let r;
      try { r = await llm.complete(npcPrompt(c, e.npc, e.talk, e.title + (e.gave ? `; the captain handed over "${e.gave}", made by hand at the ship's workbench` : ''), rel, settings.lang), { maxTokens: 220, temperature: 0.9 }); }
      catch (err) { return { error: err.message, cost: 0 }; }
      const x = parseNpc(r.text);
      if (!x) return { error: 'no exchange', cost: r.cost || 0 };
      remember('event', `${e.npc.name} (${e.npc.role}) said to the captain: "${x.npc}"`);
      remember('assistant', x.her, { react: true, npc: e.npc.id });
      if (e.talk === 'meet') addFact(mem, `My first impression of ${e.npc.name}, the ${e.npc.role} at ${e.npc.station}: ${x.her}`);
      return { npc: x.npc, her: x.her, cost: r.cost || 0, usage: usageOf(r) };
    }

    // 0.13.20: a pose and a caption for a photo of the moment (one short call); null pose / caption on any trouble.
    // What the photo shows goes to her memory as an event (she knows a photo was taken), never into the game state.
    async function photoAsk(scene, opt) {
      const lines = transcript(mem.messages.filter(m => m.role === 'user' || m.role === 'assistant').slice(-4)
        .map(m => Object.assign({}, m, { text: m.text.length > 200 ? m.text.slice(0, 200) + '…' : m.text })));
      let r;
      try { r = await llm.complete(photoAskPrompt(c, scene, opt, lines, settings.lang), { maxTokens: 260, temperature: 0.8 }); }
      catch (e) { return { pose: '', caption: '', cost: 0, error: e.message }; }
      const p = parsePhoto(r.text, scene) || { pose: '', caption: '' };
      return Object.assign(p, { cost: r.cost || 0, usage: usageOf(r) });
    }
    function photoTaken(caption, pair) {
      remember('event', `The captain took a photo${pair ? ' of the two of you together' : ' of you'}${caption ? ': ' + caption : ''}.`);
    }

    // Her combat one-liners for this fight (one call); falls back to defaults on any trouble.
    async function combatBarks() {
      try {
        const r = await llm.complete(barksPrompt(c, settings.lang), { maxTokens: 500, temperature: 0.8 });
        return { barks: parseBarks(r.text), cost: r.cost || 0 };
      } catch (e) { return { barks: Object.assign({}, DEFAULT_BARKS), cost: 0, error: e.message }; }
    }

    // 0.7.0: what the idea is (a category from the game's list), or that it cannot be made
    async function craftPlan(idea, materials, cats) {
      const keys = cats.map(k => k.key);
      try {
        const r = await llm.complete(craftMapPrompt(idea, materials, cats, settings.lang), { maxTokens: 200, temperature: 0.1 });
        const j = parseCraftMap(r.text, keys);
        return Object.assign(j.error ? stubCraftMap(idea, keys) : j, { cost: r.cost || 0, guessed: !!j.error });
      } catch (e) { return Object.assign(stubCraftMap(idea, keys), { cost: 0, guessed: true, error: e.message }); }
    }
    // 0.13.22: the English record of older things, one call for a batch (at most 12)
    async function itemsEn(list) {
      list = list.slice(0, 12);
      try {
        const r = await llm.complete(itemsEnPrompt(list), { maxTokens: 120 + 90 * list.length, temperature: 0.1 });
        return { list: parseItemsEn(r.text, list.map(x => x.id)), cost: r.cost || 0 };
      } catch (e) { return { list: [], cost: 0, error: e.message }; }
    }
    // 0.7.0: a name, a line about how it is made and a line about how it looks, in the conversation language
    async function craftName(info) {
      try {
        const r = await llm.complete(craftNamePrompt(info, settings.lang), { maxTokens: info.picture ? 360 : 220, temperature: 0.8 });
        return { result: parseCraftName(r.text), cost: r.cost || 0 };
      } catch (e) { return { result: null, cost: 0, error: e.message }; }
    }

    async function extractInterests(hooks) {
      const r = await llm.complete(interestsPrompt(c, hooks), { maxTokens: 250, temperature: 0.2 });
      return { list: parseInterests(r.text, hooks), cost: r.cost || 0 };
    }

    // Is this message an attempt (persuade / request / intimacy / risk / comfort)? A short, cheap call.
    async function classify(text, openGoals, wishes, acts, herGo, things, agreed) {
      // six recent lines, each cut to 300 chars: enough to know what words refer to, at about the same token cost
      const recentLines = transcript(mem.messages.filter(m => m.role === 'user' || m.role === 'assistant').slice(-6)
        .map(m => Object.assign({}, m, { text: m.text.length > 300 ? m.text.slice(0, 300) + '…' : m.text })));
      const r = await llm.complete(classifyPrompt(c.name, recentLines, text, openGoals, wishes, acts, herGo, things, compSex(c), agreed), { maxTokens: 120, temperature: 0 });
      return Object.assign(parseClassify(r.text), { cost: r.cost || 0, tokens: r.tokens || 0 });
    }

    // opt.decide(attempt) -> { check, rel }: the game resolves an attempt (dice) before she answers.
    // 0.19.0: read a picture (a data URL) into words: { desc, kind, person, explicit, minor, cost } or { error }
    async function see(src) {
      const msgs = [{ role: 'system', content: eyesPrompt() }, { role: 'user', content: [{ type: 'text', text: 'The picture:' }, { type: 'image_url', image_url: { url: src } }] }];
      const opt = { maxTokens: EYES.tokens, temperature: 0.2 };
      if (settings.provider === 'openrouter') opt.model = settings.eyesModel || EYES.model;
      const res = await llm.complete(msgs, opt);
      const e = parseEyes(res.text);
      if (!e || !e.desc) return { error: 'The picture could not be read. ' + (settings.provider === 'openrouter' ? 'Try again, or pick another model for her eyes.' : 'The model on your PC may not see pictures.'), cost: res.cost || 0 };
      return Object.assign(e, { cost: res.cost || 0 });
    }
    // has she seen this picture in this game? { desc, day, said, n } or null
    const shownOf = id => (mem.shown && mem.shown[id]) || null;
    async function chat(text, game, events, rel, opt = {}) {
      text = String(text || '').trim().slice(0, 2000);
      const pic = opt.picture && opt.picture.desc ? opt.picture : null;   // 0.19.0: a picture shown with the words
      if (!text && !pic) return { error: 'empty' };
      const inCheck = checkText(text);
      if (!inCheck.ok) return { blocked: true, text: blockedLine(), meta: sanitizeMeta({}) };
      let check = null, cls = null, extraCost = 0, appreciated = null;
      if (opt.decide) {
        cls = await classify(text, opt.openGoals || [], opt.wishes || [], opt.acts || [], opt.herGo || null, opt.things || [], opt.agreed || []);
        extraCost = cls.cost;
        if (cls.declines && opt.onDecline) opt.onDecline(cls.declines);
        if (cls.promise && opt.onPromise) opt.onPromise(cls.promise);
        if (cls.course && opt.onCourse) { const told = opt.onCourse(cls.course); if (told && told.length) events = (events || []).concat(told); }   // 0.11.3
        // 0.11.5: "let's play" starts the real thing; the game's own roll (or her idea) replaces a free-floating chat roll
        if (cls.activity && opt.onActivity) { const told = opt.onActivity(cls.activity); if (told) { events = (events || []).concat(told); cls.attempt = false; } }
        // 0.14.5: «put on / take off that» — the game's own ask and roll; she plays its result in this reply
        if (cls.wear && opt.onWear) { const d = opt.onWear(cls.wear); if (d) { events = (events || []).concat(d.events || []); if (d.check) check = d.check; if (d.rel) rel = d.rel; cls.attempt = false; } }
        if (cls.appreciation && !cls.attempt && opt.onAppreciate) appreciated = opt.onAppreciate({ tookAdvice: !!cls.tookAdvice });
        if (cls.attempt) {
          const d = opt.decide(cls) || {};
          check = d.check || null;
          if (d.rel) rel = d.rel;
        }
      }
      rememberEvents(events);
      // 0.12.4: a short everyday line gets a short answer; an attempt, closeness, a long message or a big event keeps the full reply
      const brief = !pic && !check && !(cls && cls.activity) && !opt.full && text.length < CFG.shortChat && !(events || []).some(e => e.importance >= 3 || e.close);
      // 0.14.6: the scene is intimate when the game says so: her yes to an intimate ask of size 2+, or the moment it holds
      // 0.15.3 fix (owner: «undress fully», the roll fell short, yet an older yes made it a full scene): this very ask decides
      const failedNow = !!(check && check.type === 'intimacy' && !(check.outcome === 'success' || check.yes));
      const scene = !failedNow && (!!(check && check.type === 'intimacy' && check.size >= 2) || !!opt.intimate || (events || []).some(e => e.intimate));
      if (!mem.shown) mem.shown = {};
      const seenPic = pic && pic.id ? mem.shown[pic.id] || null : null, pline = pic ? picLine(pic, seenPic) : '';
      const { parsed, res, stats } = await talk('chat', (text || '(shows you a picture)') + (pline ? '\n' + pline : ''), game, rel, events || [], check, '', brief, scene);
      const cost = (res.cost || 0) + extraCost;
      const classified = cls ? { attempt: cls.attempt, tokens: cls.tokens, cost: cls.cost } : null;
      if (!parsed.text) return { error: 'The model returned an empty reply.', cost, check, classified, cut: cutInfo(res), usage: usageOf(res) };
      if (!checkText(parsed.text).ok) return { blocked: true, text: blockedLine(), meta: sanitizeMeta({}), cost, check, classified };
      const tone = chatTone(check, scene, events);
      remember('user', text, Object.assign({}, tone.me ? { tone: tone.me } : {}, pic ? { pic: pic.id || '', picLine: pline } : {}));
      if (pic && pic.id) {   // 0.19.0: what she saw and said, so the next time it is a memory, not a new sight
        if (seenPic) { seenPic.n = (seenPic.n || 1) + 1; seenPic.last = game && game.gameDay || 0; }
        else {
          mem.shown[pic.id] = { desc: pic.desc, kind: pic.kind || 'other', day: game && game.gameDay || 0, said: String(parsed.text).replace(/\*[^*]*\*/g, '').replace(/\s+/g, ' ').trim().slice(0, EYES.said), n: 1 };
          addFact(mem, ('The captain showed me a picture: ' + pic.desc).slice(0, LIMITS.factText));
          const ids = Object.keys(mem.shown); if (ids.length > EYES.keep) delete mem.shown[ids[0]];
        }
      }
      if (check) remember('roll', check.line, { check: check.id, outcome: check.outcome });
      remember('assistant', parsed.text, tone.her ? { tone: tone.her } : null);
      mem.userSinceFacts++;
      // she remembers being worn down (one fact per goal; addFact merges near-duplicates)
      if (check && check.hurt) addFact(mem, `The captain kept pushing me about "${String(check.goal).replace(/^[a-z]+:/, '').replace(/_/g, ' ')}" after I had said no.`);
      // the game set rel itself; if she noticed the pushing, the game's "annoyed" mood stands for this turn
      // the game set rel itself (a check, or appreciation it counted); otherwise the model's ±2 stands
      const meta = check || appreciated ? Object.assign({}, parsed.meta, { rel: { trust: 0, affinity: 0, intimacy: 0 } }, check && check.noticed ? { mood: null } : {}) : parsed.meta;
      return { text: parsed.text, meta, cost, stats, check, classified, cut: cutInfo(res), usage: usageOf(res) };
    }

    // 0.17.13 (owner: «let it go on while I just listen»): she continues her last reply with no words from the captain.
    // No roll, no relationship change; the scene stays intimate when the game says the moment is.
    async function goOn(game, events, rel, opt = {}) {
      rememberEvents(events);
      const scene = !!opt.intimate || (events || []).some(e => e.intimate);
      const { parsed, res } = await talk('goon', '', game, rel, events || [], null, '', false, scene);
      if (!parsed.text || !checkText(parsed.text).ok) return { error: 'no reply', cost: res.cost };
      remember('user', GOON_LINE, { silent: true });
      const tone = chatTone(null, scene, events);
      remember('assistant', parsed.text, tone.her ? { tone: tone.her } : null);
      const meta = Object.assign({}, parsed.meta, { rel: { trust: 0, affinity: 0, intimacy: 0 } });
      return { text: parsed.text, meta, cost: res.cost, cut: cutInfo(res), usage: usageOf(res), kind: scene ? 'scene' : 'goon' };
    }

    async function react(game, events, rel) {
      if (!events || !events.length) return { error: 'no events' };
      rememberEvents(events);
      const { parsed, res } = await talk('react', '', game, rel, events, null, '', false, events.some(e => e.intimate));
      if (!parsed.text || !checkText(parsed.text).ok) return { error: 'no reaction', cost: res.cost };
      const tone = chatTone(null, events.some(e => e.intimate), events);
      remember('assistant', parsed.text, Object.assign({ react: true }, tone.her ? { tone: tone.her } : {}));
      // what an event does to the relationship is decided by the game (shared-life rules), not by the model's mood
      const meta = Object.assign({}, parsed.meta, { rel: { trust: 0, affinity: 0, intimacy: 0 } });
      const kind = events.some(e => e.type === 'togetherStart' || (e.type === 'together' && e.importance >= 3)) ? 'scene' : 'react';
      return { text: parsed.text, meta, cost: res.cost, cut: cutInfo(res), usage: usageOf(res), kind, lite: isLite('react', events) };
    }

    function transcript(list) {
      return list.map(m => m.role === 'user' ? `Player: ${m.text}${m.picLine ? ' ' + m.picLine : ''}` : m.role === 'assistant' ? `${c.name}: ${m.text}` : m.role === 'roll' ? `[check] ${m.text}` : m.role === 'report' ? `[report] ${m.text.split('\n').slice(0, 3).join(' · ')}` : `[event] ${m.text}`).join('\n');
    }

    // Cascading summaries + fact extraction. Safe to call often; does work only when needed.
    async function maintain() {
      if (busy) return { cost: 0 };
      busy = true;
      let cost = 0;
      try {
        if (mem.messages.length > CFG.sumTrigger) {
          const chunk = mem.messages.slice(0, CFG.sumChunk);
          const r = await llm.complete([
            { role: 'system', content: `[TASK:SUMMARIZE] Summarize this part of the story between the player (captain) and ${c.name} in 3-6 sentences, written from ${c.name}'s point of view in third person. Keep names, promises, feelings, decisions, and important events. No meta commentary.` },
            { role: 'user', content: transcript(chunk) },
          ], { maxTokens: 300, temperature: 0.3 });
          cost += r.cost || 0;
          const text = String(r.text || '').trim();
          if (text) {
            mem.summaries.push({ id: nid(mem), level: 1, text, from: chunk[0].t, to: chunk[chunk.length - 1].t, n: chunk.length });
            mem.messages.splice(0, chunk.length);
          }
        }
        for (let level = 1; level < 10; level++) {
          const ls = mem.summaries.filter(s => s.level === level).sort((a, b) => a.from - b.from);
          if (ls.length <= CFG.levelMax) continue;
          const group = ls.slice(0, CFG.mergeN);
          const r = await llm.complete([
            { role: 'system', content: `[TASK:SUMMARIZE] Merge these consecutive summaries of the story between the captain and ${c.name} into one shorter summary (4-7 sentences). Keep what matters long-term: relationship turning points, promises, names, big events.` },
            { role: 'user', content: group.map(s => '- ' + s.text).join('\n') },
          ], { maxTokens: 350, temperature: 0.3 });
          cost += r.cost || 0;
          const text = String(r.text || '').trim();
          if (!text) break;
          mem.summaries = mem.summaries.filter(s => !group.includes(s));
          mem.summaries.push({ id: nid(mem), level: level + 1, text, from: group[0].from, to: group[group.length - 1].to, n: group.reduce((a, s) => a + (s.n || 0), 0) });
        }
        if (mem.userSinceFacts >= CFG.factEvery) {
          mem.userSinceFacts = 0;
          const recent = mem.messages.filter(m => m.role !== 'event').slice(-CFG.factEvery * 2);
          const r = await llm.complete([
            { role: 'system', content: `[TASK:FACTS] From this conversation, extract up to 5 durable facts worth remembering for weeks: about the captain (name, likes, history, plans), about ${c.name}, or about their relationship and shared events. Short sentences, written in ${settings.lang || 'English'} (the language of the conversation). Return ONLY a JSON array of strings, or [] if nothing new.` },
            { role: 'user', content: transcript(recent) },
          ], { maxTokens: 250, temperature: 0.2 });
          cost += r.cost || 0;
          for (const f of parseFacts(r.text)) addFact(mem, f, false);
        }
      } finally { busy = false; }
      return { cost };
    }

    return { chat, see, shownOf, goOn, react, report, npcExchange, photoAsk, photoTaken, itemsEn, combatBarks, craftPlan, craftName, extractInterests, maintain, get busy() { return busy; } };
  }

  function parseFacts(text) {
    const m = String(text || '').match(/\[[\s\S]*\]/);
    if (!m) return [];
    try { const a = JSON.parse(m[0]); return Array.isArray(a) ? a.filter(x => typeof x === 'string').slice(0, 5) : []; }
    catch (e) { return []; }
  }
  function addFact(mem, text, pinned) {
    text = String(text || '').trim().slice(0, LIMITS.factText);
    if (!text || !checkText(text).ok) return null;
    const dup = mem.facts.find(f => similarity(f.text, text) >= 0.6);
    if (dup) { dup.seen = (dup.seen || 1) + 1; return dup; }
    const f = { id: nid(mem), text, pinned: !!pinned, seen: 1 };
    mem.facts.push(f);
    if (mem.facts.length > LIMITS.facts) {
      const i = mem.facts.findIndex(x => !x.pinned);
      if (i >= 0) mem.facts.splice(i, 1);
    }
    return f;
  }
  function addJournal(mem, keys, text) {
    const k = String(keys || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, LIMITS.journalKeys);
    text = String(text || '').trim().slice(0, LIMITS.journalText);
    if (!k.length || !text) return { error: 'A journal entry needs at least one keyword and some text.' };
    if (!checkText(text).ok) return { error: 'That entry contains content that is not allowed.' };
    if (mem.journals.length >= LIMITS.journals) return { error: 'Journal is full.' };
    const j = { id: nid(mem), keys: k, text, enabled: true };
    mem.journals.push(j);
    return { ok: true, journal: j };
  }

  // Paste a Kindroid-style text block: "Backstory: ... Key Memories: ... Response Directive: ... Example Message: ..."
  function parseKindroidText(text) {
    const map = { 'name': 'name', 'backstory': 'backstory', 'key memories': 'keyMemories', 'response directive': 'directive',
      'example message': 'example', 'avatar description': 'appearance', 'appearance': 'appearance', 'user persona': 'player', 'your persona': 'player' };
    const re = new RegExp('^\\s*(' + Object.keys(map).join('|') + ')\\s*:\\s*', 'gim');
    const out = {}; const marks = []; let m;
    while ((m = re.exec(text))) marks.push({ key: map[m[1].toLowerCase()], start: m.index, body: m.index + m[0].length });
    marks.forEach((mk, i) => { out[mk.key] = text.slice(mk.body, i + 1 < marks.length ? marks[i + 1].start : text.length).trim(); });
    return out;
  }

  function blockedLine() { return '[Scene stopped: this content is not allowed in SpaceDream.]'; }

  const api = {
    MOODS, HINTS, REL_KEYS, LIMITS, CFG, chatTone,
    defaultCharacter, PRESETS, PRESET_LIST, presetCharacter, temperamentText, STAGE_GUIDE, compSex, captainSex, sexify, newMemory, DEFAULT_KEY_MEMORIES, validateCharacter, checkText, parseReply, sanitizeMeta,
    buildPrompt, repeatsOpening, overusedPhrases, triggeredJournals, selectFacts, similarity, addFact, addJournal, parseFacts, parseKindroidText,
    openRouterLLM, VOICE, voiceMessages, parseVoiceSse, openRouterVoice, voiceRead, ELEVEN, elevenText, elevenBody, elevenVoice, PCVOICE, pcVoiceBody, pcVoice, koboldLLM, LOCAL, localLLM, localModels, localBase, localOf, stubLLM, PIC, picPrompt, refWearOf, lookPrompt, nudePrompt, nudePicPrompt, dressPrompt, photoFacts, photoAskPrompt, parsePhoto, photoPrompt, imageGen, KPIC, koboldImageGen, koboldImageModel, EYES, eyesPrompt, parseEyes, eyesOk, picLine, COMFY, comfyDetect, comfyWorkflow, comfyFill, comfyImageGen, comfyResult, comfyCancel, fixUrl, comfyName, LYRA_LOOKS, trimCut, inventsEvent, npcPrompt, parseNpc, DEFAULT_BARKS, shortText, craftMapPrompt, parseCraftMap, craftNamePrompt, parseCraftName, itemEn, itemsEnPrompt, parseItemsEn, stubCraftMap, barksPrompt, parseBarks, interestsPrompt, parseInterests, interestsToText, interestsFromText, checkPrompt, classifyPrompt, parseClassify, courseKeywords, COURSE_TO, CHECK_TYPES, usageInfo, cutInfo, usageOf, listOpenRouterModels, create, blockedLine,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Companion = api;
})(typeof window !== 'undefined' ? window : globalThis);
