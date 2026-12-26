# Voice Coach by level and Silent practice (design agreed with Luke, 26 December 2026)

**Built in version 2.4.0.** Kept as the record of what was agreed. Settled while building:

- Only the first answer to a prompt counts. A miss comes back once at the end of the session.
- A checkpoint needs its whole unit recorded, so for now only A1.1 can offer one.
- Listening used to stop at a 2-day gap because Voice Coach did the rest. Now they are separate it goes up to 8 days.
- A rule's quick-fire questions appear once its unit has a recorded lesson. Small units are topped up from the others.

Three separate tracks, each with its own progress: **Listen** (audio lessons), **Speak** (Voice Coach) and
**Read** (Silent practice). None is required for another, and nothing in the app is ever locked.

## 1. Voice Coach by level

Today it picks phrases from finished audio lessons only, and results change the audio review schedule. Change to:

- Opening Voice Coach shows its own ladder: levels, units, then one set per lesson (that lesson's 10 phrases).
  Every recorded set is open from the start. Suggest the next unpassed set after the last one practised.
- A phrase he has never met in a lesson or in Voice Coach is taught first: show the French, play Pierre, he
  repeats it (scored, not counted), then it comes back later in the same session from the English alone.
- A set is passed when 8 of 10 phrases are "right" from the English alone, across any number of sessions. A unit
  shows how many of its sets are passed.
- When every set in a unit is passed, offer its checkpoint: 10 situations built from the lessons' `combos`
  (setup, cue in Jessica's voice, prompt), with no French shown. 8 right ticks the unit's can-dos. Optional.
- "Quick mix" button: 12 phrases due for speaking review, weakest first, from sets he has started.
- Keep "Practise these phrases" at the end of an audio lesson: it opens that lesson's set.
- Separate records both ways. Speaking results move to `state.coach.items[id] = { box, due, scores }` and no longer
  touch `state.srs`; listening no longer feeds Voice Coach. On first load, copy existing `srs[id].scores` across
  and keep `srs` boxes as they are. Export and import must carry the new record.

## 2. Silent practice (for when he can read but not listen)

One "Silent practice" card on the home screen. About 5 minutes, works offline, no sound, no new recordings, always
optional. He chooses "Mix" (default) or one activity, and Mix or any unit. Content comes from `course.json`, so new
lessons feed it automatically.

- **Build the sentence** (the main one): English shown, tap French word tiles into order. Add 1 or 2 wrong tiles that
  test something real (la for le, tu for vous, est for es), never one that would also make a correct sentence.
  Accept any order that is correct French. Wrong: show the right sentence and the item's rule if it has one.
- **Rule quick-fire**: le or la, tu or vous, joining je + arrive, can + verb. Drawn from the top-level `rules`
  and nouns in the course. Give a one-line reason after each answer. Needs a small checked list of nouns with
  genders in `course.json`; include common exceptions (la page, le problème).
- **Read the story**: a lesson's dialogue in French, tap a line for the English. Then 2 or 3 gaps to fill by tapping.

Its own light record in `state.read`. It may use spacing to choose phrases, but never changes `srs` or `coach`.

Left out on purpose: typing, streaks, points, and anything mandatory. Short reading passages may come at A2.

## Checks

Extend `tools/test.mjs`: every phrase makes a solvable tile puzzle, no decoy makes a second right answer, every
quick-fire question has one right answer. Test in a phone-sized Chrome, including old saved progress loading safely.
