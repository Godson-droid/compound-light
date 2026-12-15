# Survey copy for Tally or Typeform

Paste ready copy matching web/survey.html question for question, so answers
from any channel score against the same rubric in
[validation-survey-pack.md](validation-survey-pack.md#scoring-rubric-fixed-before-responses).
Build three logic branches from question 3: Resident, Manager, Service firm.
Turn off email collection. Anonymous means no name and no email fields.
The only contact field is the optional pilot news number at the end.

## Welcome screen

Title: Compound Light survey. How should compounds share generator costs?

Description: Five minute anonymous survey for Lagos compound residents and
managers. No selling. Answers used only to decide whether to build a fairer
billing tool. You can stop at any point.

Button: Start

## Consent

Hello, I am researching how compounds share generator fuel costs. Five
minutes, anonymous, no selling, answers used only to decide whether to
build a fairer billing tool. You can stop at any point. Is that okay?

Type: single choice, required. Options: That is okay, I agree / No thank you.
Logic: No thank you goes to the thank you screen.

## About you

1. Who are you in the compound? Single choice, required.
   Resident / Manager or estate executive /
   Generator service or inverter installer.
   Logic: each answer jumps to its own section.
2. Which area is the compound in? Single choice, required.
   Lekki or Ajah / Ikeja / Surulere / Another part of Lagos / Outside Lagos.
3. How many flats share the generator? Single choice, optional.
   2 to 5 / 6 to 12 / 13 to 24 / 25 or more / Not sure.
   Help text: Best guess is fine.

## Resident section

1. Your monthly generator levy is about. Single choice, required.
   Under 20,000 naira / 20,000 to 40,000 naira / 40,000 to 80,000 naira /
   Over 80,000 naira / No levy, we each run our own.
2. How is the levy calculated? Single choice, optional.
   Same flat amount for every flat / Bands by flat size or load /
   Metered by usage already / Not sure how it is calculated.
3. Nights you are actually home in a normal month. Single choice, required.
   Under 10 nights / 10 to 20 nights / Over 20 nights.
4. Biggest load you run on generator power. Single choice, required.
   Lights and fan / Fridge / One AC / Two or more AC /
   Pumping machine or other heavy load.
5. The levy feels. Single choice, required.
   Fair / Sometimes unfair / Very unfair.
6. Have you ever felt the levy was unfair? What happened?
   Long text, optional. Help text: In your own words. No names needed.
7. Pay only for minutes you use, capped at an amount you choose, unused
   money returned the moment grid power returns. You would.
   Single choice, required. Prefer pay per minute / Prefer the levy /
   Need to see it work first.
8. Why? In your words. Long text, optional.
9. How would you want to pay? Multiple choice, optional.
   Bank transfer / USSD / Card / Cash to the manager.
10. What phone do you use? Single choice, optional.
    Android smartphone / iPhone / Basic phone.
11. What would make you distrust a system like this? Long text, optional.

## Manager section

Keep question 2 before every dispute question. The rubric counts levy
disputes or late collection named unprompted as a top three headache, so
nothing before it may suggest those answers.

1. What size is the generator, in kVA? Short text, optional.
   Help text: For example, 30 kVA diesel.
2. Before anything else, what are your top three headaches running this
   compound? Long text, required.
   Help text: Whatever comes to mind first, in your words.
3. How is fuel money collected today? Single choice, required.
   Flat levy, same for every flat / Per flat band /
   Metered by usage already / Other method.
4. How much per flat per month, roughly? Single choice, optional.
   Under 20,000 naira per flat / 20,000 to 40,000 naira per flat /
   40,000 to 80,000 naira per flat / Over 80,000 naira per flat.
5. How many hours a night does it run, and who decides start and stop?
   Short text, optional.
6. How often do residents dispute the levy or the hours run?
   Single choice, required. Rarely or never / A few times a month /
   Most weeks / Nearly every collection.
7. What do they say, in their words? Long text, optional.
8. How long does collection take each month, and how many flats pay late?
   Short text, optional.
9. Who holds the fuel money between collection and purchase?
   Single choice, optional. Manager holds it / Estate association account /
   Chairman or treasurer holds it / Fuel vendor holds it.
10. If each flat prepaid a capped amount and paid only for minutes used,
    with unused money returned automatically when grid power comes back,
    what would worry you? Long text, optional.
11. What would you pay per compound per month for billing, collection and
    a dispute proof record, if residents paid less on average?
    Single choice, required. Nothing / Under 10,000 naira /
    10,000 to 25,000 naira / 25,000 to 50,000 naira /
    Over 50,000 naira / Only a share of fuel money routed.
12. Could we pilot in one compound for one month with the levy running in
    parallel, so nobody can lose? Single choice, required.
    Yes, in principle / Maybe, need details / No.
13. Who else must agree before a pilot? Short text, optional.
14. Is there any rule or blocker that would stop metered billing here?
    Long text, optional. Help text: For example, an association rule, a
    landlord instruction, prepaid meters already fitted.

## Service firm section

1. How many compounds do you serve in a normal month?
   Single choice, required. Under 5 compounds / 5 to 15 compounds /
   Over 15 compounds.
2. How often do you hear residents fight over fuel money or hours run?
   Single choice, required. Rarely / Sometimes / Very often.
3. What do residents or managers complain about most? Long text, optional.
4. If a fairer billing tool existed, would you introduce it to compounds
   you serve? Single choice, required. Yes / Maybe, if it works / No.
5. What would stop compounds adopting it? Long text, optional.

## Closing

Optional number for pilot news. Phone or short text, optional.
Help text: Leave blank to stay fully anonymous. Only fill this if you want
pilot news.

Thank you screen: Thank you. No responses are published with names or
numbers. A findings summary is shared with respondents who ask. Know
another compound? Please forward this survey to a resident or manager who
argues about the levy. Every honest answer helps, including no.

## Channel notes

Tally free plan covers logic and unlimited responses at the time of
writing, so it is the cheaper hosted route if a form backend is ever
wanted. Typeform free plan caps responses low, so check the current cap
before choosing it for a WhatsApp blast. Either way the standalone page
in web/survey.html needs no account and no backend, and answers arrive as
WhatsApp messages the respondent sends.
