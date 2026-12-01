# Episode analysis and planning

## Watching the episode
You "watch" through three sources together: the **packs** (`analysis/packs/`, 80 frames per image: what is seen), the
transcript (what is said), the loudness ★ (where the action, music and shouting are). Credit and logo scenes are
detected automatically (black frames with text), marked `[credits / logo]` in overview.md and left out of the packs.
Go pack by pack, in order. Note for each scene: place, time of day, who is there, what happens, what changes (the
beat), and any line worth quoting — fill **place** and **who** in `analysis/scene_index.md` as you go, so every later
step (planning, locations, scripts) reads that text instead of reopening images. When a scene matters and the pack is
not enough, pull a 1 fps clip sheet (`--clip`) or full stills (`--frames`) for that scene only.

## analysis.md (internal)
1. **Identity** — series, season, episode, title, and how you know (file name, title card, dialogue, knowledge).
2. **Characters** — name, how you identified them (who calls whom what), look (for the spec), role in this episode.
3. **Story beats** — numbered, in order, with episode times: `B07 [14:20–16:05] Mike finds the gate … (lore: yes)`.
   Mark each beat **lore** (needed to understand the series), **arc** (this episode's plot), or **filler** (small talk,
   repeated information, transitions, scenery).
4. **Strengths** — what works and must survive into the shorts: strongest scenes, best lines, reveals, emotional peaks,
   humour, visual moments.
5. **Weaknesses** — what the shorts should fix or skip: slow stretches, exposition dumps, repeated beats, confusing
   cuts, flat scenes that need dramatising.
6. **Viral potential** — rate each candidate moment 1–10 on: hook (would someone stop scrolling in 2 s?), conflict,
   emotion, surprise/twist, punchline/humour, controversy or debate (comments), relatability, cliffhanger (part 2 pull).

## Planning
- Cover the episode **in story order** as a series of shorts a viewer can follow from 01 to the last; every lore/arc
  beat appears in some short; filler is cut or reduced to a narrator half-sentence.
- **60–90 s** each (≈150–230 narrated words). Longer only to avoid cutting needed content, max 3:00 — otherwise split.
  A 40-minute episode usually gives ~8–15 shorts.
- Each short: **hook** built by the **Winning opener** template below (face close-up, the title's action explained as the
  first sentence, what the title is about on screen by 3 s), **one arc**, an **ending that pulls** (unanswered question,
  cliffhanger, reaction shot).
- Short 01 also orients a new viewer in one sentence (who, where); later shorts can open with "Last time…" only if
  needed in a few words.
- The narrator may reorder within a short for the hook (flash-forward), but the shorts as a series stay in order.

## Winning opener (every short, every series)
The first 3 seconds decide the view. Plan the **title and the opener together**, in `plan.json`, for every short
(boosted or not), whatever the series:
1. **Frame 0 = close-up on a main character's face** — the one the part is about (in Stranger Things e.g. Joyce,
   Eleven, Mike, Hopper, the Demogorgon; in any other show, its leads / its monster). Never a wide or establishing shot
   first; the place is shown after the face. A minor extra is not a main character.
2. **The title's action is explained FIRST.** The title says something happens (a contradiction, an act, a mystery);
   the first sentence the narrator says is that action, in the title's own words, and why / how. Nothing comes before
   it — no setting the scene, no "it's a cold night in Hawkins", no backstory first; the context comes after, the
   explanation of the title never late. Title "That's Not Her Son" → line 0: "They pull a body from the quarry — but
   Joyce knows it's not her son." Title "She Broke The Door With Her Mind" → line 0 is Eleven breaking the door, and why.
   Keep line 0 short: said by ~4 s.
3. **Show what the title is about in the first 3 s.** Whatever the title is about (a monster, "no face", a body, a
   power), something of it is on screen by 3.0 s — strange, wrong, unsettling: a glimpse, a silhouette, a reflection,
   an insert, the clue. Never held for the end; the full reveal can come later, the first sign cannot.
Same events, nothing invented: pick a title whose action the part really contains, and a face and an image that are
really in it. Write them in plan.json: `title`, `open_face` (character id), `hook` (line 0 = the title's action
explained), `strange_3s` (what is shown by 3 s). The script copies `title` into `script.json` and `strange_3s` into
`show`; the build checks line 0 against the title and the frames of the first 3 s automatically.

## Drama boost (every short scored < 7)
A quiet part still has to stop the scroll. Re-plan it, without changing what happens or what it means:
1. **Open in media res** — the first line and shot are the most tense / surprising moment of this part (still a face
   close-up, and it must be the title's action — Winning opener); then go back to
   its start and tell it up to that moment again, in full.
2. **Stakes out loud** — what can be lost, who is in danger, what someone is hiding; a ticking clock if the scene has one.
3. **Sharper writing** — short punches, contrast ("He smiles. He's lying."), one rhetorical question at the turn, the
   strongest character line of the part as a mimed punch, higher `emotion`, suspense gaps before reveals.
4. **Stronger picture and sound** — more close-ups, faster cuts, FX on the peaks, a darker/bigger music mood, a silence
   drop before the key word (SHOTS.md → "Boosted shorts").
5. **Harder ending** — cut on the open question or the first second of the next part's peak.
6. **Catchier title** (POSTING.md).
Allowed: reorder inside the short, reframe, emphasise, cut. **Not allowed:** inventing events, lines, motives or
outcomes, or spoiling the next short's twist. Re-score honestly after the boost (target ≥ 7); if it still can't
reach 7, say why in `score_reason`.

plan.json:
```json
{"series": "…", "label": "S01E01", "shorts": [
  {"n": 1, "title": "working title", "covers": ["00:00–03:40", "05:10–06:00"], "beats": ["B01", "B02", "B04"],
   "characters": ["mike", "will"], "mood": "mystery", "est_seconds": 75, "why_long": "",
   "open_face": "joyce", "hook": "line 0 = the title's action, explained",
   "strange_3s": "what strange thing is seen by 3 s", "ending": "cliffhanger idea", "score": 8, "score_reason": "…",
   "boost": null}]}
```
A boosted short: `"boost": {"score_before": 5, "open": "the peak it opens on (episode time)", "changes": "stakes line,
mimed punch, silence drop, harder cliffhanger"}` and `score` is the score after the boost.

## Viral score (1–10, the same rubric for plan and .txt)
- 9–10: an unmissable hook + a twist or huge emotional/comedic payoff; people will comment and share.
- 7–8: strong hook and a clear conflict or payoff; good part-2 pull.
- 5–6: solid story beat, needed for the series, but no standout moment.
- 3–4: mostly setup or quiet; kept because the story needs it.
- 1–2: only kept for continuity.
Give one honest sentence of reason. Don't inflate: a series needs its 5s too.
