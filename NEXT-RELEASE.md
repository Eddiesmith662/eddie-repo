# Next release: v1.5.55 (draft)

The release notes for the next overlay release, built up as changes land. Producers see the notes in the black window
when the update is offered (the first 25 lines), so each change gets one short paragraph in plain words: what's
different for a producer or a steward, and what to do, if anything.

How it works (CLAUDE.md, "Three chats, one repo"):
- Any chat that pushes a change producers or stewards will notice adds its paragraph under "Notes" in the same commit.
  Changes nobody sees (tests, refactors, the GLR site, which deploys on its own) don't go here.
- The overlay chat tidies the notes before a release, checks them against `git log` since the last tag, gives them to
  Eddie to paste into the GitHub release, and after it's published empties this file for the next version (with the
  VERSION bump).

## Notes

League site sign-in: the overlay could be signed out by the site at start-up and still open, so a race's results were saved but not sent, with no way to sign in again short of a restart (seen Nov 30). The overlay now asks the site one thing at a time, and the Setup tab's League site box has its own **Sign in with Discord** button whenever this PC isn't signed in. Results that were waiting go by themselves once you're signed in.

Race control map: at Suzuka the cars went round the map at double speed and then came back the other way (seen Dec 3, in qualifying). iRacing draws that track, and some others on our list, differently from the rest, and the map misread the drawing. Fixed for Suzuka and the others drawn that way: Spa, Monza Grand Prix, Watkins Glen Boot, VIR Full and Grand, Sebring International, Hungaroring and Pocono East. Nothing to do.

Race control map: cars ran the wrong way round at Kentucky (both ovals) and on the Kansas road course. Fixed. The map is also now certain of the direction at Kansas' infield road course, the Chicago street course, Lucas Oil Speedway and Coronado, where it was only right by luck. Still wrong: Monza's three Combined layouts (road course plus oval), where the cars aren't on the track.
