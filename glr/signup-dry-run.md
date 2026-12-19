# Signups dry run on the live site

A half-hour test of registering, signing up and Discord roles with a throwaway series, before real drivers use it.
Written Dec 19, 2026. Tick the boxes as you go and note anything odd at the bottom.

**Why on the live site:** the parts never proven are the real ones: Discord actually giving and taking roles, and real
people finding their way through the pages. A test copy on the PC can't show either.

## Who

- **Eddie:** Overlord, plays the Series Director.
- **Helper A, returning:** an ordinary driver (not an Admin or director) who has raced in GLR.
- **Helper B, new:** someone the site has never seen: new to GLR, or an account that has never signed in to glrhub.app.

Everyone on a Discord call, with Discord's member list open so roles can be watched.

## Before you start

- For about half an hour "TEST - ignore" shows on the home page and **Sign up** shows in everyone's menu. The series
  can't be hidden for the test: a hidden series is left off Sign up for everyone but Admins and its directors.
- The made-up results file puts one race on Helper A's driver page until the series is deleted.
- Have Helper A's iRacing Customer ID and usual car number ready (for the results file).

## Part 1: set up (Eddie, about 10 minutes)

- [ ] **Discord:** make a role "Test Series Driver". Put it below the GLR HUB bot's role.
- [ ] **Add series** (button under the Series List): a made-up league ID (one no real league uses), short name
      "TEST - ignore", any web address like `test-ignore`.
- [ ] **Edit series:** pick "Test Series Driver" as the drivers' role. Leave "Needs Pit Crew membership" off for now.
- [ ] **Settings › Test the bot:** the new role is listed as one the bot can give.
- [ ] **Upload results:** the made-up results file (Claude makes it: made-up drivers plus Helper A's iRacing ID and
      number). The series now has a season with one race.
- [ ] **Rules tab › Next season:** add "Test Season 2".
- [ ] **Schedule tab:** pick "Test Season 2" in the season box and add two races, a few days and a week away.
- [ ] **Director tab › Signups and car numbers:** season name "Test Season 2"; keep-your-number week starts **now**;
      open to everyone **10 minutes from now** (Eastern). Press **Open signups**.
- [ ] Add a question for drivers, with two answers (for example "Car?" / "Car A" / "Car B").

## Part 2: keep-your-number week (first 10 minutes)

**Helper A (returning)**

- [ ] Open glrhub.app › **Sign in / Register** › sign in with Discord.
- [ ] If never registered: the Register page appears. Pick "I've raced in GLR", find yourself, fill in the rest.
      *Check in Discord: Verified is on.*
- [ ] **Sign up** in the menu: "TEST - ignore" is listed and offers to keep last season's number with one tick.
- [ ] Pick Full time or Part time, answer the question, submit. It shows **Waiting**.

**Helper B (new)**

- [ ] Open glrhub.app › **Sign in / Register** › sign in with Discord. The Register page appears by itself.
- [ ] Pick "I'm new to GLR", type the iRacing Customer ID, fill in the rest.
      *Check in Discord: Verified is on (and Unverified is off, if that role is set).*
- [ ] **Sign up:** the test series is there but can't be signed up for yet. The page says when it opens.

**Eddie (director)**

- [ ] Director tab: "Needs attention" shows 1 waiting.
- [ ] Signups and car numbers: **Approve** Helper A. *Check in Discord: Helper A has "Test Series Driver".*
- [ ] The row says "Discord role: Given".
- [ ] Drivers tab › pick "Test Season 2" in the season box: the entry list shows Helper A, Approved.

## Part 3: open to everyone (after the 10 minutes)

**Helper B**

- [ ] **Sign up:** tick the series. Try Helper A's number: the page says it's taken. Pick a free one.
- [ ] Full time or Part time, answer the question, submit. It shows **Waiting**.
- [ ] Change the number while it's still Waiting. It works.

**Eddie**

- [ ] **Decline** Helper B with a reason. Helper B sees the reason. *Discord: no test role on Helper B.*
- [ ] Helper B signs up again; **Approve**. *Discord: Helper B has "Test Series Driver".*
- [ ] **Change** Helper B's number. *Discord: nothing changes.*
- [ ] **Release** Helper A's number. Helper A is off the entry list. *Discord: the test role comes off Helper A.*
- [ ] **Sign a driver up yourself:** Helper A's iRacing ID and a number. Approved at once. *Discord: the role is back.*
- [ ] **Download as CSV:** it opens and has Number, Full or part time and Answer filled in.
- [ ] History shows the signups being opened, approved, declined and released.

## Part 4: Pit Crew (optional, 5 minutes)

Needs a helper who does **not** have the Pit Crew role.

- [ ] Eddie: Edit series › tick "Needs Pit Crew membership".
- [ ] Eddie: release that helper's signup. The helper tries to sign up again: the site refuses and points to
      goatlockerracing.org/pit-crew.
- [ ] A helper who has Pit Crew can still sign up.

## Part 5: clean up (Eddie)

- [ ] Signups and car numbers: **Close signups**. **Sign up** disappears from the menu (unless a real series is open).
- [ ] Edit series › **Delete this series** (type its short name). It's gone from the home page, and Helper A's driver
      page no longer has the test race.
- [ ] Discord: delete the "Test Series Driver" role.
- [ ] Both helpers keep Verified and stay registered. That's real and correct: they won't be asked again.

## Not covered by this run

- Signups closing by themselves after the season's last race is official.
- A new iRacing season's first results file taking over the upcoming season.

Both need real results files over time. The site's automated tests cover them.

## Notes from the run

-
