# OBIN: music videos and short films

The existing CutLoopz Premiere Quality Correction build is the base. This
is a full installation archive, not a patch. It preserves the existing
providers, prices, payment verification, worker lock, Cinema, retention,
accounts, owner production and social sharing.

## Choose what OBIN is directing

**Music video.** The existing OBIN Recommended, Performance, Storytelling and
Performance & Storytelling choices remain. Planning responds to vocal activity,
energy and musical accents. Visible singing is reserved for the current
audio-driven LTX route, not MiniMax narrative footage. When performance is
explicitly required, the planner holds an order for review rather than submitting
a plan with no viable singing shot. The optional cloud model cannot drop a
required singing window. This stops video provider charges on a held order;
authorized checkout is unchanged and a held paid order needs operator resolution.
This does not certify rendered lip synchronization.

**Short Film (Soundtracked).** In Studio → Choose Your Production → Production
Style, choose Short Film. The owner test page has the same option. Upload a
score or soundtrack and visual references. OBIN plans an objective, visible
resistance, a decision and a payoff. For the shortest runtimes it combines
middle beats. Cuts follow dramatic action rather than the beat grid. Camera size
and angle vary while wardrobe, prop placement, screen direction and starting
positions carry forward. Shot roles persist in the job ledger and appear in
the owner shot list. Existing five-second scene sizes and paid durations still
apply (10 seconds to six minutes). This is a soundtracked visual short, not
dialogue generation or screenplay import. It never plans singing or uses LTX.

Optional prompt example for the cinematic direction box:

    Setting: a rainy station waiting room.
    Goal: return the borrowed ring.
    Prop: one silver ring.
    Obstacle: its owner walks past without seeing it.
    Choice: leave the ring on the empty seat.
    Ending: its owner sees the ring after the lead is gone.

Add “solo” or “locked-off camera” when you want those constraints. Use owned
wardrobe references for deliberate changes. Free-form notes still reach the
shot prompts; these labeled lines specifically control the treatment. The film
planner runs locally without a cloud director call.

## What this release does not claim

Plan and pipeline tests do not prove the looks, natural movement, or lip-sync
accuracy of real render outputs. The Sync Pro vs MuseTalk comparison and
artist approval remain required before changing the live singing finisher.
No live settings, accounts, deployments, model weights, budget levels or paid
provider orders were changed. No new runtime dependencies or environment
variables are required. MiniMax remains available for cinematic picture.

## Installation

Use existing Render configuration and private disk, Node 22 (22.13+),
FFmpeg and ffprobe. Install with npm ci, run npm run test:premiere and
npm run test:cinematic, then npm start on staging. Keep the existing private
storage and server secrets; they are not in the archive. Verify Short Film
in Studio and Owner Production Test. Do not approve a paid render merely
to test the form.

## Verified on the extracted release

Clean npm install on Node 22.23.5; 20/20 Premiere and 27/27 cinematic tests.
Local HTTP exercised the real Studio page and short-film customer quote at
unchanged pricing. The planner and job ledger exercised stored dramatic
phases, unchanged soundtrack treatment, and rejection of singing routes on a
film. A separate test verified a hybrid music-video plan with a solo LTX scene
and held a no-vocal performance plan before provider dispatch. Provider
network integrations in these tests use fixtures. No movie was rendered.
