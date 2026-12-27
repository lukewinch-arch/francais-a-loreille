# Français à l'oreille

A personal French audio course that works like Pimsleur: you hear an English prompt, say the
French out loud in the pause, then hear the model answer. Lessons play with the phone locked.

**App:** https://lukewinch-arch.github.io/francais-a-loreille/

The course follows the CEFR. Each level is a line (Ligne A1, Ligne A2, Ligne B1), each unit a
station. A1 and A2 are 25 lessons each (any not recorded yet are marked planned). B1 is outlined; B2 comes later.

There are three separate tracks, each with its own progress: **Listen** (the audio lessons), **Speak** (Voice Coach)
and **Read** (Silent practice). None depends on another and nothing is locked.

**Voice Coach** (screen on, at home): you see an English phrase, say the French, and get a score
out of 100 with the words to fix marked, then hear your attempt next to Pierre's. The checking is done
on the phone by a French speech model (`asr/`, an 83 MB one-off download), so nothing you say leaves the
phone and it works offline. The score shows whether the right words were understood; it can't grade single
sounds. It has its own ladder: one set per lesson, passed when 8 phrases in 10 have been right from the English alone,
over any number of sessions. Phrases he hasn't met are taught first. Only the first answer to a prompt counts, because
after it the French is on screen; a miss comes back at the end. Passing every set of a fully recorded unit opens its
checkpoint, 10 situations with no French shown. Quick mix brings back phrases due for speaking, weakest first.

**Silent practice** (no sound, no signal): build the sentence from word tiles, rule quick-fire, and read a lesson's
conversation then fill the gaps. About 5 minutes, always optional.

## Using it on the phone

1. Open the app address in Chrome on the phone.
2. Chrome menu › **Add to Home screen** › **Install**. The app then opens full screen.
3. The lesson audio (about 2 MB a lesson) downloads by itself on Wi-Fi. On mobile data it waits if there is a lot to
   fetch; Settings has a button to save it straight away. After that, lessons work with no signal.
4. Start a lesson, then lock the phone. The lock screen and earbuds can pause, go back one
   prompt, or skip one.

If a lesson ever stops by itself with the screen off, stop Samsung putting Chrome to sleep:
Settings › Battery › Background usage limits › Never sleeping apps › add Chrome.

**Self-check.** Settings › Run self-check tests each part (offline storage, audio decoding,
lesson build time, lock-screen controls, speech recogniser, microphone) and has a 35-second
lock test and a voice test. Copy report gives a
text summary to paste to Claude if something is wrong.

Progress is stored on the phone only. Settings › Export backup saves it as a file.

## How it is built

No build step and no server: plain files served by GitHub Pages.

| File | What it does |
| --- | --- |
| `course.json` | All content: levels, units, lessons, phrases, prompts, pronunciation overrides |
| `js/engine.js` | Turns a lesson into a timed list of steps (graduated-interval recall) |
| `js/audio.js` | Downloads clip packs, joins clips and pauses into one WAV track, plays it, lock-screen controls |
| `js/store.js` | Progress, settings and spaced review, in one localStorage document |
| `js/app.js`, `index.html`, `app.css` | Screens |
| `js/coach.js`, `js/voice.js`, `js/score.js` | Voice Coach: screen, listening and recording, scoring |
| `js/read.js`, `js/read-core.js` | Silent practice: screens, and the exercises made from the course |
| `js/check.js` | Self-check |
| `sw.js`, `manifest.webmanifest` | Offline use and home-screen install |
| `audio/*.pack`, `audio/manifest.json` | Every spoken line, pre-recorded: one pack per lesson |
| `tools/` | Scripts that make the audio and test the engine (not used by the app) |

Fonts (Barlow Condensed, Atkinson Hyperlegible) are served from `fonts/` under the SIL Open
Font License.

Voices are synthetic: Emma (Kokoro, English narrator), Pierre and Jessica (Piper
`fr_FR-upmc-medium`, French).

## Story lessons and rules

`f5` (A1.1 lesson 5) is the pattern for new lessons. On top of the usual fields a lesson can have
`story`, `opening`, `roleplay` and `outro` (spoken narration), `bridges` (a line before a phrase) and
`rules` (each has `say`, new sentences to work out in `tries`, and a later `check`). A phrase can have its own
`intro`, four `prompts` (one per recall) and a `rule` id, shown in Voice Coach when it is missed.
The full rules list is `rules` in `course.json`, shown under each unit in the app.

## Where progress lives

One document: `srs` (listening), `coach` (`items[id] = { box, due, scores, right }`, `checks[unit]`, `lastSet`) and
`read` (`items`). They never change each other. Listening can't tell whether an answer was right, so on its own it
spaces a phrase out to 8 days at most. Progress saved before version 2.4 has its Voice Coach scores copied from `srs` once.

## Data for Silent practice and the checkpoints

All in `course.json`, all optional except where `tools/test.mjs` asks for it:

- `nouns`: `m` and `f`, each `{ word: English }`. Used for le / la questions, wrong tiles and gaps.
- `rules[].quick`: quick-fire questions, `{ q, en, opts, why }`. The first of `opts` is the right one.
- On a phrase: `orders` (other correct word orders, without punctuation; `[]` means checked, none), `decoys`
  (`[wrong tile, reason]`, only when the app can't make one itself) and `readEn` (clearer English for the tiles).
- On a combo: `also`, other good answers the checkpoint should accept.

## Changing content

1. Edit `course.json`. To add a lesson, write it in the short text format described at the top of
   `tools/lesson.py` and run `python3 tools/lesson.py lesson.txt`. It replaces the planned entry with the
   same English title, or the lesson with the same id, and refuses anything incomplete.
2. Render the audio for any new or changed lines:

       bash tools/get_models.sh     # once per machine
       python3 tools/render.py      # only changed lines are rendered

3. Check and publish:

       node tools/test.mjs          # engine and audio agree
       git add -A && git commit -m "Add lesson" && git push

4. Bump `VERSION` in `sw.js` and `APP_VERSION` in `js/app.js` when app files change.

`python3 tools/smoke_features.py` tries Voice Coach and Silent practice in a phone-sized Chrome, speaking through a
pretend microphone.

`node tools/asr_test.mjs clips.json` runs the phone's recogniser on WAV files, using the app's own code.

`tools/qa_asr.py` runs a speech recogniser over every clip and lists the ones it mishears,
as a stand-in for listening to them all.

If a French word is mispronounced, add it to `pronounce.fr` in `course.json` with a phonetic
spelling (for example `"trail": "trèle"`), then render again.
