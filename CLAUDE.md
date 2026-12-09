# VSPEED overlay: notes for Claude

The broadcast overlay is the Python program at the root plus `static/`. `glr/` (league site) and `relay/` (announcer
relay) are separate pieces with their own rules: leave them alone unless the task is about them.

Read the plan doc before building anything: https://claude.ai/artifact/DFgAXMU5VZzYJ5SLFK92UU (a Claude Doc: read it
with the docs tools, not a web fetch). Its Principles, Decisions and "How Eddie works" sections apply here. Say the plan
before building, batch changes, and ask before adding anything that wasn't requested.

The latest handoff note (`HANDOFF-*.md`) says what was done most recently and what's still open.

## Three chats, one repo

Three Claude chats work on this repo at once, all on `main`. Each owns one piece:

| Chat | Owns | Its folder on the producer's PC |
| --- | --- | --- |
| Overlay | the root Python program and `static/` (all but the race control files), `tests/`, releases | `C:\vspeed-overlay`: the producer's real install, with `data\` and iRacing |
| Race control | `racecontrol.py`, `simchat.py`, `static/racecontrol.html`, `start-race-control.bat`, and the race control parts of `server.py` | `C:\vspeed-racecontrol` |
| GLR site | `glr/` | `C:\vspeed-glr` |

- **One folder per chat.** Since Dec 5, 2026 all three chats are Claude Code sessions on the producer's PC, each in
  its own clone of the repo (the table above), on `main`. Work only in your own folder: never edit, test or commit in
  another chat's folder, so one chat's unfinished changes can't reach another's tests or commits. Only
  `C:\vspeed-overlay` has the producer's `data\`; the other two clones have none. The chats meet only on GitHub.
- **Stay in your piece.** A change mostly in another chat's piece is that chat's job: say so and stop. A job that
  touches two pieces goes to the chat for the side that changes most (plan doc). Shared files (`server.py`, `README.md`,
  `CLAUDE.md`, `datafiles.py`, `tests/support.py`): change only what the task needs, and say in the commit message what
  you changed there.
- **Pull first.** Start every task with `git pull --rebase origin main`; another chat may have pushed since.
- **Push small, push soon.** When a task is done, the tests pass and the user agrees, `git pull --rebase` again, run the
  tests again, then push. Work left unpushed is invisible to the other chats. If the rebase conflicts, stop and tell the
  user; never force-push, and never undo another chat's commit.
- **Releases come only from the overlay chat.** Race control ships inside overlay releases: the race control chat says
  when a change is ready, and the overlay chat checks it (tests, demo, live where it matters) and writes the release
  notes. The overlay chat publishes the release itself, and only when Eddie says to release (since v1.5.56, Dec 5,
  2026): never because the notes file has something in it. Then it bumps VERSION. The GLR site needs no release: a
  push to `main` deploys it.
- **Release notes go in `NEXT-RELEASE.md`.** A change producers or stewards will notice adds its short paragraph there
  in the same commit (how: the top of that file). The overlay chat tidies them for the release and empties the file
  after publishing.
- **Testing never touches the producer's running overlay.** The real overlay may be running on 8765 (race control on
  8766) at any time. Test copies use other ports (e.g. 8821), with their own data folder, and check first that nothing
  answers there. Never send requests to 8765 or 8766. (Nov 6: a test request on 8765 changed the live ticker.)
- **Shared memory is in the repo and the plan doc, not in a chat.** Decisions and what's built go in the plan doc;
  working rules go here; a handoff note for the next session is committed as `HANDOFF-<date>.md`.

## Tests

- Run them before and after every change: `run-tests.bat`, or
  `"%LOCALAPPDATA%\VSPEED\python-3.13.16+20261013\python.exe" -m unittest discover -s tests -t tests` (about 7 s).
- They use a throwaway data folder (`VSPEED_DATA`, set by `tests/support.py`). Never point a test at the real `data/`
  folder: it holds the producer's settings, standings, series and results.
- `tests/test_replay.py` replays recorded races (`tests/fixtures/*.jsonl.gz`, black boxes from diagnostics zips) through
  the real code. If a change alters what the overlay shows, print and read the golden differences first; only then save
  new golden files with `python tests\replay.py --update`, and say in the reply what changed and why.
- A bug found on race night: add its black box as a fixture (README, "Tests") and a failing test before fixing it.
- Test data uses made-up drivers. No real driver names in the repo.

## Code conventions

- Save data files with `datafiles.write_json` / `write_text` (temp file + swap, retries OneDrive locks) and read them
  with `datafiles.load_json` (keeps damaged files aside, falls back to `.bak`). Never `open(path, "w")` on a data file.
- Anything that can fail on race night must never stop the telemetry loop: wrap it and log with `diag.error`.
- Nothing goes on air by itself: new graphics wait for a button press in the control panel.
- Graphics that stick in vMix or OBS: `static/animguard.js` watches every animation on the overlay page and the
  standings / race info / team page, puts a part left hidden back on screen, finishes an animation that stalls, and
  logs it. Don't add another check for one graphic: if one still sticks, read the guard's log line in the diagnostics
  zip and fix the guard. (Dec 7, 2026: Eddie asked for one overlay-wide fix in place of a patch per graphic.)
- Comments and messages are written for producers and maintainers in plain words, with the real race that showed a
  problem (track, date) where there is one.

## Working here

- On the producer's PC the overlay is a git checkout of the repo (GitHub: Eddiesmith662/eddie-repo) at
  `C:\vspeed-overlay`, on `main`. Git is at `C:\Program Files\Git\cmd\git.exe` (not on the tools' PATH: call it by that
  path). Pushing follows "Three chats, one repo" above. Other producers' installs are plain copies, kept up to date by
  the updater from published releases.
- Don't accept the start-up update in a git checkout: it replaces program files outside git (the replaced ones go to
  `data/backup/`). Use `git pull` instead.
- Before big changes, make a dated copy of the whole folder next to it.
- Don't run the overlay against the real `data/` folder to test: copy the program into the scratchpad with its own
  `data/`, or set `VSPEED_DATA`.
- Releases, when Eddie says "release it": pull, run the tests, tidy the notes in `NEXT-RELEASE.md` and show them in
  the reply, then publish with GitHub's tool (signed in on this PC as Eddie; not on PATH):
  `"C:\Program Files\GitHub CLI\gh.exe" release create vX.Y.Z -R Eddiesmith662/eddie-repo --target <the commit on main> --title vX.Y.Z --notes-file <the notes> --latest`.
  The tagged commit's VERSION must be X.Y.Z, and the release needs its notes: producers see them when the update is
  offered. Check `releases/latest` shows the new tag, then bump VERSION, empty the notes file and push.
