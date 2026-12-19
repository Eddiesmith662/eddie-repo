# Next release: v1.5.65 (draft)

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

Ticker with a small field: the ticker now stays as tall as its "Rows shown" setting (20 by default), with empty rows
under the cars. Before, with 5 to 10 cars it was so short that Telemetry, which rises over the bottom of the ticker,
covered the whole field. For a shorter ticker, lower "Rows shown" on the Race tab.
