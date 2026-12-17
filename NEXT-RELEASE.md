# Next release: v1.5.62 (draft)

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

Driver cams with vMix or OBS on a different PC from the overlay: no Windows port forward is needed any more. On the
Race tab's Driver cams box, tick "Room is used with encryption off", and have the drivers join with the link it shows
(your room's link with &password=false on the end). Use the same link for any VDO.Ninja input of your own. Pasting a
link that already has &password=false ticks the box by itself. Producers whose overlay page is opened as localhost
don't need to change anything.
