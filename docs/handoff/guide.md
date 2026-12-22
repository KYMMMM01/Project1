# Handoff: guide (the explanations, the guidebook, the tutorial's lessons)

Date 2026-10-07. Paths: `src/guide/**`, the lesson machinery in `src/view/hud/**` (list below), the tutorial script of the simulation (`src/game/sim/tutorial.ts`), the guidebook row of the home settings screen (`src/screens/system/settingsScreen.ts`), tests `tests/guide.*.test.ts`, `tests/view.hud.script.test.ts`, `tests/view.hud.encounters.test.ts`, `tests/sim.tutorial.test.ts`. Design and the lesson script as built: GDD section 9.

## One source of truth: `src/guide`

| File | What it is |
|---|---|
| `topics.ts` | The list: `TOPIC_LIST` (58 topics), each with `id`, `section` (start, team, field, foes, home), `art` and an optional `try` target (a battle control, a home tab). `topicDef`, `topicsOf`, `isTopicId`. |
| `facts.ts` | `factsOf(id)`: the numbers a topic quotes, read from the data tables (`game/data/balance`, `classes`, `enemies`, `stakes`, `waves`, `meta/data/*`, `meta/odds`) at the moment the text is built, in the current language. |
| `stringsKo.ts`, `stringsEn.ts`, `strings.ts` | `guide.<id>.title|teach|full` for every topic plus the screens' own words. No digit is typed: every figure is a `{placeholder}` (a test fails otherwise). `teach` is one or two short sentences for a bubble (at most 40 Korean / 72 English characters); `full` is the guidebook page, a line break starts a paragraph. |
| `text.ts` | `topicTitle`, `topicTeach`, `topicFull` (facts filled in). |
| `Illustration.ts` | `illustration(art, size)`: a paper tile with the topic's cats, enemy, toy, chest, board cell (flat sun, puddle or bolt) or kit glyph, built from the game's own stickers. |
| `progress.ts` | `GuideProgress`: what was **taught** (a lesson covered it), **read** (its page was opened) and whether the tutorial was **skipped**, persisted under `meowguard.hints` (version 2, migrated from the old `{ seen }` hints; "erase progress" wipes it with the rest). `guideProgress` is the player's own; sandbox runs get a private in-memory one. `unread()` drives the "new" stickers. |
| `GuideScreen.ts` | `openGuide({ topic?, progress?, host?, onClose? })`, `closeGuide()`. A `ScreenScaffold` notebook: section tabs in the action bar (a dot on a tab with unread pages), a list per section, a page per topic with previous / next and, when it makes sense, "try it" (`host.tryControl(control, topic)` in a battle, `host.goTab(tab)` on the home screen). Opening a page marks it read. |

## Entrances

1. Home settings: a large coral button at the top of the sheet (`settingsScreen.ts`; its sub line is the unread count).
2. Battle pause menu: a "guidebook" row (`PauseMenu.ts`, action `guide`); closing the guidebook brings the menu back, "try it" resumes the battle and puts a bubble on the control.
3. The "more in the guidebook" button of every first-encounter card, and the end-of-tutorial card.

## The lesson machinery (`src/view/hud`)

