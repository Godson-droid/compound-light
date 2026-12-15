# Validation survey deploy and sharing guide

Honest state, 15 December 2026: the survey is built and ready to share.
Zero responses exist. No interviews have happened and none are claimed
anywhere. The validation deduction in the submission stays until real
answers land and are scored against the rubric fixed before responses in
[validation-survey-pack.md](validation-survey-pack.md#scoring-rubric-fixed-before-responses).

## What was built

- `web/survey.html` is one standalone file. No backend, no account, no
  tracking, no external fonts or scripts. It works from any static host
  and even opened straight from a phone file manager.
- Three branches from one role question: Resident, Manager or estate
  executive, Generator service or inverter installer. Questions match
  the survey pack, plus a willingness to pay band question for managers
  that tests the pricing in market-pricing-gtm.md.
- Consent comes first, in the pack wording. No name is ever asked.
- Answers become one WhatsApp message the respondent sends themselves.
  The page shows the exact message in a preview before sending, offers
  copy to clipboard as the alternative, and saves a draft on the phone
  only, in localStorage, with a clear draft button.
- The manager branch asks for top three headaches before any dispute
  question, so levy disputes or late collection can still be named
  unprompted, exactly as the scoring rubric requires.
- `docs/survey-google-forms.tsv` and `docs/survey-google-forms.csv` hold
  all 37 rows (sections, order, question, type, required, options, help
  text, branching) for a Google Forms build.
  `docs/survey-tally-typeform-copy.md` holds paste ready copy for Tally
  or Typeform with the same questions and logic.

## Privacy, stated plainly

Anonymous here means no name and no email are collected. WhatsApp itself
shows the sender number to whoever receives the message, and the page
says so before the send button, with copy answers offered for anyone who
would rather not share their number. The optional pilot news number is
blank by default. Names and phone numbers stay out of the repo and out
of submission copy, per the recording template in the survey pack.

Responses land on the WhatsApp number set in one line near the top of
the script in web/survey.html, currently Godson's number from his
profile. Confirm that is the number that should receive responses
before sharing publicly. Change that one line to move responses to a
different number. A `?wa=` link parameter overrides it for testing.

## Deploy, exact steps

Nothing has been uploaded or published. Pick one route.

### Route A, rides along with the existing app deploy, no new host

The server now serves the survey at `/survey` and `/survey.html`
alongside the judge page. On the next deploy of the existing bundle to
Render or the Hugging Face Space, following deploy/README-DEPLOY.md,
the survey is live at the same host, for example
`https://compound-light.onrender.com/survey.html`. Verify by opening
that address on a phone, filling one test answer, and checking the
WhatsApp preview. Delete the test message instead of sending it, or
send it to yourself and mark it test in the log. Do not count it.

### Route B, standalone static page, fastest, no card

1. Make a folder named survey-site and copy web/survey.html into it
   renamed to index.html.
2. Open app.netlify.com/drop in a browser, drag the folder in. No
   account is needed for the first deploy, and the page gets a public
   address at once. Claim the site with a free account if the address
   must survive.
3. Open the address on a phone, run one test fill, check the preview.
4. Share that address with a ref tag per channel, for example
   `https://your-address.netlify.app/?ref=status` for WhatsApp status
   and `?ref=group` for groups. The tag rides inside the response
   message so channels can be compared without identifying anyone.

GitHub Pages works the same way: put the renamed index.html in a public
repo, then Settings, Pages, deploy from the main branch root. The page
is a single file, so any static host, including the existing GitHub
Pages pattern used for other builds, serves it unchanged.

### Route C, Google Forms instead

Google Forms has no native question import, so the TSV and CSV are the
build sheet, not a one click import. Either create the form by hand from
the 37 rows, about ten minutes, using sections for the three branches
and go to section logic on the role question, or run an Apps Script
that reads the TSV rows and creates the items. Settings that matter:
do not collect email addresses, do not require sign in, show progress
bar, confirmation message with the thank you copy from
survey-tally-typeform-copy.md. Tally is the easier hosted route if a
backend is ever wanted, since its free plan covers logic and responses
at the time of writing.

## How Godson shares it

Targets from the survey pack, in order: 5 facility managers or estate
association executives who collect a levy today, 10 residents in levy
compounds mixed heavy, light and frequent traveller, 2 generator
service firms or inverter installers. Recruit through estate WhatsApp
groups, facility management firms in Lekki, Ajah, Ikeja and Surulere,
and generator service shops. Offer nothing except a summary of
findings. No payment, no prize, so answers are not bought.

WhatsApp status copy, paste with the survey link and ref=status:

> Quick one. Same generator levy whether you travelled all month or ran
> two ACs every night, fair or not? I am researching how compounds share
> fuel costs. 5 minutes, anonymous, no selling. Resident or manager,
> your answer decides if this gets built: LINK

Estate or compound group copy, ask an admin first, ref=group:

> Good evening everyone. I am researching how compounds share generator
> fuel costs, especially whether the flat levy is fair to people who
> travel or use little power. Five minute anonymous survey, no selling,
> answers only decide whether to build a fairer billing tool. Managers
> and residents both welcome, honest no answers help too: LINK
> Thank you.

Direct message to a manager, ref=manager:

> Hello, I am researching how compounds share generator fuel costs. You
> collect the levy, so your side matters most. Eight minutes, anonymous,
> no selling, and one question asks if a one month pilot with the levy
> running in parallel could work so nobody can lose. Is that okay to
> send? LINK

Direct message to a resident, ref=resident:

> Hello, quick research question. How fair is your compound generator
> levy when you travel or use little power? Five minutes, anonymous, no
> selling: LINK

One reminder after three days, then stop. Chasing harder buys biased
answers and annoys the exact managers needed for a pilot:

> Still collecting honest answers on compound generator levies, including
> people who prefer the levy as it is. Five minutes, anonymous: LINK

The page also has a Share on WhatsApp button, so every respondent can
forward the survey with the invitation already written.

## Scoring and recording

Score only against the rubric fixed before responses:
[scoring rubric](validation-survey-pack.md#scoring-rubric-fixed-before-responses).
Strong validation needs all of: at least 3 of 5 managers naming levy
disputes or late collection as a top three headache unprompted, at
least 7 of 10 residents preferring pay per minute or wanting to see it
work with traveller and light user preference near unanimous, at least
2 managers agreeing in principle to a parallel pilot, and no blocker
that cannot be answered. Anything less is reported as weak validation
with the numbers shown, not rounded up.

Log each response the day it arrives using the recording template in
the survey pack: date, area, role, compound size, levy amount and
method, dispute quote verbatim, preference, blocker, pilot yes or no,
consent confirmed. Keep the log outside the public repo. Names and
phone numbers never enter the repo or submission copy. Test fills by
Godson or Muse are marked test and never counted.

## Verification done before handoff

Headless Chromium checks on 15 December 2026, all 21 passing: page
renders at phone and desktop widths (web/shots/survey-mobile.png,
survey-mobile-filled.png, survey-desktop.png), empty send is blocked
with missing answers listed, resident and manager branches show and
hide correctly, the preview message matches the decoded WhatsApp link
text exactly including the ref tag, draft answers survive a reload and
clear on request, the share button builds a WhatsApp forward link with
the survey address, and no page errors occur. The server route check
returned 200 with the survey content at both /survey and /survey.html.
The TSV and CSV both parse as 37 rows across 7 sections. Test fills
used in verification were local only, nothing was sent, and they are
not responses.
