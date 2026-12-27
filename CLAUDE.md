# Building lessons for Français à l'oreille

Personal audio course for Luke (male, English, intermediate-beginner). He listens on runs with the phone
locked. His weak spot is producing sentences, not understanding them. `README.md` explains the code.
Luke has approved the method below, so build without asking him to approve scripts.

## Queue

Do the first unticked row, one unit per chat unless Luke says otherwise. Tick it here when it is live.

- [x] App features: Voice Coach by level, then Silent practice. Design in `FEATURES.md`; no lessons in this one
- [x] A1.2 Me and my family: 5 new lessons
- [x] A1.3 Daily life: 5 new
- [x] A1.4 Out and about: 5 new
- [ ] A1.5 Getting things done: 5 new
- [ ] A1.1 The basics: rewrite `f1`–`f4` in the story format
- [ ] A2.1 Meeting people: rewrite `l1`, 4 new
- [ ] A2.2 Food, shops and services: rewrite `l2`, 4 new
- [ ] A2.3 Getting around: rewrite `l4`, 4 new
- [ ] A2.4 Then and next: rewrite `l3` and `l5`, 3 new
- [ ] A2.5 Work and interests: rewrite `l6`, 4 new

B1 waits until Luke asks for it.

## The lesson format

Copy the shape of `f5` in `course.json` exactly; it is the lesson Luke approved. Replace the unit's
`"planned": true` entries. Aim for 17–20 minutes (`node tools/test.mjs` prints the length; over 21, cut words).

- `story` sets a scene with a small problem or joke in it, `opening` picks it up, `outro` recaps the rules.
- 10 `items`, each with its own `intro`, usually a `note` saying why, and `prompts`:
  `[first recall, second, third, fourth]`. `null` as the second means "use `ask`". The third and fourth are
  also used by quick review and Voice Coach, so they must make sense outside the story.
- 2 or 3 `rules` per lesson at most: `say` explains, `tries` make Luke build sentences he has NOT heard, giving
  him the new verb or noun in French first, and `check` asks for one more later. Use the ids in the top-level
  `rules` list, in the unit they belong to; add rules there when the unit's grammar needs them.
- 5 `combos` that mix the phrases, some with a fast or unexpected `cue`; a `cheer` on two or three of them.
- `bridges` link the parts. Praise now and then, never after every answer.
- For Voice Coach and Silent practice (`README.md` explains the fields; `tools/test.mjs` says what is missing): add the
  lesson's new nouns to `nouns`; give phrases whose words can move an `orders` list; give combos an `also` list of other
  good answers; when a unit's first lesson lands, check its rules have `quick` questions.
- Dialogue: 8–11 lines. Luke is always "you". The other speaker is always a woman (Jessica's voice).

Style: a friendly British narrator telling a story. Short spoken sentences, dry humour, real situations from his
life: fell and trail running, rugby, food, civil engineering and low-carbon construction, travel in France.
Reuse phrases from earlier units inside new ones, and check them for repeats. Everyday spoken French that a
native would say, masculine forms for Luke. Check every French line for grammar, gender, agreement and accents.

**The repo is public.** Luke's first name, Nottingham and his line of work are fine. Never use real names or
details of his family or anyone else he knows: invent the people in family lessons.

The quickest way to write one is the short text format at the top of `tools/lesson.py`, which compiles it into
`course.json` and checks counts, rule ids, repeats and stray French. The lines before a combo (`cue`) are always in
Jessica's voice, so whoever says them has to be a woman.

IDs: new lessons `a12-1`…`a12-5` (level, unit, lesson), items `a12-1a`…`a12-1j`. When rewriting a lesson keep its
lesson id, and keep an item's id if its French is unchanged, so Luke's progress survives.

## Traps

- French inside an English line must be a separate `{"fr": "…"}` part, so Pierre says it. Emma reads English
  only. If a French word must sit in an English line, add a respelling to `pronounce.en`.
- Names, loan words and abbreviations may need `pronounce.fr` or `pronounce.en`. Check what the voice will say
  with `PiperVoice.phonemize` (French) and `kokoro_onnx.tokenizer.Tokenizer().phonemize(text, "en-gb")`.
- Pierre's one-word clips are often unclear. Always run the improve pass, and in rules prefer
  short phrases to single words where it reads naturally.
- Whisper cannot judge single syllables (tu, je, où). A low score there means nothing.
- The app makes its own wrong tiles for "Build the sentence". Look over the ones it makes for new phrases (`swaps` in
  `js/read-core.js`): none may give a second correct sentence.
- Nobody but Luke can hear the audio. Never tell him it sounds right; say what the recogniser matched.
- Rendering is slow (about 5 minutes a lesson, plus as long again to improve). Run it in the background with `nohup`.

## Steps

    bash tools/get_models.sh                       # voices, once per chat
    pip install --break-system-packages -q sherpa-onnx
    curl -sL https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-small.tar.bz2 | tar xj -C tools/models

Then for each lesson: write it into `course.json`, and run

    python3 tools/render.py
    PACK=a12-1 python3 tools/qa_asr.py             # lists clips the recogniser mishears
    TRIES=16 python3 tools/qa_asr.py --improve     # re-records those French clips (uses the list just made)
    python3 tools/render.py
    node tools/test.mjs                            # must end ALL PASSED
    python3 tools/smoke.py "Lesson title in French"

Raise `VERSION` in `sw.js` and `APP_VERSION` in `js/app.js` together. Commit and push to `main` after each finished
lesson, so nothing is lost if the chat stops. GitHub Pages publishes from `main`. If the push is refused, ask Luke
to check the Claude GitHub app has access to this repo.

At the end of a unit: tick the queue above, update the Content section of the build spec
(https://claude.ai/artifact/5oYeczbhugY1uX73m3J4Ye), and tell Luke in a few lines what is new, the version number,
and any phrases worth listening to closely.
