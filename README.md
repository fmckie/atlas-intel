# Atlas Intel: a geospatial analyser for world events

<img src="assets/atlas-intel.webp" width="100%" alt="The Atlas Intel app, filmed in use. The view starts in orbit, with thousands of aircraft and satellites around the Earth. It flies down to an airliner over Mexico and opens a file with its route, height and speed, then to the port of Rotterdam, shown as a photo and as a hologram drawn from map data. The daily brief then shows which goods, buyers and companies a story could affect.">

**Atlas Intel puts public data on ships, aircraft, satellites, conflict, ports and markets onto one globe, and you can zoom from orbit to street level. It's built to spot when separate sources point to the same event.**

When something big happens, the signs show up in different places. Ships stop using a route, news coverage jumps, flights change course. Each source only shows part of it, so I'm bringing them together.

## Click anything

Every object on the globe opens a file with what the public sources say about it:

| Click | What you see |
| :-- | :-- |
| **Aircraft** | Airline, aircraft type, height, speed and the path it has flown. The route appears only if it fits where the aircraft has been |
| **Ship** | Name, flag, destination, speed, size and arrival time |
| **Fire** | Heat output, and a satellite picture of the area from that day |
| **Earthquake** | Strength, depth, and the official shaking map if there is one |
| **Shipping route** | Ships a day now and a year ago, with a chart of the weeks between |
| **Military aircraft** | Type, height, speed and heading, if it's broadcasting its position |
| **US Navy group** | Which ships were last reported in that sea area, and when |
| **Conflict event** | Who was fighting, estimated deaths and the source headline |
| **Port** | Ship and tanker visits against a year ago, and its main goods |
| **Company site** | The mine, refinery, power station or factory, its listed owner and that company's share price |
| **Power station** | Fuel, size and owner |
| **People displaced, volcano, rocket launch, airspace hazard** | What was reported, where and by whom |
| **A country** | Trade partners, port traffic, nearby military aircraft, recent fighting, forecasts, odds and sanctions notices |

Ports, company sites, conflict events and shipping routes also show the latest clear satellite photo of the place, next to one from about a year earlier.

**Start walkthrough** visits one real example of each.

## Zoom from orbit to street level

Scroll, double-click or search for any place, and the view goes from space down to the street without stopping.

- **From orbit:** day and night as they are now, recent clouds, city lights, the forecast aurora, and about 14,000 satellites placed where they are this second. The stars, Sun and Moon are in their real positions.
- **On the ground:** real terrain, satellite and aerial photos, and 3D buildings from OpenStreetMap. **Hologram** draws the same map data as light.
- **The ring around the globe** is the last 24 hours in UTC: each earthquake, plus headlines and fires counted every ten minutes.

How close the photos get depends on the country. France, the Netherlands, Spain, Switzerland, Austria, Japan, Taiwan, northern Belgium and the US publish free aerial photos, some as fine as 8 cm a pixel. Everywhere else, including the UK, the best free photo is 10 metres a pixel from 2016, so close-ups rely on buildings and roads from the map. At night, the ground is brightened so you can see it, and **Show light now** turns that off.

## Today's brief

**Open today's brief** gives you the five stories covered in the most countries, and for each one:

- **How it's being told:** headlines side by side from 31 outlets in 23 places, each labelled as private, public, state or exile press.
- **The words they chose:** where one outlet writes "strike" and another writes "aggression" or "attack", Atlas shows who used which.
- **Real things it names:** if a headline names an earthquake, volcano or port that's on the globe, the story links to it.
- **What was measured in the same countries:** ship traffic, internet outages and official travel advice. These sit next to a story, but aren't claimed to be connected to it.
- **What it could affect:** goods those countries sell the world, such as oil or wheat, with today's price, the biggest buyers, and companies whose shares have moved with that price.
- **What could come next:** betting odds from Polymarket and conflict forecasts from VIEWS, a university project. Atlas doesn't make its own predictions.

Fixed rules in [one file](feeds/brief.py) choose everything, and no AI writes any of it. That doesn't make it free of bias. The outlets are all in English, and an event few of them report can be missed.

There's no sentiment score, on purpose. I tried a standard tone scorer, and it rated a headline about a prisoner exchange as very negative because it contained "prisoners of war". It was scoring the subject, not the outlet's view.

Atlas saves each day's brief, with every forecast it showed, so I can later check how often each source was right.

## Stocks and the economy

**Stocks** shows what's inside the S&P 500 and which companies moved it. Look up almost any listed company to see:

- **Where each 100 of sales goes:** costs, running the business, interest and tax, and profit. It's left out for banks and any company whose accounts don't divide up that way.
- **What its share price has moved with:** the wider market, oil, gas, gold, copper, the dollar and US interest rates, over two years of weekly prices.
- **Its sites on the globe,** with recent fires, earthquakes and conflict events near them.

**Economy** tracks 34 wider forces, from interest rates and jobs to supply chains, policy uncertainty, conflict risk and El Niño. Each one is compared with its own last ten years, so unusual readings stand out.

A link between two prices in the past isn't proof that one causes the other, and none of this is financial advice.

## What it can spot

Atlas watches six of the world's key shipping routes and flags when traffic falls well below normal. I ran it on daily ship counts going back to 2019, and it picked up these events from the numbers alone:

