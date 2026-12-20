# Signups dry run on the live site

A half-hour test of registering, signing up and Discord roles with a throwaway series, before real drivers use it.
Written Dec 19, 2026; changed Dec 20 for one person with two Discord accounts. Tick the boxes as you go and note
anything odd at the bottom.

**Why on the live site:** the parts never proven are the real ones: Discord actually giving and taking roles, and the
pages as a driver sees them. A test copy on the PC can't show either.

## What you need

- **Main PC:** signed in to glrhub.app as Eddie (Overlord). Here you play the Series Director.
- **Laptop:** a browser where Discord is signed in as the **second account**. Here you play the driver. That account
  must be in the GLR Discord server and have no Admin, Series Director, Race Control or Producer role. Best if it has
  never signed in to glrhub.app.
- **The results file:** `dry-run-results.json` on the main PC's Desktop (it's in OneDrive, so the laptop has it too).
  One made-up race, Nov 14, 2026, with six made-up drivers:

  | Driver | Car number | iRacing ID (made up) |
  | --- | --- | --- |
  | Test Driver 1 | 11 | 99900001 |
  | Test Driver 2 | 22 | 99900002 |
  | Test Driver 3 | 33 | 99900003 |
  | Test Driver 4 | 44 | 99900004 |
  | Test Driver 5 | 55 | 99900005 |
  | Test Driver 6 | 66 | 99900006 |

  The file is for league ID **990001**, season "Test Season 1". Nothing on the live site used these numbers on Dec 20.
- Discord open with the member list showing, to watch the second account's roles.

## Before you start

- For about half an hour "TEST - ignore" shows on the home page and **Sign up** shows in everyone's menu. The series
  can't be hidden for the test: a hidden series is left off Sign up for everyone but Admins and its directors.

## Part 1: set up (main PC, about 10 minutes)

- [ ] **Discord:** make a role "Test Series Driver". Put it below the GLR HUB bot's role.
- [ ] **Add series** (button under the Series List): league ID **990001**, short name **TEST - ignore**, web address
      **test-ignore**.
- [ ] **Edit series:** pick "Test Series Driver" as the drivers' role. Leave "Needs Pit Crew membership" off.
- [ ] **Settings › Test the bot:** the new role is listed as one the bot can give.
- [ ] **Upload results:** choose `dry-run-results.json`. The series' Results tab shows Test Oval, won by Test Driver 1.
- [ ] **Rules tab › Next season:** add "Test Season 2".
- [ ] **Schedule tab:** pick "Test Season 2" in the season box and add two races, a few days and a week away.
- [ ] **Director tab › Signups and car numbers:** season name "Test Season 2"; keep-your-number week starts **now**;
      open to everyone **15 minutes from now** (Eastern). Press **Open signups**.
- [ ] Add a question for drivers, with two answers (for example "Car?" / "Car A" / "Car B").

## Part 2: a returning driver, in keep-your-number week (laptop, then main PC)

**Laptop (second account)**

- [ ] Open glrhub.app › **Sign in / Register** › sign in with Discord.
- [ ] The Register page appears by itself. Pick "I've raced in GLR", search "Test Driver" and pick **Test Driver 2**.
      Fill in the name and the military / first responder answer. *Discord: the account now has Verified (and loses
      Unverified, if that role is set).*
- [ ] **Sign up** in the menu: "TEST - ignore" is listed and offers to keep **22** with one tick.
- [ ] Pick Full time or Part time, answer the question, submit. It shows **Waiting**.

**Main PC (director)**

- [ ] Director tab: "Needs attention" shows 1 waiting.
- [ ] Signups and car numbers: **Approve** Test Driver 2. The row says "Discord role: Given".
      *Discord: the account has "Test Series Driver".*
- [ ] Drivers tab › pick "Test Season 2" in the season box: the entry list shows 22, Test Driver 2, Approved.
- [ ] **Change** the number to 23. *Discord: nothing changes.*
- [ ] **Release** the number. Test Driver 2 is off the entry list. *Discord: the test role comes off.*
- [ ] **Sign a driver up yourself:** iRacing ID 99900001 (Test Driver 1), number 11. Approved at once. This is the
      "someone else has that number" for part 3. (No Discord role: nobody is signed in as Test Driver 1.)

## Part 3: a new driver, once signups open to everyone (laptop, then main PC)

**Laptop (second account)**

- [ ] On the Register page (the "Not you?" link next to "You are: Test Driver 2", or glrhub.app/register), switch to
      "I'm new to GLR" and type a made-up iRacing ID: **99900099**. Save. *(Least-proven step: if the site won't
      switch, note what it said and carry on as Test Driver 2.)*
- [ ] **Sign up before the 15 minutes are up:** the test series is listed but can't be signed up for yet, and the page
      says when it opens.
- [ ] **After it opens:** tick the series and try number **11**. The page says it's taken. Pick a free one.
- [ ] Full time or Part time, answer the question, submit. It shows **Waiting**.
- [ ] Change the number while it's still Waiting. It works.

**Main PC (director)**

- [ ] **Decline** it with a reason. On the laptop, the driver sees the reason. *Discord: no test role.*
- [ ] Laptop: sign up again. Main PC: **Approve**. *Discord: the account has "Test Series Driver".*
- [ ] **Download as CSV:** it opens and has Number, Full or part time and Answer filled in.
- [ ] **History** shows signups opened, approved, declined, changed and released.

## Part 4: Pit Crew (optional, 5 minutes)

Works if the second account does **not** have the Pit Crew role.

- [ ] Main PC: Edit series › tick "Needs Pit Crew membership". Release the laptop's signup.
- [ ] Laptop: try to sign up again. The site refuses and points to goatlockerracing.org/pit-crew.

## Part 5: clean up (main PC)

- [ ] Signups and car numbers: **Close signups**. **Sign up** disappears from the menu (unless a real series is open).
- [ ] Edit series › **Delete this series** (type TEST - ignore). It's gone from the home page.
- [ ] Discord: delete the "Test Series Driver" role.
- [ ] Tell Claude it's done: a read-only look-up shows whether any made-up driver or the second account's
      registration is left behind.
- [ ] The second account stays Verified and registered. Take Verified off it in Discord by hand if you don't want that.

## Not covered by this run

- Two real people signing up at the same moment.
- Signups closing by themselves after the season's last race is official.
- A new iRacing season's first results file taking over the upcoming season.

The last two need real results files over time. The site's automated tests cover them.

## Notes from the run

-
