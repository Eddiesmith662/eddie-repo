# Next release: v1.5.61 (draft)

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

Driver cams (Race tab): the drivers' webcams from your VDO.Ninja room, on the overlay. Paste the link the drivers join
with. "Show room" puts everyone up as a grid; the small box shows one driver with position, number and name, picked
from a list or following iRacing's camera. The overlay finds each driver's car by the name they typed in the room
(their iRacing name works best) or a car number in it, and you can set one by hand. No sound, and nothing comes on
until you press Show. The room is kept per series. The overlay page must be open on the overlay's own PC as
http://localhost:8765/overlay; place and size the small box on the Layout tab.
