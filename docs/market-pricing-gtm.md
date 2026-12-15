# Compound Light market, pricing and go to market

Checked 15 December 2026.

## Sourced market facts

- Lagos has about 4.5 million fossil fuel generators. The grid meets only about 20
  percent of the city demand. 72 percent of Lagos households own at least one generator
  and 94 percent of small businesses rely on gensets. SEforALL Energy Access Diagnostic
  Study with the Lagos State Government, reported by Punch and BusinessDay.
  https://punchng.com/lagosians-spend-n14tn-to-fuel-generators-yearly-lasg/
  https://businessday.ng/energy/article/the-megawatts-in-our-backyards-why-lagos-state-must-unlock-the-massive-captive-power-capacity-available-behind-high-wall/
- Lagos residents spend an estimated 14 trillion naira a year fuelling generators,
  burning about 16 billion litres. Same study, same sources.
- Nigeria has over 22 million petrol and diesel generators powering about 26 percent of
  households and 30 percent of micro, small and medium enterprises, with net capacity
  about eight times grid connected capacity. World Bank Nigeria power sector document.
  https://documents1.worldbank.org/curated/en/099061723133022449/pdf/P1762240038c17010bfb5087a5bcc325b5.pdf?trk=article-ssr-frontend-pulse_little-text-block
- Diesel reached about 1,800 naira a litre in October 2026 after the Dangote refinery
  price rise. A well loaded generator makes about 3 units per litre, so fuel alone is
  about 600 naira per unit, near three times the 209.50 naira Band A grid price.
  https://tariffs.africa/blog/the-real-cost-of-backup-generators-in-africa
- About 71 percent of Nigerian firms own or share a generator and lose about 15.6
  percent of sales to power cuts. World Bank Enterprise Surveys via Energy for Growth
  Hub, survey years differ. Same tariffs.africa source.

## Unit model, stated assumptions

- Compound generator 30 kVA class diesel, about 8 litres an hour at typical compound
  load. At 1,400 naira a litre that is 187 naira a minute, the demo rate. At the
  October 2026 price of 1,800 naira a litre it is 240 naira a minute. The product reads
  the manager entered fuel price, so the rate follows the pump.
- Twelve flats, five generator hours a night, thirty nights: fuel fund about
  1.68 million naira a month at demo rate. Flat levy about 140,250 naira per flat.
- A resident home twelve nights with load band 2 pays about 56,100 naira pay per
  minute, saving about 84,150 naira against the levy that month. Heavy users pay more
  than light users for the first time. The web page calculator shows this live.

## Pricing

- Per compound subscription: 25,000 naira a month for compounds up to 20 flats,
  50,000 naira above that. Manager console, meter service, resident onboarding.
- Routing fee: 1 percent of fuel fund routed. On the model compound that is about
  16,800 naira a month at demo rate, about 21,600 at current diesel price.
- Total revenue per model compound about 42,000 to 47,000 naira a month, paid by the
  estate, which already collects a far larger levy and keeps the dispute cost.
- Resident pays no subscription. Cap hold is their own money, released unused.

## Go to market

1. Facility managers and estate associations first. They collect the levy, hear the
   disputes, and can mandate one payment rail for the compound. One manager often runs
   several estates.
2. Generator service firms and inverter installers as channel partners. They visit
   compounds weekly and know which estates fight over fuel money.
3. Pilot offer: one compound, one month, levy in parallel, residents see both bills.
   Success metric is dispute count and collection time, not downloads.
4. Expansion: solar hybrid compounds where the same minute logic prices battery hours,
   shared water pumping, shared cold rooms. Same hold plus tick core.

## Honest deductions

- User validation is desk research from the sources above. No resident interviews yet.
- Meter hardware is simulated. Signed readings are the prototype oracle. Production
  needs tamper resistant metering per flat feed.
- Production money needs a stable asset and local on ramp. Demo scale is testnet CKB
  shown as naira. Resident onboarding runs through the manager and a hosted LSP, not
  crypto education.
- Adoption risk is real: cash habit, manager incentives where levy opacity benefits
  someone, and estates with prepaid meters already installed are not the first market.
