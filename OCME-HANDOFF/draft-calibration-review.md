# OBIN director calibration: CutLoopz review draft

**Decision rule:** Train OBIN to choose shots that tell a story, not to repeat a
setting, outfit, walk, or camera movement that happened to look good once.
Nothing here has been submitted for training. This is text only; the review
archive contains no footage, soundtrack, vocals, or artist photos.

## 1. Club cut: confidence shown through other people's behavior

**Source checked:** Zala QI, *I’m A Baddie* Club Cut, 60 seconds. Notes are based
on sampled frames and the original edit timeline. They do not certify foot
contact, frame-level lip sync or beat alignment.

| Approximate time | What to keep | Direction for a different story |
|---|---|---|
| 1.7s → 5.9s | Begin with a legible arrival, then switch to her turning beside the red booth. | Establish destination and screen direction once. The next camera follows a change of intention, not another entrance. |
| 8.5s | She is beside the booth with one hand near its back. The other character is in the same physical space. | Describe who initiates a greeting, who responds and what the lead does next. Review hands and distance if the shot involves contact. |
| 24.4s | A seated guest looks sideways while another guest stays occupied. The lead is not in the frame. | Pick one person for the reaction. Leave the rest of the crowd in their own activity. Cut back to a changed moment for the lead. |
| Around 28–30s | Rear-follow coverage gives the room depth and a different view of the lead. | Show where the lead is going from behind when the destination matters. Save readable face coverage for performance. |
| 42.6s and 50.8s | Close-ups vary the scale. A look over the shoulder reads differently from a forward approach. | Earn the close-up with a turn, eyeline, or reveal. In a singing shot, no other readable face or mirror image should compete. |

**What not to imitate:** Some booth/aisle returns are visually similar, even
in this stronger cut. The reaction and changes of scale are the exemplars; the
repeated approach is not. Premium looks come from specific practical details:
table lamps, red velvet, warm chandeliers, blue separation light, and
asynchronous people with reasons to be there.

## 2. Private jet: destination and physical progress

**Source checked:** *I’m A Baddie* 60-second First Edit. I inspected the
opening, rather than relying on the earlier planning notes.

| Approximate time | What to keep | Direction for a different story |
|---|---|---|
| 1–7s | Rear-follow ascent, railings as a frame, visible steps, the bag on her right, sunset outside and amber inside the doorway. | Reveal the goal in the composition. Lock prop hand, clothing, direction of travel and believable weight transfer. Start the ascent rather than posing below it. |
| 7–11s | The door gets closer as the climb resolves. Interior light takes over as she arrives, and she turns once at the threshold. | Treat arrival as the payoff. Let the light change because she crosses into a new space, not because every angle comes with a new palette. |
| ~11.7s | An abrupt change to a cabin two-shot. The change of position and prompt hand interaction make it a weaker continuity reference. | Show the first grounded step into the new room before switching to the greeting. One greeting, one response; reject a teleport or embrace before both people close the distance. |

**What not to imitate:** Do not regenerate the entire stair walk on every
angle, make the handbag jump hands, or try to show visible singing from the
rear just because the track has vocals.

## Practice cases and honest split

Both good references and the weak owner test use **the same song**. Keep the
whole Baddie song group out of fine-tuning and tuning-time validation, rather
than pretending the three edits are independent. Use the two good cuts to
define the style and the weak 15-second cut as a regression reference. In
addition, reserve other unrelated songs that nobody uses to guide the training
for a blind final comparison.

The JSONL in this folder contains four fully authored **draft** shot plans.
They apply the lessons to new settings without copying the source artist,
wardrobe, performances, song, or lyrics. They are not four benchmark results,
and their synthetic music cues are not real timestamps. To become training
examples, use real unrelated tracks, verify their cues, review or revise the
plans, and record training rights. Do not flip placeholder approval flags just
to get past export checks.

## What an exceptional result must prove

1. **Before rendering:** There is a clear destination, one new action per
   shot, and a payoff. The reverse or insert adds information. No consecutive
   replay of the same physical entry. If visible singing is planned, it has
   an audio-supported window and one readable lead face.
2. **Watch the rendered cut blind against current OBIN:** With the same music,
   identity and budget, score opening, action continuity, believable
   extras, camera motivation, lighting continuity and payoff (0–2 each).
   Use the same rubric and record timecodes for disagreement.
3. **Hard fail before delivery:** Wrong mouth moves in a singing shot; obvious
   lip offset on closures or sustained words; face or wardrobe drift; reset,
   teleport, collision or floating; altered soundtrack or a bad encode.
   Inspect on-device at normal speed and review suspect frames or syllables
   at reduced speed. A passing plan cannot stand in for a passing render.
4. **Adopt only on evidence:** The new director must improve the blind
   comparison without a critical regression, within the same budget.
   Review the worst cases, not just a highlight reel.

First next experiment: a 15-second unrelated track with **one purposeful
reaction, one physical continuation across a camera change, and one clean
solo vocal window**. Compare the locked baseline and the candidate; verify
sync with sound before scoring it. Paid rendering or cloud training does not
start until separately authorized.