| Event | Route | Ships a day before | Ships a day at the lowest |
| :-- | :-- | --: | --: |
| The Ever Given blocks the canal, March 2021 | Suez Canal | 54 | 16 |
| Attacks on Red Sea shipping, early 2024 | Bab el-Mandeb Strait | 65 | 32 |
| The Iran war, March 2026 | Strait of Hormuz | 60 | 1 |

It flagged 23 drops in total. They aren't all major events, because traffic also dips for ordinary reasons. That's why Atlas checks a second source: it only calls something a match when news about that route has jumped as well.

**The news check isn't strong enough yet.** News had jumped for 13 of the 22 drops I could check. But it also jumped on 31% of ordinary days in 2025 and 2026, when there was no drop nearby. So a match is a clue, not proof.

## What it pulls in

| Data | Source | How fresh |
| :-- | :-- | :-- |
| Ships through key routes | IMF PortWatch | Daily counts, published weekly |
| Ships | Fintraffic, northern Baltic Sea only | Last hour |
| Aircraft | OpenSky Network | Positions at the last refresh |
| Earthquakes | US Geological Survey | Last 24 hours |
| Fires | NASA FIRMS, strongest 2,000 | Last 24 hours |
| News | 31 outlets in 23 places | Last 36 hours |
| Botnet servers | abuse.ch | Current list |
| Military aircraft | adsb.lol | Every five minutes. Many aircraft switch their signal off |
| US Navy groups | USNI News | Weekly at best, by sea area only |
| Conflict events | UCDP, Uppsala University | Monthly, several weeks behind |
| GPS interference | gpsjam.org | Yesterday |
| Port visits, 1,926 ports | IMF PortWatch | Published weekly |
| Company sites, 1,139 | Wikidata | Fixed list, can be out of date |
| Share prices | Yahoo Finance | Every 30 minutes, for personal use |
| Satellite photos | Copernicus Sentinel-2, via Microsoft Planetary Computer | Every few days, if the sky is clear |
| Trade between countries | UN Comtrade | Yearly |
| Power stations, 3,234 | Global Power Plant Database | Fixed list, last updated in 2021 |
| Undersea cables | TeleGeography | Weekly check |
| Satellites | CelesTrak | Position worked out every second, orbits checked twice a day |
| Aurora | NOAA | Every 30 minutes |
| Street cameras, about 1,600 | Transport for London, Fintraffic | Latest clip or picture |
| People displaced, refugees, food crises | IDMC, UNHCR, FEWS NET | Daily, yearly and every few months |
| Volcanoes, airspace hazards, rocket launches | Smithsonian, US Aviation Weather Center and FAA, Launch Library | Weekly to every 30 minutes |
| Traffic delays | US airports, US land borders and London roads only | Every 30 to 60 minutes |
| Growth, inflation and debt | IMF | Yearly, partly estimates |
| Share indexes, commodities, currencies | Yahoo Finance | Every 30 to 60 minutes, for personal use |
| Interest rate and recession odds | Kalshi | Every three hours |
| Elections and other listed events | Wikipedia | Daily and every two hours |
| Blocked websites, sanctions notices | OONI, US Treasury | Daily |
| Prices | FRED: oil, gas, the dollar, US borrowing cost and share swings | Daily, a day or more behind |
| Disasters, outages, outbreaks, travel advice | GDACS, IODA, WHO, US State Department | Hourly check |
| Odds and conflict forecasts | Polymarket, VIEWS | Hourly and monthly |

None of these need a key. While the app is running, each one updates by itself, from every five minutes for ships to once a day for radiation. If a source is down, Atlas keeps the last real data and never fills the gap with made-up numbers.

**There are no made-up figures left.** Panels that used to show samples now read real feeds or have been removed. The military base, pipeline and trade route lists are fixed reference data and can be out of date. Radiation readings come from Safecast volunteers and are mostly several years old.

## What I learned

**A confident score can mean nothing.** My first version gave a 90% confidence score whenever ships were parked near a route and there was any news about oil, even if the two had nothing to do with each other. Now each source has to move away from its own normal level, and Atlas shows the evidence instead of a percentage.

**Missing data has to look missing.** Early on, some feeds filled gaps with sample events, which looked just like real ones on the map. I took that out.

## What's next

1. Make the news check stricter, so ordinary news days don't count as a match.
2. Link each story to the prices, companies and countries it affects.
3. Use the same two-source check for flights and fires.

## Run it yourself

You'll need Python 3.12 or later and Node.js 20 or later.

```bash
git clone https://github.com/fmckie/atlas-intel.git
cd atlas-intel
bash scripts/setup.sh      # install everything
bash scripts/refresh.sh    # fetch the latest data, up to five minutes
bash scripts/dev.sh        # then open http://localhost:5173
```

The main files are [the shipping check](feeds/chokepoint_tracker.py) and [its tests](tests/test_chokepoints.py), [the other sources](feeds) and [the globe](src/globe).

## Credits

The web app is modelled on [WorldMonitor](https://github.com/koala73/worldmonitor) by Elie Habib, and reuses some of its code and reference data. [CREDITS.md](CREDITS.md) lists what came from there. Atlas Intel has the same licence, [AGPL-3.0](LICENSE).

<sub>Python, FastAPI, TypeScript, Three.js, MapLibre.</sub>
