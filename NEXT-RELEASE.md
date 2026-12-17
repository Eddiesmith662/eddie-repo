# Next release: v1.5.64 (draft)

The release notes for the next overlay release, built up as changes land. Producers see the notes in the black window
when the update is offered (the first 25 lines), so each change gets one short paragraph in plain words: what's
different for a producer or a steward, and what to do, if anything.

How it works (CLAUDE.md, "Three chats, one repo"):
- Any chat that pushes a change producers or stewards will notice adds its paragraph under "Notes" in the same commit.
  Changes nobody sees (tests, refactors, the GLR site, which deploys on its own) don't go here.
- The overlay chat tidies the notes before a release, checks them against `git log` since the last tag, publishes the
  GitHub release with them when Eddie says to release, and then empties this file for the next version (with the
  VERSION bump).

## Notes

Driver cam as its own input: http://localhost:8765/drivercam (or the overlay PC's address) is the small box's driver
with nothing around it: just the camera, see-through when that driver has none. Add it as a browser input in vMix or
OBS to size it and cut to it yourself. It shows the driver picked on the Race tab's Driver cams box, or follows
iRacing's camera when Follow is ticked, and is always loaded whether or not the small box is on. No sound.