| File | Role |
|---|---|
| `tutorialScript.ts` (pure) | `STEPS`: the 19 lessons in order, each with the controls it reveals, its trigger (`when`), what it points at (`target`), what counts as done (`done`, a counter that moved since it began), whether it holds the clock, whether it is read-only (`ok`) or a timed note, its patience and the wave after which it is stale. `TutorialScript.update(world, dt, held)` returns begin / done / drop events. Urgent lessons (the elite, the boss) cut in on a lesson in progress; `relax()` lets go of a hold; `stop()` is the skip; `abandon()` drops a lesson that cannot be shown. |
| `Tutorial.ts` | The view of it: counts the player's actions from events, builds the `World` snapshot every frame (allocation-free; the geometry is re-measured ten times a second), paints the spotlight (dim with a window, dashed edge, blockers only while the clock is held), the hand, the note, the skip button; applies the clock hold; the free-play nudge (and the prep nudge for a skipped tutorial). |
| `LessonBubble.ts` | The paper bubble: picture tile, optional title, words, up to two buttons; placed beside its target by `bubbleMath.placeNote`. Used as the tutorial note (no title, "got it" for read-only lessons) and as the first-encounter card, which also dims the screen round a lit window (`SpotWindow.ts`, shared with `Tutorial.ts`). |
| `LessonFx.ts` | Pooled flat paper celebrations: a starburst with an open window when a control arrives, a "nice!" sticker with confetti when a lesson is done. |
| `hints.ts` | The first-encounter scheduler (formerly the one-line hints): `request(topic, target)`, `used(topic)`, `hold(s)`, `explain(...)` (refusals, unchanged). A card holds the battle while it is read (outside its lit window the dim takes the touch; inside it the control, or the field's cats, still work), never stacks, waits for banners and popups, is taught when dismissed or when the player does the thing. `only` restricts it during the tutorial run (only `awaken`). |
| `encounters.ts` (pure), `encounterWatch.ts` | Which topic a thing belongs to (traits of the next wave's preview, boss by id, the run's own rules) and which events ask for which card. |
| `policy.ts` | `Reveal` gained `chips`; `revealFlags(tutorial, revealed)` (a normal run shows everything, the tutorial starts with five basics plus what taught lessons revealed); `HintId = TopicId`. |
| `env.ts` | `reveal` is live now: `env.showControl(key, fresh)` flips a flag and emits `env.revealed`; `ClassRow`, `CurrencyRow`, `ActionRow`, `TopBar`, `SelectionSheet` pop their control in on that event. `env.lessonOn(topic)` / `env.lesson()` let a popup carry a lesson (the pick of three, the toy choice, the class sheet); `env.note(key)` counts the class sheet's closing. |

## Debug hooks (debug builds)

`window.__dbg.lessons = { topic(), left(), card(), laser(), rectOf(target), progress }`: the lesson being taught, the lessons still to come, the topic of the card on screen, the laser guide's step, where a target is, and the progress object (`markTaught(id)`, `markSkipped()`, `skipped`). `tools/battle_motion.js` already calls `markSkipped()` after `mcOpen` so its captures are not interrupted by lessons; a run that wants the lessons opens the game itself (`openGame`, `mcInit`, `mcWarp`).

## Verified

See the 2026-10-07 owner feedback section of `hud.md` for the list of runs and the screenshot names. Tests: `npx vitest run tests/guide tests/view.hud tests/sim.tutorial.test.ts`.

## Known gaps

- No "replay the tutorial" row in the guidebook (a lost or quit tutorial run can be retried from its result screen).
- The Hangul font subset (`public/fonts/game-kr.woff2`) was rebuilt with `npm run font`; run it again after any string change.
- "Try it" for the home tabs closes the guidebook and the settings sheet and goes to the tab; it does not highlight a control there.

## REQUESTS

- `src/app/flow.ts` `chooseFirstScene` / `dropInterruptedTutorial`: a player who skipped the tutorial and then closed the app gets a tutorial run again (it opens as an easy run with no lessons and everything revealed). Going home instead needs `!guideProgress.skipped` next to `profile.data.stats.runs === 0` in `chooseFirstScene`.
- `src/screens/system/resetProgress.ts` `PROGRESS_KEYS` also lacks `meowguard.laser` (the laser explanation's counters), so an erased profile still has its laser guide marked done.

## 2026-10-07 last gaps

**Play the tutorial again** (`screens/system/tutorialReplay.ts`, `GuideHost.replay`, `GuideProgress.resetTaught()`).
- Entrances: a neutral row "튜토리얼 다시 하기 / Play the tutorial again" at the top of the guidebook's first section (only when the host offers it: the home settings sheet does; the pause menu and the end-of-tutorial card do not) and a row under the guidebook button in the settings sheet. Both go through `askReplayTutorial()`: one confirmation dialog (title, one line, "다시 하기" / "취소"). A run in progress that is not an interrupted tutorial refuses with a toast first and clears nothing (`replayBlocked`, pure).
- On "yes": `guideProgress.resetTaught()` clears the taught lessons and the skipped flag (the tutorial run only teaches with `skipped` false) and keeps the "read" marks, so the "new" stickers come back only for what was never read. The laser's own record (`meowguard.laser`: how often its card opened, the guided first use) is reset so that its lesson starts from nothing. Both are flushed, then `shell.startRun({ mode: 'tutorial' })`, the home screen's own run launcher (pending-run record, iris transition, platform play signals). Nothing else is paid: it is the tutorial mode, so it pays what any tutorial run pays (gold, XP, the victory's wooden chest, a counted run) and nothing a first clear or the piggy bank would add (mode tutorial has neither).
- Verified in the browser: a profile with `merge` and `sun` taught, `sun` and `laser` read and the tutorial skipped. "취소" changes nothing. "다시 하기": taught merge false, read sun and laser still true, skipped false, the scene is a battle in mode tutorial with the first lesson ("생선으로 고양이를 불러요! 눌러 봐요. (0/3)") on screen (scratchpad `shots/rp`).
- Tests: `tests/guide.progress.test.ts` (resetTaught keeps read, clears taught and skipped, announces once), `tests/screens.system.replay.test.ts` (`replayBlocked`).

**"Try it" points on the home screen**: see `shell.md` item 3. `TryTarget` gained `point`, `TryTab` gained `'settings'` (the backup topic stays on the sheet it was opened from), `GuideHost.goTab(tab, point?)`. Every topic of the home section has a tab and a point (calendar and backup, which had none, now do; the field section's "stakes" points at the butler-level tags), enforced by `tests/guide.topics.test.ts`.

**Guidebook rows**: the title and the teaching line stood 30 px above the picture's centre; the two reserved text lines are centred on the picture now (title centre 48, teaching line top 76 in a 156 px row).

Known gaps from above, closed: the replay row, the home highlight, and the two REQUESTS of the first note (`chooseFirstScene` already tests `!guideProgress.skipped`; `resetProgress.ts` already lists `meowguard.laser`). Still open: the result screen of a replayed tutorial offers "next: chapter 1" at butler level 0 (`app/nextRun.ts` plans mode tutorial that way), also for a player who has cleared more.

## 2026-10-07 last gaps (battle side)

- The bubbles of `LessonBubble` (lesson notes and first-encounter cards) are placed by `bubbleMath.placeNote`: just above the panel for a bottom control, else right beside the target on the side that hides less (`hud.md`); `HintBubble` (refusals, twins, the laser guide) still weighs above/below.
- The awakening card is requested at the front of the line (`Hints.request(..., first)`): it is about the cat that has just arrived and can be acted on now.
- The skip button's geometry is `layoutMath.skipRect` (top row only); `HudEnv.skip` / `setSkip` tell the top bar to cut the enemy strip.
- The laser guide's bubble waits while any lesson, popup, drag or selected cat is up.
- Tutorial playtest facts for the hand-off: 19 lessons in 118 game seconds, no stall; a page reload drops a tutorial run (so a play-through has to stay in one page); the "next" offer after the tutorial reads "다음: 챕터 1 거실".

## 2026-10-07 fixups

- The guidebook's "try it" pointer is the home pointer of `shell.md` ("fixups" item 2): the paw is 140 px, reaches in from below at a slant and keeps off the target's writing. The page fade of the guidebook (`fadeIn`) goes through the kit's `fadeTo`, so a page switch while the fade is running cannot leave the content part-way (`ui.md` fixups item 2).
- Text overflow: the unlock, reward, calendar, settings, odds and unit screens and the five home tabs were walked with the new `overflow()` probe in Korean and English at 720 x 1280 and 1600 (`ui.md` fixups item 3). The guidebook's own list and pages were not part of that walk (the "try it" pointer was checked through its points).

## 2026-10-07 fixups (battle side)

The guidebook's "try it" line and every refused command's reason are information bubbles of the battle (`Hints.explain` opens one through `info.show`, keyed by the control): a tap elsewhere closes them, as does the 2.6 s timer. The paw (`Hand.ts`, `handMath.ts`) is the cat's-paw sticker; `hud.md` "2026-10-07 fixups" says where it lies in each lesson.


## 2026-10-07 leftovers

The guidebook's own text was not changed. The English teaching lines of the 19 lessons (`guide.<id>.teach`) were read on screen in the real tutorial, at 1280 and 1600: each fits its note in two lines at 26 px, none needed a shorter English string. What changed around them (`hud.md`): the note of a lesson now waits for the "nice!" sticker of the one before (1.1 s), the paw avoids the control's own writing, the elite and boss strips say "Est. ?" instead of "Estimating" while the estimate is unknown (`hud.est.wait`), and the pick of three draws its lines and its "Best" flag at 24 px or more. The first-encounter cards (here the awakening card, which the tutorial run lets through) show "Got it" and "More in the guidebook" on one row without cutting either in English.


## 2026-10-09 batch: rules v1.4

Texts that state a rule changed with it, all numbers still read from data (`facts.ts`):

- **Synergy** (`guide.synergy.full`): the kitten rank does not count, the last step needs the guardian, class damage goes to the class and the side effects (armour ignore, crit, status duration) to every cat; the four abilities of the third step are listed (`abilityLine` builds "name: sentence" from `ClassDef.specialNameKey` / `specialText()`). Facts `kitten`, `guardian`, `warriorAbility`, `rangerAbility`, `mageAbility`, `tricksterAbility`. The topic's picture is sword, viking, samurai (counting kinds).
- **Class sheet** (`guide.class_sheet.full`): the chip's dots are the ranks that count (the kitten's never lights), the sheet shows the ability of the third step.
- **Awakening** (`guide.awaken.full`): "step {tier} ({kinds} kinds)" from `AWAKEN_MIN_TIER` and `SYNERGY_TIER_AT`.
- **Hazards** (`guide.hazards.full`): the bell cat and the cats around it dodge sometimes (no digit in the sentence: the guide test forbids typed numbers).
- **Laser** (`guide.laser.full`): an elite or a boss inside the dot comes first; the duration (6.5) is `LASER_DURATION`.
- **The classes topic** shows the rare cats of every class (`t_bell` replaces `t_chef`, the trickster rare after the swap).
- Crit wording: the guide never said "multiplier"; the unit and toy texts it links to now say crit damage.
- The tutorial's scripted third summon is a rare ranger (`src/game/sim/tutorial.ts`), see `sim.md`, so the synergy lesson (step 1 after the scripted pick) still comes.

Tests: `guide.text`, `guide.topics`, `guide.progress` unchanged and green (they check that every placeholder is filled and no typed number stands in a string).

## 2026-10-09 batch: release test (guide part)

- **New topic `gold_dungeon`** (section home, coin picture, "try it" = the battle tab's dungeon card): the meta engineer's REQUEST 2, with the text it proposed. Facts `waves` (`GOLD_DUNGEON_WAVES`), `free`, `gems`, `win` from `src/meta/data/dungeon.ts` and `src/game/data/goldDungeon.ts`; the first-clear bonus has no number in it (it depends on the tier). `HomePoint` has `'battle.dungeon'` (the tab already answered it). `tests/guide.text.test.ts` checks the facts.
- **`guide.synergy.teach`** (the tutorial's synergy note and the first-encounter card) now ends with "the kitten rank does not count" (`{kitten}` fact): Korean 37 characters, English 68, both inside the two-line limits; a test requires the rank name in both.
- Read every rules text of the batch against the data (synergy, class sheet, awaken, hazards, laser, classes, molt, boss, elite, sun, class upgrade, pick3, merge, toys, trait pages) in both languages: all numbers agree with `balance.ts`, `classes.ts` and `units.ts`. The boss pages say nothing yet of the bosses' armour and ward (that is the codex job).


## 2026-10-10 batch 2: the texts follow the rules (directives 1, 4, 8, 9, 13, 15)

All numbers still come from `facts.ts` (the guide test refuses typed digits and unused facts); `guide.*` tests green (20), 151 files / 3,309 tests in all.

- **Special cells** (topic `sun`, id kept for saves and the tutorial; title "특수 칸" / "Special tiles"): the page lists the five (`{kinds}`: "거실 · 햇살 칸: 이 칸의 고양이는 공격 속도 +20%." ... built from `CHAPTERS`, `specialCellName`, `specialCellText`), says the cells move every act and that tapping an empty one explains it. The teaching line names the chapter's own cell ("{cell}에 고양이를 끌어 놓아요. 효과를 받아요!" / "Drag a cat onto the {cell} to get its bonus!"): `setGuideCell(kind)` (`facts.ts`, called by the HUD's constructor with `battle.specialCell`, reset to `sun` when the HUD goes) tells the lesson cards which one; outside a battle it is the sunbeam. The topic's picture is the tile of the cell (`Illustration` `cell` art takes a `SpecialCellId`: the loaded `cell_<id>` image, a cat on it when the topic has one; `sunArt` is gone). `acts.full` says "특수 칸".
- **Fish a second** (`summon.full`: "싸우는 동안에는 가만히 있어도 초당 {rate}마리씩 들어와요", `rate` = `BASE_FISH_PER_SECOND`).
- **Molt** (`molt.full`, `purr.full`): the price by rank, "꼬마 1 · 동네 1 · 골목대장 2 · 대왕 3" (`{prices}` / `{molt}` from `MOLT_COSTS` with the rank names), "수호신은 털갈이를 할 수 없어요". **Awakening** (`awaken.full`, `purr.full`): `{cost}` / `{awaken}` read `AWAKEN_COST` (10).
- **Armour and ward traits**: "방어 깎기와 방어 무시는 마법 저항도 함께 줄여요" (`trait_armored`, `trait_warded`).
- **Laser** (`guide.laser.*`): the dot snaps onto an elite or a boss near it and follows it, the red ring, letting go by moving it; the teaching line says it sticks to bosses.
- Not changed: the synergy, class sheet, class lines and awaken pages already read the rules data (the ranger's "튕기는 화살" and its steps come through `tierText` / `specialText`; the class sheet was looked at in play, `shots/sheet/class_ranger_ko`).

Tests (`guide.text.test.ts`): the molt prices and the awakening price and the fish a second in the pages, the teaching line names each chapter's cell, the page lists all five with chapter, name and sentence, the ward sentence, the laser's "follows it".

REQUESTS: none.


## 2026-10-19 tutorial bug fixes (`docs/qa/tutorial_bugs_2026-10-18.md`)

The owner found the tutorial "messy"; three passes (new player, rough player, code) found 28 items, 22 fixed here. What changed in how the lessons work:

- **The plan is a list of lessons still to come, not "the next one"** (`tutorialScript.ts`). `TutorialScript` keeps the plan positions that are over (`over`); when no lesson is up it drops every lesson whose moment has passed (`staleAt`), then begins an urgent lesson (elite, boss) whose moment is now, else the first lesson of the plan whose `when` is true. A lesson whose moment has not come lets the ones behind it begin (`StepDef.defer`, default true); the opening seven (`summon`, `merge`, `lose_gauge`, `classes`, `acts`, `pick3`, `sp_skill`) keep their strict order (`defer: false`). So a pick of three that gives no synergy, or no sun cell on the board, can no longer stall the lessons for ever (a card other than the flagged one did that in half the picks). Lessons that are ready together still come in plan order; a lesson that becomes ready later comes later (the speed lesson can now come before the call-wave lesson, the synergy note after the King's arrival). `toys` has `staleAt: 6`.
- **An urgent lesson that cuts in puts the one in progress back** (`ScriptEvent` drop with `again: true`) unless its own moment has passed; the lessons it did not reach stay in the plan. `TutorialScript.has(topic)` says whether a lesson is up or still to come; `remaining` lists the active lesson first.
- **A lesson given up on hands its topic back to the cards** (`Hints.giveUp`, called from `Tutorial.handle` for a drop that is not a put-back); `EnvImpl.lessonOn(topic)` is true only while the script still has the lesson (`env.lessonLeft`), so the pick, toy and awaken screens do not wait for a lesson that will not come. The laser lesson's guide stands down with the lesson (`LaserGuide.stand(again)`, `LaserGuideFlow.stand`).
- **A lesson the player leaves alone** (25 s of holding the clock, `HOLD_LIMIT`, counted from the player's last step: every counted action starts it over) is *relaxed*: the clock runs, and now the note, the dim and the paw are gone too (`hush`), a selected cat stays selected, the nudge points at Summon; 20 s later the lesson is dropped.
- **The player's own pause** (`EnvImpl.userPause` = the pause menu, a screen opened from it) counts as a popup for the script: no note under the menu, no lesson begins, no waiting time and no timed note runs out.
- **The field keeps two gestures from the player** (`BattleContext.locks`, set by the HUD every frame): `laser` while the laser button has not been brought in (a tap on the road is a tap on the floor), `sell` while a lesson holds the clock, except in the selling lesson itself (`sellLocked`; a cat dropped on the sell strip shakes its head and springs home).
- **A tap on the dim** shakes the lesson's note (`LessonBubble.shake`).
- **A language switch** goes on with the lessons (`TutorialKeep`: the script with its progress, the counts, and the controls already brought in; `Hud.rebuild(keepLessons)`; `hints.only` is kept). `window.__dbg.lessons.rebuild()` builds the HUD afresh from what has been taught (what the QA runners used the language switch for).
- **The first run's elite**: the tutorial's elite has `TUTORIAL_ELITE_EXTRA_TIME` (20 s, was 10 s until 2026-11-06) more than a run's, the nudge goes on until the board is `NUDGE_CATS` (8) cats thick, and the elite's note says where the fish should go (`hud.tut.elite`). The guidebook still quotes 40 s (a normal run). A model of the obedient player on the real sim (`tests/sim.tutorialElite.test.ts`): 13 of 300 seeds were lost with no extra time, 1 of 500 with 10 s, none of 500 with 20 s (at least 7 s left).
- Small ones: the beat after the third summon is kept (the kitten pops in before the merge lesson holds the clock); the nudge's paw follows a resize and goes when the run is decided; the chips' window stops above the counters (`trimBelow`); the income tag is kept clear by the paw; the purr lesson counts the purr still flying to the counter when it begins (`settlePurr`); the tutorial's box of kittens shows no result chip each; the sheet of the cat a molt, sell or awaken lesson used closes with the lesson; the elite strip shows no "Est. ?" while there is no estimate; a result tile name that is too long goes on two lines; a counter never reads below nought (`shownAmount`).

Tests: `tests/view.hud.script.test.ts` (the plan), `tests/view.hud.tutorial.test.ts` (the view on a real tutorial sim: relax, pause, shake, keep, nudge, guide), `tests/view.field.gestureLocks.test.ts`, `tests/sim.tutorialElite.test.ts`, `tests/view.hud.env.test.ts`, and additions to `view.hud.hints/laser/spot/molt`, `guide.text`.

Not done (owner's call, see the qa file): quitting a tutorial run at the start counts as a run (24); the battle holds no system Back gesture (26); a reload restarts the tutorial (25, by design); the replay pays every time (28, by design).
