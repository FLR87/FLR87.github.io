# SpaceDream — status

Build: **0.19.4.349** · choose what loot to take; cloth at every station; a thing's picture as a reference; craft from a picture; show her a picture (📎); stable = 0.18.6.319 · 2026-12-09
Design doc (ТЗ): `docs/TZ.md` — the source of truth, kept up to date with every version. A Claude Docs copy exists at https://claude.ai/artifact/8SB5FYrRnRatPqtueBh1MB (may lag behind the repo file).
Play online: https://flr87.github.io/  (repo FLR87/FLR87.github.io holds the project sources; GitHub Actions builds site/ and deploys it to Pages)
Local project: X:\GamesOther\_SpaceDreamProject  (git repo, remote origin = FLR87/FLR87.github.io, branch main)
Default test model: deepseek/deepseek-v4-flash-0731 on OpenRouter (Dolphin Mistral 24B was too weak).

## Principles (see design doc)
- No "god mode": only what exists in the game exists; her condition and items come from game state; relationship has mechanical effects.
- No visual novel: no scripted branches or hidden flags; story emerges from systems (state, condition, relationship, memory, events, dice).
- Dice decide attempts to persuade / ask / flirt / order into risk; the model only plays out the result.
- Game state is changed only by code; the safety filter is code; all characters 18+; the API key never goes into a save.

