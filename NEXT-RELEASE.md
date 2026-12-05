# Next release: v1.5.57 (draft)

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

Race control: **Close pits** and **Open pits** buttons on the Session strip, beside Restarts. They send iRacing's own `!pitclose` and `!pitopen`, for closing the pit entrance by hand under green and opening it again, and each press is kept under Calls with who sent it. iRacing doesn't tell the program whether the pits are open, so the page doesn't show it.
