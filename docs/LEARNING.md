# How the taste model learns, and how it is kept honest

The aim: every decision the photographer makes should make the next suggestion
better, and the app should be able to prove that it has.

**What is learned from.** Each frame the photographer deals with becomes an example:
37 named measurements (focus, eyes, joy, closeness, laughter, each flaw, shot type, Claude's proposal,
position within its burst, Claude's read if there is one, tone and colour) and what
they did with it. Examples are kept across projects in `learning.json`.

**The model.** A linear model over those measurements, trained to rank the kept frame
above the others in its burst and to separate keepers from rejects. Linear on purpose:
it trains in milliseconds on the user's machine, needs hundreds of examples rather
than hundreds of thousands, and what it has learned can be read out in words
("you favour closeness between people; you forgive soft eyes").

**When it learns.** It is retrained from all stored examples every 25 decisions while
culling, when a project is opened (tuned to that kind of shoot), and when one is closed.
Retraining from scratch means a change of mind in an old project is learned too, and
nothing can drift into a stale state.

**How it is kept honest.**

1. *Held-back bursts.* One burst in five is never trained on. On those, the app counts
   how often the built-in rules, the learned model, and blends of the two ranked the
   kept frame above the one passed over.
2. *Earned trust.* The learned model's share in suggestions (0, 20, 40, 60 or 80%) is
   whichever does best on the held-back bursts. It stays at zero until there are at
   least 30 held-back comparisons and the gain is larger than chance would explain.
   If it stops helping, its share falls back by itself.
3. *Weighting by how a choice was made.* An accepted suggestion counts 0.3 (the
   suggestion may have caused it); a choice made by hand counts 1; a choice made with
   no suggestion shown counts 2; a frame merely passed over beside a pick counts 0.5.
   Overruling a suggestion is deliberately *not* weighted above agreeing with it by
   hand: a test showed that doing so teaches the model to be contrary and makes the
   rules look worse than they are.
4. *Unprompted bursts.* About one burst in ten is shown without any suggestion, so
   there is a steady supply of choices the app could not have influenced. Can be
   switched off.
5. *Recency.* Each older project counts 7% less than the one after it, and projects
   of a different kind of shoot count half, so the model follows a changing eye.
6. *Safety net.* The learned model can promote a flawed frame to "hidden gem" for
   someone who keeps such frames, but the Second look filter and the rule that a
   photographer's own decision always wins are untouched by it.

**The scorecard.** The self-check above answers "which frame of this burst". The scorecard
(`analysis/scorecard.ts`) answers what a cull is judged by, separately for Sift's suggestions
as shown, Claude's proposals through the connection, and the in-app Claude reads: of the
frames you kept, how many it said to keep (missed keepers); of the frames it said to keep,
how many you kept (wasted picks); and per burst, whether it kept something exactly when you
did. Only choices made by hand count; Sift's calls on unprompted bursts are shown apart.
It is kept per project in `learning.json` (`cards`), refreshed whenever the app relearns and
by re-estimating all projects.

**Eyes and focus.** Eye sharpness is measured on the largest picture the file holds, with
the eye band scaled to 160 px wide, and compared with the sharp eyes of faces of about the
same size (within a factor of 1.6), in the scene if there are eight such faces, else in the
shoot. A wide shot's small eyes are no longer held to a close-up's standard, and two camera
bodies with different preview sizes compare fairly. The face model's "blink" rises for a
downward glance too: where the lids are still apart (gap over eye width at least 0.1) and
the model reads the eyes as looking down, the frame is flagged *looking down* instead of
*closed eyes*. A glance costs less than shut eyes and is never a reject by itself; the
ledger and the taste model (`glance`, `eyesVsBest`) learn whether you keep them. Frames
imported before this have no full-size eye measure or lid gap: they use the older measure
and the face model alone until imported again.

**How many frames a moment earns** (`keepPerMoment` in `scoring.ts`). After each burst has
its best frame:

1. *A second keeper* is suggested where another clean frame of the burst scores within 8
   points and is a different picture (another emotion or gesture, a clearly broader or
   quieter expression, or a new framing). Not offered to someone who keeps two from fewer
   than one kept burst in ten.
2. *The same moment shot again*: where two bursts of one scene, within ten minutes, have
   keepers nearly identical in framing (10 of 64 bits), with the same people in the same
   places and the same emotion and gesture, the weaker one's keeper becomes an alternate.
3. *Your usual share*: once 60 bursts of other shoots are decided (the same kind of shoot
   if there are enough), only that share of the shoot's bursts gets a suggested keeper,
   strongest first; the rest keep their best frame as an alternate. Must-have chapters
   are always kept.

None of this suggests a reject: a moment that misses the cut stays visible as an
alternate, and Second look still lists moments nothing was kept from. The keep rate comes
from the scorecard's `keeping` count and leaves the shoot being scored out.

**Close calls compared side by side.** In Cull with Claude, *Compare close calls* sends
the undecided bursts Sift cannot settle (best two frames within 10 points, the rules and the
learned taste disagreeing, or a second keeper suggested) to Claude at preview size, up to
four frames each, and asks which one to keep and whether a second is a different picture
worth keeping. The chosen frame gains 8 points and a second 4, with Claude's reason shown;
the choice is a taste-model measurement (`claudeCompare`) and a row of the scorecard, so
its say is earned like everything else.

**Claude's proposals** are one of the measurements (`claudeProposal`: keep 1, reject -1,
unsure half). Accepted proposals and proposals made after the decision are zeroed in the
examples, since they cannot show whether Claude was right. Like everything else, the
proposal only gains say through the held-back check.