## The game today (0.15.3) at a glance
- **Your PC's model answers at once (0.15.3, a friend's LM Studio test):** a reasoning model like Qwen3 spent 90% of a reply thinking; now it is asked to answer at once unless «Let the model think before it answers» is on (Settings → Companion AI → Your PC).
- **Four stats, kits in three places (0.15.3, the big shake-up):** a thing to wear gives at most Armour, Power, Dodge and Air, plus skill points. Aim and Crit are gone: crystal, gem, tech, rings, a gun now give Combat / Survey points (criticals come from Survey since 0.15.1), and the damage type text (blade / kinetic…) is gone. Each stat works in more places: **Armour** — defence on foot, hazard damage in a wreck, a drilling burst, and now her injury and fight stress (it replaces the old «armour on her» rule) and the blow when you are boarded (a lost ship fight now costs you up to 10 health, less in armour); **Power** — weapon damage, the drill-ram in a ship fight (+1 a point, at most +10), forcing a jammed door and breaking crates open in a wreck (+1 to the roll per 3), and a tool with Power drills faster (up to −15%); **Dodge** — their hits on foot, evading in a ship fight (a little better), a hazard hurts less in a wreck; **Air** — suit air in a wreck, the bridge of a wreck. The item condition (35-100%) is gone: a worn find is one step rougher in quality (rough / decent / fine), a hard knock in the hold makes a crate a step rougher. Kits: a **medkit** aboard (Ship → Skills, under Health) halves the time a wound needs, yours or hers, no roll; a **stim** works in a wreck (+2 to your rolls for three turns); a **grenade** in a wreck blasts a jammed door or a fire next door (an Engineering roll), and works against scavengers as in any fight on foot. Older saves: a worn stack becomes a step rougher, a worn unique thing keeps its price.
- **Her skills, one system (0.15.2, the big shake-up):** Lyra has two skills, Drones and Tech (1-100), and nothing beside them. The old 0-5 «drone skill» is gone: its effects (probing a signature, steering through a nebula, her help in the field) now read Drones — a drone level per 4 Drones past the start, at most 5. Fixing her drones together, a probe and a scouted wreck teach her Drones (about a level a session of fixing), and a new level shows in the journal («Lyra got better: Drones 14.»). The Crew card shows «Her skills: Drones · Tech». Her pace at Speed is no longer a skill: the card game keeps it as its own hidden setting. Older saves fold the counter in (4 Drones a level, never less than before; the card pace stays).
- **Her AI on your PC: KoboldCpp, LM Studio or Ollama (0.15.1, owner 05.12):** Settings → Companion AI → «Your PC» with a program list. The address follows the program (5001 / 1234 / 11434) with its hint (LM Studio: start the server and turn on «Enable CORS»; Ollama: OLLAMA_ORIGINS); an optional API token (LM Studio 0.4+; kept on the device like the OpenRouter key, never in a save); «Check and load models» lists what the server offers; a model and a separate model for 18+ scenes (empty: the first the server offers). A reasoning model's `<think>` part never reaches her words. The game's safety filter is the same for every provider. Older saves keep KoboldCpp at its address; KoboldCpp pictures work as before.
- **Five skills (0.15.1, the big shake-up):** the captain's eight skills are five, and each works in several places. **Piloting**: flying, fuel, nebula and debris, maneuvers and escape in the ship fight, and now footwork on foot (+1 dodge per 25). **Combat** (was Shooting + Melee): the ship's guns, guns and blades on foot, forcing doors in a wreck. **Engineering** (was Craftsmanship + Tech): the workbench, wrecks, consoles, medkits and grenades, and now repairs — a station repair costs up to 28% less, and in a ship fight your hands help her repairs (+1 per 20) and make the emergency patch and the shield overcharge stronger. **Survey** (was Mining + Perception): sensors, scans, signatures, and now reading the rock while drilling (a light roll on a steady rock: it teaches a little and a success now and then finds a seam, one unit more) and weak spots in a fight (Combat crits one number earlier per 40 Survey, at most two). **Speechcraft** (was Trade): prices and contracts, and now talking pirates down, a cheaper lair toll and a new action on foot, «Demand surrender» (a roll against their nerve, harder while their leader stands; a disaster steadies them). An older save merges: each new skill takes the higher old level plus a quarter of what the lower learnt; knacks move (Marksman and Brawler → Killer instinct, Bargain hunter → Haggler, Fine print → Broker); nothing learnt is lost. A new game starts every skill at 5 (Perception used to start at 7 from the places seen at the start).
- **The big shake-up (0.15.0, owner 05.12):** feature freeze while the systems are audited and reworked. `docs/AUDIT.md` lists every skill, stat, tag, category, slot, module, room, activity, resource and modifier with where it comes from, where it is used and whether it makes a choice; the owner approved the plan 0.15.0-0.15.6 (skills 8 → 5: Piloting, Combat, Engineering, Survey, Speechcraft; her skills one system; stats 7 → 4; tags 21 → 14; duplicate categories go, every kind of thing keeps its own slot; a new kind «Other», never worn; activities 30 → 21; logic out of the UI). `tools/sim.js` plays 2.5 h with the real functions (baseline `docs/sim-0.14.10.txt`). First fix: «Fix her drones together» (and the other activities and projects that use something up) took any thing with a metal or tech tag — the captain's worn ring, a crafted tool, decor, a crate; now only a material or food.
- **Things to wear among the finds (0.14.10, owner 05.12):** a wreck, a pirate ship, a crew you helped or a debris field now and then gives one ready-made thing (about 1 loot in 8; wrecks 12%, pirates 15%, distress 8%, debris 5%): clothes, a jacket, a cap, boots, a dress, leggings, earrings, a bracelet, a ring, a pendant, gloves, a knife, a pistol, a wrench — fitted to where it came from (a raider's coat or knife from pirates, slippers or a party dress from a wreck) and to the depth; sometimes a belt kit (medkit, stim, grenade). With 18+ on, a fifth of them are intimate (lace bra or panties, a satin set, a nightie, fishnet stockings), never from debris. Cheap (7-25 cr), unique, named in English with a look for the pictures; to the captain's locker (left behind when it is full) — wear it, give it, sell it or throw it away. Not handmade, so it fits no workbench order.
- **Photos in the pictures file (0.14.9):** «Export this face» takes the photos taken with that face, «Export all faces» all photos; the import adds photos it does not have (only the pictures and plain words: caption, day, clock, room, sector, size, solo / pair, 18+ mark, face), never replaces; a file from before 0.14.9 still imports. The 18+ warning counts explicit photos too.
- **She changes on her own (0.14.8, owner 05.12):** she is told which of her own things she may put on or take off right now and marks one in her reply (meta `wear`); the code checks it and changes the wardrobe, the journal says «Lyra put on …», the picture follows. Never a thing she called not her style or past her limits; an explicit thing only with 18+ at «close» and in private (her cabin or an intimate moment); taking off anything that bares her only inside an intimate moment the game holds, never drunk, the last layer only with 18+; not in danger, a fight, a sortie, a try-on or strip Speed; at most 4 changes a game day. Her dressing for work and for rest / a date (0.8.1) stays as it was.
- **Folding cards (0.14.7, owner 05.12, mockup approved):** a tap on a card's title in the Ship tab (Inventory, Workbench, Wardrobe, Skills, Ship, Crew, Log) and in Settings (Language, Companion AI, Save, …) folds it to the title with a short summary (hold 0/30 · mine 1 · hers 2; health and the best skill; energy and stress…); ▸ folded, ▾ open; kept per card on this device; all open by default; Skills stays open while a knack waits to be chosen; Settings folds in place, what was typed stays.
- **Richer intimate scenes (0.14.6, owner 05.12: explicit scenes came out short and dry):** with 18+ on, when the game holds the moment as intimate (her yes to an intimate ask of size 2+, an intimate activity running or starting, undressing she agreed to, a strip Speed hand, or her yes that still holds), her reply gets a scene block (stay in the moment, her feelings and body, senses, she is an active partner, plain words allowed, no fade-out or summary, several paragraphs; her limits and the safety rules stand), 2500 tokens instead of 1500, never the brief mode, and, if set, its own model (Settings → Companion AI → «Model for 18+ scenes», OpenRouter). Without 18+ or without a yes nothing changes.
- **Ask her to take it off / put it on (0.14.5, owner's idea 05.12):** her worn things have «Ask her to take it off». The code sizes the ask by what it bares: jewellery, shoes, an outer layer = a small request; a top, a bottom, a dress, a suit, or underwear under clothes = intimacy size 2; underwear with nothing over it or an intimate piercing = size 3, only with 18+ on. Her yes takes it off (kept for later); her limit «strip» is a no with no roll; the consent line (drunk) and «her yes holds» work as for any intimate ask; not in danger, not during a try-on or strip Speed. In chat the classifier is given her things, numbered: «зніми куртку», «вдягни сукню» become the same game ask and roll, and she plays the result in her reply.
- **Throw away what she wears (0.14.4, owner 05.12):** her worn things have 🗑 too. She changes off-screen: into a thing of hers kept «for later» for that place, or, if she would be left without a top or a bottom, back into her usual clothes (the button never undresses her). Not during a try-on or strip Speed. Her memory: the captain threw away what she was wearing and what she changed into.
- **The wardrobe by zone (0.14.3, owner-approved mockup):** a You / her toggle on top, then zones Head & face · Body · Underwear · Legs & feet · Jewellery · Gear. Each zone header says «N on · M more» and folds on a tap (Gear starts folded while nothing there is on). Worn things first (a dress or a set once, with a teal edge and both slots), an empty head / bare feet row when nothing in that zone is worn, then the spares of that zone: 3 shown, «+N more ▾» for the rest. Buttons sit side by side: Wear / Ask her to wear it + 🗑.
- **Throw things away (0.14.2, owner 05.12: a pile of near-identical shorts in her drawer):** every thing to wear in the wardrobe (hers and yours) has 🗑; a second tap within 5 s («Tap again to throw away») removes it for good, no money. Not while it is worn (hers: she is wearing it; yours: take it off first). Her memory notes that the captain cleared it out of her things. Pictures of looks stay until deleted on the face screen.
- **A workbench category per slot (0.14.1, owner 05.12):** new categories bra, panties, stockings or tights (legs), dress (always top + bottom), jacket or coat (outer layer; can give armour / air from its materials), headwear (perception), earrings and bracelet (what jewellery gives), piercing (body); with 18+ also nipple piercing and intimate piercing (explicit). A plain bra or panties is not explicit (a revealing / sexy style makes it so); «lingerie» stays the 18+ set or bodysuit. The model is told to pick the most specific category; the offline stub knows the new words (a «nipple ring» is a piercing, «a bra with nipple cutouts» is a bra). Buyers at stations may order earrings, a bracelet, a dress, a jacket or headwear.
- **More slots, as in life (0.14.0, owner 05.12: a bra and panties could not be worn together):** her and his slots are now head, face, ears, piercing, neck, outer layer, top, bra, nipple piercing, bottom, panties, intimate piercing, legs, feet, wrist, accessory, two rings, and the gear slots. Where a thing goes comes from its category and its own words (`slotsOf`; English, Ukrainian, Russian; the English record counts too): lingerie is a bra, panties, both (a set, a bodysuit, or a thing named by neither) or stockings; a top is a top, an outer layer (jacket, coat, robe, cardigan…) or a dress / jumpsuit / nightgown that takes top and bottom; stockings, tights and socks made as shoes or trousers go on the legs; jewellery goes to ears, wrist, neck, face, head, a ring, a body piercing, or a nipple / intimate piercing (always explicit: 18+ to wear, never drawn without the 18+ picture toggle, no stand-in). A two-slot thing takes whatever sat in either slot off (`putOn`), is listed once (`top + bottom`) and comes off whole. Saves move on load (`pruneWardrobe`): «underwear» becomes bra + panties, stockings leave the feet, a dress takes the bottom. Her picture says what covers what (bra under the dress and the jacket, panties under the lower garment, a jacket open over the top, a nipple piercing under the bra); a modest stand-in of underwear is swimwear (bikini top / bottoms / a simple bikini). Strip Speed: jewellery, shoes, outer layer, top, bottom, legwear, then her bra and her panties (his basics have no bra; piercings stay on); a dress is one piece. Looks get new keys, so pictures are drawn again once.
- **One moment, one answer (0.13.25, owner 05.12):** after a yes to undressing, «lick…» and «kiss your other lips» went with no roll («she already said yes»), the model played a lecture about crude words and «slow burn», and the «Ask to come in» button showed «0% she says yes». Three fixes: (1) her yes remembers what it was to (`checks.granted.goals`, explicit asks only): something smaller or what she agreed to is not rolled, a new explicit step is rolled with +6 «in the moment» (about 70% at devoted); a no to that step is a no to it only (the moment goes on, pressure counts). Kisses and touches (size 2) are one moment as before. (2) The held-yes prompt is as firm as a success: the answer is yes, now, never turned into a no, no lecture; for every intimate success crude or playful words are never a reason to refuse, and «slow» is about the road to a first yes. (3) The cabin buttons tell an answer with no roll as it is (`askView`): her yes holds → «she already said yes — no roll»; her no holds / too drunk / too early → the button is off with the reason.
- **A yes is played now (0.13.24, owner 05.12):** «can you take everything off for me?» rolled a success, and she answered «yes, but first I want you to see me…». `checkPrompt` now adds to every success (not words that land, not a partial): it happens in this very reply — no «but first», no «later», no new condition, no talk instead of the act; her own way and style is how, never whether or when; without adult mode an intimate scene stays off-screen. The wardrobe still does not change from a chat yes (queued below).
- **What is worn under what (0.13.23, owner 05.12, after a picture with footless stockings):** the picture prompt lists her things from the inside out (`layered`: underwear, legwear, clothes, shoes, belt, jewellery…), each with where it sits — underwear under the top / lower garment (seen only where uncovered), stockings covering legs and feet, their tops under the lower garment and under shoes, a pendant over a top, shoes over legwear. With legwear and no shoes the line is «her feet are covered only by the legwear» (not «barefoot»). The same list goes into photos of the moment.
- **An English record of things (0.13.22, owner 05.12: a pendant and stockings were lost in her picture):** the workbench call in another language also returns `en` { name, desc, looks }; pictures and photos are drawn from it (`outfitLook` reads `it.en`), the screen keeps the words the thing was made with. Things made before get it in one batch call with a real model (`itemsNeedEn` → `[TASK:ITEMSEN]` → `setItemEn`; at most 12 a call, a minute apart; a thing in plain English needs none). Stockings / tights / socks are «on her legs» whatever slot they take (`LEGWEAR`), so the rest stays barefoot; the picture prompt numbers every thing and asks for each one to be clearly visible. A look with a new record has a new key, so it is drawn again once.
- **Her invitation holds through a craft (0.13.21, owner's bug 05.12):** she invited the captain into her cabin, a craft was running at the workbench; its first tick ended the scene (any ship work did) and `herRoom` put her at the bench, so the model played her sending him out; past the watch her yes had run out and the retry was rolled and failed. Now the workbench runs on its own (`QUIET_ACTS`): a craft keeps the scene, she stays in the room she led him to, her cabin stays open while he is in it, and her yes (`checks.granted`) holds while they stay in that scene (`sceneHere`, `grantedLive`). The ship doing anything else (a flight, drilling…) still ends the scene, and then the yes runs out after a watch as before. Starting a time-together activity still waits for the craft to finish.
- **A photo of the moment (0.13.20, mockup approved 05.12):** 📷 by «Send» in the journal opens a sheet like the owner's «Auto-selfie» example: size 1:1 / 2:3 / 3:2 (1024², 832×1248, 1248×832), Solo / Pair (with the captain from «Your appearance»), «Show in the chat», «Allow 18+» (only with 18+ on and pictures on the player's PC), the cost line, the gallery. The game gives the facts (`photoScene`: place and room, clock and watch, sector, what she wears now less what strip Speed took off, the activity, her mood; an intimate photo only during an intimate activity she said yes to; never explicit while she is drunk); one short call (`[TASK:PHOTO]`) gives a pose and a 1-2 sentence caption in the chat language (filtered: a pose never undresses her); the code builds the picture prompt (`photoPrompt`) and the face in use draws it. A waiting preview stands in the chat where it was asked for, then the photo with its caption; a tap opens it full screen (save to device, gallery, delete with a second tap), ✕ or a tap outside closes. Kept in the browser (IndexedDB store `photos`, never the save); her memory notes that a photo was taken. Nothing in the game changes.
- **The phone tunnel address (0.13.19, owner 05.12):** the owner typed the trycloudflare host over the default and kept `http://`; an https page cannot reach plain http, so «not reachable». `fixUrl` (ComfyUI and KoboldCpp addresses): an address off this PC / home network always goes over https, no scheme gets one by the same rule, a trycloudflare host loses a port; local addresses stay as typed.
- **Draw ahead (0.13.18, preview approved 05.12):** with pictures on the player's PC her card has «Draw ahead (your PC)» (off by default, remembered) and «At most per session» 10 / 30 / 100 / no limit. While the page is open, every 3 s, when nothing else is drawing, the PC draws the next look of the queue for the face in use: what she wears now, each of her things put on over it, each worn thing taken off (`outfitAhead` in logic: never past her limits, explicit things only with 18+ on the PC, the wardrobe left as it was), then a second version of looks that have one. A picture the player asks for goes first (the queue waits); an error stops it and says why; the status line shows done / limit, the queue and the look being drawn. The game does not remember past outfits yet (a later idea).
- **Export / import of faces (0.13.17, preview approved 05.12):** under the faces list «Export all faces» (one `.spacedream-pics` file, its size shown) and «Import from a file» (adds, never replaces); the face screen has «Export this face». The file is JSON `{ format: 'spacedream-pics', v: 1, made, faces, looks }`: pictures (`src` / `full` / `nude`), seed, model, looks text, name, look labels and the explicit mark; never the save, keys or settings. A warning shows when the pictures include 18+ ones. Import checks every picture is an image data URL; a known face keeps its name (gets a missing nude base / full picture), a known look gets the new versions as older ones (up to 12), the same picture is never stored twice; the note says what was added and what was already here.
- **The face screen (0.13.16, preview approved 05.12):** a tap on the face in use (Comms → Character → Faces) opens it: her picture and, with 18+ on the PC, its nude base (tap = big view); a name (kept in the browser); «Looks (n) · pictures (m)» as a 3-column grid (the version in use, «N versions», a label; explicit looks only with 18+ on a local model); a tap opens a look's versions: «Use this version», «Big view», «Delete this version» (not the last one), «Delete the look»; «Delete this face» asks with a second tap (the built-in Lyra cannot be deleted; deleting the face in use falls back to the built-in one or the silhouette).
- **Sharper pictures (0.13.15, owner 05.12: artifacts in the eyes):** ComfyUI draws at 832×1248 (~1 MP, Qwen's own size; was 640×960, the eyes had 6-8 px), every picture prompt asks for «a sharp detailed face with clear natural eyes» (with Lightning, cfg 1, a negative prompt does nothing), and each picture keeps its full-size JPEG (`full`) for the big view and as the reference of later edits (the 512-wide copy stays for the window and lists). About 1.5-2× the time per picture.
- **Faces (0.13.14, owner 05.12, preview approved):** an edit model dresses far better than it undresses. With 18+ on the player's PC her card has «Start nude (18+)» (remembered in the browser): the four variants are drawn nude from her looks text; «Pick and dress her» dresses the picked one in the chosen bikini (`dressPrompt`, the nude picture as the reference, no 18+ LoRA); «Use this face» keeps both as one face (`refs` record + `nude`), «Dress again» redraws only the bikini. The archive is now a list of faces (`Faces (n)`: looks / pictures, nude base ✓, seed; a tap switches her window and every look). An explicit look is drawn from the face's nude base (18+ on the PC only). «Redraw» keeps the older version (`old`, up to 12 per look). Without 18+ or with OpenRouter nothing changes.
- **Nude variants (0.13.13, owner 05.12):** the 2511 + two LoRA edit of her reference came out flat, while the text-drawn bikini variants had a good face and detail. The «Nude test» is now «Nude variants (4)» in her card (18+ and ComfyUI / KoboldCpp only): four pictures drawn from her looks text like the bikini variants (`nudePicPrompt`: the same checks as `picPrompt`, an adult age, fixed words; both 18+ LoRAs), one by one with a progress line; tap one for the big view; not kept (on a PC, right-click the big picture to save it).
- **Her yes holds for the moment (0.13.12, owner 05.12):** like her no (0.12.2), a yes to a touch or more holds for a watch of game time: the same or a smaller intimate ask is carried on with no roll («she already said yes — no roll»), no pressure and no relationship gain; something bigger is a new question and is rolled. A no, trouble aboard (hazard, towed), a stage that no longer fits or a watch passing ends the moment; drunk consent still says no first. The model is told it is in the middle of it and carries on.
- **Qwen Image Edit 2511 (0.13.11):** owner's test 05.12: the 2511 LoRA on 2509 gave only weak anatomy. The installer's Qwen packs are now 2511 (`unsloth/Qwen-Image-Edit-2511-GGUF` Q8_0 / Q6_K / Q4_K_M / Q3_K_M + `lightx2v/Qwen-Image-Edit-2511-Lightning` 8-step bf16; the same text encoder and VAE), it offers to remove the old 2509 files, and «18+ LoRAs» (default no) brings two: MCNL v1 (`ScottzillaSystems/qwen-image-edit-plus-nsfw-lora`, 0.6 GB) and `Baraje/SexGod_NSFW_Female_Nudes_QWEN_Image_Edit_2511` (2.4 GB). The game takes 2511 first, the Lightning LoRA of the same version, the template's `FluxKontextMultiReferenceLatentMethod` = index_timestep_zero on both conditionings (the input name read from /object_info), shift 3.1, 40 steps / cfg 3 without Lightning; explicit pictures chain every 18+ LoRA (0.8 each when two) with «nsfw, Nude.». «Check ComfyUI»: «Qwen Image Edit 2511 + Lightning + 18+ LoRA x2». A 2509 alone still works as before.
- **18+ anatomy LoRA (0.13.10):** the nude test worked after the edit-order prompt, but Qwen draws a mannequin (no anatomy). The installer now offers (default no) a community LoRA, `ScottzillaSystems/qwen-image-edit-plus-nsfw-lora` (MCNL v1, ~0.6 GB, made for Qwen Image Edit 2511; no 2509 one worth taking exists, the architecture is the same); re-running the installer keeps ComfyUI and the models and only adds it. `comfyDetect` finds it (`d.anatomy`, a LoRA named nsfw / nude), «Check ComfyUI» says «+ 18+ LoRA», and the workflow chains it after Lightning with its trigger «nsfw.» only when `nude && anatomy`: the nude test and her explicit looks (`k.look.explicit`), never ordinary clothes or the bikini variants. If it is weak on 2509, the next step is the 2511 stack.
- **Running on the owner's PC (05.12):** the installer worked on Windows (after the 5.1 fix), «Check ComfyUI» found Qwen Image Edit + Lightning, the first outfit picture took 63 s (8 steps × 5.75 s; the model is partly offloaded on 12 GB). Faster options if wanted: the 4-step Lightning LoRA or the Q3_K_M pack.
- **Nude test (0.13.9):** with 18+ on and pictures drawn on the player's PC, the character card shows «Nude test»: one picture of her, fully nude, from her current picture (`Companion.nudePrompt`: fixed words, the card's adult age required). Not kept anywhere and never sent to OpenRouter; the game state is not touched.
- **Installing and removing (0.13.8):** the installer lists the drives with their free space and opens the usual Windows folder window (or takes a typed path); everything always goes into a folder named `SpaceDream-ComfyUI` in the place picked. pip keeps no cache, so nothing is left outside that folder except the desktop shortcuts. `Uninstall SpaceDream ComfyUI.bat` in the folder shows the size, asks y/n, stops ComfyUI / the tunnel run from there, removes the shortcuts that point into the folder and the folder itself; it refuses a folder without `spacedream-pack.txt` or with another name. Not yet run on Windows here (no PowerShell in this sandbox).
- **The ComfyUI installer is checked (0.13.7):** every file it downloads was looked up on HuggingFace with the installer's own rule (shortest matching name): all found, none gated. Fixed: the Lightning LoRA rule would have taken the old Qwen-Image-Edit (not 2509) LoRA; `Comfy-Org/Qwen-Image_ComfyUI` → `Comfy-Org/Qwen-Image`, `Comfy-Org/Lumina_Image_2.0_Repackaged` → `Comfy-Org/Lumina-Image-2` (renamed; the old names only redirected). The game's workflows match the official ComfyUI templates (`comfyui-workflow-templates-json` 0.1.151: node names, inputs, the model chain, 2509 «Comfy Original» 20 steps / cfg 2.5, Kontext guidance 2.5); any required input a newer ComfyUI adds gets its `/object_info` default (`comfyFill`). 7zr.exe link checked.
- **Modest stand-ins (0.13.6):** an explicit thing that is not drawn as it is (OpenRouter, or 18+ off) shows as the nearest modest thing of the same kind in the same place: a bra → a bikini top, lace leather shorts → leather shorts, lingerie with no garment word → a simple bikini, a negligee / nightwear → a knee-length satin slip dress (`modestOf`, English and Ukrainian / Russian names). In a worn look nothing on her feet means barefoot; her usual clothes keep «shoes that suit». Owner's report 04.12: lace leather shorts + a bra + a pendant came out as a T-shirt, jeans and heels, because the hidden things became «everyday clothing».
- **Her pictures through ComfyUI (0.13.4):** «Her pictures» → ComfyUI on your PC (free): an address (default http://127.0.0.1:8188), «Get the installer», «Check ComfyUI» (names the model it found). The game finds the models in ComfyUI itself (/object_info) and builds the workflow: Qwen Image Edit GGUF (+ the Edit Lightning LoRA: 8 steps, cfg 1; without: 20 / 2.5) or Flux Kontext GGUF; her reference is uploaded, the prompt queued, the picture read back. The installer `SpaceDream-ComfyUI-Setup.bat` (on the site): finds the video card (nvidia-smi), video memory, RAM and free disk, offers packs (Qwen Image Edit 2509 Q8_0 / Q6_K / Q4_K_M / Q3_K_M + Lightning, or Flux Kontext Q4_K_S) with the recommended one marked, finds the files on HuggingFace by name pattern, sets up a portable ComfyUI with ComfyUI-GGUF, downloads with resume, makes «Start SpaceDream ComfyUI» (with --enable-cors-header) and optionally «Start with phone access» (a Cloudflare quick tunnel) on the desktop.
- **18+ pictures (0.13.5):** with 18+ on and pictures drawn on your PC (ComfyUI or KoboldCpp), her explicit things are drawn too (`outfitLook(state, { explicit })`), the prompt says she wears only what is listed, and «nudity» leaves the negative prompt. OpenRouter never draws them. The hard bans stay in every mode.
- **Her pictures on your PC (0.13.3):** Settings → Companion AI → «Her pictures»: OpenRouter (paid, in the daily limit), KoboldCpp on your PC (free) or off — separate from the text provider. For KoboldCpp: its address and the image model loaded there (Flux Kontext / Qwen Image Edit / Qwen Image Edit + Lightning LoRA / a plain model), «Check the image model». The four variants are drawn one by one with a progress line; outfits are drawn only by a model that takes her reference (a plain one draws variants only, and the window says why). A negative prompt keeps her dressed; the game's own checks are the same. From the website on a phone KoboldCpp must be reached through its https tunnel.
- **Her outfit picture (0.13.2):** the window and the big journal portrait show her in what she wears. Her picked reference + the look of her visible things (each thing's own looks words or its name) = one picture, drawn by OpenRouter when it first shows (about $0.018, counted as «pictures») and kept in this browser by face + look; the same outfit again costs nothing. ↻ in the window redraws the current look. The default Lyra in her usual clothes has a built-in picture. Explicit things are never drawn: with only those on, she shows in her reference picture. Without OpenRouter her reference stands in and the window says why.
- **Her picture (0.13.1):** Comms → Character → «Her look»: a «Looks» field (her body and face; the model reads it too; the default Lyra has copper-red hair in a high ponytail, blue-grey eyes, freckles, a slim athletic build), a bikini colour (black / white / red / blue) and «Make 4 variants» (OpenRouter's picture model, Seedream 5.0 Flash by default, about $0.018 each, counted in the daily limit as «pictures»); tap one to pick, tap again to see it big, «Pick this one» makes it her reference, «4 more» draws again; the archive keeps every earlier reference (and the built-in one) to go back to. The default Lyra comes with a built-in picture. The bubble shows her face, the window her full height, the journal header her portrait. Pictures live in this browser (IndexedDB), never in the save. Without OpenRouter the button only says why. The picture model is a field in Settings → Companion AI. Outfits: 0.13.2.
- **Her avatar window (0.13.0, layer 0.13 «her picture», step 1, the owner approved the preview):** a square bubble with her picture floats over every screen; drag it anywhere, on release it snaps to the nearest side, pushed against the edge it hides by half; a tap opens her full height beside that edge with what she wears (▾ folds, ⇄ the other side); the place is remembered. In the journal it is not floating: the header shows a square portrait, a tap makes it bigger with what she wears (the chat moves down, nothing is covered). In a fight, a sortie and Speed an open window folds and the bubble sits half behind the edge, off the buttons. While you type anywhere it fades and lets taps through. The picture is a drawn placeholder for now.
- **Gym (0.12.11):** a room fitted at a station (300 cr); "Train together": stress well down, energy down now, the next rest at a station restores half as much again; the captain's Melee learns (its daily cap holds); not while she is hurt; she can invite you there too.
- **Read or watch together (0.12.10):** in your cabin, with a book or film datachip (a new gift: the classic film, sold at agri stations and the hub) or a ship's log chip from a wreck; the game picks something you have not shared yet; a new one becomes a fact in her memory ("we watched … together"), a topic to talk about; once shared, it is "again".
- **Strip Speed (0.12.9, 18+, from "close", her cabin):** the same card game, but each lost hand takes one thing off the loser, outermost first: what is really worn (jewellery, a ring, a hat…) and the everyday basics (boots, top, trousers, underwear), so it works with an empty wardrobe. She agrees through an intimacy roll (her limits: "strip" is a new tag in her adult side, a limit is always a no). Her last piece is her own call (a roll, size 3: a no ends the game with a laugh); the captain's last piece she may forgive (fixed by the seed). After each hand: "Another hand" (a new deal, no new roll) or "Enough"; walking away mid-hand ends it. Nothing leaves the wardrobe: both dress again at the end. She reacts to every hand.
- **She tries things on for you (0.12.8, 18+):** a new activity in her cabin (from "friends", with her cabin open): she shows up to three of her own intimate things (lingerie, nightwear, revealing; gifts or his handmade), the ones she likes first, never past her limits; an intimacy roll (size 2) decides; on a full yes she keeps the first on (her wardrobe), the first time is a moment. Without 18+ it is not listed.
- **Her invitation, a real place (0.12.7):** when Lyra asks the captain to come with her to a room (the bridge, the galley, the workshop, a fitted room; her cabin from "friends"), the model marks it in meta (`invite`), the code checks it, and the same idea card offers "Let's go" / "Not now". "Let's go" opens the interior with both of you in that room ("Lyra is here · you too"); her invitation to her cabin is her own yes (no roll) and opens it to the captain till the end of the day (the first time is a moment). She is told the room you are in, so she does not play the scene somewhere else. The scene lasts until the ship does something (a flight, drilling…). What happens in her cabin keeps its own rolls, limits and the 18+ setting. In chat, "йду" / "так" right after her invitation follows it too.
- **Her idea, a real move (0.12.6):** when Lyra suggests taking the ship somewhere (the station, the contract, a sector inward / outward, the nearest rock of an ore, a known wreck, outpost or pirate lair in this sector), the model marks it in meta with a key from the game's list, the code checks it (fuel for the whole way, oxygen, busy, charted), and the map panel shows a card "💡 Lyra: her idea" with "Let's fly" (the same autopilot as a course order) and "Not now" (no roll, a small note for her). Her invitation to a light activity shows on the same card ("Let's do it", no roll). In chat a plain "yes" / "давай" right after her suggestion sets the course too. The idea fades after ~150 s of game time.
- **Pirate lair (0.12.5):** in about half the sectors from depth 2, a lair held by a named leader with a nature (cruel / vain / cunning / greedy / proud) and a memory of you. In sight of it: pay the toll (their crews let you pass for 3 game days), slip in to the dock (🎲 Piloting with her drones; fail: the guard ship fights), or break the guard ship (the ship fight; the dock stays open about a game day). Inside it is a sortie: guards hold rooms (storm them: the fight on foot), the barracks, the stash, and the leader's den with the strongbox. A beaten leader brings the station's bounty and a quiet sector until a new one takes over (5 game days); one who runs comes back, holds a grudge (a higher toll, their crews ask more and listen less) and their men are back in the rooms a game day later. Near a lair its crews hunt more often.
- **Sortie into a wreck (0.12.4):** alongside a wreck, "⛑ Go inside" (8% of the ship's oxygen fills the suits): a full-screen plan of the wreck, 8-16 rooms by class (courier / skiff 8-10, cutter 10-12, yacht 10-13, ore hauler 13-16) from the seed, the airlock first, the deeper the richer and the riskier (reactor deepest, captain's cabin with a safe, armory, med bay). Suit air 60 (+ gear): a step costs 2, a search 4; the way back is always shown on the bar. Hazards at the doors (live panel, buckled deck, hull breach, fire, jammed door) are rolls of your skills (Tech, Perception, Piloting, Melee); searching is a Perception roll (Tech for the reactor's cell). The cargo hold, the bridge and the reactor are the same sections the ship can cut from outside: taken once. Lyra beside you: her idea (drone ahead / clear a hazard / search here) needs no asking, anything else is an order (a request roll); she can hold the airlock (scavengers half as likely). The longer you stay, the likelier scavengers come aboard: the fight on foot, then the sortie goes on (or ends if you run). One who goes down is carried out by the other (trust, a memory). The wreck remembers what you saw; scavengers strip the near rooms after 2 game days, the middle after 3, the far after 5. In the fight on foot Lyra now takes orders too: attack, cover you (+defence), patch you up, mark a target.
- **Ship fight (0.12.3):** the same rule as everything else — your shots roll Shooting, your maneuvers and escapes roll Piloting (the old chance is now the difficulty: a new captain fights as before, ~81 / 58 / 37 / 17% at depth 1-4; skill 50 ~97 / 88 / 71 / 50%); a partial is a graze or a sloppy move (they get a clean line), a natural 1 jams the gun or leaves you wide open. Lyra has skills of her own, Drones and Tech 1-100 (from 10, plus her old drone practice), that grow in fights (2 levels a skill a game day); each turn she has an idea and does it without asking; anything else is an order — a request roll on trust and stress, and a no means she does her own idea (the screen shows the obey chance). Joint move: the Pincer (trust 50+, once a fight: your shot and her drones on one spot). One compact screen like boarding (approved preview): their ship with the intent, the range strip, your ship with a one-line power row (adjust opens the controls), the last turn with the dice, your move in three columns, her purple panel. **Fix:** since 0.6.2 every won ship fight with nothing worn in the hold was also counted as a boarding (half the ore, a quarter of the credits, her injury); now only a lost fight is.
- **Fight on foot (0.12.2):** a won pirate fight offers "Board them" (or leave them adrift); one compact full-screen fight: you and Lyra vs 1-3 of their crew in two rows each, intents a turn ahead (hit chance and damage; a brute telegraphs a ×1.8 blow), every attack a d20 check of the new skills Shooting / Melee (melee reaches only the front row, the back row is harder to shoot), cover, stepping between rows, Read the room (Perception: hidden things, weak spots), belt kits (medkit, frag grenade, combat stim; as many per fight as the belt has pockets), room features (steam pipe, door console, light panel, crates), retreat to the ship; nerve: they give up or run; win: their stash, a doubled loot roll, maybe a kit. The captain has health (30, heals while time moves, twice as fast with a med bay); ending low leaves a wound (−10 health, −2 to fighting rolls). Kits sold at every station. Lyra fights on her own for now (orders in 0.12.3).
- **Gear (0.12.1):** slots for both beside the clothes — helmet, hands, neck, two rings, back, belt (3 pockets), weapon, off hand, tool; stats computed by the code from the kind, the material tags and the quality (armour, aim, power with a damage type, crit, dodge, air, skill points); ten new workbench kinds (melee weapon, gun, shield, helmet, gloves, pack, ring / implant, amulet, tool, belt), the plan shows what it will give, a natural 20 makes a masterpiece; the name is built from your own words with a hint of quality and material. Works now: skill points from gear count in every roll, armour softens a burst, a helmet / pack keeps air; combat stats wait for 0.12.2.
- **Skills (0.12.0):** one rule for everything risky — d20 + skill/10 + circumstances vs a difficulty, five grades (critical / success / partial at a price / failure / critical failure), a 🎲 line in the journal; the captain's six skills 1-100 (Mining, Piloting, Trade, Craftsmanship, Tech, Perception) grow by use under risk (a sure thing teaches nothing, 3 levels a skill a game day), an older save starts from its history (at most 40); a knack (perk) at 25 / 50 / 75 / 100, a choice of two; Ship tab → Skills.
- **World (0.11.0, the open sector):** a big sector (1000×1200) with the station anywhere and rocks in 3-5 fields (common ore near the station, richer and riskier farther); fog: the station's charts cover its neighbourhood, the rest is what the ship has seen (kept in the save); a flight to any point to look around; the map is a camera (pinch, drag, double tap, wheel, buttons ＋ － ⤢ ◎) and fills the free screen height. Procedural sectors from a seed; depth makes ore richer and rock less stable; real flight time, fuel and oxygen; FTL jumps; game time moves only while the ship does something; tow instead of death.
- **Mining:** scan, careful / fast drilling, stability 0-3, veins, rare finds deep (iridium, luminite), rocks regrow slowly.
- **Ship:** 7 upgradable systems × 3 levels; the hold by mass, the captain's locker (20 things), her things.
- **Craft (0.7.0):** a workbench in the Ship tab: 1-4 stacks + an idea in your words → the model only picks a category (13: jewellery, clothes, lingerie 18+, shoes, armour patch, decor, lamp, planter, music box, drone part, treat, sculpture) → the code checks materials by tags, rolls d20 + skill + her help (fixed in the save), spends game time → a unique handmade thing named by the model (safety-checked); craft skill. Anything (handmade, found, a material) can be a gift; decor on display makes the ship cosy; a drone part helps her drones.
- **Equipment (0.8.0):** slots for both; the captain dresses himself; she decides about clothes she is given (taste, mood, stage, dice: wears / later / not her style), may change her mind after a rest, and can be asked (an attempt with dice); in danger her suit shows; the model knows what both wear; the captain's appearance field. 0.8.1: she dresses for the moment (work / rest / date), armour and work clothes help a little, an adult wardrobe (nightwear, revealing styles, an intimate toy) and her likes / limits in the character sheet (a limit is always a calm no).
- **Interior (0.9.0):** a full-screen interior (bridge, galley, both cabins, workshop), where she is now, five activities with her will (a light request roll), game time, effects with the daily cap and less the same day; her wishes "together" / "attention" / "calm" / "date" fulfilled aboard; scenes by the AI or short — the player's choice. 0.9.1: rituals (three days of the same thing make it yours; she notices a missed one), variety, her drone skill, room upgrades (observation dome, greenhouse, music corner, med bay: stars from the dock, gardening with a harvest, dance, tending her wound), and the card game Speed played on screen against her. 0.9.2: ship watches by the clock (morning / day / evening / night, Day N), the drinks machine «Abyss Kiss» with tipsy stages for both (dice, her speech, events, the consent line in code, hangover), toasts for big events, joint projects (a drone, a record player, a garden) and moments kept in her memory. 0.9.3: closeness — her cabin only by invitation (her wish or a yes to your ask), cuddles, a massage, a night together, making love (dice, her limits, her state; off-screen without 18+), an 18+ shower room and zero-g bay, a shared cabin as a milestone (your ask or her offer; lost if you drift apart). 0.11.5: her own idea needs no roll — when she invites the captain to a light activity (the model marks it, the game checks it is open now) or it answers a wish she has, a yes starts it with no dice (closeness keeps its own roll); "let's play" / "давай кави" in the chat starts the real activity (the card game opens) with the game's roll or none.
- **Contracts (0.10.0):** a board at every station (2-4 offers from the seed, a new board every 2 game days): deliver ore here or to a neighbour sector, scan rocks in a sector, carry a sealed crate (takes hold space, cannot be sold or given, lost with a tow); at most 3 at once; deadlines run in game time; pay above the market, a fine of a quarter of the pay for a failed or dropped job; standing with each station (pay ±25%, one offer more or less). Taken contracts show as a line on the map panel; she knows them and reacts. 0.10.1: every job comes from a person (three per station from the seed: quartermaster, surveyor, cargo broker; name, two traits); met people are kept with their attitude (only deeds move it; it changes the pay a little) and a few facts, the least shared are forgotten past 40; at a first meeting and when a job ends, one line from the person and one from her (by the AI in one short call, or templates, or off — Settings); Comms → Contacts lists them with her impression. 0.10.2: workbench orders — a buyer asks for a handmade thing (a non-18+ craft category, a minimum quality, sometimes a tag from materials or style); the code checks it; with several that fit, the captain picks which one goes; better than asked (quality, a rare material) adds a bonus and attitude (proud buyers add more, greedy ones haggle); the same thing could be her gift instead. 0.11.2: the route — every contract says where it leads (sector, depth, jumps inward / outward, or "in this sector"); a gold dashed marker on the map shows the next step of the tracked contract (the station to jump from or to hand over at, the nearest charted rock for a survey), an arrow at the map edge when it is off screen; Track picks which contract (by default the one with the least time); the jump menu marks the way contracts lead; she gets the exact route and is told not to invent sectors, depths or dangers. 0.11.3: course orders in chat — "take us to the contract / home / deeper / to the nearest ice", or "stop the engines"; the classifier only names a target (same call, no extra cost; keywords without AI), the game checks it (fuel for the whole way, oxygen, busy, charted, her refusal of a cracked rock) and flies the autopilot leg by leg (to the station → FTL jumps → to a rock to scan); it stops for an encounter, low fuel or oxygen, a tow, or an order; a manual flight takes the helm; she answers knowing whether the course was set or why not, and never sets one on her own. 0.11.4: points of interest (their own seed stream, so rocks and stations stay put) — a "?" signature shows near the edge of the charts; her drone can identify it from afar (d20 + her drone level and help vs 11, fixed at the start) or the ship flies closer; a wreck has a cargo hold, a bridge (a log chip, the ship's story for her memory, sometimes its charts reveal a far part of the sector) and a reactor (a power cell, a big risk; overruling her refusal costs trust); her drones can scout first (a third less risk, the contents show); scavengers strip the hold after 2 game days and the bridge after 3; a debris field on the way offers "through" (a hull roll fixed at departure, shown as a %) or "around" (an arc, ~12% longer; the autopilot always goes around); inside a field you can pick through it for scrap and parts (3 times a game day); she knows the known places and invents no others. 0.11.6: a nebula (about 6 sectors in 10 from depth 1, fewer at home) — seen from afar as a violet cloud; inside, the sensors see a third as far and a pirate encounter loses you in the haze; a flight across it is her steering roll (d20 + her help and drone level vs 11, fixed at departure; the fly button shows the odds), a miss is a static discharge on the hull; skimming the gas (twice a game day) finds luminite, deeper sometimes a fog pearl; "Watch the nebula from the bridge" (from friends, inside or beside it) is a new activity and a first-time moment. An outpost (about half the sectors from depth 1, never near the station) — a keeper with a name and a manner and a small need every 2 game days (ice for water, something to eat, spare parts) that pays and earns a free rumour; fuel at triple price, air, the sector's charts (once), a rumour for 25 cr that puts a real wreck, nebula or outpost of the next sector on your charts (and in her memory).
- **Items and trade (0.6):** 0.11.1: any stack can be sold in part (− / + , 1 / half / all), and each ore has a "keep for the workbench" reserve that Sell cargo / Sell all ore leave in the hold (saved); everything material is an item (template, quality, condition, origin, owner); 4 station types with their own stock, gift shop and attitude; saturation both ways, a spread on every purchase; loot from wrecks, pirates, rescues, meteor streams, deep rock; wear on crates.
- **Threat (0.5):** encounters (pirates, distress, wrecks, meteors) with visible costs and chances; she prefers an option and may insist; a full-screen turn-based fight with power distribution, abilities and her actions; losing means being boarded and her injury.
- **Her (0.2-0.5):** Kindroid-style character and memory; energy and stress from events; trust / affinity / intimacy with stages by meaning and a daily cap; dice for attempts with pressure; her wishes (universal and from her interests, by tags), promises, refusals of risk; appreciation; reports with exact numbers; reactions to events.
- **Interface:** phone-first, offline as one HTML file; screen manager (map / full-screen combat); the journal (0.9.4): one log line above the tabs with unread counters (💬 her / 🔔 the rest, a soft glow), tap → a full-screen sheet with everything that happens and the conversation; languages: English base + Ukrainian and Russian dictionaries; conversation language follows the interface.
- **AI:** OpenRouter / KoboldCpp / free test stub; daily spending limit; reasoning off for chat; cut-off guard.

## Next
- **Idea, not a plan (owner 06.12): a crew of several companions** — notes to think over in `docs/CREW.md` (Ukrainian): interactions, dice-first between them, token savings, a standalone game, open questions. Before it: 0.17.8 male companions.
- **The big shake-up (approved plan in `docs/AUDIT.md`):** 0.15.0 ✓ the drones bug, the rule «UI only shows and calls», the simulation; 0.15.1 ✓ skills 8 → 5 (Combat = shooting + melee, Engineering = craft + tech, Survey = mining + perception, Speechcraft = trade) with knacks and migration, mining that teaches; 0.15.2 ✓ her skills one system; 0.15.3 ✓ stats 7 → 4, kits in three places; 0.15.4 ✓ tags, scrap and ore sinks; 0.15.5 ✓ categories and slots + the «Other» kind; 0.15.6 ✓ activities, the dome, logic out of the UI. **The shake-up is done (06.12)**; what comes next is the owner's pick. Feature freeze meanwhile; the not-urgent list (big screens, English names on screen, bulk delete of looks, realistic pictures, her own photo) waits. Far later (owner 05.12): a harsher balance — fights much more often, prices. **0.16.0 ✓ the company quota** (owner 06.12); fights are next to decide: in the sim only 2 % of ship fights take the hull below half.
- Owner's queue 05.12, in this order: **0.14.0** ✓ new slots; **0.14.1** ✓ new workbench categories; **0.14.2** ✓ throw things away; **0.14.3** ✓ the wardrobe screen grouped; **0.14.4** ✓ throw away what she wears; **0.14.5** ✓ she puts on / takes off at the captain's ask (wardrobe and chat); **0.14.7** ✓ folding cards; **0.14.8** ✓ she changes on her own; **0.14.9** ✓ photos in the faces export / import; **0.14.10** ✓ things to wear among the finds. The owner's queue of 05.12 is done; next only what the owner picks (see the not-urgent items below). Done earlier: **she dresses / undresses / changes from her own things** when the captain asks (a request roll, intimacy-sized for undressing, her limits a no, the consent line) or the situation calls for it (a code-checked, capped meta proposal) — the code changes the wardrobe, the picture follows; then photos in the faces export / import.
- Photos next: photos in the faces export / import (after the 0.14 steps); maybe show the English record on screen when the interface language differs from the one a thing was made in; later maybe she sends a photo herself at a special moment (with a limit), a captain face reference.
- Faces next (owner 05.12, agreed plan): 0.13.16 ✓ the face screen; 0.13.17 ✓ export / import of a face or of all pictures to one file (`.spacedream-pics`, JSON with the pictures inside; never inside the save; a warning about 18+ pictures; import merges, no duplicates) — the «prefab» for the phone; 0.13.18 ✓ «Draw ahead»: the PC draws likely looks while idle (worn sets, each new item, try-on / 18+ looks, a second version), off by default, with a limit, paused by any picture the player asks for. Maybe a non-18+ pack of the built-in Lyra on the site later; never an 18+ one.
- Richer intimate scenes: **0.14.6** ✓ (block, room, scene model); next only if the owner finds it still short. Was (owner 05.12, screenshot of a chat with deepseek-v4-flash): with 18+ on, explicit scenes come out short and dry (215 of 1500 tokens, ended by the model; not the brief mode, which a check already turns off) and the model avoids some words. Ideas: an 18+ scene-style block in `buildPrompt` when the line is intimate (a check of an intimate kind, `closeNow`, an adult activity): sensory detail, her feelings and body reactions, pacing, explicit words allowed, a longer reply; maybe a per-mode model choice (a less reserved model for 18+ scenes) and a check that the hard bans stay in code. Not started.
- Folding cards: **0.14.7** ✓ Ship and Settings; maybe later the map panel's station cards (they re-render often) and Comms (its cards have no titles).
- Random loot to wear: **0.14.10** ✓. Was (owner 05.12): wrecks, pirates, sorties and lairs sometimes drop a random ready-made thing (clothes, jewellery, a weapon, a tool, a few consumables) balanced to the sector depth and where it came from; with 18+ on, now and then an intimate thing. Not many, not often, cheap (no farming by selling); fun to wear. Not started.
- Companion presets (owner's idea 05.12, after the shake-up): a few ready companions like Lyra — two women, two men, each a little different, all with light skin tones (as people around the owner look) — to pick as the companion, plus slots to save your own; later the pool for more than one companion.
- Big screens (owner 05.12): on a 2K monitor the game is a narrow phone column with small text and the avatar window snaps to the phone column's side; a big-screen layout some day (wider column or two panes, larger type). Not urgent.
1. Layer 0.12 (agreed 03.12, see TZ «Навички, спорядження, бій на ногах»): 0.12.0 ✓ one roll, skills 1-100, knacks; 0.12.1 ✓ slots, stats, gear craft, your words in the name; 0.12.2 ✓ the captain's body, belt kits, combat on foot, boarding (weapon mods left for later); 0.12.3 ✓ ship combat on the same rule, Lyra as a crewmate (skills, orders, the pincer); 0.12.4 ✓ sorties into wrecks (8-16 rooms, suit air, hazards, scavengers, carrying the wounded), her orders on foot; 0.12.5 ✓ the pirate lair and its leader who remembers. **Layer 0.12 is done.** 0.12.6 ✓ (owner 04.12): her suggestions become real moves — a flight or a light activity she proposes is a button, checked by code. 0.12.7 ✓: her invitation to a room or her cabin moves the scene (item 6a done).
2. Layer 0.13 — her picture (owner 04.12, decisions in TZ «Аватар»): 0.13.0 ✓ the window (preview approved: square bubble, square portrait in the journal); 0.13.1 ✓ the looks field, four variants in a bikini of a chosen colour, picked any time, the archive, the built-in Lyra (an upload of one's own picture is left for later); 0.13.18 ✓ draw ahead; 0.13.17 ✓ export / import of faces; 0.13.16 ✓ the face screen; 0.13.15 ✓ sharper pictures; 0.13.14 ✓ faces (start nude, then dress; versions kept); 0.13.13 ✓ nude variants from her looks; 0.13.11 ✓ Qwen Image Edit 2511, two 18+ LoRAs; 0.13.10 ✓ 18+ anatomy LoRA (optional); 0.13.9 ✓ nude test; 0.13.8 ✓ folder choice, uninstaller; 0.13.7 ✓ installer checked; 0.13.6 ✓ modest stand-ins, barefoot; 0.13.4-0.13.5 ✓ ComfyUI with a one-click installer, 18+ pictures on the player's PC; 0.13.3 ✓ pictures through KoboldCpp on the player's PC; 0.13.2 ✓ every outfit as «the same woman, in X» from her reference, a cache by reference + the look of worn things (IndexedDB, not the save), Redraw, within the spend limit. Next in the layer: maybe an upload of one's own reference, a face crop that follows the drawn picture. Provider: OpenRouter, the model a settings field (Seedream 5.5 by default, FLUX 3.1 for quality); openrouter.ai is closed from the cloud session, so live tests need the owner.
2b. Later layer (was 0.13): crew members (no own AI), then 1-2 more full companions. Everything in 0.12 is written for a squad.
3. After layer 0.12: station functions and factions (map step 3); layer 0.10's dangerous contracts (rescue, a named pirate, escort, chains).
4. Layer 0.9 leftovers (owner 04.12, in this order): 0.12.8 ✓ trying things on for him; 0.12.9 ✓ strip Speed; 0.12.10 ✓ reading / films together; 0.12.11 ✓ a gym. **Done.**
5. ✓ Density pass (owner approved the before/after 03.12): one CSS block at the end of the page style — buttons 40px, smaller paddings and gaps, base text 14px; the places of things unchanged. On a phone the whole station panel, the whole hold and her cabin's actions now fit on one screen.
6. Owner's notes 03.12 (in memory too): (a) ✓ 0.12.6-0.12.7 — when she invites the captain somewhere (a flight, a room, her cabin), the game follows: a key in meta, checked by code, a button, the current room in the prompt; (b) a farce in intimacy (wrong act named, a success played as a refusal): prompt and classifier fixed in 0.12.2; a refusal now holds for one watch of game time.
7. Later (owner's request 03.12): the Ship tab is getting crowded — split it into sub-tabs. **Show an interface preview to the owner first, build only after approval.**

Waiting for the owner: the verdict on the combat screen trial (keep / change / drop); earlier ideas not taken yet — power presets, vibration, the station as a full-screen mode.

## Known issues / to watch
- ✓ 0.19.4 (the pile; still to carry into the card fight's step 3c) **Loot with a full hold (owner 09.12):** after a fight (and boarding), what does not fit is left behind automatically («No room aboard: left behind …»); the player cannot choose what to take and what to drop (e.g. keep Electronics, leave Scrap). Wanted: a pick-up screen — take / leave per find, drop something from the hold to make room. Must hold for the card fight too (step 3c, loot → cards); one shared «what to take» step for fights, wrecks and sorties.
- **The late game** — fixed in 0.17.5b (see History). Still: every bot stops at class IV (the Cruiser, 28 000, is not bought while it saves for the dream), and the longest stretch with nothing new is ~5 h late in the game (levels capped, nothing left to buy): later content.
- **Hard (sim 0.17.5):** the auto-fight bot loses 27 % on hard and stays at class II by 13 h; the owner's target is up to ~50 % depending on the player's own choices, so the bot is a floor, not the measure.
- 0.11.0 moved every rock: an older save loses what was mined and scanned (the ship waits at the station, a journal notice says why). Balance of the bigger sector to watch in play: more rocks per sector (9-20, was 6-9), far fields cost up to ~30 fuel one way.
- Browser test flake (test environment only): on file:// pages Chromium sometimes comes back from `page.reload()` with the localStorage of the first load. `SD_PAGE=../site/index.html node tests/ui.combat.js` fails about 1 in 4 runs because of it (it also did on 0.5.6); `ui.inventory` opens a fresh page instead. The one-file build and the real https site are not affected.
- Rarity words in Ukrainian / Russian are feminine adjectives ("рідкісна", for «річ»); next to a masculine name ("Лід") they read a little stiff.
- Balance to watch in play: trade margins (a small run ~+20%), loot value vs. mining, how often her music wish appears when no record shop is within two jumps.

## How to publish a new build
Commit and `git push` to main. GitHub Actions runs `node tests/logic.test.js`, `node tests/companion.test.js` and `node tests/i18n.test.js`, then `node build.js`, and deploys `site/` to Pages; if a test fails nothing is published. Live in 1-2 minutes; a phone may keep showing the old build for up to ~10 more minutes (browser cache), then a refresh picks it up. Note: CI does not commit build-number.txt back, so the live build number is the repo value + 1. (A push that changed `.github/workflows/pages.yml` once started no run; the workflow can be started by hand: `workflow_dispatch`.)

## How to build and test
```
node tests/logic.test.js      # logic tests (232)
node tests/companion.test.js  # companion + contract tests (96)
node tests/i18n.test.js       # translation engine + dictionaries (13)
node tests/watch.test.js      # the watch-together page's rules (11)
node tests/i18n.coverage.js   # report: every player-facing line still in English (uk; add "ru" for Russian)
node build.js                 # -> dist/spacedream-v<BUILD>.html, dist/spacedream.html, site/
node tests/ui.smoke.js        # optional browser tests (Playwright): game loop
node tests/ui.companion.js    #   companion with a mocked OpenRouter
node tests/ui.meaning.js      #   shop, gift, rest, crew
node tests/ui.combat.js       #   full-screen combat: enter, reload, exit
node tests/ui.i18n.js         #   languages: switch, every tab, an encounter and a fight in Ukrainian
node tests/ui.inventory.js    #   inventory, station shop, a 0.5-format save
node tests/ui.craft.js        #   workbench: plan, craft, the result, display it, give it, Ukrainian
node tests/ui.wardrobe.js     #   wardrobe: the captain dresses, a gift to wear, her decision, asking her, her likes / limits, Ukrainian
node tests/ui.map.js          #   the open sector: pinch, drag, buttons, a flight to a point, the zoom kept, an older save, the contract route marker and Track, a course order in chat and the autopilot, Ukrainian
node tests/ui.poi.js          #   points of interest: a signature probed, a wreck scouted and salvaged, through / around a debris field, picking inside, Ukrainian
node tests/ui.gear.js         #   gear: a gun planned with its stats, wearing a gun, a tool and two rings, the gear bonus on the skills card, Ukrainian
node tests/ui.skills.js       #   skills: the card, taking a knack, a level and a roll in the journal, Ukrainian
node tests/ui.interior.js     #   interior: rooms, where she is, an activity with game time, a game of Speed, the watch, a drink and a moment, asking to come into her cabin, leaving by a tab, Ukrainian
node tests/ui.sortie.js       #   a sortie into a wreck: the plan, an order to her, scavengers on foot with her orders, the result, Ukrainian
node tests/ui.avatar.js       #   her avatar window: bubble, open / fold, drag and snap, peek, the journal portrait, folded in a fight
node tests/ui.picture.js      #   her picture (mocked OpenRouter): the built-in Lyra, four variants in red, the spend, pick, a new page, the archive, the stub
```
Version lives in one place: `BUILD` in `src/logic.js`. Browser tests use `dist/spacedream.html`, or `SD_PAGE=../site/index.html` for the split site.

## Files
- `src/logic.js` — game rules (no UI, no AI): world, items and trade, encounters and combat, her condition, dice, wishes, promises, ledger
- `src/companion.js` — companion: memory, prompts, classifier, LLM providers, safety filter (no UI)
- `src/ui-companion.js` — comms, character editor, memory screen, AI settings
- `src/i18n.js`, `src/lang-uk.js`, `src/lang-ru.js` — interface languages (English base + dictionaries)
- `src/index.html` — interface; placeholders are replaced by the JS files at build
- `build.js` — makes the single playable HTML file and the split site
- `tests/` — automated tests and the translation coverage report
- `dist/` — playable builds (one file per version), `site/` — what Pages serves
- `src/watch.js`, `src/watch.html` — the watch-together side page (`dist/watch.html`, `site/beta/watch.html`)
- `docs/TZ.md` — design doc (Ukrainian), `CLAUDE.md` — context for Claude sessions

# History (newest first)

## Watch together — a side page (2026-12-09)
- Owner's idea: watch a film with the companion. `src/watch.js` (rules, no DOM) + `src/watch.html` (UI), built by build.js into `dist/watch.html` and `site/beta/watch.html` (https://flr87.github.io/beta/watch.html once on main). Not part of the game: it reads the save (beta first, then main) through `SD.deserialize`, never writes it.
- The film plays in the page's player (a local file, never uploaded); the .srt tells the model what was on screen. No spoilers by construction: only cues that played while the film ran (`markSeen`; a seek marks nothing). Her own remarks by pace (`WATCH.pace`), on pause, and answers; "…" = silence. Old cues fold into short notes (`foldPrompt`). Browser voice only in the film's silences (`gapAt`), the film turned down meanwhile. Session per subtitles file in localStorage `spacedream.watch` (last 3), options in `spacedream.watch.opts`.
- companion.js: `temperamentText(c)` and `STAGE_GUIDE` moved out of `buildPrompt` (shared), `captainSex` exported.
- Tests: `node tests/watch.test.js` 11 (not in CI yet); logic 284, companion 127 unchanged; a browser check with a mocked OpenRouter (auto remark, a reply, no leak past a seek).
- The browser plays AC3 / DTS audio as silence: remux with ffmpeg (`-c:v copy -c:a aac`).
- Natural voice (owner: «a real, pleasant, feminine voice, not a robot»): companion.js `VOICE` (`openai/gpt-audio-mini` on OpenRouter, the same key), `voiceMessages` (reads word for word; *actions* become a manner, never read), `parseVoiceSse` (streamed pcm16 + cost), `openRouterVoice().speak`; the page plays it through Web Audio in the film's silences (`pcmBuffer`), voices marin / coral / shimmer / sage / nova (female), cedar / ash / verse / echo / onyx (male), the default when a key is set; ▶ listens to a sample. About $0.001 a line (owner's test: 4 s for $0.0003). Tests: watch 13.
- Fix (owner: «the online voices will not say a swear word»): gpt-audio does not read profanity — it answers instead («I can't assist with that», a calming speech). `voiceRead(text, transcript)` (`VOICE.match` 0.6 word overlap) marks such a clip `ok: false`; the page never plays it and says the line with the browser's voice instead. An uncensored natural voice needs another provider (ElevenLabs, or a local TTS). Tests: watch 14.
- ElevenLabs (owner chose it for a voice that swears): companion.js `ELEVEN` (models multilingual v2 / v3 / flash v2.5, mp3), `elevenText` / `elevenBody` (v3: *actions* → [tags]; flash: `language_code`), `elevenVoice` { voices, speak }; the page: key in ⚙ AI (localStorage `spacedream.elevenkey`, never in a save), your voices listed first («ElevenLabs: your voices»), mp3 through Web Audio, characters counted beside the cost; an error (no characters left, a bad key) is noted and the line goes to the browser voice. Tests: watch 15.
- Fix (owner: «no ElevenLabs in the list»): `ELEVEN.standard` (15 premade voices) are always in the «ElevenLabs» group once a key is saved, even when listing your own voices fails (a key without `voices_read`, a network block); the error stays under the model in ⚙ AI (`opts.el.err`), button «Load my voices» retries.
- Fix (owner pasted the key ID): a pasted ElevenLabs key not starting with `sk_` is refused with a how-to (API Keys → Create API Key, copy the sk_… text shown once); the same chat note is not repeated.
- Fix (owner: OpenRouter 401 «Missing Authentication header»): the OpenRouter key field takes only `sk-or-…` (an ElevenLabs `sk_` key is pointed to its own field); both fields show the saved key's last 4 characters, and a saved OpenRouter key of the wrong kind is flagged.
- Her eyes (owner: «let her see the screen, not often»): watch.js `WATCH.look` (rates off / rare 15 min / sometimes 7 min / often 3 min of film, the first look after half the interval), `wantsToLook` / `sawFrame` (`s.frames`, last 6 descriptions, never the picture) / `framePrompt` (`[TASK:FRAME]`, no names, JSON) / `frameOf` (code safety: a minor → dropped, explicit only with 18+); `watchPrompt` gets «what you see on the screen right now» (a frame within 4 s) and «glimpsed earlier», kind `look`. The page: «Looks» select, 👁 button (look now and react), a chat line with «бачиш / глянь / look / смотри…» looks first, a pause looks before her pause remark; the frame is a 640-wide JPEG from the player (canvas), read by `Companion.EYES.model` on OpenRouter (~$0.00006 a look, checked live) or the PC model. Tests: watch 17.
- Stage pick (owner): «Stage» select (as in the game / acquaintances / friends / close / devoted) overrides `who().rel.stage` for the film only (opts `stage`; the save is never touched).
- Voice on the PC (owner: ElevenLabs characters run out fast): companion.js `PCVOICE` / `pcVoiceBody` / `pcVoice` — any local server with the OpenAI route `POST /v1/audio/speech` (AllTalk / XTTS, Chatterbox, KoboldCpp, openedai-speech); words only, swearing kept, `language` sent; the page: ⚙ AI «Voice on your PC» address + voice name (opts `pc`), group «Your PC (free)» first in the list, wav through Web Audio, an error falls back to the browser voice. Tests: watch 18.
- Smarter watching (owner: «she talks rubbish, guessing from subtitles only»): a quiet frame journal (`WATCH.look.every` 90 / 30 / 15 s, default 30; `keep` 240) laid between the subtitles by time (`timeline`, lines `(on screen: …)`: «Earlier» up to 20 frames, «Just now» up to 10); a fresh look before every remark (`needsLook`, older than 12 s; «бачиш / look…» forces one); frames fold into the story notes with the cues (`foldPlan` / `foldDone`, by 90 cues or 80 frames; the notes keep who is who, matching names to the people seen). ~$0.015 of vision for a 2-hour film at 30 s. Tests: watch 19.
- The couch friend (owner: game references feel forced): watch.js `FRIEND` (Nika, 27, warm and witty, an ordinary life) / `friendWho` — a profile of this page only («Nika · just a friend (only here, no game)»); `who.plain` gives the prompt «evening at home on the couch», «he / Him» instead of the captain, a plain sheet (no role, no game backstory, `plainText` over the temperament and stage lines). Tests: watch 20.
- The owner's defaults (a browser with nothing saved): Nika, Russian, model `deepseek/deepseek-v4.1-flash-1017` (also for a save with no model), voice on, PC voice `http://localhost:7852` · `nova` (empty PC fields never cleared by hand get it too, `opts.pc.set`); `pcProbe` (OPTIONS, 1.5 s) picks the PC voice only when the server answers, otherwise another voice without overwriting the saved choice (`voiceAuto`). Keys and 18+ are never defaults.
- Separate chats (owner: they all ran into one chat): a session per film and companion (key `subs#count@who`, `openSess` on a companion switch, the last 10 kept, the newest last); a reply that lands after a switch goes to the chat it was asked in; «🧹 Clear chat» starts that companion over for this film (she forgets what she saw and the talk; the film position stays).
- Fix (owner: Edge had no game, no key, no model): the page's own «⚙ AI» panel — provider (OpenRouter / your PC), key (localStorage `spacedream.apikey`, shared with the game, never in a save), model (OpenRouter list), PC app / address / model, 18+ with a confirm; kept in `spacedream.watch.opts.ai` over the game's settings («Use the game's» clears it); opens by itself when no AI is ready.
- Fix (owner: only English voices listed): «Speaks» picks the language on the page (wins over the game's AI settings, the save is untouched); the voice list shows every voice grouped — this language / Multilingual (Edge's neural voices read any language; spoken with the text's language code) / other.

## 0.19.4 — what does not fit waits on the spot (2026-12-09)
- Owner's beta: after a fight the finds that did not fit were left at once. Now they go to `state.pile` (`toPile` from `rollLoot`, `foundThing`, `foundModule`: the full item record, a unique thing too). The map panel's «Waiting here» card (`pileCard`, `pileView`): take each find as room allows (`pileTake`), or leave something of the hold / locker on the pile (`pileDrop`, «Leave N — just enough room», never a worn thing or a contract crate); what you left can be taken back. Flying on or jumping leaves the rest for good (`pileLeave` in `startTravel` / `startJump`, event `pileLeft`, she hears of it). The line now says «… wait here. Make room and take them before you fly on.»
- Tests: logic 284, browser `ui.pile`; combat / sortie / poi / board / smoke pass.

## 0.19.3 — a little cloth at every station (2026-12-09)
- Owner's beta: no fabric anywhere near home (the home station is always mining; agri / hub stations can be 3-4 jumps away). `TRADE.always` { synthcloth: [1, 3] }: every station keeps 1-3 rolls of synthetic fabric (dearer where it is not made: `demand` 1 vs 0.8). Silk and lace stay at agri / hub stations. Drawn after the old stock, so other goods are unchanged. Tests: logic 283.

## 0.19.2 — a thing's own picture as a reference (2026-12-09)
- A worn thing made from a picture carries its album id in `outfitLook` parts (`pic`; a modest stand-in never does). When her outfit picture is drawn, UI `lookRefs` adds up to 2 such pictures from the album (explicit ones only with 18+ drawn locally) after her own reference; the prompt says picture 1 is her, pictures 2-3 only clothing (copy cut, colour, fabric, details; ignore any person in them), and the thing's line ends «exactly as in picture N».
- OpenRouter: more `input_references`; KoboldCpp: `extra_images`; ComfyUI: `comfyImageGen` uploads them, `comfyWorkflow({ images })` — Qwen Image Edit `image2` / `image3`, Flux Kontext chained `ReferenceLatent` (`COMFY.moreRefs` 2).
- No album record in this browser (another device) → drawn from the words, as before. Tests: logic 282, companion 127, browser `ui.lookref`.

## 0.19.1 — craft from a picture (2026-12-09)
- Workbench «From a picture»: the album sheet in a craft mode (a new file is read once by her eyes model; she has not «seen» it). The bench shows the picture and its words; the idea may stay empty.
- The words go into the category guess (`craftPlan`) and into the name prompt (`info.picture`: looks follow the picture closely — shape, cut, colour, details — in the given materials). Category, materials, roll and quality stay the game's (`craftPic` only stores `{ id, desc }` on the job and the thing; a test checks the roll is the same).
- `CRAFT.looksMax` 280 (was 160) so a look from a picture keeps its details for her outfit pictures.
- Tests: logic 281, companion 126, browser `ui.craftpic`; `ui.craft` skip threshold fixed for the shorter crafts of 0.18.12.

## 0.19.0 (fix) — compact chat buttons (2026-12-09)
- The buttons by the chat box are 40 px icons (Lucide paperclip / camera / play / send; Send keeps its title and pulses while she answers), so the text box is wider on a phone.

## 0.19.0 — her eyes + the album (2026-12-09)
- 📎 in the journal: pick a picture (or one from the album), it goes with the message. A vision model (OpenRouter default `google/gemma-4-26b-a4b-it`, about $0.00006 a picture; a local provider uses the loaded model) describes it once: `[TASK:EYES]` JSON desc / kind / person / explicit / minor.
- Safety: a minor or a failed text check → blocked and deleted; explicit without 18+ → refused; people are never named.
- Her memory keeps only text (`memory.shown[id]` desc / kind / day / what she said / n, plus a fact); the picture stays in IndexedDB `spacedream-pictures` v4 store `shown` (the album, across games), never in the save.
- Showing it again: no AI call; the prompt says she saw it before, on which day, and what she said.
- The album goes into the pictures file export / import. Tests: companion 125, browser `ui.eyes`.

## 2026-12-08 — fight prototype 2: her stress and afflictions
- `HER` in `src/fight.js`: her stress 0-100 in the fight (`f.her`: stress, trust, mood, out, roll). It grows from the hull we lose (40 × the lost share) and every big hit (≥ 15 % of the hull, +5), an EMP (+5) and boarders latching on (+6); a kill eases it (−3 a warship, −1 a small one). `incoming().stress` forecasts the turn, shown on her box.
- At 100: a resolve roll d20 + trust/10 vs 19 (own random stream `f.hr`, so what we play never changes it). Holds → a virtue, stress 50: steady (breaks the worst charge / EMP / boarding herself each turn, or downs a missile) or fierce (guns +10 %). Breaks → an affliction, stress 70: panic (two Panic cards in the deck: +8 stress while in hand, play to calm −8), stubborn (her cards +1 cost), reckless (she plays one of her cards herself, on our energy, at a random target; our shields −25 %). A second 100 while afflicted: she is out (her cards dead).
- The captain's card «Talk to her» (cost 1, −15 − Speechcraft/5; dead when she is calm); at 30 or less an affliction lifts. `PRESETS` got `speechcraft`.
- The run: her stress carries to the next fight (`run.stress`; a win eases 10); the workbench has «Rest with her» (−30 for 2 scrap, `benchRest`); the test page has a trust choice 30 / 60 / 90.
- Sim `MOODS=1` (a mood from the start, half a tier deeper): afflictions −5…−17 % wins, virtues +6…+17 %, out −21…−33 %; `HER=1` (series of 8 fights, stress carried): 5-19 breaking points per 100 fights at the own tier, trust moves held / broke (30: ~1 in 3 holds; 90: ~2 in 3) more than the win rate. «Talk to her» is played 32-50 % of the time it is in hand, Panic 33-52 %. `docs/fight-sim-2.txt`. Tests: fight 29.

## 2026-12-07 — fight prototype 1f: the workbench for cards
- The test page is a run now: fight → loot (a win: scrap, a material, 35 % a gun card of another family; a loss: the hold is lost — materials and half the scrap — the ship's cards stay) → the workbench → the next fight. Localstorage `spacedream.fighttest.run`; a new ship or «New run» starts over.
- `PROPS` (the same properties loot will carry; the material's tag decides, quality 1-3 from the Engineering roll d20 + Engineering/10 + her Tech/20, 14+ good, 22+ fine): sharpened (metal, +12 % damage a step), piercing (crystal, through shields and armour, each hit breaks armour for good), chained (conductive, arcs 30-50 % to the weakest other ship), light (gem, −1 cost but weaker), braced (flexible, shields +20 % a step, the best also hold), tuned (tech, her cards). One property a card. Drop a card (3 scrap, the deck keeps 8+), fit a found card. Logic in `src/fight.js` (`newRun`, `runShip`, `runAfter`, `benchView`, `benchDrop`, `benchMod`, `benchTake`, `benchSkip`, edits applied in `shipDeck` by `applyEdits`).
- Sim `BENCH=1` (`docs/fight-sim-1f.txt`): two edited cards against enemies half a tier deeper: sharpened +10…+23, braced 0…+17, chained +2…+28 (strong against groups, nothing against a lone ship), piercing 0…+6 overall but +8…+13 against armour, tuned +3…+14, light +2…+11 (−10 against the Ironclad). Dropped / found cards ±. First versions of piercing and «cooled» did nothing (rudiments) — reworked; «cooled» replaced by chained.
- `tests/fight.test.js` 23 tests.
- Next (plan step 2): her stress and afflictions in the fight.

## 2026-12-07 — 0.18.12: faster craft (owner: a craft took hours of game time)
- `CRAFT.timeMul` 0.2 on every category's time (a game second = 2.4 clock minutes): a usual thing ~30 minutes on the clock instead of ~3 hours, a gun ~1 hour; the shortest job 4 s. Engineering and the Quick knack still shorten it.

## 2026-12-07 — fight prototype 1e: enemies by depth (owner: big numbers are fine if every tier changes the play)
- Six new ship types, each a new problem: Ironclad (armour takes a part of every hit: few big hits, rail pierces, plasma burns through; small multi-hit cards get worse), Phantom (cloaks: no target until a scan finds it, a hit then breaks its strike from the dark), Minelayer + mines (💣 blasts through shields: kill the mine or dodge), boarding pods (latched on → two Hull breach cards in our deck: they hurt while in hand until sealed for good), Disruptor (EMP: −1 energy and −1 card unless broken or jammed). Leaders at T4-T5 (`TRAITS`: commander +20 % to its friends' hits, iron-plated, veteran).
- Groups by tier (`GROUPS[k].from`, `groupsAt(tier)`): Ironclad / Phantom raid from T2, Minefield / Boarders from T3, Disruptor wing / Hunting pack from T4. Armour grows with the tier (×1…×2.5), not with the hull.
- Sim (`docs/fight-sim-1e.txt`, ablation per group with `GROUP=`): own tier 73-95 %, half a tier deeper 25-47 %, a tier deeper 0-30 %; spam 0-10 %; every ship card played 18-93 %. Key cards differ by group: Phantom → heavy gun, scan, jam, evasive; Hunting pack → evasive, scan, lattice; Boarders → jam; Ironclad → removing small-hit cards helps (a deck to tailor in 1f). Known: Ironclad at T2 is the hardest first meeting (53 %).
- Test page: badges (armour, cloaked, found, ★ leader), 💣 hits through shields, breach cards in the hand. `tests/fight.test.js` 20 tests.
- Next: 1f the workbench for cards.

## 2026-12-07 — fight prototype 1d: the deck is the ship
- `src/fight.js`: the gun model sets the family (laser / plasma / rail / ion / fusion; `GUNS`: basic, heavy, special each), upgrade levels set the numbers and open card variants (Shield lattice from shields 4, Evasive pattern from engine 4, Drill ram from drill 2, plating per hit from armour 3/6/9), the hull class sets energy 3-5 and hand 5-7 (`CLASSES`), modules act all fight long like relics, the captain's skills (combat → crit, engineering → heat, piloting → guns while burning, survey → scan) and her role skills scale cards. `PRESETS` T1-T5, `randomShip(tier, seed)`, `shipDeck(ship)`.
- Enemies by tier: `FIGHT.tierHull` / `tierDmg`, fractional tiers through `tierMul` (geometric between two tiers).
- Sim (`docs/fight-sim-1d.txt`, `LADDER` / `ABLATE` / `SHIP=rand`): own tier 75-95 % won with about half the hull lost, half a tier deeper 25-53 %, a full tier deeper 0-20 % (a wall: deep sectors are for a better ship), a tier shallower 100 %. Spam 0-10 %. Every card played 17-87 % of the times it is in hand. Ablation: the special cards matter most (−8…−28 without one); the starter cards (basic gun, Raise shields) show + when removed — they are the filler a later workbench (1f) should let the player swap out.
- Test page: ship T1-T5 or a random ship (R1-R5), enemies a tier weaker / our tier / half a tier deeper / a tier deeper; the ship's deck and modules on screen. `tests/fight.test.js` 13 tests.
- Next: 1e enemies by depth (armour, cloak, mines, boarding bot, EMP, leaders with traits).

## 2026-12-07 — fight prototype 1c (owner: the pattern is readable, wants variety and replayability)
- A fight is a group of 1-4 ships (`GROUPS`: lone brute, raider + wingman, gunship escort, carrier, shielded brute, swarm, raider crew, bomber strike; `mul` per group). Eight ship types (`FOES`): fighter, bomber (arms → bomb), shield tender (shields a friend), repair tender, carrier (launches fighters, max 4), raider, brute, gunship.
- Each ship shows its own move; gun cards, jam and drones (with no missiles) pick a target; a ship destroyed before the end of the turn does not hit. Enemies answer the fight: missiles after a turn behind big shields, fury when a friend dies, a lone tender runs. New card Spread shot (4 to every ship).
- Sim (`tools/fight-sim.js`, beam search; bot `blind` = thinks but shoots a random ship): normal — spam wins 0-2 %, blind 42-96 %, think 69-99 %; every card played 19-77 % of the times it is in hand. Results in `docs/fight-sim-1c.txt`. `tests/fight.test.js` 10 tests.

## 2026-12-07 — fight prototype 1b (owner: the hard burn was a no-brainer)
- An enemy move is now a list of hits (shots / missiles) plus maybe shields: bursts, strafes, broadsides. Hard burn dodges only the biggest single hit, only before firing, and halves the guns that turn. Jam also drops their shields. Scan costs 1 (next move, guns +3, draw 1). Drones shoot down 2 missiles (or 5 through shields).
- `tools/fight-sim.js` think = a full search over the turn's plays; it prints how often each card in hand is played (normal: fire 83, salvo 71, jam 68, shield 64, drones 56, burn 38, patch 29, scan 27 %). Normal: spam loses 75 / 100 / 40 %, random 72-98 %, think wins 87-100 %. `tests/fight.test.js` 8 tests.

## 2026-12-07 — fight prototype, step 1 (cards, energy, intents)
- The owner: one button (Attack) wins every fight; wants a deep, unified fight with no unused actions (Into the Breach, Darkest Dungeon, a bit of Slay the Spire; PvE extraction stakes).
- `src/fight.js` (rules, no DOM): 3 energy, a hand of 5 from a 12-card ship deck (Cannon, Full salvo, Raise shields, Hard burn; her Drones, Jam, Scan, Patch), visible enemy intents each with its own answers (volley / missiles / charge → heavy shot / close → ram / brace / breaking off), heat → overheat (−1 energy), spool the jump drive to run.
- `src/fight-proto.html` → `dist/fight.html`, `site/beta/fight.html` (build.js): starts straight in a fight, foe and difficulty pickers, W/L count. Not in the game yet.
- `tools/fight-sim.js`: normal — spam guns loses 67% (raider) / 99% (brute) / 30% (gunner); a thinking bot wins 84-100% keeping ~40 of 60 hull. `tests/fight.test.js` 6 tests.
- Next: step 2 her stress and resolve (afflictions / virtues) in the fight; step 3 the hold at risk.

## 0.18.11 — stress from pushing capped (2026-12-07)
- Owner: a run of refusals sent her stress far up in one talk. `pushStress(state)`: +`CHECK.hurtStress` (5) per hurt, at most `CHECK.hurtStressCap` (10) a game day, kept in `checks.lost.stress` like the stat losses. Tests: logic 280, companion 122, i18n 16; ui.smoke / companion pass.

## 0.18.10 — «continue» is not a new step (2026-12-07)
- Owner: in one long scene every «continue» was read as a new explicit step (`continue_sexual_act`), rolled, and each no stacked the repeat penalty (−15). Chat time does not decay pressure, so a long scene became impossible.
- Logic: `GOON_GOAL` — inside her live yes a goal that only goes on (continue / keep / more / again / don't stop…) counts as agreed: no roll, its pressure cleared. A different act is still a new step.
- Classifier: `agreedGoals(state)` → `classifyPrompt(…, agreed)`: «she already said yes to these; going on with one reuses its key». Tests: logic 279, companion 122, i18n 16; ui.companion / meaning / smoke pass.

## 0.18.9 — her picture looks her age (2026-12-07)
- Owner: the 0.18.8 camera is right now, but the far studio shot made every variant look 30+, older than the card. `ageLook(age)` adds the card's age in decade words («in her mid twenties»; under 20 «about twenty», never younger) and `PIC_FACE` a fresh, natural face, in `picPrompt` and `nudePicPrompt`. Not checked on a real model here.

## 0.18.8 — her picture: positive words only (2026-12-07)
- Owner: 0.18.7 came out even more from above, with bent knees. The fast ComfyUI model runs at cfg 1, so a negative prompt does nothing and «no high angle» in the positive prompt only put the angle in. `PIC_CAM` is now positive only (five metres, telephoto, camera level with her eyes, straight-on, legs long), `PIC_POSE` keeps both legs straight. Not checked on a real model here: the owner tests it.

## 0.18.7 — her picture: the camera and the stance (2026-12-07)
- Owner: the new face pictures looked down at her from above and she stood stiff. `PIC_POSE` (weight on one leg, a hand on the hip) and `PIC_CAM` (eye level, a few metres, 50mm, no high angle) in `picPrompt` / `nudePicPrompt` / the nude test; look edits and the nude test keep «the same pose, stance and camera angle as in the reference», so every look of one face stands the same way. Old faces are unchanged. Tests: logic 278, companion 122, i18n 16; ui.comfy / picture / faces pass.

## 0.18.6.319 — promoted to stable (2026-12-07)
- The owner approved the beta: `node build.js --promote`, the live game (site root) is now 0.18.6 with save slots, the new-game screen, photo albums per game, colour hints in chat and face import.

## 0.18.6 — «Nude variants» removed (2026-12-07)
- The face card's «Nude variants» button is gone: «Start nude» draws the same nude variants from her looks and, unlike it, keeps the picked one as a face. Its hint now says: don't like any, don't pick one, nothing is kept.
- `picNudeTest`, `picPick.nudes` / `nudeBusy` and the `[data-pn]` tap are gone; `Companion.nudePicPrompt` stays (Start nude uses it). `ui.comfy` checks the looks text and the negative prompt on the Start-nude variants instead. Tests: logic 278, companion 122, i18n 16; ui.comfy / picture / faces / smoke pass.

## 0.18.5 · import on the face screen · 2026-12-07
Owner: the face screen had «Export this face» but no import, so a pictures file seemed impossible to bring back. The import was only under the faces list («Import from a file»). Now the face screen has the same button beside the export, and the import's result line (`picPick.imp`, kept 15 s) shows there too. The import still adds, never replaces: faces, looks (new versions join a look of the same face), photos. `ui.faces` imports from the face screen. Tests: logic 278, companion 122, i18n 16; `ui.faces`, `ui.picture`, `ui.smoke` pass.

## 0.18.4 · colour hints in chat · 2026-12-07
Owner (approved mockup): a faint tint on chat lines by what the game recognised. The game decides, never the model: companion `chatTone(check, scene, events)` → `me` by the roll of the captain's attempt (ok gold / part amber / fail red) and `her` by the moment (intim pink for an 18+ scene or an intimate event, warm light pink for a flirt / closeness, care blue for comfort, tense grey for a no or danger: pirates, boarding, a lair, a hazard, a lost fight); plain talk stays uncoloured. The tone is kept on the memory message (`tone`), passed to the journal entry by `journalSync` → `jpush(…, tone)`, drawn as a 3 px stripe plus a ~7-11 % wash (`.msg.t-*`, CSS vars `--t-*`). Two colours `--who1` / `--who2` are kept for a crew of several (who speaks). Settings → Companion AI: «Colour hints in chat» (`settings.chatTint`, on by default) with a legend. Tests: companion 122 (`chatTone`), logic 278, i18n 16; `ui.companion` checks the tints on an attempt and the switch; `ui.meaning`, `ui.smoke`, `ui.i18n`, `ui.local`, `ui.fold`, `ui.newgame` pass.

## 0.18.3 · the new-game screen · 2026-12-07
Owner: after the slots, choose who you are and who flies with you when a new game starts. «Start new game» (Settings → Games) opens a full-screen sheet in three steps with icons (Lucide user / heart / rocket in a step row): **Captain** — your name (new `character.playerName`, in the prompt as «The captain is a man named …»; also in the Character editor), man / woman, appearance, «who you are» (all filled from the game open now); **Companion** — picture cards: the one you have now (same card and face, a fresh memory), the eight ready companions with their faces, or your own (Lyra into the editor after the start); **Start** — difficulty (Easy / Normal / Hard), how well you know each other (acquaintances / friends / close: `setStartStage`), the ship's name (new `ship.name`, in the prompt as «The ship is called «…».»), and a summary line. The adult check runs before each step. A «who you are» that was only a ready companion's default line follows the new companion. The game open now goes into the Games list as before; the AI settings follow. Her face is now remembered per game (`character.face`, set by `picUse`, read first by `picLoad`), so switching games switches faces. Logic: `setupGame`, `setShipName`, `START_STAGES`, `saveSummary().ship`, `getState.shipName`. Tests: logic 278, companion 121, i18n 16; new `ui.newgame` (cancel, a minor captain stopped, Zoya with her face and key memories, «the one you have now», the default line following Vera); `ui.slots` / `ui.smoke` go through the screen; `ui.fold`, `ui.photo`, `ui.i18n`, `ui.inventory`, `ui.picture`, `ui.faces`, `ui.avatar`, `ui.companion`, `ui.local` pass.

## 0.18.2 (fix) · the AI settings follow every game · 2026-12-07
Owner: tired of setting the AI up again and again. The AI settings (provider, models, limits, 18+, pictures…) lived in each save, so a new game started on the stub with 18+ off. Now `carrySettings` gives every game opened here the settings in use: a new game, a game loaded from the list, an imported save. Her memory, her card and everything of the game stay the game's own. `ui.slots` checks all three ways and a fresh memory in a new game.

## 0.18.2 · save slots · 2026-12-07
Owner: after the albums, save slots. Settings → «Games» (it replaces «New game», which used to wipe the save): the game open now on top, then every other kept game as a card (name, day, sector, credits, hull class, when saved) with Load and Delete (twice). «Start new game» no longer wipes: the game open now goes into the list whole (save + journal). Load puts this game aside, swaps the chosen one in and reloads the page. Delete removes that save only; its photos stay under «Other games» in the gallery. Importing a save of another game also keeps this one in the list; importing a copy of a kept game replaces the kept copy. Up to 8 kept games; if the browser has no room (localStorage), nothing is replaced and the card says so. Logic `saveSummary(state)` gives the card; the UI keeps `spacedream.slots` (the cards) and `spacedream.slot.<gameId>` (each game whole); the beta has its own (`BETA_KEYS`). While switching, `slotGone` stops every save so the old game is not written over the new one at unload. Tests: logic 277, companion 120, i18n 16; new `ui.slots` (new game keeps the old, Load brings save and journal back, Delete asks twice and keeps the photo, import keeps the game before), `ui.smoke`, `ui.fold`, `ui.photo`, `ui.photoq`, `ui.i18n`, `ui.inventory` pass.

## 0.18.1 · one game, one photo album · 2026-12-07
Owner: separate the albums — one game, one photo album; another game is another photo journal, and the albums are never deleted. A save now carries `gameId` (`newGame`: seed + a random part; `migrate` gives an old save `gameIdOf(seed)`, so the main page and the beta give one old save the same id; an exported .sdsave keeps it). A new photo stores `game` (fixed at the tap, `job.game`); photos from before the albums belong to the game open when the page first loads them. The gallery shows this game's photos; with other albums in the browser it has two tabs, «This game (N)» / «Other games (N)», the second listing each other game's album (days, count, its photos, the 18+ hidden note) with «⬇ Export album» (a pictures file with only those photos; the import keeps a photo's `game`, an untagged one joins the game open now). A new game starts with an empty album; nothing is deleted. Tests: logic 276 (gameId), companion 120, i18n 16; `ui.photo` checks the tag and another game's album (`shots/photo4.png`), `ui.photoq`, `ui.smoke` pass. Next (if wanted): save slots, each with its own album.

## 0.18.0 · the shop window: icons, a quiet avatar, active first · 2026-12-07
Owner: icons make the UX much better. Lucide line icons (lucide-static 0.468.0, ISC; inner SVG in `ICONS`, ~10 KB, offline) beside the words, which stay: the tabs (icon above the word), `ICON_OF` by exact label, `ACT_ICON` by activity key, `ICON_RX` by words in the English label for the rest (combat, foot, sortie, encounter, shop, settings; none for Back / Cancel), `iconFor` / `icon()` in `button()`. The avatar bubble covered buttons on every screen: now it waits behind the edge with a thin handle (`av.peek` default, `avRest` 8 s after a tap or fold), a tap shows her, the next opens the window. The station card puts what can be done now first (`activeFirst`: greyed buttons sink). Browser test ui.avatar updated (+ the idle peek); all browser tests pass; logic 275, companion 120, i18n 16.

## Promote 0.17.13.300 to stable · 2026-12-07
Owner played the beta: fine; the old easy relationship farm is gone (as meant by 0.17.10). The live game now has 0.17.10-0.17.13.

## 0.17.13 (fix) · AI settings save by themselves · 2026-12-07
Players reported settings «not saved» (the Save button sits at the bottom of a long card). Now any field of the Companion AI card saves on change (UI `aiAutoSave` → `saveAISettings(true)`, 400 ms, quiet so a check's answer stays on screen); turning 18+ on still needs the button and its confirming second tap, turning it off saves at once. A line under the card says so. Browser tests ui.companion / ui.local / ui.meaning pass.

## 0.17.13 · listen in silence, fuller scenes · 2026-12-07
Owner: intimate scenes still read dry and short, and they want to just listen without typing «ага». (1) The 18+ scene block asks for a slow build, a new sensation every paragraph, about 400-800 words (was 250-500); `CFG.sceneTokens` 4000. (2) ▶ in the journal (`#chatgo`, UI `listenOn`) → companion `goOn(game, events, rel, { intimate })`, mode `goon`: the captain stays silent (`GOON_LINE`, remembered as a `silent` user line the journal hides), she continues from her last reply; no roll, rel zeroed, still a scene when `intimateNow`. Tests: companion 120 (+1), logic 275, i18n 16.

## 0.17.12 · the slow insurance trimmed · 2026-12-07
Owner agreed: the old `BOND` wait (close 5 h, devoted 15 h of game time) almost never caught a player who never talks, so 2 of 15 no-talk runs never reached devoted. Now close 3 h, devoted 6 h: every no-talk run reaches devoted by ~8 game h (~32 real h); the usual runs are unchanged (moments lead; talks still ~1-1.5 game h faster). `docs/sim-0.17.12.txt`. Tests unchanged: logic 275, companion 119, i18n 16.

## 0.17.11 · what an activity may raise · 2026-12-07
Owner: time is money now, so a player wants to know what an action gives. `actGainRaw` (one formula, also used by `finishActivity`) and `actGain` (the daily cap counted, the kind of shared moment); `activitiesView().list[].gain`; the card shows «affinity +2 · shared moment: quiet time», or «today's limit: trust». Grid sim of characters × styles in `docs/sim-0.17.10.txt`. Tests 275 / 119 / 16.

## 0.17.10 · closeness from shared moments · 2026-12-07
Owner: the main arc in ~12-15 real hours; relationships should not be predictable, but not a visual novel either. A stage up now needs the scales, a floor of time together (`MOMENT.floor` 1200 / 3600 / 7200 game s × `momentPace` by her openness) and shared moments of different kinds since the last stage up (`MOMENT.need` 2 / 3 / 4, +1 for a very closed card). Eight kinds (danger, care, rest, discovery, heard, work, close, open), each filled by many game facts (`momentOf` in `recordEvents`; wants done / promises kept → heard; a warm talk → open, one per `MOMENT.openGap`); her card weighs them (`momentWeight`: hooks, sliders); hurts (ignored wish, broken promise, overruled) take a point back (`hurtMoment`). The old `BOND` wait stays as the slow insurance (`bondReady`). `bondView` has `moments` / `open`; the Comms line shows «shared moments 2/3 (danger, care)» — what she holds, never what is missing; the prompt's «still early» speaks of moments. Fix: buying a belt kit crashed `eventInfo` (`bought` with a `kit.*` item) and the purchase was not saved. Sim: the bot now feeds events to her (`SIM_REC`), devoted at 3.3-3.4 game h with talks, 3.8-4.4 without (`docs/sim-0.17.10.txt`). Tests 274 / 119 / 16; ui.companion, ui.i18n, ui.smoke, ui.interior pass.

## 0.17.9 (fix) · her own top and bottom for the reference · 2026-12-07
A player found the reference bikini ugly and wanted to describe their own. Comms → Character → «Or describe your own»: two fields, top and bottom (`character.refTop` / `refBottom`, 120 chars); an empty one stays the bikini piece of the chosen colour. `refWearOf` (companion) feeds `picPrompt` / `dressPrompt`; the text passes the looks checks and no sexual words on any provider (it is the base of every picture). `nudePrompt` says «take off everything she wears». Plain underwear passes; see-through / mesh words (`SHEER`) are refused (bikini level on every provider). Tests 273 / 119 / 16, ui.picture checks the prompt.

## 0.17.9 (fix) · the conversation language follows the interface · 2026-12-07
Owner: Zoya spoke Ukrainian but wrote her *actions* in English. A new game's conversation language was 'English', so the prompt's language rule told the model to narrate in English. Now `langFollow` (ui-companion) keeps `settings.lang` on the interface language (`I18N.CHAT`) until the player saves a different one (`settings.langSet`); older saves (no `langV`) with the default English follow too. Tests 273 / 118 / 16, ui.companion, ui.i18n pass.

## 0.17.9 — the pace, step 1: ships and the dream (2026-12-07)
- The owner's beta save: 45 real min for 6 game min; an older save ~5 real h for 87 game min — about 4 real hours a game hour. Goal: the main arc (Frigate, the dream, devoted) in ~15 real hours, the Cruiser as the after-game.
- Hulls 800 / 1800 / 4000 / 9000 (were 1500 / 5000 / 12000 / 28000), `UP_GROWTH` 1.15 (was 1.6), `RETIRE.goal` 30 000 (was 100 000), `QUOTA.byClass` 800 / 1100 / 1500 / 2100 / 2800 (was … 4800). Levels 1-3 of every upgrade cost as before: the first hour is unchanged.
- `tools/sim.js`: the bot takes the next hull at ~60 % of the upgrade cap, as a captain would (`SIM_HULL_OLD=1` for the old rule). 10 h × 3: Hauler ~4.5 h (was 5-7), Frigate ~6 h (was 9.4, one seed of three), Cruiser 7-8 h (was never), the dream once at 9.7 h (was never); lost 2 %, the longest gap without news ~1 h (`docs/sim-0.17.9.txt`). A person earns faster than the bot (the old save: ~2×).
- Next: step 2 — the relationship on shared moments (her character sets the pace), then a joint sim of styles and characters. Tests: logic 273, companion 118, i18n 16; ui.smoke passes.

## 0.17.8 step 3b — three male presets (2026-12-07)
- `PRESETS` dex (Dex, 29, pilot and navigator, witty charmer), aurel (Aurel, 27, communications officer, gentle romantic), viktor (Viktor, 36, security chief and engineer, tough protector), each `sex: 'man'`, own sliders and hooks; labels in `PRESET_LIST` with «(man)», translated.
- Portraits drawn on the owner's ComfyUI (Qwen Image Edit 2511 + Lightning) with the game's own prompts through `sexify` (base in swim trunks, the usual clothes from it), embedded in `src/avatar-presets.js` (seeds 4101 / 4202 / 4303).
- Checked in the browser: loading Dex and saving gives his face, `sex: man`, the screens say «він». Tests: logic 273, companion 118, i18n 16; ui.faces, ui.companion, ui.smoke pass.
- Male companions (0.17.8) are complete. Next: late-game content; promote the beta when the owner has tested it.

## 0.17.8 step 3a — womenswear and a male companion (2026-12-07)
- `herSex` / `captainSex` / `noWoman`, `FEM` + `femOnly(x)` (a dress, bra, legwear, lingerie by category or slot; skirt, bikini, stockings, heels… in the thing's text, uk / ru words too). For a man `hitsLimit` returns `womenswear`: he never wears it (no roll), a gift of it comes back, `wearKeys` / try-on / `dressFor` / draw-ahead skip it; strip Speed has no bra for him (`STRIP.basic.you`).
- With no woman aboard (a male companion and a male captain) the workbench lists no dress / bra / legwear / lingerie (`craftPlanView`: «No one aboard wears that.») and the finds skip them.
- Tests: logic 273 (+1), companion 118, i18n 16. Browser: ui.wardrobe, ui.craft, ui.strip, ui.tryon, ui.i18n pass.
- Next: step 3b — three male presets with ComfyUI portraits (needs a fresh tunnel URL).

## 0.17.8 step 2 — the screens speak of him (2026-12-07)
- `I18N.setSex('man')` (set in `render()` from `Companion.compSex`): English lines about her turn to him (`enMale`: she / her → he / his / him by the next word, herself, hers, woman → man; exact fixes in `en@m`); Ukrainian and Russian get male lines `I18N.add('uk@m' / 'ru@m', …)` laid over the usual ones (243 / 246 lines: every line with she / her, the {name} lines with her verbs, drunk / merry, her own barks). The lines were made by word rules and checked by hand (a pronoun that means a picture or her looks stays feminine).
- The journal and avatar caches key on the sex; `MALE=1 node tests/i18n.coverage.js <lang>` lists lines that still speak of her (none left; "the gun … вона" is the gun).
- Tests: i18n 16 (two new: the male layer, the male lines are sound); logic 272, companion 118. Browser: ui.i18n, ui.smoke, ui.companion, ui.wardrobe pass; a male save shows no «вона» / «она» / she on the four tabs.
- Next: step 3 — hide clearly female things for a man (option b) and three male presets with ComfyUI portraits (needs a fresh tunnel URL).

## 0.17.8 — male companions, step 1: the AI and the pictures (beta; owner 06.12)
- `character.sex` ('woman' default, 'man'): `compSex`, `pron` in companion.js; the editor's «The companion is» (`#ce-sex`); `validateCharacter` takes only the two.
- The prompt: «A man, age N» in the character block; the temperament speaks of the captain by the captain's sex (`cp`) and of «someone else» instead of «another woman»; the classifier gets «X is a man: read every she / her below as he / him».
- Pictures: `sexify(c, text)` / `SEX_SWAP` turns the code's fixed female picture prompts over for a man (body words first: bare chest, swim trunks, male anatomy; then pronouns, object forms «Dress him», «With him»); `picPrompt` / `lookPrompt` / `nudePrompt` / `nudePicPrompt` / `dressPrompt` / `photoPrompt` wrap their `…F` originals; the photo task says «an adult man». ComfyUI `solo`: a man alone takes the male LoRA without the couple one (female-only LoRAs out); `picGen` sets `male` / `solo` for a male companion; a pair photo keeps the couple LoRA.
- Not yet: the screens and the game's notes still say «she» (step 2), the wardrobe and the male presets (step 3).
- Tests: companion 118.

## 0.17.7 — ready companions (beta; owner 06.12)
- `PRESETS` / `PRESET_LIST` / `presetCharacter(key)` in companion.js: five full character records with clearly different temperaments (sliders all differ): Lyra (curious geek, the default), Zoya (18, chaotic sunshine junior technician — a friend's request; written as an adult, the youngest legal hire), Vera (34, stoic ex-marine security officer), Mira (26, warm medic, a little possessive), Rin (31, cynical quartermaster and broker; first named Nadia). Same station setting, own key memories, examples, looks (all fair-skinned, adult figures), interests on known hooks.
- Character editor: «Ready companions» picker + «Load into the form» (`loadPreset`) replaces «Load default character (Lyra)»; nothing changes until Save. Only Lyra has a built-in picture; the others draw a new face. Men presets and saving one's own character into slots are left for later (the game still speaks of «her» everywhere).
- Their pictures (`src/avatar-presets.js`, `AVATAR_PRESETS`; build.js appends it to `avatar.js`): drawn on the owner's ComfyUI with the game's own pipeline (Qwen Image Edit 2511 + Lightning, `picPrompt` base, then `lookPrompt` usual from it), 512 px base + 640 px `full` reference + 512 px usual look, ~560 KB for four. Saving a loaded preset with its looks unchanged adds the face to the archive as an ordinary face `preset-<key>-<seed>` with its usual look and puts it in use (`presetFace`); a changed face draws its own. No nude bases are built in (the site is public): «Start nude» in the face screen makes one locally with 18+.
- Chat (owner 06.12): `fmt` marks *an action* (also **an action**) grey italic and "speech" / «speech» / “speech” bright, in both her and the player's messages (`.msg .ma` / `.sp`; a lighter grey on the player's teal bubble).
- Looks tuned for the pictures: Rin East Asian (the owner liked the first draw, seed 3104, better than a Slavic redraw, and renamed her from Nadia), Zoya «slim, athletic adult build» and a plain tee.
- Tests: companion 117 (every preset valid, 18+, within limits, safe text, known hooks, distinct temperament, a fresh copy, built-in pictures).

## 0.17.6 — closeness takes time (beta; owner 06.12)
- Before: the scales alone opened a stage, and a warm chat (+2 a reply, cap 8 a stat a game day = 10 min) could reach devoted in two or three hours of play.
- Now a stage up needs the scales **and** time together since the last stage up (`BOND`: friends 30 min, close +5 h, devoted +15 h of game time; `c.stageAt`), one stage at a time; `tick` lifts her once the time runs out. Losing a stage is as before (no time). The test button and a chosen start stage set the clock (`setStartStage` → `stageAt`; `updateStage(state, force)`).
- `bondView` (next stage, short scales, wait); the relationship panel line `#bond` «Next stage: close · trust 45/50 · needs ~3 h more of time together»; `getState.bond` → the prompt: ready but still early, a pull she is not rushing (never a rule or a number).
- Sim (`docs/sim-0.17.6.txt`, new `SIM_CHAT` = warm replies a game day): with 1 or 3 replies a day friends at 0.5 h, close at 5.5 h, devoted at 20.5 game hours (live play is longer: time stands while docked and in menus) — about 20-30 h. The rest as in 0.17.5b (careful 2-3 % lost).
- Tests: logic 272, companion 116, i18n 14.

## 0.17.5b — the late game holds (beta; owner 06.12)
- Diagnosis (one seed, 24 h): at sector 9 on a class IV hull the bot spent everything on upgrades, then repairs (~8 000 an hour, up to half the income) + fuel + quota emptied the account; with a weak hull and no credits it could not repair, earned 2-3 000 an hour instead of 20 000 and never got out (levels seized 48 → 42).
- Repairs follow the upkeep by its square root (`HULL.repairUp` 0.5: a Frigate ×1.48 instead of ×2.2); fuel as before.
- Broke at a station with the hull under 60 %, the company patches it to 60 % at ×1.5 the price on the quota debt (`HULL.advanceTo` / `advanceMul`, event `repairAdvance`), as it already advanced fuel.
- The dream goal 150 000 → 100 000 (in 30 h the best bots put aside 69 000 and 110 000 while still buying; a player who starts saving should get there in about 30 h).
- The sim bot keeps a reserve (a refuel, a full repair and half a hull) before an upgrade; the hourly curve shows lost fights, repair, fuel, quota, hunter meets.
- Sim (`docs/sim-0.17.5b.txt`, 30 h × 3): careful 2 % lost, levels grow to the class IV cap (56) and stay, no seizure spiral; careless 4 %, one seed still sinks deep (sectors 10-16, levels 46 → 34).
- Tests: logic 271, companion 115, i18n 14; browser smoke clean.

## 0.17.5 — the dream account (beta; owner 06.12, power plan step 6)
- Owner 06.12: not a pension («a pension account» sounds miserable in Ukrainian) — the sum to leave the company and go after the captain's own dream (open one's own business…). Renamed everywhere: «Dream account» / «Рахунок на свою мрію», «Leave for your dream»; what the dream is belongs to the captain and her to talk about (from 25 % her prompt invites her to wonder, ask, share her own and remember; it changes nothing in the game). Code keys stay `retire*`.
- Station → Retirement: credits put aside (only what is spare: the account keeps fuel money and what the quota is owed), taken back early for a 20 % fee. With 150 000 saved and no quota debt the captain may retire (double tap): an ending line with the days, credits earned, trips and hull; the game goes on (the ship is yours). News for her at 25 / 50 / 75 %, when the goal is reached and on retiring; her prompt knows the account from 25 %.
- Hard grows in: the difficulty multiplier reaches its full ×1.7 at sector 4 (`THREAT.diffRamp`); home stays ×1. A hazard allowance: the quota on hard ×0.7 (`QUOTA.diff`). Sim: the hard bot leaves home (sector 3, class II by 13 h, was stuck at 1-2 on a Scout in debt).
- i18n engine fix: a name used twice in a key ({x} ({x}), {#n}/{#n}) now fills in order (before, every slot took the last value: «26/26 кр», «Корпус: Т2 (Т2)»).
- Sim (`docs/sim-0.17.5.txt`): the bot saves from class III; see Known issues for the late game.
- Tests: logic 270, companion 115, i18n 14; browser smoke / inventory / i18n clean.

## 0.17.4b — ship modules (beta; owner 06.12)
- Six modules, each one effect sized by tier and rarity (`modValue`: base × (1 + 0.5 a tier) × (1 + 0.25 a rarity step)): shield booster (shields), armour plating (hull), weapon coupler (gun damage), efficient thruster (fuel −%), drill governor (drill time −%), sensor array (sensor range); the % kinds sum to at most 30 %.
- Found only, from depth 1: pirates 10 %, wrecks 8 %, distress 4 % a loot roll (× the depth factor), own random stream; a rare one is news for her.
- Slots by hull class 1-5 (`MOD.slots`); a fitted module leaves the locker for `state.ship.mods`; fit / remove anywhere but in a fight or an operation; spares sit on their own rack of 6 (not the locker); break down for scrap; never given to her. The Ship tab has a Modules card (spares compared with the weakest fitted of their kind, «✦ a new effect»).
- Sim (`docs/sim-0.17.4b.txt`): the bot fits modules and scraps the worse; careful 4 % lost, all 3 slots full by 13 h, longest gap 105 min; careless 7 % lost.
- Tests: logic 269, companion 115, i18n 14; browser inventory / smoke / ship clean.

## 0.17.4 — loot from the depths (beta; owner 06.12, power plan step 5)
- A ready-made find now has a tier (T1 at home, a step every 3 sectors, T5 from sector 13), a rarity rolled on its own stream (deeper → rarer: at home a quarter uncommon and a few rare, epic from sector 3, legendary from sector 7) and one random property a rarity step, from what its kind can carry (Armour / Dodge / Air … +1-3 by tier, a skill +3-9). Its value grows with rarity and tier. Finds come more often deeper (×1.1 a sector, at most ×2).
- The wardrobe compares a spare thing with what is worn in its place: ▲ better / ▼ worse / ⇅ mixed and the difference per stat (`compareWorn`).
- Break down a thing of yours for scrap (`scrapThing`, double tap): 1 + rarity (+1 fine, +1 per two tiers); never worn, a keepsake or a crate. Scrap repairs the hull (0.15.4).
- A rare find or better is news for her (`rareThing`) with its stats; the inventory shows the tier and a find's stats.
- Ship modules are not in this step: they need hooks in many systems (a later step).
- Sim (`docs/sim-0.17.4.txt`, careful): 5 % lost as before, the longest gap with nothing new 133 min (was 173).
- Tests: logic 268, companion 115, i18n 14; browser wardrobe / inventory / smoke / craft clean.

## 0.17.3 — more fights: the ambush and the hunter (beta; owner 06.12, power plan step 4)
- An ambush while drilling: drill cycles on one rock in a row make noise, a hold 70 % full tempts them; each cycle may draw pirates (3 % + 2.5 % a cycle of noise + 5 % full, at most 25 %; never at home, never closer than `ENC.gap`; the noise stays behind when you fly off). Its own random stream: the drill's rolls are unchanged.
- A named pirate hunter: after 6 won fights at depth 2+ a hunter (a generated name) puts a price on the ship; a quarter of the pirate meetings at depth 2+ are them, ×1.15 and +5 % for each time you got away, hardly ever running. Beating them pays a bounty (150 + 80 × depth) and she remembers it; after 5 meetings they lose the trail. Then a new one may come.
- Packs (several ships at once) need a new fight engine: left for later.
- Sim (`docs/sim-0.17.3.txt`): ~3 ambushes per game hour, 5-6 % of fights lost, one hunter beaten per run; the class pace as before.
- Tests: logic 267 (a real fight with the hunter), companion 115, i18n 14. The burst test resets the noise between its 300 drills.

## 0.17.2 — the role record and three late rooms (beta; owner 06.12, power plan step 3, was «0.17.0a»)
- The companion's role (`ROLES`, `herRole`): «container» content reads it, never one companion's tastes. One role today, Technician (her Drones and Tech, as before); later roles must each bring play no other has.
- Specialist bay (900 cr): her role skills count +10 in use (`herSkillEff`, the ship fight, her drone help); activity «Work in her bay together» trains them.
- Ore refinery (1200 cr): every ore sells 15 % higher. Armoury (800 cr): one more kit pocket on foot, kits a fifth cheaper.
- 11 rooms (9 without 18+) for at most 7 slots: picking rooms is a real choice now. A room without activities shows what it does.
- Sim (`docs/sim-0.17.2.txt`): the pace as in 0.17.1 (careful 6 % lost, careless 2 %).
- Renumbered: the plan's next steps are 0.17.3 more fights, 0.17.4 loot, 0.17.5 quota + retirement, 0.17.6 relationship pace.
- Tests: logic 266, companion 115, i18n 14.

## 0.17.1 (fix) — the temperament sliders are felt (owner 06.12)
- Sarcasm, openness and jealousy went to the model as bare numbers and three far-apart settings gave near-identical replies. Each value now becomes a rule of behaviour in five bands (`temperament` in `buildPrompt`: «Jealousy: fierce — any mention of another woman flirting with him hits hard…»), and the rules outweigh the card's directive and example when they clash. Checked with deepseek-v4-flash on one line: the 10/0/10 Lyra now turns cold and asks who the pilot is; the 0/10/0 one is warm and chatty.
- Tests: companion 115.

## 0.17.1 — threat, difficulty, the danger warning, the quota by class (beta; owner 06.12, power plan step 2)
- Pirates grow with depth without a cap: ×1.1 / 1.25 / 1.45 / 1.6 at depth 1-4, ×1.75 from 5, +8 % a sector past 14 (`THREAT`, `foeMul`; the home sector stays as it was). Fitted with the auto-fight so a ship of the depth's class loses ~12 % on normal. Salvage after a won fight grows with the foe.
- Three difficulties in Settings: easy ×0.85, normal, hard ×1.7 (auto-fight loses about half at its own level; a player's choices do better). Any time, not mid-fight.
- The danger is only a warning: the jump menu says «⚠ risky / dangerous / deadly: ~N % of fights lost» (`dangerView`, the same auto-fight as the Fight button); arriving in a dangerous sector adds a line and tells her.
- The quota follows the hull class (800 / 1300 / 2000 / 3200 / 4800 a week), pulled forward from 0.17.4: with a weekly growth the harder fights sank every seed into debt.
- Sim (`docs/sim-0.17.1.txt`; the bot now reads the warning, «careful» fights only at ≥70 %): careful normal 6 % lost, class II ~2 h, III ~5 h, IV ~8 h (one seed of three lags); easy 0 %, class IV by ~8 h; careless 2 %, gap 60 min; farmer 2 %; rusher (ignores the warning, sector 6 on a Scout) 59 % lost and sinks — depth punishes now.
- Known: on hard the bot never leaves home and the home sector alone does not pay the quota (to look at in 0.17.4); the bot's auto-fight is not a hard-mode player.
- Tests: logic 265, companion 114, i18n 14.

## 0.17.0 — tiers, hull classes, the long ladder, room slots (beta; owner 06.12, power plan step 1)
- Five hull classes T1-T5 (Scout / Prospector / Hauler / Frigate / Cruiser, 0 / 1500 / 5000 / 12000 / 28000 cr, the old hull counts half): upgrade cap 2/4/6/8/10 levels, room slots 1/2/4/5/7, more hull and hold, upkeep ×1-3 on fuel and repairs. Rooms, things and levels move with you.
- Upgrades go to level 10 (×1.6 a level past 3, gentler effects past 3, 11 guns, the drill +2 ore from level 7). A room can be taken down at a station (half back, a second tap confirms). Old saves: the class follows the highest level; rooms above the slots stay.
- The live play clock (Ship tab) to compare live and game hours.
- Sim (`docs/sim-0.17.0.txt`, 13 game h × 4 seeds): careful — class II at ~1.5-2 h, III ~4.5 h, IV ~8 h, the longest gap with nothing new 93 min (was 4.3 h), 0 % lost; farmer gap 109 min. The quota still eats about a third of the income (→ 0.17.4); a rusher on a Scout in sector 6 loses 16 % and sinks into debt (→ 0.17.1 danger warning).
- Tests: logic 264, companion 114, i18n 14; browser smoke / interior / ship / inventory / i18n / map clean.

## Step 0 of the power plan (in progress) — the beta page and bot styles
- The beta: the live site's root now serves `stable/` (0.16.3.256, promoted), and every new build goes to https://flr87.github.io/beta/ with its own save (a copy of the main save on the first open; the main save is never touched), journal, photo queue and map camera; a red BETA mark on top. `node build.js --promote` makes the beta the live game.
- `tools/sim.js`: bot styles (`SIM_STYLE` careful / rusher / farmer / careless), fight results and lost %, «news» (a buy, a room, a knack, a deeper sector, a find) with the longest gap, an hourly curve. Done: four styles × 15 h (`docs/sim-step0-15h.txt`) and the 30-hour progress map with targets (`docs/PROGRESS.md`), waiting for the owner's approval; then 0.17.0 the ladder.

## 0.16.3 (build 255) — her outfit picture at full size
- A tap on the picture in the avatar window opens it full screen at full size (`photoShow('look')` in the photo viewer, `.pview.wide`), with «Save to device»; closed by ✕, a tap outside or Esc (a player asked to enlarge it on a PC). `herLook` now returns `full`.
- On a big screen (≥ 900×700) the avatar window is 300 px wide and up to 600 px tall (was 210×430); a phone keeps the old size.
- Tests: 263 logic + 114 companion + 14 i18n; browser `ui.avatar`, `ui.outfit`, `ui.photo`, `ui.smoke` pass.

## 0.16.2 (build 252) — fix: taps outside the sector
- On a wide screen the whole-sector view leaves dark bands beside the sector; a tap there (or on the «whole sector» label, which let taps through) was clamped to the sector's edge and set a course to that corner (a player's report). Now a tap outside the sector does nothing, the label takes its own taps, and the sector's frame is drawn brighter so the bands read as outside.
- Tests: 263 logic + 114 companion + 14 i18n; browser `ui.map` passes; checked by hand at 1400×700.

## 0.16.1 (build 251) — fix: the character counter
- The character form's «n/max» counters (her looks, backstory and the other text fields) were drawn once and stood still (a player saw 312/600 over an empty field). Now each counts as you type and after «Load default character» / «Fill fields from text» (UI `ceCount`).
- Tests: 263 logic + 114 companion + 14 i18n; browser `ui.smoke` passes.

## 0.16.0 (build 249) — the company quota
- The captain works for a company: every game week (7 game days) it draws a quota (`QUOTA`: week 1 800 cr, then 2500 + 500 a week). It draws automatically at the week's end but always leaves `keep` 150 cr (a tank of fuel); it can be paid early at any station («Company quota» button). A warning two days before when the account can't cover it.
- Short: the rest becomes a debt with a 25 % fine; two short weeks in a row freeze the licence (no upgrades, no rooms) until the debt is cleared; three take back one level of the priciest upgrade (half its price off the debt). Broke and out of fuel after the free daily fuel: the company advances fuel at double price onto the debt. Her stress grows on a miss and a seizure; the companion hears of the quota when it is near or overdue.
- Balance by simulation (5 h ≈ 4 game weeks, 6 seeds, attentive bot): no quota 21.2k cr at the end, all 21 levels and 7 rooms; light (400 / 900 / +150) 17.6k, no misses; medium (600 / 1400 / +250) 13.3k, no misses; **chosen (800 / 2500 / +500) 8.3k, 4 % of weeks missed, all levels, 6.2 rooms**; hard (1000 / 3500 / +750) 9.0k avg but one seed in a debt spiral (25 % missed); flat 1500-2000 a week: 42-58 % missed. The sim bot now saves for the quota only near the due day (saving from day one stalled it in a poor sector — a trap for the bot, not the game).
- Sim: `docs/sim-0.16.0.txt`. Tests: 263 logic + 114 companion + 14 i18n; browser `ui.smoke` passes.

## 0.15.6 (build 248) — the shake-up, step 0.15.6 (the last): activities, the dome, logic out of the UI
- **One «Watch the sky from the bridge»** (key `stars`): the nebula activity folded in; by a nebula it works even docked and counts stronger, as with the dome. Old saves move `nebula` keys to `stars`.
- **Each calm act says its effect on its card** (`ACT_EFFECT`, `activitiesView().list[].effect`): coffee her energy (coffee now gives +5 energy, best in the morning), music the most stress eased, reading a story she keeps, the sky closeness and calm, a drink tipsy, a dance closeness, cards her pace; cook, drones, garden, tend, train too.
- **The dome's second use:** the sensors see 10 % farther (`DOME_SENSE`).
- **Logic out of the UI:** `serviceView` (refuel / repair costs for the station panel), `chatHooks(state)` (what each classifier answer does: a roll, a course, an activity, a wear ask, a promise; the UI only saves and redraws).
- Kept against the plan: the nine «Make love here» entries stay — they are one definition generated per room, and the interior screen is by room, so merging would only change a count. The foe «nerve» pips stay a UI rounding.
- Sim: `docs/sim-0.15.6.txt`. Tests: 262 logic + 114 companion + 14 i18n; browser `ui.smoke`, `ui.companion`, `ui.meaning`, `ui.interior`, `ui.nebula`, `ui.idea`, `ui.go` pass.

## 0.15.5 (build 247) — the shake-up, step 0.15.5: categories and slots, the Other kind
- **Workbench categories 38 → 33 (the plan's target):** lamp, planter and sculpture are one «decoration» (the material decides: glowing, plant…); the generic «jewellery» goes (rings, pendants, earrings, bracelets and piercings each have their own). The bench model and the offline keywords map a lamp / planter / figurine to decoration.
- **Slots 26 → 25:** `accessory` goes; an old thing in it moves to its slot by its words, else the neck.
- **The Other kind (`craft.other`, kind `other`):** an idea that fits no category is made as Other instead of being refused; three small Other finds among the loot (a snow globe, a pocket compass, a paper star chart). Never worn, no stats; kept, given, sold, put on display or thrown away.
- **Cosiness counts:** a cosy ship (`DECOR.cosyRoll` 5+) gives +1 to her comfort / request rolls aboard.
- **Old saves:** `foldCats` in `migrate` moves lamp / planter / sculpture things to decoration and old jewellery to earrings / bracelet / ring / pendant by its words; active orders and a craft in progress follow.
- Kept against the plan: `lingerie` stays a category — it is already a two-slot bra + panties set (like the dress), and her likes / limits read its tag.
- Tests: 261 logic + 114 companion + 14 i18n; browser `ui.smoke`, `ui.craft`, `ui.wardrobe`, `ui.inventory`, `ui.contracts`, `ui.interior` pass. Sim: `docs/sim-0.15.5.txt`.

## 0.15.4 (build 245) — the shake-up, step 0.15.4: tags, scrap, ore
- **Scrap is no longer a sell-only dead end.** «Patch hull with scrap» (station panel and the Hold tab): 1 scrap = 3 hull, free; docked, or out in space with Engineering 20 (`SCRAP`, `scrapRepair`, `scrapRepairView`). In a ship fight the Emergency patch also works from scrap: 3 scrap a patch, up to two a fight, taken from the hold after the fight; with Armour 2 the first patch stays free (`ABILITIES.patch.alt`, `gear.scrap`).
- **Tags 21 → 18:** organic (dead) and ice (the ore key is used) are gone, energy folds into conductive (Power 2, Engineering 2); silk keeps its tag (her likes / limits read it) but no longer adds a second Dodge. Old things fold on load (`TAG_FOLD`, `foldTags` in `migrate`). Kept against the plan: data (the only Piloting source) and water (Air from ice).
- **Ore at the workbench:** the bench already lists every stack in the hold, ore included; nothing to change.
- Sim (`docs/sim-0.15.4.txt`, 2.5 h × 6 seeds): scrap sold 63.7 → 11.5, used for the hull 90.5 (target «under half sold» met); credits for repairs 2053 → 1877. Scrap at the workbench fell 13 → 3 in the sim (the sim captain patches first).
- Tests: 260 logic + 114 companion + 14 i18n; browser `ui.smoke`, `ui.inventory`, `ui.ship` pass.

## 0.15.3 (build 244) — an explicit solo photo is her alone (owner: a solo came out with two men)
- The photo ask of an explicit solo describes only her body and pose, never another person; the picture prompt of any solo says «Only she is in the photo, alone; no other person…». The sex-position ask is for a pair only.
- Tests: 258 logic + 114 companion + 14 i18n; browser `ui.photo` passes.

## 0.15.3 (build 243) — explicit pair photos: no staring at the camera (owner)
- The photo ask and the picture prompt of an explicit pair: they are absorbed in each other, eyes on each other or closed, faces showing pleasure, never looking at the camera.
- Tests: 258 logic + 114 companion + 14 i18n; browser `ui.photo` passes.

## 0.15.3 (build 242) — explicit pair photos: bodies joined (owner: three of five stood apart)
- `COMFY.couple` 1 (was 0.8), `COMFY.maleWith` 0.4 (was 0.6). The photo ask names the position, who is where and where the bodies are joined, «never two people standing or kneeling apart»; the picture prompt of an explicit pair adds «Their bodies are joined in the act…».
- Tests: 258 logic + 114 companion + 14 i18n; browser `ui.photo` passes.

## 0.15.3 (build 241) — a couple LoRA for explicit pair photos (owner: the bodies never join)
- The installer's «18+ LoRAs» adds a fourth: `nnndite/QwenEdit_2511_couple_nsfw_v1.safetensors` (~2.4 GB), saved under an ASCII name `QwenEdit_2511_couple_nsfw_v1.safetensors` (entry `save`); the repo's other LoRA is not taken. `comfyDetect` finds it apart (`d.couple`; `couple|hogtied` never count as anatomy); with a naked man in a pair photo it joins at `COMFY.couple` 0.8, the male LoRA then at `COMFY.maleWith` 0.6, the general one at 0.5. «Check ComfyUI» says «+ couple LoRA». Untested on a real ComfyUI.
- Tests: 258 logic + 114 companion + 14 i18n; browser `ui.comfy`, `ui.photo` pass.

## 0.15.3 (build 240) — the viewport shows space, not a harbour (owner's photos)
- Docked photos showed a sea with ships behind the window. `photoScene.outside` now says the station's docking ring against black space «in space: no water, no sea, no sky, no boats»; open space and an asteroid say black space too.
- Known: the explicit pair photo gets the pose and both bodies right, but the picture model (and the LoRAs, each trained on one body) cannot draw them joined; that would need a LoRA trained on couples.
- Tests: 258 logic + 114 companion + 14 i18n; browser `ui.photo` passes.

## 0.15.3 (build 239) — an explicit pair photo shows the act; the female-only LoRA stays out with a man (owner's screenshots)
- The photo of a sex scene showed them standing and posing, and the man came out with blended anatomy. An explicit photo's pose (`photoAskPrompt`, `s.intimate && s.explicit && s.nude`) now shows plainly what they are doing in the recent lines, as a frozen moment. With the male LoRA, a female-only LoRA (`female|sexgod`) is left out and the general one runs at `COMFY.withMale` 0.5, the male one at `COMFY.male` 0.9.
- The room is still the game's (where they are aboard), not the bed from the chat.
- Tests: 258 logic + 114 companion + 14 i18n; browser `ui.comfy`, `ui.photo` pass.

## 0.15.3 (build 238) — a male anatomy LoRA for pair photos (owner: the naked captain had nothing there)
- The two 18+ LoRAs are trained on women. The installer's «18+ LoRAs» now adds a third, `nnndite/qweneditpenis` → «Qwen-Edit 2511_penis_v2.safetensors» (~0.4 GB, Qwen Image Edit 2511); file URLs are escaped (the name has a space). `comfyDetect` finds it apart (`d.male`); `photoPrompt` returns `male` only for a pair photo with a naked man (explicit, intimate, the captain a man); `comfyWorkflow({ male })` adds it then. «Check ComfyUI» says «+ male LoRA».
- Players with the LoRAs already: run the installer again, answer y to «18+ LoRAs» (existing files are skipped), restart ComfyUI.
- Tests: 258 logic + 114 companion + 14 i18n (+1); browser `ui.comfy`, `ui.photo` pass.

## 0.15.3 (build 237) — the captain's sex (owner: a naked captain in a pair photo came out with no clear sex)
- Character editor: «The captain is: a man / a woman» (`character.playerSex`; older saves: a man, `captainSex`). Her prompt's «The player» block always says it; the pair photo draws «an adult man / woman», and naked with the matching anatomy.
- Tests: 258 logic + 113 companion + 14 i18n (+1); browser `ui.photo`, `ui.companion` pass.

## 0.15.3 (build 236) — the photo queue survives a reload; ✕ cancels a photo (owner: a reload lost two photos while ComfyUI kept drawing)
- The queue is kept in localStorage `spacedream.photoq` with each moment, her caption once asked, and ComfyUI's prompt id (`comfyImageGen` `onQueued`). After a reload (`photoResume` when her pictures are loaded) the waiting previews stay, a picture ComfyUI already drew is fetched from its history (`comfyResult`, no second prompt), the rest goes on.
- ✕ on a waiting photo: out of the queue, or, being drawn, ComfyUI is told to drop it and interrupted (`comfyCancel`: POST /queue delete, /interrupt); no failure line. Previews say «In the queue…» / «Taking the photo…».
- Tests: 258 logic + 112 companion + 14 i18n; browser `ui.photoq` (new), `ui.photo`, `ui.comfy` pass.

## 0.15.3 (build 234) — in a bare moment what does not get in the way stays on (owner 05.12, an exception to the freeze)
- `BARE.keep` slots (legs, feet, ears, piercing, nipples, intimate, neck, accessory, wrist, rings, face, head) stay on; a thing made with open access stays too (tag `open` or its words: crotchless, open-cup… in uk / ru as well, `BARE.open`); the rest comes off (`bareOff`). `bareLook` is her look then (kind `bare` when nothing stays). The wardrobe is never changed.
- Photo: the kept things on a bare body; her window: the kept look drawn from the face's nude base (or the nude base when nothing stays), «Wearing: Only …: an intimate moment»; her prompt lists what stays on (`getState.bareKeep`). The workbench naming asks to say «open-cup» / «crotchless» plainly in looks.
- Tests: 258 logic + 112 companion + 14 i18n (+1); browser `ui.avatar`, `ui.outfit`, `ui.photo`, `ui.faces` pass.

## 0.15.3 (build 233) — her window follows a bare moment (owner's screenshot)
- In a bare moment (`bareMoment`) the avatar's «Wearing» says «Nothing: an intimate moment», and with 18+ pictures on the player's PC her window shows the face's 18+ base (`refs.nude`) instead of her outfit look (UI `herLook`, key `#bare`); nothing is drawn or saved for it. Without a nude base or off the PC the picture stays as it was.
- Tests: 257 logic + 112 companion + 14 i18n; browser `ui.avatar`, `ui.outfit`, `ui.faces` pass.

## 0.15.3 (build 232) — an explicit yes is a bare moment for the photo and her prompt (owner's screenshots)
- An explicit scene in the chat while the photo and her prompt kept her in her usual clothes. `bareMoment(state)`: her live explicit yes (granted size 3, 18+ on). Then `photoScene` is bare (covered unless drawn explicit on the PC) and her prompt says her clothes come off as the scene goes and stay off in later replies (`getState.bareMoment`). The wardrobe itself is never changed; the avatar card still shows the wardrobe.
- Tests: 257 logic + 112 companion + 14 i18n.

## 0.15.3 (build 231) — a roll that falls short is not played as a full scene (owner's screenshot)
- «Undress fully»: the roll was partial (14 vs 16) and the line said «not now», yet she undressed to her underwear in a full-scene style: an older yes still held made it a scene (the scene block and the end «## Now» line said «write it fully»).
- Now the ask in this very message decides: an intimacy check that is not a success (or a held yes) turns the scene off for that reply. The partial grade's word is «partly» (uk «частково», ru «частично»), since it means «not now / yes, but / a smaller version».
- Tests: 257 logic + 112 companion + 14 i18n.

## 0.15.3 (build 230) — photos wait in a queue (owner's request)
- While a photo was being taken the button was locked. Now a tap while one is drawn queues another (`photoQueue`, up to `PHOTO_QUEUE` 5): the moment (place, her clothes, settings) is fixed at the tap, `photoRun` draws them one by one; the sheet says how many wait. UI only (`ui-companion.js`); uk / ru lines added.
- Tests: 257 logic + 112 companion + 14 i18n; browser `ui.photo` passes.

## 0.15.3 (build 229) — an intimate chat makes an intimate photo; a scene is told its length at the end (owner's screenshot)
- A photo taken in the middle of an intimate chat (her yes held by the game, no activity) came out «tea in the galley, dressed». `photoScene` now counts her live intimate yes (size ≥ 2, 18+ on) as an intimate moment (`activity` «an intimate moment between them»); a granted size-3 goal about undressing / showing herself (`PHOTO.bareGoal`) makes the photo bare (drawn explicit only on a local model, as before).
- 18+ scenes still came out at an ordinary length: the prompt ends with a short `## Now` block repeating «full scene, about 250-500 words» (only in a scene).
- Tests: 257 logic + 112 companion + 14 i18n (+2).

## 0.15.3 (build 228) — «take us somewhere»: the helm is the captain's, she picks a place (owner's screenshot)
- On «take us somewhere» she reached for the controls, asked him to choose and threatened to decide herself. Her prompt now says the captain holds the helm, never her; asked to take them somewhere or to choose, she picks one place from her go list herself, says why and marks it `go` (the captain gets the button), or, with nothing listed, teases that the helm is his.
- Tests: 256 logic + 111 companion + 14 i18n.

## 0.15.3 (build 227) — she notices the arrival and does not name the next sector (owner's screenshot)
- After her «one sector outward» wish she named a made-up «sector X-77» with an abandoned station, and after the autopilot arrived she planned the same trip again.
- Logic: the end of a course or a jump sets `state.arrived`; `getState.arrived` holds the trip for `CFG.arrivedFresh` (20 game minutes). Her prompt says «You have just arrived here (…): the trip is over», and the go line says a sector not yet reached is unknown: never name it or describe it.
- Tests: 256 logic + 111 companion + 14 i18n (+1).

## 0.15.3 (build 226) — her prompt is leaner and she sees more of the chat (owner: better replies without more tokens)
- Measured a mid-game chat prompt first: ~3430 tokens of system prompt, and only 7 chat lines fit the context budget.
- The four «nothing is invented» rules are one paragraph, the meta keys one sentence, Initiative / Own will shorter (the key phrases kept); overlapping overused 4-word pieces go in as one phrase; the fight skills (hers and the captain's) show only in danger or when the talk is about a fight, skills or drones.
- Result: system ~3050 tokens, and the freed budget lets her see ~15 recent lines instead of 7, with a smaller request overall.
- A PC model's replies (not the classifier or service calls) carry `frequency_penalty` 0.4, `presence_penalty` 0.3, `repeat_penalty` 1.1 (`LOCAL.penalty`); a server that refuses the extras gets the plain body (a friend: without thinking she repeated herself).
- Tests: 256 logic + 110 companion + 14 i18n (+1).

## 0.15.3 (build 225) — a too-early no is light and says what opens it (a friend's test)
- At «acquaintances» she wanted a rematch at Speed; the player offered a stake («if you lose, you show me your breasts»). The game refuses an intimate ask two stages early with no roll (by design), but the model played it as a hard, firm no and the friend read it as a soft-lock. Now the roll line says what opens it («too early for this (acquaintances; from close)»), the reason she gets says the same, and `checkPrompt` has its own block for `gated`: a light no with humour, no lecture, not offended, the game or talk goes on, a counter-offer that fits the stage is welcome; nothing of the ask happens, not even as a stake.
- Tests: 256 logic + 109 companion + 14 i18n (+1).

## 0.15.3 (build 224) — the game's template lines in the chat are translated (a friend's screenshot)
- A contact's line and her canned answer («The smelter does not wait. Neither do I.» / «Straight talk. I like that.») stayed English in a Russian interface although both have translations: the page translator skips every chat message (`.msg`, the model's and the player's words), so the game's own lines inside one were skipped too (since 0.10.1). Now such a line carries `data-tr` and is translated; her and the player's words are not. (These templates show when the exchange with a contact does not come from the model: Settings → «Templates», or the model's call failed.)
- Tests: 256 logic + 109 companion + 13 i18n; browser `ui.i18n` checks both.

## 0.15.3 (build 223) — a PC model answers without thinking first (a friend's LM Studio test)
- The friend's status line: 1347 of 1500 tokens, 1207 of them the model thinking (a Qwen3 model); slow, and the PC's fans roared. Settings → Companion AI → Your PC: «Let the model think before it answers», off by default. Off: the game asks a hybrid model not to think — Qwen's `/no_think` at the end of the system message, `chat_template_kwargs.enable_thinking: false` (LM Studio, llama.cpp), and for Ollama `reasoning_effort: "none"`; a server that refuses these extras is asked again without them (`noThink`, `localOf().think`). A thinking-only model still thinks (its thoughts never reach her words); then a non-thinking («Instruct») model is the fix.
- Tests: 256 logic + 109 companion (+1) + 13 i18n.

## 0.15.3 (build 222) — stats 7 → 4, condition folded into quality, kits in three places (the big shake-up, step 4)
- logic: `STAT` is Armour / Power / Dodge / Air; `TAG_STAT` crystal → Combat + Survey, gem → Survey + Speechcraft, tech → Engineering + Combat; workbench `takes` / `base` lose `aim` / `crit` (gun and ring base: Combat 5); `itemStats` has no `dmg`, `statsText` no «(blade)»; `captainArms` and her unit on foot have no aim / crit.
- `GEAR` keeps only the work style (her help, his drilling) and `toolPower` / `toolMin`: her injury and fight stress use `armorMul(her)`, a burst `armorMul(captain)`; `toolSpeed` (a worn tool's Power); `cb.gear` { ram, dodge } in `newCombat` (the drill-ram +Power, evade ×0.5 − 0.02 a Dodge point, floor 0.3); `ENC.boardHurt` (a lost fight: the captain −10 health × Armour, never below 1); `dodgeMul` softens wreck hazards; `forceMod` (Power / 3, max 3) on a jammed door and a search; `sortieMods` (stim, wound).
- Condition: gone from items, `stackKey`, `unitValue`, `sellPrice(state, def, q, satShift)`, `itemPrice`; loot uses `lootQ` (a wear roll under `WORN_Q` 75 is a step rougher); `wearHold` makes a hard knock (`WEAR.knock` 14+) a step rougher; `foldCond` in `migrate` (unique: value × the old condition price; stack under `WORN_Q`: q − 1; equal stacks merge).
- Kits: `useMedkit(state, who)` (not in a fight or a wreck; halves a wound / her injury, tends it; event `medkit`), sortie actions `stim` and `blast:<room>` (`SORTIE.blast` door / fire; grenade DC 12). UI: «Medkit on yourself / on her» under Health.
- Simulation (`docs/sim-0.15.3.txt`): credits 1728 (1714), one seed still goes broke as before; gear Armour 7, Power 4.5, Air 4.7, Combat points 4.3; found materials sell about a third dearer than with the old condition discount (to look at in the balance pass). Nebula skimming costs no oxygen, so Air has no use there (the audit's idea needs a cost first; not added in the freeze).
- Tests: 256 logic (+5) + 108 companion + 13 i18n.

## 0.15.2 (build 220) — fix after a friend's LM Studio test
- The friend's screenshot: the first «Привет» got a stub line (LM Studio was not set yet), the second stayed on «is typing…» for good. The game had no time limit for a PC server, and LM Studio loads a model with a 4096-token context by default while the game sends ~4k tokens and asks for up to 1500 back. Now `LOCAL.timeout` (3 min, `AbortController`) gives up with the reason, a context error from the server adds what to set (`LOCAL.context` 8192), and the settings say to load the model with a context of 8192 or more. Test: companion 108 (+1). Build 221: the friend's settings screen — the token field's placeholder stayed English (the input had `data-notr`, which also blocks placeholder translation), and the note spoke of Ukrainian only; both fixed. It works for them: LM Studio, qwen3.8-27b-uncensored, a reply in Russian.

## 0.15.2 — her skills, one system (the big shake-up, step 3)
- logic: `HER_SKILL` (step, max, `use` / `fix` practice), `herDroneLevel` reads `herProg` Drones, `herLearn` (her practice outside a fight → news `herSkillUp`), `herSkillUse` (probe, scout) and the drones activity practise Drones; `herPace` / `paceUp` (`together.pace`) for Speed; `herProg` folds a save's `together.skills` (drones → Drones, speed → pace) and deletes it; `herSkills` is gone. UI: the Crew card «Her skills», the journal line of her new level. Sim (`docs/sim-0.15.2.txt`): Drones 28.3 (was 24 + the counter at 12.3 ≈ level 4; the drone level is still ≈ 4), Tech 25.8; the same broke run as in 0.15.1 (bot).
- Tests: 251 logic (+1) + 107 companion + 13 i18n.

## 0.15.1 (build 218) — the companion's AI on your PC: LM Studio and Ollama beside KoboldCpp
- companion: `LOCAL.apps` (kobold / lmstudio / ollama: name, default address, CORS hint), `localLLM` (OpenAI `/v1/chat/completions`, Bearer token, model from `/v1/models` when none is set, `<think>` dropped), `localModels`, `localBase` (through `fixUrl`), `localOf(settings, scene)`; `koboldLLM` is `localLLM` for KoboldCpp; a scene through the PC uses `localSceneModel`. UI: settings `localApp` / `localUrl` / `localModel` / `localSceneModel`, token in localStorage `spacedream.localtoken`, `checkLocal`, `localLine`; the provider value stays `kobold`. i18n uk / ru. Browser test `ui.local` (mocked LM Studio with a token).
- Tests: 250 logic + 107 companion (+2) + 13 i18n.

## 0.15.1 — five skills (the big shake-up, step 2)
- logic: `SKILL.list` piloting / combat / engineering / survey / speechcraft, `SKILL.merged` / `oldPerk`, `mergeSkills` (a save without `prog.v15`), `PERK` / `PERK_POOL` (killer, haggler and broker merged), `critAtOf` (Keen; Survey for Combat), `footwork`, `engHands`, `speechMod` (talk), `haggleMul` (toll), `repairPrice`, `DRILL.read` (the Survey read in `finishDrill`), foot action `demand` (`FOOT.demand`, `demandDc`), `cb.sk.combat` / `cb.eng` in the ship fight; every check and `HAZARD` / `ROOM_FX` skill renamed; `TAG_STAT` / `CRAFT.cats.takes` give the new skills. A new game sets `prog` before the first places are spotted. UI: the workbench says Engineering; the repair preview uses `repairPrice`. i18n uk / ru.
- Simulation (`docs/sim-0.15.1.txt`; the bot now leaves a station broke instead of waiting there, so the base was run again: `docs/sim-0.15.0.txt`): checks per run — Survey 568 (was mining 201 + perception 6), Combat 210 (shooting 162 + melee 80), Engineering 45 (craft 25 + tech 20), Piloting 16 (15); levels after 2.5 h — Combat 27.5, Survey 19, Speechcraft 18.5, Engineering 14.8, Piloting 8.3 (was mining 7.2, perception 10.5). Knacks now taken in 5 runs of 6 (was 3). One run of six went broke in sector 2 (a bot spiral after an early jump; the dice stream moved); the other five ended richer than before. Still thin: Piloting grows slowly; the bot never talks or demands, so Speechcraft grows from selling only.
- Tests: 250 logic (+4: the merge, the Survey read, every skill outside its home, Demand surrender) + 105 companion + 13 i18n.

## 0.15.0 — the big shake-up: audit, simulation, the drones bug
- `docs/AUDIT.md` (step 1 inventory + step 2 plan, approved with the owner's decisions), `tools/sim.js` (instrumented copy of logic.js; counts real checks per skill, fight actions, material flows, money), baseline `docs/sim-0.14.10.txt`: mining 174 rolls → +1 level (careful drilling is a sure thing), trade never rolled, 2 of 8 skills in the ship fight, aim / power / crit / dodge only on foot, scrap 75 sold / 11 used, ore 99.8 % sold, kits bought but not used, all runs «friends» with intimacy ~20.
- Bug: `findFor` with consume took any non-her item with the tag; now only `USE_KINDS` (material, consumable). CLAUDE.md: the rule «UI only shows and calls», the freeze, `tools/sim.js`.
- Tests: 246 logic + 105 companion + 13 i18n.

## 0.14.10 — things to wear among the finds (owner 05.12)
- logic `FOUND` (chance per source, `things` / `adultThings` with `from` / `depth`, `kit`, `value`), `foundThing`, called at the end of `rollLoot`; `mergeFinds` keeps unique names, `findName` (also in the UI's find lines). Tests: logic 245 (+1), companion 105, i18n 13.

## 0.14.9 — photos in the pictures file
- UI `picPack(faces, looks, photos)`, `allPack` / `facePack` (photos by `face`), `packMB` / `packAdult` count photos, `picImport` adds `photos` (checked fields). Browser test `ui.faces` (export holds the photo; a clean browser imports it). Tests: logic 244, companion 105, i18n 13.

## 0.14.8 — she changes on her own (owner 05.12)
- logic `HER_CHANGE`, `wearKeys`, `herChange`, `applyCompanionMeta` → `change`, `getState.wearKeys`; companion: the «Your things you can change…» line, meta `wear` (`sanitizeMeta`); UI `ideaShown` writes the change to the journal and redraws her look. Tests: logic 244 (+1), companion 105 (+1), i18n 13.

## 0.14.7 — folding cards (owner 05.12)
- UI `applyFold(root, info)` (`spacedream.fold` in localStorage, key = `data-fold` / the English title before « · », `.card.shut`, `info[key].sum` / `.need`), `shipFoldInfo`; Settings folds in place. Browser test `ui.fold`; `ui.craft` / `ui.gear` find cards by `data-fold`. Tests: logic 243, companion 104, i18n 13.

## 0.14.6 — richer intimate scenes with 18+ (owner 05.12)
- companion: `buildPrompt` `scene` → `sceneBlock`, `CFG.sceneTokens` 2500, `talk(…, scene)` (not lite, not brief, `settings.sceneModel` as `opt.model`), `chat` sets it from an intimate success of size 2+, `opt.intimate` or an event with `intimate`, `react` from events; `openRouterLLM` takes `opt.model`. logic `intimateNow`, events marked `intimate` in `recordEvents`. UI: `ai-smodel` field, chat passes `intimate`. Tests: logic 243 (+1), companion 104 (+1), i18n 13.

## 0.14.5 — ask her to put on / take off (owner 05.12)
- logic `offSize`, `askTakeOff` (event `askOff`, close when size > 1), `wearChoices`, `askWearChat`; `askToWear` returns `check`. companion: `classifyPrompt` `things` → `wear: {n, on}` (`parseClassify`, stub), `chat` option `onWear`. UI `offBtn`; in chat the roll line comes with her answer. Tests: logic 242 (+1), companion 103 (+1), i18n 13.

## 0.14.4 — throw away what she wears (owner 05.12)
- logic `discardThing` takes her worn thing (event `discarded` with `worn`, `into`: a thing for later / 'usual' / null); UI `discardBtn` on her worn rows. Tests: logic 241 (+1), companion 102, i18n 13.

## 0.14.3 — the wardrobe by zone (owner 05.12, mockup approved)
- logic `WARD_ZONES`, `wardrobeZones(state, who)`; UI `wardrobeCard` rewritten (`wardSide`, `wardFold`, `wardAll`); browser tests `ui.wardrobe` (her side toggle) and `ui.gear` (unfold Gear) updated. Tests: logic 240 (+1), companion 102, i18n 13.

## 0.14.2 — throw things away (owner 05.12)
- logic `discardThing` (event `discarded`); UI `discardBtn` in `wardrobeCard`. Tests: logic 239 (+1), companion 102, i18n 13.

## 0.14.1 — a workbench category per slot (owner 05.12)
- logic `CRAFT.cats` bra / panties / legwear / dress (`slots`) / outerwear / headwear / earrings / bracelet / piercing / nipplepierce / intimatepierce, `slotsOf` reads a category's `slots`, `CONTRACT.order.cats`; companion `CRAFT_WORDS`, `craftMapPrompt` (most specific). Tests: logic 238 (+1), companion 102 (+1), i18n 13.

## 0.14.0 — more slots, as in life (owner 05.12)
- logic `OUTFIT.slots` / `OUTFIT.intimate`, `SLOT_WORDS`, `slotsOf` (slotOf = its first), `putOn` / `offId` / `wornIds`, `pruneWardrobe` moves old slots (also on load in `migrate`), `itemTagsOf` marks an intimate piercing explicit, `lookWord`, `MODEST_SLOT` bra / panties, `PHOTO.off`, `STRIP.order` / `STRIP.basic` per person; companion `LAYER` / `layered` (bra, panties, outer, piercings, a dress), `photoPrompt` bare lines; UI `SLOT_LABEL`, `slotLabel`. Tests: logic 237 (+1), companion 101 (+1), i18n 13.

## 0.13.25 — one moment, one answer (owner 05.12)
- logic `CHECK.inScene`, `granted.goals`, the new-step roll in `resolveAttempt`, `askView` (was `chanceOf`) in `cabinView`; companion `CRUDE`, the `ck.yes` block; UI cabin buttons. Tests: logic 236 (+1), companion 100 (+1), i18n 13.

## 0.13.24 — a yes is played now (owner 05.12)
- companion `checkPrompt`: the success rule. Tests: companion 99 (+1).

## 0.13.23 — what is worn under what (owner 05.12)
- companion `LAYER`, `layered`, `wearList`, `feetLine` (used by `lookPrompt` and `photoPrompt`). Tests: companion 98 (the 0.13.22 test extended).

## 0.13.22 — an English record of things (owner 05.12)
- logic `setItemEn`, `itemsNeedEn`, `LEGWEAR`, `outfitLook` parts `legs`; companion `craftNamePrompt` asks for `en`, `itemEn`, `itemsEnPrompt` / `parseItemsEn`, method `itemsEn`, `wearList` / `shoesOn` in `lookPrompt` and `photoPrompt`; UI `itemsEnTick`. Tests: logic 235 (+1), companion 98 (+1).

## 0.13.21 — a craft does not break her invitation (owner's bug 05.12)
- logic `QUIET_ACTS`, `sceneHere`, `grantedLive` (used by `herRoom`, `tick`, `getState.room`, `activitiesView`, `cabinOpen`, `resolveAttempt`). Tests: logic 234 (+1).

## 0.13.20 — a photo of the moment (owner 05.12, mockup approved)
- logic `photoScene` / `PHOTO`; companion `photoFacts`, `photoAskPrompt`, `parsePhoto`, `photoPrompt`, `photoAsk` / `photoTaken`, sizes in `comfyWorkflow` / `koboldImageGen` / `imageGen`; UI `photoSheet`, `photoTake`, `photoMsg` (journal kind `photo`), `renderPhotoView` (full view and gallery), IndexedDB version 3 with `photos`. Tests: logic 233 (+1), companion 97 (+1), i18n 13; browser test `ui.photo` (new).

## 0.13.19 — https for the tunnel address (owner 05.12)
- `companion.js` `fixUrl` (used by `cbase` / `kbase`). Tests: companion 96 (+1).

## 0.13.18 — Draw ahead (owner 05.12)
- `logic.js` `outfitAhead(state, { explicit })`. `ui-companion.js`: `drawLook` (shared with `lookDraw`), `ahead` (localStorage `spacedream.avatar.ahead`), `AHEAD_LIMITS`, `aheadQueue`, `aheadIdle`, `aheadTick` (every 3 s), `aheadHtml`; `lookKeyOf`. i18n uk / ru.
- Tests: logic 232 (+1: `outfitAhead`); `ui.comfy` draws ahead the worn look and its second version, then the queue is empty.

## 0.13.17 — export / import of faces (owner 05.12)
- `ui-companion.js`: `PICFILE`, `picPack` / `allPack` / `facePack`, `packMB` (from the picture lengths, no file built), `packAdult`, `picExport` (a Blob download), `picImport` (checks, merge), `picImportPick` (a hidden file input `#picimport`). i18n uk / ru.
- Tests: `ui.faces` exports a face, deletes it, imports it back (counts, name, the 18+ warning), imports again (nothing added), refuses a wrong file.

## 0.13.16 — the face screen (owner 05.12)
- `ui-companion.js`: `renderFace`, `faceOf`, `faceLooks`, `lookLabel` (saved `label`, else read from the key), `lookExplicit` (saved `explicit`, else her explicit things), `lookVersions` / `lookUseVersion` / `lookDropVersion` / `lookDrop`, `faceDrop`, `faceSave`; new looks keep `label` and `explicit`. CSS `.fs`, `.lg`, `.vers`. i18n uk / ru.
- Tests: new browser test `ui.faces` (plain and 18+, the label of an older look, using / deleting versions, deleting a look and the face).

## 0.13.15 — sharper pictures (owner 05.12)
- `companion.js`: `COMFY.w/h` 832×1248; «sharp detailed face with clear natural eyes» in `picPrompt`, `lookPrompt`, `nudePrompt`, `nudePicPrompt`, `dressPrompt`. `ui-companion.js`: `picFull`; variants, faces, the pair and looks keep `full`; edits take `full` as the reference; the big view shows it.
- Tests: companion 95 (+1).

## 0.13.14 — faces: start nude, then dress (owner 05.12)
- `companion.js` `dressPrompt`. `ui-companion.js`: `picPick.nudeFirst` / `nudeList` / `pair`, `picDress`, `picPairUse`, `picKeep`, `faceStats`, `LOOK_KEEP`; `lookDraw` takes `k.pic.nude` for an explicit look and keeps `old` versions; `lookRedraw` no longer deletes. CSS `.tog`, `.face`, `.pair`. i18n uk / ru.
- Tests: `ui.comfy` (nude variants → dressed → a face with its nude base, the faces list), `ui.picture` (the faces list).

## 0.13.13 — nude variants from her looks (owner 05.12)
- `companion.js` `nudePicPrompt`; `ui-companion.js` `picNudeTest` draws `PIC.variants` pictures without a reference (`P.nudes`, `[data-pn]`). i18n uk / ru.
- Tests: companion 94 (+1); `ui.comfy` checks four nude variants without a reference image.

## 0.13.12 — her yes holds for the moment (owner 05.12)
- `logic.js`: `checks.granted` (size, t, until = `HOLD_NO`), set by an intimate success, cleared by a refusal; `resolveAttempt` returns `yes: true` (success, no roll) for the same or a smaller ask inside it; activity chance 1 with `yes`.
- `companion.js` `checkPrompt`: a `ck.yes` block (carry on, not a new question). i18n uk / ru for the line.
- Tests: logic 231 (+1).

## 0.13.11 — Qwen Image Edit 2511 and two 18+ LoRAs (owner 05.12)
- `companion.js`: `comfyDetect` (`v2511`, `refMethod`, `anatomy` as a list, version-matched Lightning), `comfyWorkflow` (`posm` / `negm`, `lora18`, `lora18_1`, shift 3.1, 40 / 3), `comfyName` («2511», «x2»), `COMFY.anatomy2`.
- Installer: 2511 packs, «Old model» (removes `*2509*` in unet / loras after a y), «18+ LoRAs (optional)» (`$LORAS18`). All files checked on HuggingFace with the installer's own rule.
- Tests: companion 93 (+1: 2511 detection / workflow, 2509 alone, too old a ComfyUI).

## 0.13.10 — an 18+ anatomy LoRA (owner 05.12: «she is a mannequin»)
- `companion.js`: `comfyDetect` → `anatomy`, `comfyWorkflow(..., { nude, anatomy })` → node `lora18` (strength `COMFY.anatomy` = 1) + «nsfw.» before the prompt; `comfyName` adds «+ 18+ LoRA»; `nudePrompt` names the anatomy. `ui-companion.js`: `anatomy` from the nude test and from an explicit look in `lookDraw`.
- Installer: «18+ anatomy LoRA (optional)» for the Qwen packs, default n.
- Tests: companion 92 (+1), browser `ui.comfy` (the LoRA joins the nude test and the explicit look, not the variants).

## 0.13.9 — the nude test (owner 05.12: «to see what the model can draw»)
- `companion.js` `nudePrompt(c)`; `ui-companion.js` `picNudeTest` and the button in `renderPicBox` (only when `picAdult()` and she has a picture), the result shown small (tap → big) and dropped with the screen.
- Owner's note for later: on a 2K monitor the interface is a narrow phone column with small text; polish it for big screens some day.
- Fix the same day (owner's test): Qwen Image Edit kept the reference's bikini for «She is fully nude»; the prompt is now an edit order first («Remove all of her clothing: take off her bikini top and her bikini bottoms…»), keeping her face and body after it.
- Tests: companion 91 (+1), browser `ui.comfy` (the button is hidden without 18+; with 18+ its workflow says «fully nude» and the negative prompt has no nudity words).

## 0.13.8 — choose the folder, uninstall (owner 05.12)
- `tools/SpaceDream-ComfyUI-Setup.bat`: drives with free space, `Pick-Folder` (FolderBrowserDialog, TopMost), `Sd-Root` (always a `SpaceDream-ComfyUI` folder), `pip --no-cache-dir`, the uninstaller written from `$UNINSTALL` (its marker is written as `#PS_MARK` and replaced, so the installer still has one marker), «To remove it all later» at the end.
- Owner's follow-up idea: an uninstall button in the game's settings. A web page cannot run programs, so it would go through a small SpaceDream node in ComfyUI that only opens the uninstaller on the PC (the y/n stays on the PC; refused through the tunnel). Proposed as 0.13.9, needs a preview.
- Fix the same day (owner's screenshot): Windows PowerShell 5.1 stopped at «Cannot process argument … "Property"» — `Measure-Object -Property size` over hashtables; `Find-Hf` now returns `[pscustomobject]` and the space is summed in a loop.
- Tests: companion 90 (+1).

## 0.13.7 — the ComfyUI installer checked (owner at the PC, 05.12)
- `tools/SpaceDream-ComfyUI-Setup.bat`: the LoRA rule is `Qwen-Image-Edit-2509-Lightning-8steps-V*-bf16` (the old rule's shortest match was the pre-2509 Edit LoRA, fp32); repos renamed on HuggingFace updated.
- `companion.js`: `comfyFill(g, info)` / `comfyComplete(url, g)` — required inputs the workflow leaves out get their `/object_info` default before `/prompt` (the official 2509 template saves CFGNorm with a second widget).
- Checked, no change needed: QuantStack 2509 GGUF Q8_0 / Q6_K / Q4_K_M / Q3_K_M, Comfy-Org text encoder and VAE, flux_text_encoders, Kontext Q4_K_S, ae.safetensors; the official templates' node graph.
- Noted for later: Qwen Image Edit 2511 (unsloth GGUF, lightx2v 2511 Lightning) needs FluxKontextMultiReferenceLatentMethod and other settings; not taken yet.
- Tests: companion 89 (+1).

## 0.13.6 — modest stand-ins, barefoot (owner's report 04.12)
- `logic.js`: `MODEST_SWAP` / `MODEST_DROP` / `MODEST_SLOT`, `modestOf(desc, slot, tags)`; `outfitLook` puts a hidden explicit thing in as `{ modest: true }` (still counted in `hidden`). `companion.js` `lookPrompt`: a worn look without anything on the feet says «Barefoot.».
- Published together with 0.13.4-0.13.5 (ComfyUI, the installer, 18+ local pictures) so the fix reaches the phone; the installer is not checked yet.
- Live check: the owner's outfit (crystal pendant, lace leather shorts, an encrusted bra) → leather shorts, a jewelled bikini top, barefoot ($0.018). Ukrainian names reach the model as they are; a name it does not get (the pendant) comes out loosely.
- Tests: logic 230 (+1), companion 88 (+1), browser `ui.outfit` (the stand-in case); all 28 browser tests pass.

## 0.13.5 — 18+ pictures on the player's own PC (owner 04.12: "18+ on: nudity allowed" with a local model)
- `logic.js`: `outfitLook(state, { explicit })` keeps explicit things (`parts[].explicit`, `explicit`). `companion.js`: `lookPrompt` says «she wears only what is listed» for an explicit look; `KPIC.dressed` / `COMFY.dressed` (the nudity words) leave the negative prompt when `nude`. `ui-companion.js`: `picAdult()` (local + 18+), `herOutfitLook()`, `picGen` passes `nude`.
- Tests: logic 229 (+1), companion 87 (+1), browser `ui.comfy` (an 18+ case).

## 0.13.4 — her pictures through ComfyUI, a one-click installer (owner 04.12)
- `companion.js`: `COMFY`, `comfyDetect(url, fresh)` (UnetLoaderGGUF / CLIPLoader / DualCLIPLoader / VAELoader / LoraLoaderModelOnly choices, TextEncodeQwenImageEditPlus and CFGNorm present; plain reasons for what is missing), `comfyWorkflow(d, { prompt, seed, image, nude })` (API format; Qwen: ModelSamplingAuraFlow 3, CFGNorm, TextEncodeQwenImageEditPlus with image1; Kontext: FluxKontextImageScale → VAEEncode → ReferenceLatent, FluxGuidance 2.5, ConditioningZeroOut; EmptySD3LatentImage 640×960, KSampler euler / simple), `comfyImageGen` (/upload/image → /prompt → /history poll → /view), `comfyName`.
- `ui-companion.js`: picture provider `comfy` (`comfyUrl`), `picLocal()` (variants in turn, free), «Get the installer», «Check ComfyUI».
- `tools/SpaceDream-ComfyUI-Setup.bat` (copied to `site/` by `build.js`): one ASCII .bat with CRLF lines that runs its own PowerShell part (after the marker line).
- Not tried on a real ComfyUI or Windows here; HuggingFace and docs.comfy.org are closed to this session, so the file patterns and node names are from knowledge and must be checked before publishing.
- Tests: companion 86 (+2: workflow / detection, the installer file), browser `ui.comfy` (mocked ComfyUI); all 28 browser tests pass.

## 0.13.3 — her pictures through KoboldCpp (owner 04.12: "make picture generation work through KoboldCpp on the PC")
- `companion.js`: `KPIC` (512×768, negative prompt, presets kontext / qwen / qwenfast / plain with steps, cfg, distilled guidance and `ref`), `koboldImageGen` (POST `/sdapi/v1/txt2img`, the reference as `extra_images` only for a `ref` preset, `images[0]` → PNG data URL, cost 0), `koboldImageModel` (`/sdapi/v1/sd-models`); the address is cut back to its base (`/api`, `/v1` dropped).
- `ui-companion.js`: settings `picProvider` (default follows the text provider: kobold → kobold, openrouter → openrouter, stub → off), `picUrl`, `picPreset`; `picProv` / `picPreset` / `picGen` / `picCanPay` (the OpenRouter picture limit no longer depends on the text provider) / `picModelName`; variants on KoboldCpp in turn («Drawing n of 4 on your PC…», stops when KoboldCpp is not reachable); `lookCan` = a `ref` preset for KoboldCpp. The OpenRouter key field shows when either text or pictures use OpenRouter; the picture model moved under «Her pictures».
- Tests: companion 84 (+1), browser `ui.kobold` (mocked KoboldCpp); all 27 browser tests pass. Not tried on a real KoboldCpp (no GPU here).

## 0.13.2 — her outfit picture (layer 0.13, step 3)
- `logic.js`: `outfitLook(state)` — her visible things in words (`looks` or name, per slot), `kind` usual / worn / base (only explicit things on), a stable `key`; explicit things never go into it.
- `companion.js`: `lookPrompt(c, look)` — «the same adult woman as in the reference image… Now she wears: …», «Shoes that suit the clothes.» unless something is on her feet; the usual look uses her appearance; refuses minor / banned words.
- `avatar-lyra.js`: `AVATAR_LYRA.usual` — the built-in Lyra in her usual clothes.
- `ui-companion.js`: `lookCache` (IndexedDB store `looks`, v2), `herLook()`, `lookDraw` (only when shown, after the store is read, with OpenRouter and within the limit), `lookRedraw`; `index.html`: the window line (drawing / why not / reference) and ↻.
- Tests: logic 228 (+1), companion 83 (+1), browser `ui.outfit`; all 26 browser tests pass. A live check: the jacket + cargo shorts look kept her face and body ($0.018).

## 0.13.1 — her picture (layer 0.13, step 2)
- `companion.js`: `character.looks` (`LIMITS.looks` 600, checked like `appearance`, an adult; «Looks:» in the character block of every prompt), `LYRA_LOOKS`; `PIC` (model `bytedance-seed/seedream-5-0-flash`, 1K, 2:3, 4 variants, bikini colours), `picPrompt(c, color)` (adult woman + age ≥ 18 from the card, neutral words, dark navy background; refuses empty / minor / banned looks), `imageGen` (POST `/api/v1/images`, refs as `input_references`, a link is fetched into a data URL).
- `src/avatar-lyra.js` (`AVATAR_LYRA`, 512×768 JPEG, seed 202) — a new build placeholder `/*AVATAR*/` (one-file build inline, `site/avatar.js` on Pages).
- `ui-companion.js`: «Her look» card in the editor (`picCard` / `renderPicBox`), the store `spacedream-pictures` (IndexedDB, `picLoad` / `picStore`), the current one in localStorage `spacedream.avatar.ref`, `herPic()` (picked, else the built-in Lyra while her looks are the default ones), `picGenerate` (4 at once, `picShrink` to 512 wide, spend kind `picture`), `picChoose`, the archive, `picZoom`; Settings → «Picture model». Older saves' Lyra gets her looks in `ensureCompanion`.
- `index.html`: `avPic` (face crop / full height) in the bubble, the window and the journal header; pictures ignore pointer events (a picture dragged natively broke the bubble's drag).
- Tests: companion 82 (+1), browser `ui.picture`; all 25 browser tests pass. Live model tests (owner's key, 04.12): Seedream 5.0 Flash $0.018 / 1K picture, keeps the face and body from one reference through outfit changes; FLUX refuses a bikini, Seedream refuses nudity.

## 0.13.0 — her avatar window (layer 0.13, step 1)
- UI only (`src/index.html`): `#avatar` (the bubble) and `#avatarx` (her full height), `renderAvatar` called at the top of `render()` in every mode, `avFigure` (the placeholder SVG; a unique gradient id per picture), `avWear` (from `SD.outfitView`: what shows, else "Everyday clothes"); the place in localStorage `spacedream.avatar` {side, y, open, peek}; the journal header `#ava` is a square portrait, a tap toggles `.journal.jbig` with `#jwear`.
- Full-screen modes (combat, sortie, Speed) fold an open window and keep the bubble half behind the edge (it covered the combat and map buttons in the tests); the default place is the left edge, below the map buttons.
- Tests: new browser `ui.avatar`; all 24 browser tests pass.

## 0.12.11 — the gym (layer 0.9 leftovers, step 4: done)
- Room `gym` (`ROOMS`, `ROOM_UPGRADES`, 300 cr); activity `train` (gym, `notInjured`, fx stress −12 / energy −10 / trust +1); `GYM` (`restMul` 1.5, `melee` 6 practice points × the again multiplier); `together.fit` (a game day; the rest tick multiplies energy, cleared when a rest ends); `together.fit` event field `fit: { melee }`.
- Tests: logic 227 (+1).

## 0.12.10 — read or watch together (layer 0.9 leftovers, step 3)
- Activity `read` (your cabin, `needs` books / data, `reads`); gift `film` (`gift.film`, cat books, at agri and hub); `readPick` (not shared yet first), `together.read` (shared keys); `togetherStart.read` / `together.read` (`name`, `verb`, `fresh`), a fresh one adds a `fact` for her memory.
- Tests: logic 226 (+1).

## 0.12.9 — strip Speed (layer 0.9 leftovers, step 2)
- Activity `strip` (her cabin, `invite`, from close, `adult`, `adultTag: 'strip'` — a new `ADULT_TAGS` entry, check intimacy 2, `minigame`); `together.strip` = the series (`hand`, `off.you` / `off.her` slots, `seed`, `over`, `why`); `STRIP` (removal order, everyday basics, `forgive` 0.5), `stripPieces` / `stripLeft` / `stripView`; `finishSpeed` routes a strip hand to `stripHand` (the loser's next piece; her last piece = `resolveAttempt` intimacy 3, a no ends it; his last piece forgiven by `hash32`); `stripNext` (a new deal, no roll), `stopStrip` / `stripEnd` → `finishActivity` with `strip` (fx once per series). Events `stripHand` (importance 2, `close`), `stripDeal` (silent). The wardrobe is never changed.
- UI: the Speed screen with the stakes line, the hand result (what came off, the roll line), "Another hand" / "Enough".
- Tests: logic 225 (+1), browser `ui.strip`.

## 0.12.8 — she tries things on for you (layer 0.9 leftovers, step 1)
- Activity `tryon` (her cabin, `invite`, from friends, `adult`, check intimacy 2, tags romantic / playful, best evening / night); `TRYON`, `tryonItems` (her wearable things with lingerie / nightwear / revealing / explicit tags, never past `hitsLimit`, liked first, then quality); `activityCheck` needs one; `startActivity` adds `tried` (up to 3 names) and on success `wore` (put into her wardrobe); `TOGETHER_FIRSTS.tryon`; the prompt and the short note name what she tried and kept on.
- Tests: logic 224 (+1), browser `ui.tryon`.

## 0.12.7 — her invitation moves the scene (owner 04.12)
- `INVITE`, `inviteKeys` (rooms aboard except where she is and the captain's cabin; fitted upgrades only, 18+ rooms only with 18+; her cabin `hers` from `INVITE.from` = friends), meta `invite` → `setInvite` (`together.invite`), `herInvite`, `followInvite` (no roll; `together.scene = { room }`; her cabin: `cabin.until` = end of the day, the moment "the first time she let you into her cabin"; event `inviteGo`, `close` for her cabin), `dropIdea(state, 'invite')`, `pendingIdea` / `followIdea` (the newest of a flight and a room, for a chat yes).
- `herRoom` returns the scene room while the ship is idle; `tick` clears the scene when the ship does something other than time together (and moves it to the room of an activity). `activitiesView.you`; `getState.room` (`here`, `captain`), `inviteKeys`, `herInvite`.
- Companion: the prompt says where she is aboard and lists the rooms she may invite to; meta `"invite":null`; the classifier's `course: "her"` follows the newest idea (`opt.herGo` is now a phrase: "suggested flying …" / "invited the captain to …").
- UI: the idea card item "Come with her: …" / "Let's go" (opens the interior), the interior marks "you too".
- Tests: logic 223 (+1), companion 81 (+1), browser `ui.go` covers the cabin invitation.

## 0.12.6 — her idea becomes a button (owner 04.12)
- `GO`, `goTargets` (the keys she may suggest now: `station` / `contract` / `inward` / `outward` / `ore:x` / `place:<poi id>`, each through `planCourse`), `setGo` (meta `go`, kept in `together.go` for `GO.lasts` game seconds), `herGo`, `followGo` (= `orderCourse`, the `courseSet` event carries `her`), `dropIdea(state, 'go' | 'offer')` (event `ideaNo`, importance 1), `ideasView` (her flight + her activity offer for the panel).
- `planCourse` takes `place:<id>` (a known wreck, outpost or lair in this sector; `PLACE_WORD`) and refuses inside a sortie; `courseTargetOk` accepts the shape.
- Companion: `sanitizeMeta` keeps `go` by shape; the prompt lists "Where you can suggest taking the ship" (`getState.goKeys`) and her open suggestion (`herGo`); the meta template has `"go":null`. The classifier hears a yes to her flight as `course: "her"` (`opt.herGo`; the stub knows "так" / "давай" / "yes"); `onCourse('her')` → `followGo`.
- UI: the card `.card.idea` at the top of the map panel (approved panel pattern, like the cabin's yes / not yet); the sys line "Autopilot (her idea): …", "Not now: …".
- Fixes for 0.12.5: the ship could not fly to a lair (`startTravel` let only wrecks and outposts through); `lairView` of a lair the ship was not at crashed (`sneakMods` read the lair at the ship), which broke her state and the panel once a lair was known from afar; the travel label and her `target` name an outpost / a lair.
- Tests: logic 222 (+2), companion 80 (+1), browser `ui.go`.

## 0.12.5 — a pirate lair and its leader, who remembers (layer 0.12, step 6: the layer is done)
- `LAIR`, `genPois` stream `'poi3'` (nothing earlier moves): a lair in ~45% of depth-2 sectors and ~60% deeper, at least 520 from the station; `p.boss` / `epithet` / `trait` for the first leader (`bossGen`), later leaders from `hash32(seed, 'boss', sector:id, gen)`.
- The leader's memory in `poiMem(p).boss` (`bossOf`): met, paid, fled, beaten, grudge, toll until, guard ship down until, gone, garrison / regar (when their men are back in the rooms); a beaten leader is replaced after `LAIR.newBoss` (5) game days with a new name and a full den; `bossName`, `lairSay` (`BOSS_SAY`: by nature, paid, grudge, a new boss).
- `lairView` / `lairLine` (the model), `payToll` (70 + 40·depth, ×1.5 with a grudge, 3 game days), `sneakLair` (Piloting vs 13 + depth/2, + her drones/20, − grudge; success: in quietly, partial: in but they look sooner, fail: the guard ship at range, fumble: close), `attackLair` (the ship fight with `lairGuard`: a brute one depth deeper that will not run; breaking a paid toll adds a grudge); `lairAfterFight` opens the dock for `LAIR.guardDays`; a lair guard ship is never boarded.
- Inside (`wreckPlan` for `p.kind === 'lair'`, 10-14 rooms): the dock, the den deepest (the leader + crew), the stash, the barracks near the dock, the armory; guards (`x.guard`) instead of most hazards; `guarded` / `blocked` (a cleared room stays clear only for the same garrison); "Storm: …" opens the fight on foot (encounter type `lair`, the leader renamed, +4 hp per grudge); `bossAfterFight`: down / gave up → the bounty (120 + 60·depth), `leaderBeaten` with a memory; ran → `leaderFled`, grudge +1, back in a game day. The alarm (`LAIR.alarm`) replaces scavengers: a patrol comes back (quiet entry: later). The den's strongbox (90 + 50·depth), the stash's takings.
- Encounters: near a lair (650) a non-pirate encounter turns pirate 40% of the time; with the toll paid, their crews let you pass (`tollPass`); a grudge raises the pay-off ×1.5 and lowers talk by 15%; the description names the leader's crew.
- The model: the lair in `places` and `location` (leader, nature, toll, history), events `lairToll`, `lairAssault`, `lairSneak`, `leaderBeaten`, `leaderFled`, `tollPass` (danger: assault and sneak).
- UI: the lair on the map (red), its panel (the leader's line, the guard ship, the toll, the history; Pay the toll / Slip in to the dock / Attack the guard ship / ⛑ Go inside), guarded rooms on the plan (⚔, ☠ the den), "alarm" instead of "scavengers", the leader's name over the fight. Translations uk / ru (~95 lines). Balance: the den fight is about as hard as boarding at the same depth (a stock captain with no gear and no tactics loses it): a goal for a prepared captain.
- Tests: logic 220 (+7), browser `ui.lair`; `i18n.coverage` plays lairs; the i18n test treats the leaders' names as names.

## 0.12.4 — sorties into wrecks, her orders on foot (layer 0.12, step 5; owner approved the preview, then asked for twice the rooms: 8-16)
- `SORTIE`, `DECK` (13 room kinds), `HAZARD` (5); `wreckPlan` grows 8-16 rooms on a 5×4 grid from its own seed stream (`'deck'`), a few loops, the real walking distance; the reactor deepest, the cabin / bridge / armory by depth, the hold near; hazards likelier deeper (DC + distance/3 + sector depth/2).
- `state.sortie` (the room, suit air, her hp and place, carry, what was found); `sortieCan` / `startSortie` (−8% ship oxygen; the ship's air does not run while you are in suits), `sortieActions` (go / hazard verb with the chance / search / medkit / back with its air), `sortieHerOpts` + `sortieIdea` (drone / fix / search / hold the airlock; rejoin; carry), `sortieAct` (her turn first, then yours, then air; game time moves 4 s per unit of air as an operation `act.type = 'sortie'`), `sortieEnd` (back / air / down / fled: health, a wound, her injury, trust +3 and a memory for carrying), `sortieView`; `wreckView.deck` for the wreck panel.
- The wreck remembers (`poiMem.deck`: seen, cleared, searched, visits, air spent); `roomGone`: scavengers strip near loot rooms after 2 game days, middle 3, far 5 (the hold and the bridge as before); the sections are shared with the ship's salvage (`finishSalvage`).
- Scavengers: `scavChance` grows with the air spent inside (free 14, then +0.12% a unit, at most 6% a turn, half with her at the airlock), once a sortie: a fight on foot (`where: 'sortie'`, a crew one depth lighter, the brute instead of a captain) — a win pays from their pockets and the sortie goes on (`sortieAfterFight`), running ends it.
- Her orders on foot (`FOOT_HER`, `footHerOpts`, `footHerIdea`, `footAct(..., herAct)`): attack (her usual), cover you (+1/+3 defence this turn), patch you up (+6), mark a target (+2); her idea is free, anything else a request roll, as in the ship fight.
- Loot ~1.5× the old salvage per wreck (sim: ~6.5 finds a sortie, ~7 rooms seen, ~1 in 4 meets scavengers, ~1 in 30 goes down).
- The model is told (`getState`: inside the wreck, the room, the air and the way back; `sortieStart` / `sortieEnd` are danger events).
- Fix: game time now moves during a sortie (a plain `tick` without an operation does nothing).
- UI: `#screen-sortie` (mode `sortie`, tabs locked): the plan (SVG), the air bar with the way-back marker, the room card with hazards, the last turn with the dice, your move, her panel, the bag; a result screen; "⛑ Go inside" in the wreck panel; "⚔ Scavengers" and her panel in the fight on foot. Translations uk / ru (182 lines).
- Tests: logic 213 (+10), browser `ui.sortie` (inside, an order, scavengers, the end, Ukrainian); `i18n.coverage` plays sorties.
- Owner's request 04.12: "⏩ Skip to the end" for the workbench too (the map panel and the busy workbench card): the same game time passes at once through the same ticks (`skipAct(type)`, `skipTogether` kept); checked in `ui.craft`.
- Fix (owner's screenshot 04.12, "Comms down: Failed to fetch"): when a call to the model fails (no connection), the events she had not heard are no longer lost — they wait for her next reaction or chat reply.
- Fix (owner's note 04.12): buying a room from the interior did not update the credits in the header until the screen changed — `render()` now refreshes them in every mode (checked in `ui.interior`).
- Owner's request 04.12, spending less on AI without losing the spirit: automatic reactions and plain scenes of time together (coffee, cooking, music, drones, stars, the nebula, the garden, a drink, cards, projects) get a light prompt (`buildPrompt({ lite })`: the same opening word for word so the provider's prompt cache still hits; fewer facts, the last 4 lines of history, no initiative / will / overused-phrase sections; no second call for a repeated opening) and are asked for short answers (1-2 sentences for routine things, at most 4 for what matters; a plain scene opens in 3-5 sentences). A short everyday line from the captain (no attempt, under 200 characters, nothing big or close going on) is asked for 2-4 sentences. Closeness stays full: romantic and intimate activities (`isClose`, `closeNow`; events carry `close`), the cabin, a new stage, attempts with a roll, long messages, the report. Measured: a light reaction prompt ~20% smaller; most of the saving is output (expected −25…−35% a day).
- AI settings show today's spend by kind (chat / reactions / scenes / memory / other; `addSpend(cost, kind)`, `comp.react` returns `kind`).
- Tests: companion 79 (+4).

## 0.12.3 — the ship fight on the d20 rule, Lyra as a crewmate (layer 0.12, step 4)
- `SHIPCHK` (shot / move difficulty offsets, request DC 8, her DC 13, pincer, partial effects); `newCombat` fixes `cb.sk` (the captain's Shooting / Piloting: level, mods, keen, steady, marksman) and `cb.her` (`herCrew`: her levels, trust, the request mods trust / stress, help); `shipRoll` is the d20 for a fighting ship (its dice are the fight's rnd, so `fightOdds` still plays it out without the save) and notes practice in `cb.pend`; `drainPractice` turns it into the captain's skills (`learnFrom`, split out of `check`; auto-play teaches half) and hers (`herPractice`).
- `combatStep`: her own idea (`autoChoice`) needs no asking; another action is an order: a request roll (`Order to Lyra`), partial = grudging (−2), a fail = she does her idea; her action is her roll (Drones for drones / jam, Tech for scan / repair) with five grades; your shot is a Shooting roll vs the old hit chance as a difficulty +3 (a partial is a graze ×0.5, a natural 1 jams the gun), a move / escape a Piloting roll (+2; partial = there, but exposed ×1.2 / away after a parting shot); the pincer (`pincerState`) once a fight at trust 50+.
- Balance (600 sim fights per cell): a new captain at trust 30 ~81 / 58 / 37 / 17% at depth 1-4 (old engine 82 / 59 / 37 / 17); trust 70 ~92 / 78 / 60 / 38; skill 50 ~97 / 88 / 71 / 50.
- Her skills `companion.prog` (`herProg`: from 10, Drones + 4 per old drone level), 2 levels a skill a game day; the model is told them (`getState.herFight`); the result names her new levels.
- Fix (old since 0.6.2): `fightResult` treated every win with nothing worn as a boarding; now only `lost` is.
- UI: the ship fight is one compact screen like boarding (owner approved the preview 04.12); `powerOpen` folds the power controls; button `cls`. A fight saved before 0.12.3 goes on (skills are added on the first action). Translations uk / ru.
- Tests: logic 203 (+7), browser `ui.ship` (en + uk), `ui.combat` updated (Fire, adjust).

## 0.12.2 — the captain's body, the belt, the fight on foot, boarding (layer 0.12, step 3)
- `BODY`, `body` / `bodyView` / `wounded` / `bodyMax` / `bodyTick` (in `tick`; med bay ×2 regen, halves a wound); `getState.health`.
- `KIT` (medkit, grenade, stim; `kit.*` items in the locker), `buyKit` at any station; pockets = the worn belt's `pockets` (1 without).
- Skills `shooting`, `melee` (perks marksman / brawler). `FOOT`, `FOES` (thug, gunman, brute, boss), `CREWS` by depth, `ROOM_FX` (crates, console, pipe, lights; the second one hidden until Read the room).
- `canBoard` / `boardShip` (from a won pirate encounter; `enc.stage = 'board'`, `enc.foot`), `footActions` (targets with chances), `footAct` (your check → her drones → their intents; cooldowns; morale: surrender / flee), `footEnd` (body carries over, wound, her injury, stash + loot ×2 + maybe a kit, trust; `enc.result.boarded`; event `boardEnd`), `footView`.
- Balance (sim, 200 fights each): stock captain with a gun wins ~99% at depth 1, ~90% at 2; at depth 3-4 an unprepared captain mostly goes down; armour, a belt with kits and sensible play give ~74% / 60%, skill 40 ~94% / 87%.
- UI: `renderFoot` — the compact screen approved by the owner (field in rows, "Last turn" right under it, 3-column actions, tap an action then a foe), her short calls from code; result screen "Board them" / "Leave them adrift"; kits in the station shop; health on the skills card. Translations uk / ru.
- Tests: logic 194 (+6), browser `ui.board` (en + uk).
- Same build, owner 03.12: "Make love here" in every room aboard (`love_<room>`, `ANYWHERE`, `anywhereOpen`: devoted or a shared cabin; hidden before; still her roll, state, limits, 18+); the scene is told the room. Fixes for the owner's note: the check prompt says the game's outcome wins over her earlier yes / no; the classifier names only the act the captain's message describes (touch over clothes = size 2). Her no holds for the moment (owner agreed: a no is not always forever): after a refused touch or more (intimacy size ≥ 2) the same or a bigger ask is not rolled for one watch of game time (`HOLD_NO` 150 s; time moves only while you do things) — a 🎲 "she said no a moment ago — no roll" line, it still counts as pushing (notice, then trust/affinity −1); words still roll; after the watch it is a new moment. logic 196.

## 0.12.1 — slots, stats, gear craft (layer 0.12, step 2)
- `OUTFIT.slots` + helmet, hands, neck, ring / ring2 (`slotFor`, `fitsSlot`, `isWorn`), back, belt, weapon, offhand, tool; functional slots show in danger.
- `itemStats(x)`: kind base + `TAG_STAT` per material tag (only the stats in the kind's `takes`) × quality (`Q_MUL`, `master`) × rarity; `gearStats(state, who)`, `statsText`; `skillEff` = learnt + gear (rolls and passives), `armorMul` for bursts, air for a blown hatch.
- `CRAFT.cats` + melee, gun, shield, helmet, gloves, pack, ring, amulet, tool, belt; `craftPlanView.stats`; the craft map prompt allows weapons; the name prompt builds on the captain's words with marks of quality and the main material; stub keywords (with Cyrillic word starts, so «ніжна» is not a knife).
- UI: slot names, stats under each thing, "Gear in all", "It will give" on the plan, the gear bonus on the skills card.
- Tests: logic 188; `ui.gear`.

## 0.12.0 — one roll and skills 1-100 (layer 0.12 starts; owner: "the die must be everywhere", skills like The Elder Scrolls)
- `check(state, skill, dc, mods)`: d20 + skill/10 (+ Focus) + circumstances; grades crit / success / partial (short by 1-3) / fail / fumble; fixed where made; `checkChance` for the screen; `dcFor(p)` keeps the old odds at +0.
- `state.prog`: six skills 1-100 (start 5; an older save from its history, at most 40), practice under risk (none at ≥95%, more for harder, ×1 / ¾ / ½ by grade), 3 levels a skill a game day, `skillUp` events from `tick` (a tier is importance 2); knacks at 25/50/75/100 from `PERK_POOL` (a choice of two from the seed).
- Moved onto the rule: drilling bursts (Mining), nebula / debris / skimming (Piloting — the captain flies, her help is a modifier), probing (Perception + her drone), salvage and picking (Tech), the workbench (Craftsmanship replaces the craft level). Passive: Trade prices ±5% (buying never cheaper than selling back), Piloting fuel −10%, Perception sensors +20%.
- UI: Ship → Skills card (a knack to choose comes first), the 🎲 line in the journal for every check; the model knows the captain's skills.
- Tests: logic 184; `ui.skills`.

## 0.11.7 — time together without the wait (owner's note: "waiting 30 s like a fool for the scene")
- The scene of an activity (coffee, music, stars, a night together…) now plays as it begins: `startActivity` gives `togetherStart` a `scene` (and `first`, `loves`, intimate rules), told to her with importance 3 ("play it as it begins, leave room for the captain, do not wrap it up"), so the captain reads and answers while the game time runs. At the end the event carries `played`: she only knows how it ended (no second call), unless something new happened then (a tipsy turn, a finished project) — then a line or two. The card game keeps its scene at the end (the result is the point). `TOGETHER_FIRSTS` moved to module level.
- UI: "⏩ Skip to the end" on the activity card (interior and map): the same ticks run at once, so the same game time passes and nothing is skipped; the map card now names the activity (it said "FTL jump" before).
- Tests: logic 179; `ui.interior` skips the coffee.

## 0.11.6 — a nebula and an outpost (map 2.0 step 2, part 2)
- Logic: `genPois` adds a nebula (`n0`: radius 130–190, a name) and an outpost (`o0`: name, keeper, trait) from their own stream `'poi2'` after the 0.11.4 places (which stay put); `NEB` (sense ×0.35, steer dc 11, discharge 3–8, skim 20 s / 2 fuel / twice a day, 60% a find, 15% a spark), `inNebula` / `nearNebula`, `senseRadius` shrinks inside, `maybeEncounter` turns pirates into `nebulaHid` inside, `nebulaOnPath` + `steerRoll` (act `nebula`, fixed at departure) → event `nebulaSteer`, `travelCost(...).nebula` (her odds), `skimNebula` (act `skim`) → `skimmed`; activity `nebula` (`nearNebula`, moment). `OUTPOST` (fuel ×3, air 15 + 5/depth, charts 60 × (1 + 0.3 depth), rumour 25, needs every 2 game days), `atOutpost`, `outpostView` (keeper line `OUTPOST_SAY`), `outpostNeed` / `outpostGive` (pays, a free rumour), `outpostFuel`, `outpostAir`, `outpostCharts` (reveals the fields and places; finds as `bought`), `rumourOf` / `outpostRumour` (a real place of the next sector marked found, a `fact` for her memory); travel to an outpost as `{ kind: 'poi' }`; `getState` places and location.
- UI: the nebula as a violet cloud and the outpost as a hexagon, both over the fog once known; cards for a nebula point, inside a nebula (Skim the gas), a selected outpost, docked at an outpost (keeper, need, fuel, air, charts, rumours); the fly buttons show her steering odds.
- Tests: logic 178, companion 75; new `tests/ui.nebula.js`; i18n coverage 0 untranslated.

## 0.11.5 — her own idea needs no roll (owner's report: she invited him to cards, then a natural 1 said no)
- The bug: the game did not know that the card game was her idea; tapping Play Speed rolled it as the captain's request, a natural 1 refused, and she read as contradicting herself. In the chat, "let's play" rolled a free-floating request that started nothing.
- Logic: `OFFER` (lasts 150 game s), `setOffer` / `herOffer` / `herIdea` (`offer` or `wish`: an active want her activity fulfils, not date / invite), `offerKeys` (light activities open now: no own check, not invite / intimate / adult); `applyCompanionMeta` takes `meta.offer` and checks it; `startActivity` with her idea has no roll (`🎲 <name>: her own idea — no roll`, event `idea`); `activitiesView` gives `idea` and chance 1; `getState` gives `offerKeys` and `herOffer`; `togetherStart` is told to her when it is her idea or comes from the chat.
- Companion: meta field `offer` (shape-checked only); the prompt lists "Things you can offer (key = what)" and, while it stands, "You just suggested … never turn down your own invitation"; the classifier gets the activity list and returns `activity` when the captain proposes one or says yes to hers ("let's play", "пішли грати"); `chat` option `onActivity` (the game's start replaces the chat roll); the test stub hears play / coffee / music.
- UI: the interior marks "her idea: she joins" / "what she wants: she joins"; a chat yes opens the card game after her reply.
- Tending her wound in the med bay (owner's question): it now gives energy +15 and lifts the injury cap on her energy from 50 to 70 (`ENC.tendedCap`, `injury.tended`); the journal says "wound dressed: it heals faster · energy +N", and she knows the wound is dressed.
- Tests: logic 175, companion 74; new `tests/ui.idea.js`.

## 0.11.4 — points of interest: signatures, wrecks, debris fields (map 2.0 step 2, part 1)
- Logic: `genPois` (stream `'poi'`, inside `genSector` as `pois`: wrecks with name, class, cause, crew, reactor, charts; debris fields with a radius), `POI` (signature pad 260, probe, strip days [2, 3], scout, sections hold / bridge / reactor, debris odds), `state.pois` (`sector:id` → found, scouted, taken, visited, picks); `spotPois` (the sensors and the station charts find places; events `poiFound`), `poiSignal` / `poisView`, `probeSignature` (act `probe`, roll fixed at the start; `probeBonus`), `wreckView` / `scoutWreck` / `salvage` (acts `scout` / `salvage`; the reactor under her refusal is an overrule), `pickDebris` (act `pick`, loot `LOOT.debris`), `travelCost(..., around)` (debris on the line, `risk`, `around` with an arc `detour`), `startTravel(state, target, auto, around)` (act `path`, `debris` hits fixed at departure; the autopilot goes around); new items `mat.datalog`, `mat.powercell` (also in the wreck / pirate loot pools).
- Companion: `places` and `signatures` in the game state; she invents no other places.
- UI: debris fields (specks, dashed ring), wrecks (icon, name), signatures ("?" pulsing) on the map; panels for a signature (probe / fly closer), a wreck (sections with time and risk, scout, the strip timer, the log), a debris field (through / around with odds; pick inside); "Return to station" offers around too.
- Tests: logic 174, companion 73; new `tests/ui.poi.js`.

## 0.11.3 — course orders in chat (owner's request: "Lyra, take us to the active quest")
- Logic: `COURSE` (reserve 5 fuel, minimum oxygen 25), `planCourse(state, to)` (targets `contract` / `station` / `inward` / `outward` / `ore:<ore>`; legs `fly` / `jump` / `scanRock`; checks fuel for the whole way, oxygen, busy, an open encounter, charted rocks, her refusal of a cracked rock), `orderCourse` (also `stop`), `cancelCourse`, `courseView`; `state.course` advances in `tick` after each flight or jump and stops for an encounter, a tow, low fuel (when the rest needs more) or low oxygen; `startTravel(state, target, auto)` — a manual flight clears the course; `stopTravel` turns it off too. Events `courseSet` / `courseNo` / `courseDone` / `courseStopped`; `getState().course`.
- Companion: the classifier (the same call) may add `"course"` from `COURSE_TO`; `courseKeywords` (an order needs a verb of going; a question is not an order) serves the test stub; `chat` calls `opt.onCourse` and the result goes into the prompt before she answers; a rule: she flies only on the captain's order through the game, never on her own.
- UI: `onCourse` in `sendChat`; journal lines (after the captain's words and her answer); the flight card shows 🧭 Autopilot, the leg, and "Autopilot off" next to Stop engines.
- Fixed: the 0.11.2 words for "inward" in Ukrainian / Russian ("углиб" / "вглубь" read as "deeper") are now "до дому" / "к дому".
- Tests: logic 169, companion 72; `ui.map` sends the order in the chat (Ukrainian, test stub) and turns the autopilot off.

## 0.11.2 — the route from the game (owner's report: she invented "Depth-6, level 3" when asked the way)
- Logic: `routeOf(state, a)` (dest, depth, jumps, dir, goal, the `where` line), `trackedContract` (picked, else the least time left), `setTrack` (`contracts.track`, saved), `navView` (the next step and its target in this sector: the station, or the nearest charted unscanned rock for a survey; `atTarget` when docked); `contractsView` entries carry `where`, active ones `tracked`; `getState` contracts carry `route` (words for the model) and `ready`.
- Companion: the contracts line adds "where: <route>" and "ready to hand over now", and a rule: sectors lie in a line by depth, one jump is one step; never invent other sectors, depths, difficulty levels, patrols or dangers.
- UI: a gold dashed line from the ship to the target with a 📍 label of the step; an edge arrow (SVG) when the target is off screen, kept in sync while panning; the contracts strip and list say where (📍 marks the tracked one); a Track button on the others; the jump menu marks and highlights the side with contracts ("📋 1 contract that way"). Also fixed: ◎ (to the ship) now zooms in enough to centre the ship near the sector edge.
- Tests: logic 165 (route, track, nav), companion 71 (the route in the prompt); `ui.map` checks the marker, the edge arrow, Track, the jump hint, Ukrainian.

## 0.11.1 — sell part of a stack, keep ore for the workbench
- `KEEP_MAX`, `keepOf`, `setKeep`, `keptView`; `state.keep` (ore -> units); `sellAll` / `sellPreview` leave the reserve, the `sold` event lists `kept`; `inventoryView` stacks carry `keep`. `sellItem(state, id, qty)` already sold part of a stack; the UI now offers it.
- UI: each stack row has − / n / + and 1 / half / all, the Sell button says "Sell n" with the price; ore rows have "Keep for the workbench: − n +"; Sell cargo and Sell all ore say what they keep ("all kept" when nothing is left to sell).
- Tests: logic 164; `ui.inventory` sells half a stack and keeps 2 ice through Sell all ore.

## 0.11.0 — the open sector (map 2.0, step 1)
- `genSector` rewritten (stream `sector2`): `CFG.mapW/H` 1000×1200, the station from the seed, `fields` (3-5; the first 170-280 from the station), rocks keep id / ore / amount / hazard / stability / rich, plus `field`; `stationPos(state)` replaces `CFG.station`; `sectorOf` is cached. Speed 24, fuel 0.028 per unit.
- The fog: `state.fog[sector]` = seen circles; `seen` / `rockSeen` (the station's 420 always counts), `reveal`, `chartAround` (each tick in flight, event `charted`), `senseRadius` (300 + 60 per scanner level), `mapView`. `startTravel` refuses an uncharted rock; a new target `{ kind: 'point', x, y }` ends in open space.
- `migrate`: a save without `map: 2` clears `mined` / `scanned`, stops a flight / drill / scan, puts the ship at the new station and sets `mapMoved` (the page tells the player once).
- UI: `#mapwrap` with the camera (`cam`, `applyCam`, `zoomAt`, `toWorld`; localStorage `spacedream.cam`), gestures on pointer events (tap / pan / pinch, double tap, wheel), the buttons, `sizeMap` (the free height), fog as a striped haze under a mask, labels and the ship scaled by 1/zoom, a crosshair on a chosen point, the camera follows the ship in flight.
- Tests: logic 163 (sector fields, fog, the older save, distances), new `tests/ui.map.js` (pinch both ways, drag, buttons, a point, double tap, the zoom kept, an older save, Ukrainian); `ui.smoke` taps with pointerdown + pointerup; i18n coverage section 10, 0 untranslated (uk, ru).

## 0.10.2 — workbench orders
- Contract type `order` in `genOffer` (about one offer in six): `cat` from `CONTRACT.order.cats` (weighted, never 18+), `minQ` 1-3, sometimes a `tag`; handed over where it was given; 3 game days. New person role `buyer` (`NPC.roles.order`) with its own lines.
- `orderFits` (category, quality ≥ minimum, the tag, made at the workbench, the captain's, not explicit; plainest first), `orderBonus` (+15% per quality level over the minimum, +10% for rare material; proud ×1.5, greedy ×0.5; +3 attitude per level), `handOver(state, id, itemId)`; the UI shows one "Hand over" per fitting thing with its name and sum. Facts "made what I asked" / "better than I asked"; talk `praise` (templates and the AI moment).
- Fixed: the craft style "warm" showed as an attitude in uk/ru; attitude words now carry `data-ctx="att"`.
- Tests: logic 159, companion 70; `ui.contracts` adds an order (two things to choose, the bonus, the uk board); i18n coverage section 9, 0 untranslated (uk, ru).

## 0.10.1 — people of the stations
- `NPC`, `npcs(state)`, `npcOf(id)` (id `sector:jobType`, from the seed: name, role, two traits), `meetNpc` (kept once met; past 40 the least shared are forgotten), `npcAfter` (attitude ±, a fact: delivered on time / too late / lost my crate / walked away), `attName`, `contactsView`; the pay adds attitude/500.
- Contract events carry `npc` and `talk` (meet / done / late / lost / dropped). The UI (`npcTalk`) shows one line from the person and one from her: by the AI (`comp.npcExchange`, `[TASK:NPC]`, one sentence each, safety-checked; a first impression becomes her fact), or templates (`NPC_SAY` / `HER_SAY`, translated), or nothing — Settings → "Lines of people at the stations". An answered event is recorded quietly (`talked`: importance 1), so she does not react to it twice.
- Comms → Contacts (name, role, station, attitude, traits, last fact, her impression); the board shows who gives each job. Comms' "Back to chat" became "Back".
- Tests: logic 157, companion 69; `ui.contracts` covers the template exchange, Contacts, the uk board and the AI exchange (mocked).

## 0.10.0 — contracts (layer 0.10 starts: procedural quests and NPCs)
- `state.contracts`: boards per station (`board`, offers from `genOffer(seed, sector, board period, i)`, fixed in the save), `active`, `done` / `failed`, standing per station (`standing`, −100..100; names: unwelcome / doubted / new here / known / trusted).
- Kinds: **delivery** (N of an ore by depth, here or to a neighbour sector; handed over with a button, only with the ore in the hold), **survey** (N new scans in a sector, also the auto-scan of a level-3 scanner; pays by itself), **cargo** (a unique `cargo.crate` item, mass 3, to a neighbour sector; cannot be sold, given or used at the bench; a tow loses it).
- At most 3 active; deadlines only in game time (`contractsTick` inside `tick`, and after a requested tow); a failed or dropped contract costs 25% of its pay (as far as credits go) and standing; done: pay, standing +5, her stress −3 (a toast for 250+).
- Station → Contracts: standing, the taken ones (progress, minutes left, Hand over, Drop it with a second tap), the board; a line of taken contracts under the map panel everywhere. Journal notes for taken / done / failed; the model sees taken contracts with their fixed terms.
- Tests: logic 154, companion 68; new `tests/ui.contracts.js`; i18n coverage section 7, 0 untranslated (uk, ru).
- Owner's request: the big "Talk" button in Comms is gone; the journal bar above the tabs opens the conversation from anywhere.

## 0.9.4 — the journal (owner's request 03.12, inspired by the Fallout 2 message window)
- The map card with her last line and the quick reply is gone. Above the tabs there is one log line: the latest entry (her words with her name, my words with ›, events, rolls). Counters split by kind: 💬 her messages, 🔔 everything else; while anything is unread the line glows softly.
- Tap the line → a sheet over the whole screen down to the tabs: her header (mood · energy · stress · stage), the full colored feed (her, me, events, rolls, reports, the game's own lines), the hint, the reply box. ▾ or any tab closes it.
- The journal (`spacedream.journal` in localStorage, last 200 entries) follows her memory by message id; event notes show at once and are not shown twice when they reach memory. Her canned lines are stored in English and translated on screen.
- Comms keeps her card, gifts, report, character, memory; its chat card became a "Talk" button that opens the journal.
- Her ideas: the game now tells the model what the two of them can really do aboard right now (`getState().canDo`: activities that pass `activityCheck`; empty while flying / drilling / fighting). The prompt: suggest only from that list or say it is time to work; never build plans from things merely mentioned in old chat (owner's report: after a refusal she "planned" a repair and a lecture that do not exist).
- Tests: logic 149, companion 67; `ui.companion`, `ui.i18n`, `ui.meaning` drive the journal.

## 0.9.3 — closeness: her cabin, intimate time, a shared cabin (layer 0.9 complete)
- Her cabin is her space (`cabin`, `cabinOpen`): open while her own "invite" wish waits (close, good mood, not hurt, not drunk), after a yes to "Ask to come in" (an intimacy roll, size 2; open until the end of the game day), or always in a shared cabin.
- Activities there, each a roll with her will:
  - "Hold each other" (comfort, from friends; fine when she is hurt).
  - "Give her a massage" (intimacy 2, from friends).
  - "Spend the night together" (intimacy 2, from close; evening or night watch; energy +; nights are counted).
  - "Make love" (intimacy 3, from close).
  - 18+ rooms: a shower room (a shower together, hot water from your own ice) and a zero-g bay; hidden without 18+.
- Rules:
  - Her limits (now also massage, shower, zero-g) are always a no without a roll; her likes count as "she loves it".
  - Not when she is hurt (except a hug); drunk means a "not like this" without a roll (0.9.2).
  - Her invitation gives +2 to rolls there.
  - Off-screen without 18+ (the model is told so); with 18+ the model may describe it within the safety rules. Care afterwards.
- A shared cabin, a milestone (`askShare` / `answerShare` / `cabinTick`):
  - Your ask after 2+ nights: intimacy 3, easier with each night.
  - Her own offer: devoted, 3+ nights, trust ≥70, a good mood, at most every 3 days. Your yes needs no roll; "not yet" stings a little.
  - It keeps her cabin open, makes things there easier (+2), and the model knows you live together. It ends if you drift below "close".
- Moments: her first invitation, the first night, the first time, the first shower, zero-g, moving in.
- Tests: logic 147 (+6); `ui.interior` covers asking to come in; coverage 0 untranslated (uk, ru).
- Owner's requests (03.12): a "Max relationship (test)" button in Settings → For testing (`testMaxRelationship`: devoted, rested, her cabin open today; the save is marked `test` for good, shown in the Settings footer); the map log shows five whole lines (the sixth was cut in half). Logic tests 148.

## 0.9.2 — ship watches, the drinks machine, toasts, joint projects, moments
- Balance (owner, 02.12): getting tipsy is a little slower — +16 a round instead of +22 (tipsy after 1, merry after 3, drunk after 4-5, very drunk after ~6).
- Ship watches (`watchView`): four quarters of the 600 s game day (🌅 morning, ☀ day, 🌇 evening, 🌙 night) by the clock with "Day N" and an arc to the next day; tap for the time to a new day. An activity in its watch gives +1 affinity (coffee in the morning; stars, music, dance, a drink in the evening and at night). The model knows the watch.
- The drinks machine «Abyss Kiss» (a room upgrade, 200 cr): "Have a drink together" (12 cr a round, a light request roll). Tipsy levels 0-100 for both (+16 a round: merry after 3 rounds, drunk after 4-5, wear off with game time), stages tipsy / merry / drunk / wasted.
  - Dice: tipsy +1 to words and requests; merry +2 to words, +1 to touch.
  - Drunk: acts of intimacy are a "not like this" without a roll and without pressure (`check.consent`, its own prompt). Wasted: everything but comfort.
  - A hangover the morning after ≥60: −1 to her rolls until the day watch.
  - The captain drills tipsy at ×1.2 / ×1.4 risk; she says "you have had enough" at ≥60; no drinks while she is hurt.
  - She plays Speed slower. Her speech per stage goes to the model.
- Tipsy events picked by the game by her stage (a laugh, a song, a secret, a dare, a flirt, a confession, a hug, tears, falling asleep on your shoulder); secrets, confessions and the last one go to her memory.
- Toasts: a big event (a sale ≥300, a won fight, a new sector, a closer stage, a finished project) can be celebrated within a game day: +1 affinity, and the model knows what you drink to.
- Joint projects: 3 sessions each (a light roll, materials used, a partial yes = half a step), not rituals.
  - A drone from scratch: her help +0.03 for good.
  - An old record player: a "Restored record player" decor, music without a record.
  - A real garden: needs the greenhouse; doubles the harvest.
- Moments: first stars, dance, drink, game of Speed, gardening and each finished project are kept once in `together.moments`, written to her memory as a fact, and shown in the interior.
- Tests: logic 141 (+8), companion 66 (+1), i18n 13; `ui.interior` covers the watch, the bar, a drink and a moment; coverage 0 untranslated (uk, ru).

## 0.9.1 — rituals, room upgrades, her drone skill, the card game Speed
- Rituals (`RITUAL`): an activity done on 3 different game days within 5 becomes a ritual — a small steady bonus (stress −3, +1 affinity the first time that day), "your ritual" in the notes; missed for 2 game days she notices once (an event, a note), after 5 days without it the ritual fades.
- Variety: the third different activity of a game day gives +1 affinity once ("something new today").
- Her drone skill grows from fixing drones together (`herSkills`): +0.01 help per level, up to 5 levels; shown on the crew card.
- Room upgrades bought at a station (`ROOM_UPGRADES`, from the interior): observation dome 400 (the stars from the dock, ×1.5 calm and +1 affinity from them), greenhouse 300 (activity "Tend the greenhouse": seeds + 1 ice → a harvest of spices), music corner 250 (music ×1.5 and +1; activity "Dance" from friends, needs music), med bay 350 (her injury heals twice as fast; activity "Tend her wound" shortens it, trust +2). Only fitted rooms show in the interior.
- The card game Speed (Spit), a real-time mini-game (`newSpeed`, `speedPlay`, `speedFlip`, `speedHerTurn`, `speedPace`): 5 in hand + 15 in a side pile each, two centre piles, ±1 with the Ace wrapping to the King, a flip from the spare piles when nobody can play, first out of cards wins. She plays by code: her pace and mistakes come from her energy, stress, mood and her Speed skill; the deal and her timing come from the game's seed. She agrees through the same light request roll; the result comes back through `finishSpeed`: the score between you (saved), her skill, the effects of time together, her reaction (a rematch or teasing). A game left in the middle counts as her win (also on load).
- Tests: 133 logic + 65 companion + 13 i18n + 9 browser tests (`ui.interior` now also plays a game of Speed). Coverage ~3390 lines, 0 untranslated in both languages.

## 0.9.0 — ship interior: rooms and time together (layer 0.9 starts)
- A full-screen interior (screen manager mode `interior`, opened from Comms "Time together" or the Ship tab, left by Back or any tab): bridge, galley, your cabin, her cabin (her space: only by invitation — 0.9.3), workshop. Where she is follows what the ship does (`herRoom`: flight / drilling — the bridge, crafting — the workshop, resting — her cabin, docked — the galley).
- Five activities (`ACTIVITIES`): coffee and a talk (galley), cook together (uses one food), listen to music (needs a record / music box aboard), fix her drones together (uses scrap or electronics), watch the stars from the bridge (from "friends", not from the dock). Each shows its time, her chance to join, "she loves this" (her interests by tags) and how often it was done today.
- Her will: an activity is a request roll (`resolveAttempt`, with the usual pressure) plus a "light" bonus (coffee +3 … stars 0) and +2 when she loves it: yes (full effect), half-hearted (half), no (no time spent; she may say so in character).
- It is an act with game time; the effects land at the end (`finishActivity`): stress / energy, affinity / trust / intimacy (the stars; music from "friends") through the daily cap; the same activity again the same game day gives half each time; something she loves gives more.
- Her wishes "together", "attention", "calm" and (at "close") "date" are fulfilled by time together aboard; tag wishes too (music, food, tech).
- Scenes: a setting in AI settings — ask each time (the default) / always a scene by the AI / always short (no AI call); with "ask", each activity offers "Play it as a scene" / "Just do it". A scene is an important event the model plays out.
- Tests: 129 logic + 65 companion + 13 i18n + 9 browser tests (new `tests/ui.interior.js`). Coverage ~3360 lines, 0 untranslated in both languages.

## 0.8.1 — adult wardrobe, functional gear, dressing for the moment, her limits (layer 0.8 complete)
- 18+ workbench categories: nightwear (top slot) and an intimate toy (owner's decision; given only at "close", her limits apply). Style words "revealing" / "sexy" for clothes only with 18+ (they mark the thing revealing + explicit). Without 18+ these categories are not even listed; the offline mapper says such an idea "needs 18+" instead of guessing a sculpture.
- Her adult side in the character sheet (`likes` / `limits` over `ADULT_TAGS`: lingerie, revealing, nightwear, toy, silk, lace, leather; shown in the editor with 18+ on). A limit is always a calm no — a gift is given back with no harm done, she never wears it, asking her to wear it gets a no without a roll; it holds even if 18+ is switched off. A like counts like one of her interests (gifts, her taste). The model is told both.
- Functional gear (`GEAR`, small and capped): her armour — the injury after boarding lasts half as long, a fight stresses her half as much; her work clothes — +0.03 help; your armour — a fracture burst hits for 85%; your work clothes — drilling 5% faster.
- She dresses for the moment herself (`dressFor`): work clothes when you head out to a rock, something cosy after a rest, something special for the evening at "close" (revealing things only with 18+ at "close"). Only from what she accepted (worn / for later), never past her limits. A note in the chat ("Lyra changed into …").
- Tests: 126 logic + 65 companion + 13 i18n + 8 browser tests (`ui.wardrobe` now also sets her likes and limits in the editor). Coverage ~3320 lines, 0 untranslated in both languages.

## 0.8.0 — equipment: what each of you wears
- Slots for both (`OUTFIT.slots`: head, top, bottom, underwear, feet, accessory, suit), `state.wardrobe` = slot → item id for the captain and for her. Wearable things: crafted clothes, shoes, jewellery, lingerie (18+), armour patches.
- The captain dresses himself (`wearItem`, `takeOff`); a worn thing given away or sold comes off.
- She decides about clothes she is given (`wearDecision`): d20 + her taste (`tasteMods`: matches her interests +3, handmade +2, rare +1, quality ±1, stage friends+ +1, mood +1 / −2) vs 10: puts it on (worn) / keeps it for later (short by ≤4) / keeps it, not her style. After a rest she may try on what she kept for later (+2). What she wears is her choice: the captain cannot take it off.
- "Ask her to wear it" (`askToWear`): an attempt through the usual dice and pressure — a request (size 1) or, for intimate things, intimacy (size 2); the 🎲 line goes to the chat.
- Realism: in danger (an open encounter, a fight, drilling unstable rock) her suit / armour shows (or her work jumpsuit); otherwise her choice.
- The model sees what she wears (the items' "looks" lines) and what the captain wears, and the new character-sheet field "Your appearance" (`playerLooks`, safety-checked, adults only).
- UI: Wardrobe card in the Ship tab (you: wear / take off; her: wearing / for later / not her style, ask her), "Wearing: …" on her card in Comms, gift notes say what she did with it.
- i18n: neutral wording for the captain ("Вдягнено / Знято"), precise patterns for the workbench needs (no general "a or b").
- Tests: 122 logic + 65 companion + 13 i18n + 8 browser tests (new `tests/ui.wardrobe.js`). Coverage ~3300 lines, 0 untranslated in both languages.

## 0.7.1 — handmade gifts, decor, drone parts
- `giveThing`: anything but ore can be a gift — handmade, found, a material (one unit). What it means is computed: base by rarity (`GIFTS.aff` / `stress`), +1 if handmade (+1 intimacy from "friends"), +2 if it matches one of her interests by tag; diminishing returns by tags within the gift window (unless she asked for it); everything through the daily cap. A treat is eaten (energy), other things become hers (keepsake).
- Too intimate for the stage (tag `explicit` before "close"): she gives it back, trust −1 (pressure); 18+ only. At "close" it is welcome (+1 intimacy).
- Her wishes and your promises recognise any gift by its tags (`giftFits`): a handmade music box fulfils her wish for music. Shop gifts log their tags too.
- Decor: crafted decor (decoration, lamp, planter, sculpture) can be put on display (6 places); decor she was given sits in her cabin and counts. Cosiness (0-10: rarity, handmade, cosy / glowing / plant / music) eases her stress while game time runs; she knows what is on display.
- A drone part given to her is fitted to her drones: +0.02 help per quality, up to +0.08.
- UI: Give for any non-ore thing in the inventory and in Comms (✋ marks handmade), Put on display / Take down, a cosiness line; chat notes ("made by your hands", "gave it back — too intimate for now").
- Owner's bug report: the workbench's "Not possible: …" reason was cut mid-sentence (a 120-char slice) and came in English. Now the model is asked for one short sentence in the conversation language, and long text is cut only at a sentence or word end, with "…" (`shortText`).
- Tests: 119 logic + 65 companion + 13 i18n + 7 browser tests (`ui.craft` now also puts the thing on display and gives it to her). Coverage ~3280 lines, 0 untranslated in both languages.

## 0.7.0 — the workbench: honest craft
- Workbench card in the Ship tab: put 1-4 stacks from the hold or the locker on the bench (chips), write the idea in your own words, "Plan it". The model only maps the idea onto one of 13 categories (`[TASK:CRAFTMAP]`, JSON) or says it is impossible (a living being, an engine…); a broken answer or the stub falls back to keywords (English, Ukrainian, Russian). Style words from the model are kept only from a short list (romantic, warm, cute, elegant, sturdy, cosy, playful, simple, bold).
- The code checks the materials by tags (`CRAFT.cats[k].need`, an `alt` way for shoes), names what is missing, uses the needed units and one unit of every other stack as an accent. Lingerie only with 18+ on.
- The plan shows the category, what will be used, the chance, the time, the quality and the rarity. Rarity comes from the materials (the rarest if it is at least half of the units, else one lower); rare materials make the roll harder.
- Crafting is an act with game time (category time × skill × a little dice), not in flight, drilling or an encounter. The roll happens at the start and is fixed in the save: d20 + skill/2 + her help (+1 / +2 by crew help) vs the category DC. 20: quality +1; partial (short by ≤3): quality −1; fail (or a 1): half of the units spoilt, the rest come back as they were.
- The result is a unique item (`craft.<category>` template + its own name, description, look, tags with `handmade`, rarity, value). Value ≤ materials × 1.15 (quality 3; 0.9 / 0.7 for lower): selling never pays more than the materials + 15%; crafted things sell without station attitude. They never stack.
- After the craft the model names it (`[TASK:CRAFTNAME]`: name ≤ 5 words, how it is made, how it looks — in the conversation language); the safety filter checks all three; offline the template name stays and the inventory offers "Name it".
- Craft skill (`state.skills.craft`): XP by the category's difficulty, less on a fail, halved for each of the last 5 crafts of the same category; level = √(xp/5), up to 10.
- The roll goes to the chat as a coloured line (`🛠 Craft (lamp): 14 + 1 (skill) + 2 (her help) = 17 vs 16 — success`); she hears about it (with her drones helping, a masterpiece, rough, or spoilt).
- Polish: the GIFT_WINDOW comment back on its line.
- Tests: 114 logic + 65 companion + 13 i18n + 7 browser tests (new `tests/ui.craft.js`). Coverage now includes the workbench: ~3240 lines, 0 untranslated in both languages.

## 0.6.2 — loot, wear, gift shops by station, tag hooks (layer 0.6 complete)
- Rare finds (never sold by a station): iridium (rare; depth 2+, unstable rock, also pirate trophies), luminite (epic; depth 3+, stability 2+, also deep wrecks), fog pearl (legendary; deep wrecks, strong pirates). A drill cycle on deep unstable rock has a small chance (×stability) to turn one up; the log and her event say so.
- `LOOT` table in code: wreck search (half the old credits + 1-2 picks, +1 deeper; worn 35-90%), pirates won (trophies; half the picks if they ran), distress rescue (credits + 1 pick), a clean run through a meteor stream (45%: a few chunks of the sector's ore). Quality 1-3 and condition vary; the price follows. What does not fit stays behind ("No room aboard: left behind …"). Rolls are in the save: a reload finds the same. A test checks that every material has at least two sources (station types count).
- Wear: a fracture burst knocks one crate in the hold (−8..20 condition); a hard fight knocks one stack per 15 hull lost. Ore is rock, the locker and her things are safe. Equal wear stacks back together.
- Gift shops by station: snacks and coffee everywhere; mining: + book, drone kit; agri-textile: + book, record; tech: + drone kit, book; a hub sells everything. Her wish for a kind of gift appears only when one can be had (`giftReachable`: aboard, or a station within two jumps sells it), so a wish is never impossible.
- Wish hooks renamed `item:x` → `tag:x` (same meaning: anything with that tag). Saves are renamed on load (interests, active wishes, history, recent wish, promises); the editor accepts the old spelling. A record found in a wreck fulfils a wish for music.
- Inventory shows quality (rough / fine), condition and "found". Ukrainian and Russian lines added.
- Tests: 110 logic + 64 companion + 13 i18n + 6 browser tests. Coverage: ~3100 lines, 0 untranslated in both languages.
- Layer 0.6 (items, stations, trade, loot) is done. Next per plan: 0.7.0 the workbench and craft.

## 0.6.1 — station types, stock and the new trade
- Four station types (`STATIONS`): mining, agri-textile, tech, trade hub. The type comes from the seed (`stationType`); the home sector is always a mining station. The station panel shows the type and what it pays more for; the jump menu shows the type of the next and previous sector's station; she knows where she is docked ("docked at the tech station").
- Ten trade goods (`GOODS`, items `mat.*`, kind material, in the hold): scrap metal, electronics, servo motors, polymer sheets, synthetic fabric, silk (rare), synth leather, lace (18+ only), spices, seeds. For now they are bought, carried and sold; they are the materials of the 0.7 craft.
- Stock (`stationStock`): what a station makes, fixed by seed, sector and delivery (one per game day, `TRADE.restock` 600 s); rare goods are not always in (always at a hub); buying takes from the stock; a reload changes nothing.
- Prices: base × quality × condition × the station's attitude × saturation. A station sells what it makes cheaper (×0.8) and pays more for what it lacks (×1.25); ore: full price at a mining station (the 0.5 economy at home is unchanged), ×0.9 elsewhere, ×0.95 at a hub. Saturation works both ways (selling lowers, buying raises) and drifts back with game time. The buy price always carries the spread (25%, a hub 15%), so buying and selling at one station always loses (tested for every good at every type).
- Owner's TZ point adjusted: "a station pays better for its own" would kill trade between stations; instead it sells its own cheaper and pays more for what it lacks. A small run pays (electronics from a tech station to home: about +20%), a big one saturates (tested < 35%).
- Sell anything from the hold and the locker (`sellItem`, per stack; gifts sell for half their shop price); her things cannot be sold. Shop: trade goods with buy / sell price and stock, then the gift shop.
- Tests: 103 logic + 64 companion + 13 i18n + 6 browser tests (`ui.inventory` now also buys scrap at the station and sells it; its Ukrainian part opens a fresh page instead of `reload()`, see the file:// note under 0.5.7 stage 2).
- Next: 0.6.2 loot — rare minerals from deep drilling (iridium, luminite), wreck / pirate / distress rewards in items.

## 0.6.0 — the item model (layer 0.6 starts: the material world)
- Everything material is an item now: `state.items` = instances `{ id, def, qty, q (quality 1-3), cond (0-100), origin, owner, t, keepsake? }` over a catalog `ITEM_DEFS` (kind, name, desc, tags, rarity 0-4 of `RARITY`, mass, value, where it is stored). The 4 ores and 5 gifts are templates built from ORES / ITEMS, so names, prices and the balance of 0.5 are unchanged.
- Storage: the ship's hold (by mass, `cargoMax`), the captain's locker (`STORE.captainMax` = 20 things), her things (`owner: 'her'`, `keepsake`, never stack, cannot be sold). Things go where they belong by themselves (ore → hold, gifts → locker); identical things stack.
- Helpers: `addItem`, `takeItem`, `countItem`, `holdOre`, `lockerUsed`, `inventoryView`, `sellOre` (sell one kind). `buyItem` / `giveItem` / `sellAll` / drilling / tow / boarding / paying pirates in cargo all work on items; the API the UI uses is the same.
- Her wishes and your promises recognise a gift by its tags (`hookFits`: `item:music` fits any gift tagged `music`) — ready for crafted and looted things. The hook keys keep their names for now (`item:x`); a rename to `tag:x` can come with the first tagged things that are not shop gifts.
- Save format 3. A 0.5 save (format 2) opens with `migrateItems`: ore → ore stacks (quality 2, condition 100, mined), locker → the captain's gifts, her keepsakes → her things; old fields removed; same sale value (tested against the 0.5 price rule). An older build shows "incompatible version" for a new save instead of breaking.
- Inventory screen (Ship tab): tabs Hold / Mine / Hers with fill counters, stacks with quantity, rarity and value (ore: the price at this station), a kind filter when a tab has more than one kind, Sell (one ore) / Sell all ore / Give; her keepsakes marked. Ukrainian and Russian lines added.
- The model still sees the same lists (cargo, locker, her things); `applyCompanionMeta` ignores any `items` / `credits` the model might send (tested).
- TZ: a proposal for procedural quests and NPCs (layer 0.9) — contracts from templates × world state, NPCs with a small memory and a voice, factions, anti-abuse.
- Tests: 98 logic + 64 companion + 13 i18n + 6 browser tests (new `tests/ui.inventory.js`: tabs, filter, sell one ore, give, hers, Ukrainian, a 0.5-format save).
- Next: 0.6.1 station types, assortment and the new trade (buy / sell everything, spread, saturation both ways).

## 0.5.7 stage 3 — Russian
- `src/lang-ru.js`: the same lines as Ukrainian (interface, the game's messages, her default combat lines), with Russian plurals and the `stage|…` contexts. Settings → Language now offers English / Українська / Русский; a Russian browser starts in Russian; the conversation language follows (Russian).
- A test checks that every dictionary covers exactly the same keys as Ukrainian; `node tests/i18n.coverage.js ru`: ~2900 lines, 0 untranslated, 0 partly translated.
- Ukrainian fix: "(less effect: given recently)" no longer assumes the captain's gender.
- Tests: 93 logic + 64 companion + 13 i18n + 5 browser tests (`ui.i18n` also switches to Russian).
- Interface languages are done. Next per the agreed order: 0.6.0 (the Item model and migration).

## 0.5.7 stage 2 — the game's own messages in Ukrainian
- Everything the game writes from src/logic.js now has Ukrainian: event notes in chat (relationship, daily limit, her wishes, promises, gifts, stage changes, encounters), reasons on grey buttons, the 🎲 dice line with its modifiers, encounter cards (titles, descriptions, options with costs, results), the combat screen (actions, abilities, her actions, the enemy's next move, the whole log, results), rock veins, her report; her default combat lines (offline / test stub).
- Engine: number slots `{#n}` (a slot that takes only a number), context inside patterns `{s@stage}`, labels replaced inside a line (`@@(mood)`), a value never swallows another sentence / " · " part / unpaired brackets, wide slots `{*desc}` for multi-sentence values, patterns that are almost all values are tried after the line is split, lists ("a, b") only when every item translates. The report writes `stage friends` instead of a bare `friends` (a bare `close` could not be told from the combat range).
- `tests/i18n.coverage.js` (a report, not a CI gate): plays ~2900 distinct lines through the real logic; Ukrainian: 0 untranslated, 0 partly translated. The reasons behind a dice roll are written only for the model and are not shown, so they stay English.
- Known test flake (not new, also on the 0.5.6 site build): `SD_PAGE=../site/index.html node tests/ui.combat.js` fails ~1 in 4 runs; after `page.reload()` on a file:// page Chromium sometimes comes back with the localStorage of the first load (the test then re-seeds the save). The one-file build (`dist/`) and the real https site are not affected.
- Tests: 93 logic + 64 companion + 11 i18n + 5 browser tests (`ui.i18n` now also plays a pirate encounter and a fight in Ukrainian).

## 0.5.7 — interface languages (stage 1: engine + the whole interface in Ukrainian)
- Owner's decision: English is the game's base language and stays in the code; other languages are dictionaries over it, keyed by the English line itself.
- `src/i18n.js`: exact lines, patterns with values (`'Sold {n} units for {cr} cr.'`), values translated too when known (ore names, moods), plurals 1 / 2-4 / 5+ (`{n|…|…|…}`), lines of parts (` · `, `; `, sentences), symbols kept around words (level pips, icons), context for words with several meanings (`stage|close` = «близькі», range `close` = «близько»). No translation → English, nothing breaks.
- A MutationObserver translates what appears on screen; the player's and the model's text is never touched (chat messages, inputs, memory items, her combat lines, names). Text for the model stays English.
- `src/lang-uk.js`: the whole interface — tabs, map, station, rocks, upgrades, items, ship tab, crew, combat screen frame, her card, chat notes from the UI, character editor, memory, AI settings, save; her offline (test stub) lines.
- Settings: «Language» select (English / Українська; the browser language picks the first one). The conversation language follows it when it was following before, and is now a list (English / Ukrainian / Russian / Other…); old free text like "Ukraine" becomes "Ukrainian".
- Build: `/*I18N*/` placeholder; `site/i18n.js?v=<build>`. CI also runs `tests/i18n.test.js`.
- Next (stage 2): the game's own messages from logic.js in Ukrainian — event notes, reasons on grey buttons, dice lines, encounters, combat actions and log, report. Then stage 3: Russian dictionary.
- Tests: 93 logic + 64 companion + 8 i18n + 5 browser tests (new `tests/ui.i18n.js`: switch to Ukrainian and back, every tab, the player's words stay as typed, prints lines still in English).

## 0.5.6 micro-fix — visible daily limit, confessions are words, facts in the chat language
- Save review (owner's playtest): "не засуджуй... ти права — я шукаю 😏" got no dice — the classifier read "ти права" as appreciation. The classifier prompt now says a confession or flirty admission is intimacy words (size 1) even if it starts with "you're right"; appreciation is only praise for her work, advice or help. Ukrainian examples added (also a tender pet name). The offline stub knows confessions too.
- The daily limit was invisible: a 1320 cr sale gave nothing because trust was 8/8 that game day. Now:
  - her card shows `Today: trust 8/8 · affinity 8/8 · intimacy 3/8 · resets in ~N min of play` (`todayView`);
  - a gain that hits the cap leaves a grey note instead of silence (shared-life events, appreciation), or a tag on the line (dice success, her wish done, promise kept, encounter end): "trust: daily limit reached" (`capFull`, `limitTag`).
- Auto-extracted facts are written in the conversation language (`settings.lang`).
- Version stays 0.5.6 (micro-fix, only the build number grows). Tests: 93 logic + 64 companion + 4 browser tests.

## 0.5.6 — screen manager, full-screen combat, power distribution
- Screen manager (src/index.html: `mode()`, `applyMode()`): one active mode decided by the game state — the normal map with tabs, or a full-screen special mode (combat now; craft, equipment, station later). During a special mode the bottom tabs are locked; the only way out is its end. The mode comes from the save, so after a restart the game returns to it.
- Combat screen: top — your ship and the enemy (hull, shields, weapon and its best range); middle — range bands and the enemy's next move; her strip with one short line; bottom — power distribution, actions, abilities, her action, Auto, log. The result (Victory / They ran / Escaped / Boarded / Ships pulled apart) stays on the combat screen until "Return to map".
- Power distribution (`POWER`, `setPower` in src/logic.js): 4 units between weapons (damage ×0.8 / ×1 / ×1.25, 0 = silent gun), shields (+0 / +2 / +4 / +6 a turn) and engines (move and run −15% / 0 / +10% / +20%, enemy hit ×1 / ×1 / ×0.92 / ×0.85); free to move; saved with the fight; standard 2/1/1 equals the old fight; auto-play and the Fight odds use it too. Balance kept (stock 83 / 63 / 37 / 22% at depth 1-4).
- Her one-liners: one short model call when a fight opens (`comp.combatBarks`, `[TASK:BARKS]`) writes her lines for each situation in her voice and language; the game picks one per turn (`barkKey`). Offline or on any trouble: default lines. Safety filter on every line.
- Fight state (turn, hull, power, cooldowns, log, her lines) is in the save: a reload shows the same turn, nothing re-rolled.
- New browser test `tests/ui.combat.js`: enter a fight, locked tabs, move power, take a turn, reload (same turn), Auto, result, back to the map, tabs work again.
- Tests: 91 logic + 63 companion + 4 browser tests.

## 0.5.5 micro-fix — chat shows player notes, not model instructions
- Playtest: event lines in chat showed the text written for the model ("The captain must decide… Say so briefly, in character", "Be honest about what you advised…", "react briefly"), and relationship changes from encounters were buried inside them.
- Every companion event now carries a player-facing `note` and a `noteKind` (rel / stage / want / plain); the model still gets its own `text`. Encounter, scan, encounter end and gift lines are written from the captain's side ("Encounter: … Lyra would choose: Help them (insists).", "You gave Lyra: …").
- Relationship changes from encounters and gifts are their own coloured lines ("Relationship: trust +2 (we helped someone together)") after the event; they also feed the report's reasons (no double counting).
- Older saves: event lines stored with instructions are cleaned when shown.
- Version stays 0.5.5 (owner's call: micro-fix, only the build number grows). Tests: 88 logic + 62 companion + 3 browser tests.

## 0.5.5 — progress & economy pass
- Owner: stats barely move, fights are rare, the home field runs dry and deeper space is deadly without upgrades nobody can afford. A pace simulation (scratch script driving the real game functions as an attentive captain, model changes off) confirmed it: home runs burned more fuel than the ore paid (895 earned vs 964 fuel in 8 runs), a full hold sold at about half price, and friendship needed intimacy (stage = average of three stats).
- Stages by meaning (`STAGE_NEEDS`): friends = trust & affinity ≥ 40 (no intimacy); close = 50 / 55 / 35; devoted = 70 / 70 / 60; margin 3. Old saves get the stage re-checked on load.
- More generous and more sources: daily cap 8 per stat; good run trust +2; new sector affinity +2; fulfilled wish affinity +3 (+ intimacy 1 for time together / date); kept promise trust +3; won fight / helped distress trust +2; from friends on, rest together also intimacy +1; an early compliment that lands builds affinity, from friends on intimacy; compliments lean on affinity and get half the stage penalty.
- Economy: fuel 1 cr (was 2); ore 8 / 13 / 26 / 50 (was 6 / 10 / 22 / 45); market −2% per unit sold (was −7%), recovers twice as fast; rocks regrow 1 unit per minute of game time; rest 20 cr; broke at a station with an empty tank → 20 free fuel once per game day.
- Encounters: none in the first 3 trips; at home 15% (weak scavengers, wrecks); depth 1-2: 50%, half pirates (a fight about every 4 flights).
- Simulated pace: friends after ~13-19 min of game time, close around 1.5 h; 3000-6000 cr and most level 1-2 upgrades in 40 min; ~10 fights in 40 min.
- Tests: 87 logic + 62 companion + 3 browser tests.

## 0.5.4 — turn-based combat screen (trial)
- Fights (Fight, failed run / talk, distress trap) open a combat screen; the same engine as before, now turn by turn (`combatAct`, `combatAuto`, `combatView` in src/logic.js). Time stands still.
- Depth: the enemy shows its intent each turn (aim, charge → heavy ×1.6 next turn, move, ram, try to flee); pirate types raider / brute / gunner; abilities from fitted gear with cooldowns or uses (`ABILITIES`: brace, afterburner, overcharge, aimed, overload, patch, drill ram, analyze); her action each turn (her suggestion by default; she may refuse hull repair at close range at low trust; at high help she sometimes strikes twice); crits 5% (+10% after her scan) and grazes 15%. Scanner 2 shows exact intent numbers. 10 turns max.
- "Auto" plays the rest with the same rules; the report counts fights you led vs auto (the trial's yardstick). The fight button's odds use the same engine and abilities.
- Balance (average over types, win at depth 1-6): stock 83 / 65 / 41 / 23 / 5 / 6%; weapon 1 + shields 1: 89 / 84 / 67 / 51 / 34 / 22%; all maxed 99 / 99 / 95 / 90 / 77 / 78%.
- Energy distribution postponed until the trial says the fight needs more depth.
- Tests: 83 logic + 62 companion + 3 browser tests.
- Next: the owner tries the fights and says keep / change / drop; then material world 0.6.

## 0.5.3 — ship upgrades
- Seven systems, 3 levels each, fitted at a station for credits (`UPGRADES` in src/logic.js; "Upgrades" button): engine (+15% speed, −10% fuel per flight, +1 engine in fights), shields (+5), weapon (9 / 10 / 12 damage), hull armor (+20 max hull, new plating comes intact), cargo hold (+10), drill (−12% cycle time, level 3 +1 ore), scanner (−25% time / no fuel / scans every rock on arrival). Prices 80-750 cr; the first upgrade after 1-2 runs.
- Max hull is now `hullMax(state)` everywhere (bars, repair, combat, her view); travel cost, drill time and yield, scan time and fuel, and the combat ship all read the levels.
- Combat balance (win chance at depth 1-6): stock 78 / 62 / 27 / 15 / 5 / 0%; fully upgraded 100 / 95 / 87 / 75 / 73 / 60% — deep space stays a risk.
- An upgrade is an event she reacts to; her prompt lists what is fitted. The Ship tab shows the levels.
- Old saves: empty upgrade set.
- Tests: 78 logic + 62 companion + 3 browser tests.
- Next: material world 0.6 (items + loot + trade) as approved; the turn-based combat screen (0.5.4) whenever the owner wants it.

## 0.5.2 fix — appreciation (praise for what she did)
- Playtest: she advised scanning first; the captain scanned, drilled and said "Розумниця 😀". The classifier read it as praise for work (no dice), the model reacted like to a compliment, and the game gave nothing.
- New third path besides "attempt with dice" and "nothing": appreciation (`appreciate` in src/logic.js). The classifier flags praise for her work, advice or help ("you were right", a short "smart girl" right after her advice) and whether the captain took her advice; compliments to her as a person stay intimacy words with dice.
- Appreciation: no dice, no pressure, affinity +1, and trust +1 when he took her advice (daily cap). Counts once per new happening in the game (scan, run, fight, gift…), so ten in a row give no more than the first. That turn the model's own rel change is ignored (no double counting).
- Tests: 75 logic + 62 companion + 3 browser tests.

## 0.5.2 — drilling depth
- Rock stability 0-3 (`DRILL` in src/logic.js), from a separate dice stream so rocks in old saves keep their ore, amount and cracked flag (cracked → 2 or 3; very unstable is commoner deeper). Risk per cycle 0 / 8% / 25% / 40% before her help (up to −60%).
- Two drill modes every cycle: careful (4.5 s, 1 fuel, risk ×0.5) and fast (3 s, 2 fuel, +1 ore, risk ×1.5). Unstable rock gives +1 / +2 ore per cycle.
- Veins thin out: first 40% of a rock +1 per cycle, last 25% −1; rich veins +1 more (4% near home, +4% per depth). Rare minerals from rich / unstable rock come with loot in 0.6.2.
- Scan (1 fuel, ~4 s, her drones make it up to twice as fast): before it the map shows "?" and the panel only the ore and "looks cracked"; after it the amount, stability, vein, and per-mode ore and risk %. She sees the same in her prompt.
- Old saves: `scanned` map added; `startDrill` without a mode drills carefully.
- Tests: 74 logic + 61 companion + 3 browser tests.
- Next: 0.5.3 ship upgrades, then the material world (0.6 items + loot + trade).

## 0.5.1 fix 2 — reactions don't judge; her wish is consent
- Playtest: she wished to drill a cracked rock; after the first drill she was happy, after the second her reaction cost affinity. The game never takes affinity for drilling: the model's reaction meta did ("how the talk went").
- Reactions to events no longer change the relationship (meta rel ignored in react mode); event consequences come from the game's shared-life rules. Normal chat keeps the model's ±2.
- Her wish is consent: ~10 min of play after a fulfilled wish (`WANT.consent`), the prompt says more of the same is still her wish; for the risky-rock wish, a hull hit in that window costs no trust.
- Fix 3: one drill can both fulfil the risky-rock wish and get hit; the hit came first in the event order, so trust −1 landed next to affinity +2. A hit costs no trust while that wish is active too, not only after it.
- Tests: 68 logic + 61 companion + 3 browser tests.

## 0.5.1 fix — her stance in encounters is honest
- Playtest: a distress signal; the scan showed a trap, but the button still said she insists on helping; after the fight she said "I told you it was a trap". Her preference was computed once at the start, and the model was never told what she had actually advised.
- After a scan she reconsiders (`preference` knows the scan): trap → fly past, insisting; safe → help.
- The encounter result tells the model what she wanted before the choice (same / something else, insisted or not) and forbids claiming she warned against something she did not.
- Tests: 67 logic + 60 companion + 3 browser tests.

## 0.5.1 — her report (owner's idea)
- Playtest: asked for "bookkeeping", she answered with invented points ("+10 trust for two jumps", "−30 tension for jumping without warning"). There is no such mechanic: a jump adds +4 stress, nothing else. Only the ship numbers were real.
- The game keeps a ledger since the last report (`ledger`, `reportData`, `reportText` in src/logic.js): trust / affinity / intimacy with reasons (dice, gifts, wants, promises, overrules, encounters, shared life, talk), energy and stress, trips, mined, earned, jumps, encounters (won / escaped / paid / lost), wishes, promises, overrules, pressure.
- "Report" button in her card: the exact numbers appear in chat as a table, then she comments in character using only those numbers (one call, `comp.report`); asking changes no stats; the next report starts from zero.
- Prompt rule for all talk: numbers about the ship, her condition and the relationship come only from the game; no invented points or percentages.
- Tests: 66 logic + 60 companion + 3 browser tests.
- Next: drilling depth (scan, rock stability 0-3, careful / fast, veins) is now 0.5.2; upgrades 0.5.3; turn-based combat screen 0.5.4.

## 0.5.0 — encounters with a combat engine (layer 0.5: threat and decisions)
Design and the owner's decisions: docs/TZ.md, «Загроза і рішення».
- Encounters happen mid-flight (`maybeEncounter`): never at depth 0; 40% / 45% / 55% per flight at depth 1 / 2 / 3+ (owner: twice the first plan), at least 90 s of play apart. Time stands still while one is open (clock shows "❚❚ decide").
- Four kinds: pirates (run / pay off / negotiate / fight), distress signal (help / scan first / fly past; may be a trap), drifting wreck (search / leave), meteor stream (go around / push through). Every button shows its chance and its cost.
- Combat engine from day one (`combatStep`, `autoFight`, `fightOdds`): range bands far / mid / close, shields, ship and companion actions (scan, repair, jam, drones), enemy morale, boarded below 20% hull, 8 turns then both ships pull apart. "Fight" auto-plays it now; the 0.5.3 turn screen will drive the same `combatStep`. The fight button shows win and lose chances from 60 simulated fights with separate dice.
- Pirates tuned to win ~75% / 55% / 45% / 25% at depth 1-4 with a full hull; her trust (help) raises the odds noticeably.
- She has a preferred option (on the button: "would choose this" / "insists on this"); going against her insistence costs affinity −1 (distress: −2 and a memory). Scanning first is not a decision.
- Losing: boarded (half the cargo, a quarter of the credits, hull at least 10) and she is injured: energy capped at 50 for ~15 min of play; her card shows it and she knows it.
- Results: loot and trust +1 when you get through together; she reacts to the encounter start and end (importance 3) and may talk about pirates and sensors then (the invented-events guard knows it is real danger).
- Tests: 64 logic + 59 companion + 3 browser tests.
- Next: 0.5.1 drilling depth (scan, rock stability 0-3, careful / fast, veins), then 0.5.2 upgrades, 0.5.3 turn-based combat screen.

## 0.4.9 — her will has teeth
- When she refuses a risk on the dice (type risk, outcome refused), the refusal stands for ~10 min of play (`REFUSAL` in src/logic.js); a later yes on a risk lifts it.
- Drilling a cracked asteroid while it stands overrules her: trust −2 (−1 for repeats; capped with other pushing losses per day), stress +10, annoyed, importance-3 event she reacts to, memory fact. Her drones stay out: no hazard cover, no bonus ore. If the rock then hits the ship: trust −1 more ("she warned you").
- Visible: card line "Refused: … · drilling a cracked rock now overrules her"; the Drill button on a cracked rock warns; chat notes "You overruled Lyra: no drone cover · trust −2". She knows her refusal in every prompt.
- Design for layer 0.5 written in docs/TZ.md («Загроза і рішення»): encounters + combat engine from day one (auto-play in 0.5.0, turn screen in 0.5.3), drilling depth, upgrades. Waiting for the owner's approval before coding 0.5.
- Tests: 58 logic + 58 companion + 3 browser tests.

## 0.4.8 — promises
- The classifier also listens for a concrete promise the game can check (`PROMISE.targets` in src/logic.js: rest together, a gift / gift of a kind, ore, new or deeper sector, a mining run); vague promises and things outside the list are not tracked.
- A promise has ~10 min of active play. Kept (seen from game events) → trust +2 (daily cap), "Promise kept: …", memory fact. Broken → trust −3 (no cap: a broken word is deliberate), sad, "Promise broken: …", memory fact, importance 3 so she reacts.
- A promise about one of her wishes extends that wish's deadline and stops her nagging about it; breaking it then hurts twice (broken promise + ignored wish).
- Visible: card line "You promised: … · ~N min"; chat note "Promise noted: …"; she knows the promises and their time left in every prompt.
- Next: consequences when you overrule her refusal of a risk; persuading her to wait (dice extends a wish).
- Tests: 56 logic + 58 companion + 3 browser tests.

## 0.4.7 — what she asked for is never stale
- Playtest on 0.4.6: wants work in play (she asked for a tech gift; "Done: a gift: tech · affinity +2"; "a good run together" trust +1). But the drone mod kit she asked for was also flagged "you already got this recently; react briefly" (diminishing returns), so she answered "the same kit again?" — contradictory.
- A gift that fulfils an active want counts in full (no repeat penalty) and is told to the model as "exactly what you asked for: they listened" (importance 3).
- No personal "item:<category>" want is generated while her last gift of that category is still fresh (same window as diminishing returns).
- Short-reaction cap 350 → 500 tokens (350 kept cutting her asks); when that intended cap trims a reaction, no red "Reply cut off" note (the status line still shows it). Real cuts of normal replies keep the note.
- Tests: 53 logic + 57 companion + 3 browser tests.

## 0.4.6 — her wants: she is proactive
Full design: docs/TZ.md, section «Її бажання» (also: plan for custom characters and several companions, shop by categories, money wants deferred).
- 0.4.5 confirmed in play: no more invented alarms after gifts (the reaction was still long → now capped, see below).
- Wants are created by the game (`wantsTick` in src/logic.js), voiced by the model, fulfilment checked by code. About one new want per 4 min of active play (owner chose "often"), at most 2 active, none while the ship is in trouble, the same one not right away.
- Two layers so it works for any character: universal wants from state (rest, quiet, attention, time together at friends+, a date at close+, a new sector, a gift) and personal wants from a fixed hook catalog (`HOOKS`: ore, item category, place, activity). A small model call maps any character sheet onto hooks (stub: keywords); Lyra ships with crystal / tech / music / new sectors. Hooks are visible and editable in the character editor ("Suggest from the character sheet").
- She brings a want up herself, then asks, insists, and after ~8 min of play feels ignored: affinity −2, trust −1, sad, a memory fact. Fulfilled: affinity +2, stress −10, glad. A clear "no" (the classifier sees her wishes) is softer: affinity −1.
- Visible: card line "Lyra wants: your attention · ~6 min"; chat notes "Lyra wants: …", "Done: …", "Lyra feels ignored about: … · affinity −2, trust −1". She knows her wishes through the game state in every prompt.
- Reactions to small things are capped at 350 tokens (cut cleanly at a sentence); big moments keep 1500.
- Item categories added to the shop (music, books, tech, food) for gift hooks.
- Next (0.4.x): promises; consequences when you overrule her refusal of a risk; persuading her to wait.
- Tests: 52 logic + 57 companion + 3 browser tests.

## 0.4.5 — invented events: the real cause and a code guard
- Playtest on 0.4.4: after a (repeated) gift, docked, she again saw "a yellow indicator… the scanner shows an object on our course". The 0.4.3 prompt rule was not enough.
- Real cause: in react mode the last user message sent to the model was a bare "(ship event)", which reads as "something happened to the ship"; with a tiny reason to react (repeated gift, "react briefly") the model invented one. Now the last message is "(What just happened, and nothing else: <event lines>)". The "speak over the ship intercom" hint is gone from the react task.
- Code guard (`inventsEvent` in src/companion.js): when docked or reacting, with no danger in the game state or events, a reply that mentions alarms / sensors / scanner / signal / object / debris / "approaching" (EN, UK, RU) is rewritten once with a note that nothing happened. Costs one extra call only when it fires; normal talk in flight is not checked.
- Tests: 45 logic + 54 companion + 3 browser tests.

## 0.4.4 — living relationship
- Problem: stats barely moved (a whole evening at 30 / 26 / 5). Since 0.4.0 the model's rel is ignored on attempt turns and a success gave nothing (only a natural 20), and game events never touched the relationship although the design doc says they should.
- Success grows the relationship (game-side, daily cap +6 per stat per game day): words +1, acts / bigger asks +2, natural 20 +1 more; intimacy → intimacy, request / comfort → affinity, persuade / risk → trust. "Not now" gives nothing. The roll line ends with the change ("— success · intimacy +1").
- Shared life (`LIFE` in src/logic.js): sale ≥ 100 cr trust +1, drone save trust +1, new sector by jump affinity +1, rest together affinity +1 (once per game day), hull hit trust −1, tow trust −2.
- Stage keeps a 2-point margin before it is lost; a stage change is an importance-3 event (she reacts), shown in chat ("Lyra and you: acquaintances → friends"), and becomes a pinned fact in her memory.
- Every change shows in chat at once: "Relationship: trust +1 (a good run together)".
- Pace: acquaintances → friends needs about +45 points in total, i.e. at least ~30 min of active play together, realistically 1-2 hours.
- Tests: 45 logic + 51 companion + 3 browser tests.

## 0.4.3 — no invented events; fuel tops up to 100
- Playtest: after rest + a repeated gift (docked) her reaction invented an alarm and an object approaching the hull, more than once. The rules banned inventing money / items / discoveries, but not events; high initiative ("carry the scene forward") plus a tiny reason to react filled the gap with drama.
- Prompt: only the game creates events (no alarms, sensor contacts, debris, malfunctions, damage, distress signals, strangers); docked = safe and quiet. Initiative is personal (words, feelings, plans, moves toward the player), never world events. Reactions answer only the listed events.
- Fuel stuck at 99: fuel burns in fractions (e.g. 37.4) and refuel bought floor(62.6) = 62 units -> 99.4, then "already full". Refuel and repair now round the need up and cap at max; the station button shows the rounded-up price.
- Tests: 40 logic + 50 companion + 3 browser tests.

## 0.4.2 — words are not a siege
- Playtest on 0.4.1: "Ти розумниця" rolled 16 (a success without pressure) but −3 repeat −3 pushing from earlier compliments made it a refusal; then the model played the refusal like a success ("the ice melted a little", stepping closer).
- Words (intimacy size 1: compliments, flirting, confessions): repeat −1 instead of −3; noticed from the 3rd refused try, trust loss from the 5th; words neither give nor take "pushing" with other goals. Acts, requests, persuasion and risk keep the strict rules.
- Prompt says how each outcome shows for words: success = it lands (warmth, blush, closer); not now = flattered but deflects; refused = polite, may thank, but no blush / melting / stepping closer.
- She remembers being pushed: when pushing costs trust, a fact "The captain kept pushing me about X after I had said no." is added (near-duplicates merge).
- Her card shows "Feels pushed: compliment ×2, kiss ×1 · cools down with time on missions or rest".
- Not changed on purpose: the +1 gift bonus lasts while you keep talking (game time stands still in chat), mirroring pressure.
- Tests: 39 logic + 49 companion + 3 browser tests.

## 0.4.1 — dice polish after the first playtest
- Playtest (phone, deepseek-v4-flash): outcomes are played well (success → she blushes; too early → gentle no with an in-world reason); repeat / pushing modifiers showed up in live chat; classifier ~1000 tokens per message, whole day $0.037.
- Found: "Поцілунок Безодні 😏" was a proposed name for the ship's beer machine, but the classifier took it as flirting (the model then rightly agreed to the name, which looked like ignoring a "no"). A confession ("you're on my mind") was rated size 2, so it was always "too early" at acquaintances.
- Roll line now shows how the message was read: "🎲 Intimacy (kiss): …".
- Classifier: intimacy sizes are words (1) / light acts: kiss, hug, touch, date (2) / explicit (3); names, jokes and proposals about things are not attempts; unsure → not an attempt; it sees the last 6 lines (each cut to 300 chars) instead of ~1500 chars of the last 4.
- Model: on a refusal it may joke and play along in words but gives nothing that was asked, not even "with a condition"; a conditional yes only on "not now".
- Tests: 38 logic + 47 companion + 3 browser tests.

## Dice checks (0.4.0) — DONE, needs playtest
Full rules: docs/TZ.md, section «Кубик».
- Each chat message first goes to a short classifier call (`[TASK:CLASSIFY]`, max 120 tokens, temperature 0): attempt or not, type (persuade / request / intimacy / risk / comfort), size 1-3, goal key. Normal talk gets no roll.
- The game rolls before her reply (`resolveAttempt` in `src/logic.js`): d20 + relationship stat (−5..+5) + stage (intimacy only) + energy / stress / mood / recent gift / recent trouble − pressure, vs DC 8 / 12 / 16. Success / not now (short by 1-4) / refused; natural 20 / 1 are crits. The roll is saved at once; a re-send after a failed reply (no game time passed) reuses it.
- Intimacy two stages beyond the current one (flirt needs friends, kiss close, explicit devoted) is refused without a roll.
- Pressure per goal: +1 for each no / not now; −3 per point on the same goal, −1 per point on other goals. 2nd try: she notices (mood annoyed); 3rd+: trust −1 (intimacy: affinity −1 too), stress +5, max −3 per stat per game day. Decays only with shared game time (−1 per 5 min of flying / drilling) and rest (−1); chat messages do not count. Success clears it.
- The model gets the verdict and reasons and only plays it out; on attempt turns its meta rel is ignored (and its mood too when she noticed the pushing).
- Chat shows "🎲 Intimacy: 9 + 2 (relationship) − 4 (stage) − 3 (repeat) = 4 vs 8 — not now"; Settings → "Show dice rolls in chat" (on by default). Status line shows "check: N tokens" for the classifier.
- Tests: 38 logic + 45 companion + 3 browser tests (ui.companion covers the roll line and the Settings toggle).
- To check in play: classifier accuracy (false attempts / missed attempts), token cost of the classifier, whether the odds feel right (numbers are a first guess).

## 0.3.3 — fix for cut-off replies
- Confirmed on the phone with 0.3.2 diagnostics: "700 output tokens, 499 of them hidden reasoning" — deepseek-v4-flash reasoning ate the token budget.
- OpenRouter requests now send `reasoning: { enabled: false }` (also for summaries / facts). If a model says reasoning is mandatory (400 mentioning reasoning), the game retries once without it and stops sending it for that session.
- `replyTokens` 700 -> 1500 (headroom only; you pay for tokens actually generated).
- Fallback: a reply that still hits the limit is shown up to the last full sentence (or trails off with "…" at the last whole word), with open *action* / «quote» closed. The red note and the "last reply" line stay for diagnostics.
- Checked on the phone with the real OpenRouter (deepseek-v4-flash): a long reply came in whole — "last reply: 311/1500 tokens, 0 reasoning, end: stop". `reasoning: { enabled: false }` works for this model.
- Tests: 29 logic + 38 companion + 3 browser tests.

## 0.3.2 — diagnostics for cut-off replies
- Bug seen on a phone: Lyra's reply sometimes stops mid-word (e.g. "Якщ"). The game does not trim replies; the model hits `max_tokens` (`replyTokens: 700` in `src/companion.js`).
- Suspected cause (not yet confirmed): deepseek/deepseek-v4-flash-0731 spends part of the 700 tokens on hidden reasoning, which OpenRouter counts toward `max_tokens`. Tricky requests mean longer reasoning, so it happens "sometimes". The `<meta>` tag at the end gets cut too, so such replies give no mood / relationship change.
- Added: the game reads `finish_reason` and `usage.completion_tokens_details.reasoning_tokens`. A cut reply shows a red note "Reply cut off: hit the 700-token limit (N output tokens, M of them hidden reasoning)"; the line under the chat input shows the last reply's token use ("last reply: out/limit tokens, R reasoning, end: stop|length").
- To do after playtest: if reasoning eats the tokens, turn reasoning off for chat (`reasoning: { enabled: false }`), raise the token headroom, and drop an unfinished last sentence as a fallback.
- Tests: 29 logic + 34 companion + 3 browser tests (ui.companion now covers a cut reply).
- Pages cache fix: site/index.html loads `logic.js?v=<build>` and `companion.js?v=<build>`, so a fresh page never runs with old JS from the browser cache (Pages lets browsers cache files ~10 min; after a deploy the phone showed the old build). The page itself may still be cached for up to ~10 min.
- Settings footer no longer says "(stage 2: companion)"; it shows just the build.

## Meaning layer 1 (no "god mode") — DONE in 0.3.0
- Only what exists in the game exists: the prompt lists credits, cargo, locker items, her keepsakes; invented items/loot are treated as imaginary.
- Her condition (energy, stress) is computed by the game: flights and drilling tire her, hazards/tows/warnings stress her, rest and gifts restore. Words cannot change it; model meta cannot either.
- Shop at stations (snacks, coffee, sci-fi datachip, drone mod kit, vinyl) -> ship locker -> give from Comms. Real credits; repeated gifts of one kind count for less; keepsakes stay with her.
- Rest in quarters: costs credits and game time, restores her.
- Her help is mechanical: trust + energy - stress = help; cuts hazard damage chance by up to 60%, and at 60%+ help her drones give a 25% chance of extra ore per drill. Crew card on the Ship tab.
- Prompt rules (0.2.3-0.2.8): face-to-face replies, anti-repetition, initiative slider, no option menus / own will, player actions only on request, stage behaviour guide.
- Tests: 26 logic + 32 companion + 3 browser tests.

## Stage 2 (companion) — DONE in 0.2.0
- Contract game <-> companion (see design doc): game sends a snapshot (getState), events with importance, relationship; companion returns text + meta (mood, relationship -2..+2, hint). It cannot touch credits, cargo or the ship; extra keys from the model are dropped.
- Comms: quick reply on the map + full chat tab; she can react on her own to big events (cooldown + daily $ limit).
- AI settings: test stub / OpenRouter (key, model list with prices, daily limit) / KoboldCpp; language; 18+ toggle with confirmation.
- Character editor with Kindroid-style fields + "paste from Kindroid"; age must be 18+. Default character: Lyra (0.2.1). *Actions* in replies show in italics.
- Memory like Kindroid: short-term, cascading summaries (level 1 -> 2 -> ...), key memories, keyword journals, auto-extracted facts (pin / delete), all inside the game save. API key is never in the save.
- Safety: code filter blocks minors in sexual context, bestiality, incest, non-consent in input and output, in any mode.
- Relationship gain is capped per game day (+6 per stat per 10 min of active play) so idle chatting cannot farm it.
- Old 0.1.x saves migrate automatically.
- Tests: 20 logic + 19 companion + 2 browser tests (one with a mocked OpenRouter).

## Stage 2 — open points at the time
- Not yet tried against the real OpenRouter (the build machine has no internet); first real chat = first real test. → Played with deepseek-v4-flash since 0.3.3.
- Relationship stages are basic; full relationship system is stage 3. → Dice, wishes, promises, stages by meaning: 0.4.0–0.5.5.
- No character export/import as a separate file yet (it travels inside the save).

## Stage 1 — DONE
- Procedural sectors from a seed (asteroids, ore types, hazard zones); deeper sectors are richer and more dangerous.
- Real flight with travel time; fuel burns gradually; "Stop engines" leaves you drifting in open space.
- Drilling with asteroid depletion and cargo cap; hazardous rocks can damage the hull.
- Station: sell cargo (market saturates and recovers with game time), refuel, repair.
- FTL jumps between sectors (from a station, costs fuel and time).
- Time model like Space Rangers: game time moves only while flying / drilling / jumping.
- Oxygen = expedition budget; out of oxygen / hull / stranded → tow to station (cargo lost, fee), no death.
- Autosave after every action; tamper-evident save; re-roll protection.
- Save export / import as `.sdsave` file (+ text backup option).
- English UI, phone-first, works offline as one HTML file.
- Companion "Kira" speaks canned test lines (no AI yet).
- Tests: 20 logic tests (`node tests/logic.test.js`) + browser smoke test (`node tests/ui.smoke.js`, needs Playwright).

## Stage 1 — gaps at the time (resolved since)
- No upgrades, no skills/progression yet (stage 6). → Upgrades in 0.5.3; skills still to come.
- No random events, enemies, NPC miners (stage 6). → Encounters and fights in 0.5.0–0.5.6; NPCs proposed for 0.9.
- Economy balance is a first guess; needs playtesting. → Economy pass in 0.5.5, station trade in 0.6.1.
- Ore distribution at depth 0 sometimes gives many cobalt rocks (balance to review).

