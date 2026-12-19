# GLR HUB driver onboarding: the plan

Written Dec 18, 2026, and approved by Eddie that day.

**Where it stands:** step 1 (the bot, its settings, each series' Discord role) is live. Step 2 (registering on the first sign-in)
is live, with registration switched off until Eddie opens it on Settings. Step 3 (series signups) is live. Step 4 (the
catch-up lists) is built.

## The idea

Today a new driver in the GLR Discord fills out a Google form, makes an Xtreme Scoring account, then clicks a button
that gives the Verified role. Nothing checks that the first two steps were done. 68 members are stuck Unverified, and
anyone can click the button without registering.

The new way: a driver signs in to GLR HUB with Discord, registers once on the site, and picks their series there. The
site gives the Verified role and the series roles in Discord by itself. #onboarding then needs one link:
"Register at glrhub.app".

## What was decided

| Question | Answer |
| --- | --- |
| When is Verified given | As soon as registration is finished |
| Series role | After the Series Director approves the signup |
| Between seasons | Drivers keep the series role, for now |
| Pit Crew | A Discord role the site checks at signup |
| Military or First Responder | Information only; the GLR Warrior role stays manual |
| Email | Not asked |
| Xtreme Scoring | Not asked: GLR HUB replaces it |
| Manufacturer (Chevrolet, Ford, Toyota) | Not asked |
| Registering | Once, for good; each season only the series sign up |
| Where registering happens | On the first sign-in: the Register page took over the old "Which driver are you?" question (Dec 19, 2026) |
| Who registers | Everyone who signs in. Three choices: "I've raced in GLR" (pick yourself), "I'm new to GLR" (iRacing ID), "I don't race" |
| People who don't race | Get Verified too, and are asked the military question too |
| Joining a series | Any time while signups are open, including mid-season |
| Signups for a new season | Closed until a Series Director opens them; closed by the director, or by the site when the season is over |
| "Season is over" | The last race on the season's schedule has official results |

## What the site already has

- Sign in with Discord, the same one protests use.
- "Which driver are you": a signed-in person picks their iRacing driver, with an Admin check if someone else already
  claimed it.
- Driver info: bio, team, sponsor, hometown.
- Series signups and car numbers: one page lists every series taking signups, and every signup waits for the Series
  Director's approval.

## What's missing

- A Discord bot. Today the site can only read a person's roles, using their own sign-in. It can't give or take a role.
- A registration form with the questions the Google form asks.
- Which Discord role belongs to which series.

## What would be built, in four steps

Each step works on its own, so step 1 can go live and be tested before any driver sees a change.

### Step 1: the bot and its settings

No driver sees anything yet.

- Settings gets boxes for the Verified, Unverified and Pit Crew role IDs.
- Each series' Edit series page gets a box for its Discord role ID and a "Needs Pit Crew membership" tick box.
- A Test button says, role by role, whether the bot can give it.

### Step 2: registration

- The Register page, shown on the first sign-in: who you are (pick yourself from the drivers who've raced, or type your
  iRacing ID if you're new, or "I don't race"), your name, and
  with the branch.
- Finishing it gives Verified and takes off Unverified.
- The military answer is private to Admins, with a to-do list of "said yes, no GLR Warrior role yet". The GLR Warrior
  role is still given by hand.

### Step 3: series signups

- Full time or part time is added to a signup.
- Each series can ask one extra question with a list of answers, set by its Series Director. That covers the Sports Car
  class and car list. The oval manufacturer question (Chevrolet, Ford, Toyota) is not asked: Eddie dropped it on
  Dec 18, 2026.
- A Pit Crew series refuses a signup from someone without the Pit Crew role, with a link to
  goatlockerracing.org/pit-crew.
- Approving a signup gives the series role. Declining or releasing takes it off.
- Signups close by themselves when the season's last scheduled race is official. A series with no schedule on the site
  stays open until its director closes it.

### Step 4: catching up

- An Admin list of who is registered and who isn't.
- For each Series Director, a list of last season's drivers who didn't sign up again, to clear by hand.

## Rules the site would follow

- It never gives GLR Warrior or any staff role. The bot's role sits below them in Discord, so it can't.
- It never takes a role away in a sweep. A role only comes off when a director declines, releases or clears a driver.
- Drivers who registered the old way keep Verified and their series roles.
- If Discord is down or a role can't be given, the site retries and tells an Admin.
- Every role given or taken is written to History.
- The bot has one permission, Manage Roles, and nothing else. Its password lives only in Cloudflare.

## What Eddie does, once, when step 1 is ready

These will be given one at a time. Claude never sees the bot's password.

1. Add a bot to the Discord app the site already uses for sign-in.
2. Invite it to the GLR server with one permission: Manage Roles.
3. Drag its role to just above Verified and the series roles, below GLR Warrior and the staff roles.
4. Paste the bot's password into Cloudflare as a secret.
5. Paste the role IDs into Settings and each series' Edit page.

## How the Google form maps onto the site

| On the form | On the site today | What it would take |
| --- | --- | --- |
| Name | The driver's iRacing name | Already there |
| iRacing Customer ID | "Which driver are you" | Already there for drivers who've raced; a new driver types their ID |
| Email address | Not kept | Dropped: not needed |
| Military or First Responder, yes or no | Not kept | New, on the Register page |
| Branch | Not kept | New, on the Register page |
| Series you want, each Full Time or Part Time | Series signups, with no full or part time | Add full time / part time to a signup |
| Sports Car: which class and car | Not asked | The series' extra question |
| NASCAR / ARCA ovals: Chevrolet, Ford or Toyota | Not asked | Dropped: not needed |

## Things assumed, to be confirmed

- **Xtreme Scoring:** dropped (Eddie, Dec 18, 2026). GLR HUB replaces it, so the Register page doesn't mention it.
- **New drivers with no races yet** type their iRacing ID, and the site can't confirm it with iRacing.
- **Indy NXT** isn't on the site, so it can't be signed up for there until it's added. **Gen 4** is on the site and
  would be included.
- **#series-selection** in Discord gets retired once step 3 is live, so Discord and the site can't disagree.
- **Pit Crew membership running out mid-season:** the site checks only at signup. It would flag it for the Series
  Director and not remove anyone.
- **The form triggers the iRacing league invite today.** The series' entry list on the site (with iRacing IDs) takes
  over that job for Series Directors.

## Still to settle later

- Whether drivers keep the series role between seasons for good. The answer today is "keep it for now".