**What the photographer sees.** In the Workshop → Your eye: how many decisions
it has learned from, how often the rules alone agree with them, how often the blend
does, how much say the learned taste currently has, and its strongest tendencies in
words. In Cull, each frame shows a "Your taste" meter with the measurements that moved it.

**What happened after the cull** (`analysis/outcome.ts`). At hand-off Sift keeps what it
wrote to each sidecar. After the Lightroom edit (Metadata → Save Metadata to Files), *Learn
from my Lightroom edit* on the Hand off page reads the sidecars back: a pick rated 3 stars or
more, above what Sift wrote, is confirmed; a pick labelled Red is dropped; a reject rated or
labelled Green is rescued. Confirmed picks and frames in the story sequence count double
(unless the story holds nearly every pick); a drop or a rescue is learned as the decision, at
double weight, and the scorecard judges against it.

**Where a burst ends** (`grouping.ts`). Frames of one camera are one moment when their
fingerprints are at most 14 of 64 bits apart (and, if more than 8 s apart, show as many
people), or up to 24 bits apart when taken within 2 s at the same brightness with the same
people: a pan or zoom inside a burst. Every split and join made by hand is kept
(`knowledge.json`, `bursts`): that pair stays as the photographer left it on any regrouping,
and once there are 6 the thresholds are fitted to them, as close to the defaults as agrees
with them. Shown in Workshop, Your eye.

## Possible next steps

- *Learn from the client.* Import the list of images a client favourited or ordered in
  the gallery service, as a separate signal ("what the couple loved").
- *Per-profile taste.* With enough data, fit a small adjustment per culling profile, so
  "documentary" and "editorial" jobs each have their own learned lean.
- *Richer measurements* as they become available (key people, gaze, composition):
  each new measurement is one more named input, and `FEATURE_VERSION` makes sure old
  examples are not mixed with new ones.
- *A non-linear model* (small gradient-boosted trees) only when there are tens of
  thousands of examples and the linear model's held-back agreement has plateaued.
- *Calibration report*: a one-page export of the self-check per project, to see the
  trend over a season.


## Related behaviour added since

- **Why a frame was rejected** is learned as a direction in measurement space and told to Claude.
- **Claude's guidance** (starting weights worth 10, 25 or 50 decisions, forgiveness rules worth 4, 8
  or 16 frames) is tested on the same held-back decisions and set aside automatically if it makes
  the model worse. See [CONCEPT.md](CONCEPT.md).
- **Re-estimating** a culled project scores it again with everything known today, minus what it
  learned from that project, and reports how many of the photographer's calls it would now make.
