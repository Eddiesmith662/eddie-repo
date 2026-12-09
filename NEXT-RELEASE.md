# Next release: v1.5.58 (draft)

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

Stuck graphics: in vMix and OBS a graphic could stop partway through coming on or going off and stay that way until the input was refreshed (the Broadcast team graphic on Dec 7; the ticker, results board, Biggest movers and starting grid before it). Every graphic is now watched by one guard: a part left hidden after coming on is put on screen, and an animation that doesn't finish is finished. Each time it steps in, a line goes in the log, so a diagnostics zip shows which graphic and how. Nothing to do. If a graphic still sticks, Save diagnostics and send it.
