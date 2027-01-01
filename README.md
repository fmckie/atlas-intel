# Atlas Intel

<img src="assets/atlas-intel.webp" width="100%" alt="A walkthrough of the Atlas Intel app. It starts in orbit, flies down to an airliner over China and opens a file with its route, height and speed, then goes to the port of Rotterdam, shown as a photo and as a map drawn in light. The Markets page then explains why oil fell 9.2% this week, a company file shows what pushed Sasol's shares, and the daily brief shows how different countries report the same story.">

**Atlas Intel is a geospatial analyser for world events.** It puts public data on ships, aircraft, satellites, conflict, ports and markets onto one globe, and explains in plain English what moved and why.

I'm building it to be the one thing I open in the morning to understand what's happening in the world. It's free, runs on your own computer and doesn't need any accounts or keys.

## What's in it

| Page | What it tells you |
| :-- | :-- |
| **Globe** | What's moving and what's happening, from orbit down to street level. Click anything to open a file on it |
| **Briefing** | Up to five stories, one screen each, with both sides and the sources behind every claim. Then you give your own percentage |
| **Odds** | Any betting question Atlas follows, on a large graph with headlines beside each sudden move |
| **Conflicts** | The wars and stand-offs worth following now. For each, what changed since you last looked, where the sources disagree, and the evidence on one timeline |
| **Score** | Your own percentages against the betting market's, and who turned out to be closer |
| **Brief** | The five stories covered in the most countries, how each country's press tells them, and what they could affect |
| **Markets** | Why the prices of oil, gas, gold, copper, wheat, the dollar and US shares moved, and which companies feel it |
| **Stocks** | What's inside the S&P 500, and a file on almost any listed company |
| **Economy** | 34 forces such as interest rates, jobs and supply chains, each compared with its own last ten years |
| **Live** | News channels on air now, and street cameras in London and Finland |

**Start walkthrough**, at the bottom left of the globe, shows you round in under a minute and a half. It picks its examples from that day's data.

## How it explains things

Fixed rules choose and word almost everything, so you can read the code and see exactly why Atlas said something. There are two exceptions, both labelled. The best case for each side in the briefing is written by a small AI model on your own computer. An occasional note explaining an unusual event is drafted with AI from one linked article.

### The morning briefing

<img src="assets/briefing.webp" width="100%" alt="The first of five stories in the briefing on 1 January 2027, Iran and Hormuz. Small readings show attacks on ships, the oil price, ships through Hormuz and early posts. Below are the subjects most outlets are covering, and the best case for the ceasefire holding and for it breaking. Lines run from one subject to the numbered headlines behind it, in the order they appeared. At the bottom is a slider for your own percentage.">

The briefing takes up to five stories, each in four steps: what happened, what's driving it, both sides, and your call. Choose any claim, and lines run to the countries that reported it, lighting in the order their reports appeared. The picture above is the older layout, which you can still switch to. That shows what came first, not what caused what.

You then give your own percentage. The betting odds stay hidden until you have, so they can't sway you. It never asks about something already under 5% or over 95%, and writes both sides again when the odds jump.

The AI only sees headlines, and has to name the ones behind each sentence. Atlas drops a sentence if a name or number in it isn't in those headlines, or if a second check says they don't support it or the reasoning doesn't follow. Both sides are shown, or neither. It can still pick a weak argument or miss a better one, so check the sources yourself.

### Early posts

Some news appears on social media before an outlet reports it. Atlas reads a few named accounts on Bluesky, and President Trump's own posts from a public archive. It says whether it found a similar headline and which came first. Nobody has confirmed these posts, and the matching only compares words, so it makes mistakes.

X isn't read directly, because it charges for each post and bans collecting them any other way.

### Odds, drawn large

<img src="assets/odds.webp" width="100%" alt="A graph of the odds that the ceasefire between Israel and Iran lasts until 31 January 2027, over seven days. They fall from about 80% to about 20%. Four sudden moves are numbered, and the last one, down 22 points, lists the headlines published around then.">

The Odds page opens any betting question Atlas follows on a large graph. It marks moves of eight points or more within two hours that lasted, and lists what was published around then.

### Why a price moved

<img src="assets/markets.webp" width="100%" alt="The Markets page. It says oil fell 9.2% this week and that four outlets put it down to rising US stockpiles. Lines run from two causes, and one pulling the other way, to the oil price, then on to eight companies. Each company shows what it usually does and what it did this week. Two of the eight went the usual way.">

A headline only counts as a reason if it's about that price, says it moved the way it really did, and names a cause. If none does, Atlas says it doesn't know. It also shows causes that would normally push the price the other way, and facts it can measure, such as ships through the Strait of Hormuz.

### Why a company's shares moved

Atlas splits the week's move into three parts: the wider market, prices the company usually follows, such as oil, and everything else. It then checks whether the companies whose shares usually move most like it did the same. If they did, the cause is probably bigger than one company.

### Which conflicts to follow

<img src="assets/conflicts.webp" width="100%" alt="The Conflicts page on 1 January 2027, following 17 places as a board of cards. Each card says what changed, lights one block for each outlet covering it, and shows a bar for forecast deaths and a line for the odds of one bet. Iran and Hormuz is marked Bet disputed.">

The list changes by itself. A place is added for any of three reasons: fighting there is in headlines from at least four outlets in three places, forecasters expect at least 100 deaths a month there, or people are betting real money on a war starting. It's dropped after two weeks with none of these. Each one says why it's there, so a deadly war that few outlets cover still shows up.

### When sources disagree

<img src="assets/iran.webp" width="100%" alt="The Iran and Hormuz timeline for 26 December 2026 to 1 January 2027. Five rows share one clock: the odds of the US and Israel ceasefires with Iran holding, the price of oil, goods ships through Hormuz each day, attacks on ships, and headlines. Each row has a plain title and a label saying how far to trust it. A shaded part of the odds is marked Rules disputed, and striped areas show when the oil market was shut or headlines weren't collected.">

The Iran and Hormuz page puts betting odds, the oil price, ship counts, attacks and headlines on one timeline. Fixed rules then look for places where they don't agree. On 31 December 2026, for example, the odds of the US and Iran ceasefire lasting to 8 January fell from 60% to 17% in an hour, while the Israel and Iran odds barely moved. No new US strike had been reported. [Part of the drop](https://www.jfeed.com/news-world/polymarket-iran-ceasefire-odds-crash) was an argument over the bet's rules, so the graph marks it instead of treating it as a warning.

Each row also says how far to trust it. The ship count, for example, is labelled too low, because some ships hide their signal.

When people argue over how a bet should be settled, Polymarket marks it as in dispute. Atlas flags that by itself and shades the graph from when it first saw it. It can't see the reason.

### Who was closer

On the Score page you give a percentage before you see the market's. Both are saved at that moment and can't be changed. Once the question is settled, each side is scored by how far off it was, and being sure and wrong costs the most. It takes about 20 settled questions before the average says much. Your guesses stay on your computer.

### How a story is told

The brief puts headlines from 40 outlets in 23 places side by side, each labelled as private, public, state or exile press. It shows where they chose different words, such as "strike" and "aggression".

There's no sentiment score, on purpose. I tried a standard one, and it rated a headline about a prisoner exchange as very negative because it contained "prisoners of war". It was scoring the subject, not the outlet's view.

## The globe

Scroll, double-click or search to go from space to the street without stopping. Day and night, the stars, the Sun and Moon, and about 14,000 satellites are all where they really are at that moment. On the ground there are real photos, terrain and buildings, and **Hologram** draws the same map as light.

<img src="assets/tokyo.webp" width="100%" alt="Central Tokyo from about 580 metres up, looking over Tokyo Station. The office towers are 3D models with photographed walls. Trains and buses are small coloured shapes on the tracks and streets, and a panel says there are 45 trains, 42 underground trains and 7 buses, placed by the timetable.">

Close to a city, buildings stand at their heights and public transport moves between stops. What you see depends on what each place publishes:

| Place | Buildings | Roads |
| :-- | :-- | :-- |
| **Helsinki, and 308 areas of Japan** | 3D models with photographed walls | Speeds around Helsinki |
| **Switzerland** | Detailed 3D models, with aerial photos on the roofs | Not published openly |
| **France, Spain, the Netherlands and others with sharp aerial photos** | OpenStreetMap shapes, with aerial photos on the roofs | Madrid, Bordeaux and Rennes |
| **London and everywhere else** | OpenStreetMap shapes, with plain walls and roofs | London's closures and delays, and Hong Kong's speeds |

Buses, trams and trains are placed between two stops using live arrival times where there are any, and the timetable where there aren't. Cars aren't drawn, because nobody publishes where they are.

| Click | What you see |
| :-- | :-- |
| **Aircraft, ship or satellite** | Where it's going and how fast, with a photo of that exact one or, if there isn't one, a typical one labelled as such |
| **Port or shipping route** | Traffic now against a year ago |
| **Company site or power station** | What it is and who owns it, with the owner's share price for company sites |
| **Conflict event or US Navy group** | Who was involved or which ships were reported, and when |
| **Fire, earthquake or volcano** | How strong it is, with satellite pictures or the official shaking map where there is one |
| **Any country** | Trade, conflict, economy, elections, travel advice, forecasts and nearby military aircraft |

## How far to trust it

**I tested the shipping check on daily ship counts going back to 2019.** From the numbers alone, it picked up these events:

| Event | Route | Ships a day before | Ships a day at the lowest |
| :-- | :-- | --: | --: |
| The Ever Given blocks the canal, March 2021 | Suez Canal | 54 | 16 |
| Attacks on Red Sea shipping, early 2024 | Bab el-Mandeb Strait | 65 | 32 |
| The Iran war, March 2026 | Strait of Hormuz | 60 | 1 |

It flagged 23 drops in total, and some are just ordinary dips. I tried using news coverage to confirm them, but that isn't strong enough yet. News had jumped for 13 of the 22 drops I could check, and also on 31% of ordinary days in 2025 and 2026.

These counts rely on ships' own signals. In the Strait of Hormuz many ships now switch theirs off, so the 1 a day above is probably too low. For traffic there now, Atlas uses the weekly count of verified ships from UKMTO, the UK's maritime agency. In the week to 23 December 2026 it was at least 25 a day, when signals alone showed about 4.

**What to keep in mind:**

- **It isn't free of bias.** All 40 outlets are in English, and a story few of them cover can be missed.
- **Moving together doesn't prove a cause.** Links between prices and companies come from two years of weekly moves, and can stop. None of this is financial advice.
- **Some things can't be seen.** Ships and military aircraft can switch their signal off, and live ships only cover the northern Baltic.
- **Some data is old.** Conflict events run several weeks behind, and the power station list stops at 2021.
- **Photo detail depends on the country.** The Netherlands goes down to under 10 cm a pixel. Most places, including the UK, only have free photos at 10 metres a pixel, from 2016.

If a source is down, Atlas keeps the last real data and never fills the gap with made-up numbers.

## Where the data comes from

<details>
<summary><b>Every source, and how fresh it is</b></summary>

| Data | Source | How fresh |
| :-- | :-- | :-- |
| **Moving now** | | |
| Aircraft | OpenSky Network | Every 20 minutes |
| Military aircraft | adsb.lol | Every 5 minutes |
| Ships | Fintraffic, northern Baltic only | Every 5 minutes |
| Satellites | CelesTrak | Position worked out every second, orbits fetched twice a day |
| Airspace hazards | US Aviation Weather Center, FAA | Every 30 minutes |
| Buses, trams, trains and ferries | Transitous, and Transport for London for buses | Every 75 seconds, when you're looking at a city |
| City roads | Madrid, Rennes, Bordeaux, Hong Kong, Finland and London | Every few minutes, when you're looking at one |
| Traffic delays | US airports, US land borders and London roads | Every 30 to 60 minutes |
| **Trade and industry** | | |
| Six shipping routes and 1,926 ports | IMF PortWatch | Daily counts, published weekly |
| Verified ships through Hormuz | UKMTO, through straits.live | Weekly, about two days behind |
| Ships through Hormuz by type | hormuz.data-tracking.net | Daily |
| Attacks on ships near the Gulf | UKMTO, through hormuz.data-tracking.net | Every 30 minutes |
| 1,139 company sites | Wikidata | Fixed list |
| 3,234 power stations | Global Power Plant Database | Fixed list, to 2021 |
| 715 undersea cables | TeleGeography | Checked weekly |
| Trade between countries | UN Comtrade | Yearly |
| **Conflict and politics** | | |
| Conflict events | UCDP, Uppsala University | Monthly, several weeks behind |
| US Navy groups | USNI News | Weekly at best, by sea area |
| GPS interference | gpsjam.org | Yesterday |
| Internet outages and blocked websites | IODA, OONI | Hourly and twice a day |
| Travel advice and sanctions notices | US State Department, UK government, US Treasury | Every 3 hours, UK when opened |
| Elections and other listed events | Wikipedia | Daily and every 2 hours |
| Odds and conflict forecasts | Polymarket, Kalshi, VIEWS | Hourly, every 3 hours and monthly |
| Botnet servers | abuse.ch | Every 6 hours |
| **People and nature** | | |
| Earthquakes | US Geological Survey | Every 5 minutes |
| Fires | NASA FIRMS, strongest 2,000 | Hourly, last 24 hours |
| Volcanoes and disasters | Smithsonian, GDACS | Weekly and hourly |
| Aurora and rocket launches | NOAA, Launch Library | Every 30 minutes and every 3 hours |
| People displaced, refugees, food crises, outbreaks | IDMC, UNHCR, FEWS NET, WHO | From every 6 hours to yearly |
| **Markets and the economy** | | |
| Shares, indexes, commodities, currencies, company accounts | Yahoo Finance, for personal use | Every 30 to 60 minutes, accounts when opened |
| S&P 500 weights | State Street's S&P 500 fund | Daily |
| Reasons for price moves | Headlines from ten market outlets | Every 30 minutes |
| Economic readings | FRED, UK Office for National Statistics, New York Fed, NOAA and others | Checked every 6 hours |
| Growth, inflation and debt | IMF | Yearly, partly estimates |
| Weather forecast and US gas in storage | Open-Meteo, US Energy Information Administration | Every 6 hours and weekly |
| **News and pictures** | | |
| Headlines | 40 outlets in 23 places | Every 10 minutes |
| Early posts | Seven Bluesky accounts, and the [Trump's Truth](https://www.trumpstruth.org) archive | Every 5 minutes |
| Best case for each side | Written on your computer by a model in [Ollama](https://ollama.com) | Every few hours, if Ollama is running |
| Photos of aircraft, ships and satellites | Wikimedia Commons | Looked up when opened |
| News channels | Each broadcaster's own YouTube stream | Live |
| Street cameras, about 1,600 | Transport for London, Fintraffic | Up to 15 minutes behind |
| Satellite photos | Copernicus Sentinel-2, NASA | Every few days, if the sky is clear |
| Aerial photos, buildings and roads | National mapping agencies, OpenStreetMap | Varies by country |
| 3D city models | City of Helsinki, Japan's Project PLATEAU, swisstopo | Helsinki is from 2024, Japan varies by city |

</details>

## What I learned

**A confident score can mean nothing.** My first version gave a 90% confidence score whenever ships were parked near a route and there was any news about oil, even if the two had nothing to do with each other. Now each source has to move away from its own normal level, and Atlas shows the evidence instead of a percentage.

**Missing data has to look missing.** Early on, some feeds filled gaps with sample events, which looked just like real ones on the map. I took that out.

## What's next

1. Make the news check stricter, so ordinary news days don't count as a match.
2. Score the odds and forecasts Atlas has shown, to see how often each source was right. It already saves them with each day's brief.
3. Use the same two-source check for flights and fires.

## Run it yourself

You'll need Python 3.12 or later and Node.js 20 or later.

```bash
git clone https://github.com/fmckie/atlas-intel.git
cd atlas-intel
bash scripts/setup.sh
bash scripts/dev.sh
```

If your browser doesn't open by itself, go to `http://localhost:5173`. The first load takes a few minutes, and the top bar shows each source arriving. After that, everything updates by itself while Atlas is running.

On a Mac, Atlas can also keep collecting while it's closed, so it can tell you what changed since you last looked:

```bash
bash scripts/background.sh on
```

Use `off` to stop it and `status` to see how old each source is. What it collects is saved in `dashboard/live`, on your computer only.

The best case for each side needs [Ollama](https://ollama.com), which is free, and about 8 GB for the model. Everything else works without it:

```bash
ollama pull gemma4:12b
```

To open Atlas from your other computers, install [Tailscale](https://tailscale.com) on each of them, then run this on the one that has Atlas:

```bash
bash scripts/share.sh on
```

It prints the address to use. Only devices on your own Tailscale network can open it. Run it again after changing the code, and use `off` to stop sharing.

## How it's built

Python scripts collect each source and save it as a file. A small FastAPI server tells the page as soon as a file changes. The page is TypeScript, with Three.js drawing the view from orbit and MapLibre taking over near the ground.

| To see | Look at |
| :-- | :-- |
| How a price move is explained | [`feeds/why.py`](feeds/why.py) |
| How a company's move is explained | [`feeds/stock.py`](feeds/stock.py), [`feeds/company_why.py`](feeds/company_why.py) |
| How the brief is chosen | [`feeds/brief.py`](feeds/brief.py), [`feeds/press.py`](feeds/press.py) |
| What changed, and where sources disagree | [`src/services/since.ts`](src/services/since.ts), [`feeds/situations.py`](feeds/situations.py) |
| Which conflicts are followed | [`feeds/conflicts.py`](feeds/conflicts.py), [`feeds/conflicts.json`](feeds/conflicts.json) |
| The briefing, and how the AI is checked | [`feeds/briefing.py`](feeds/briefing.py), [`src/services/briefing.ts`](src/services/briefing.ts) |
| Early posts, and matching them to headlines | [`feeds/early.py`](feeds/early.py) |
| How guesses are scored | [`feeds/score.py`](feeds/score.py) |
| Traffic, and photos of what you open | [`feeds/traffic.py`](feeds/traffic.py), [`feeds/photos.py`](feeds/photos.py) |
| The shipping check | [`feeds/chokepoint_tracker.py`](feeds/chokepoint_tracker.py) |
| What keeps every source up to date | [`feeds/keep_fresh.py`](feeds/keep_fresh.py) |
| The globe and the ground view | [`src/globe`](src/globe), [`src/ground`](src/ground) |
| The tests | [`tests`](tests) |

Some older scripts in `feeds` aren't used by the app any more.

## Credits

The first version was modelled on [WorldMonitor](https://github.com/koala73/worldmonitor) by Elie Habib, and Atlas still uses some of its code and reference data. [CREDITS.md](CREDITS.md) lists that and the terms for every data source. Atlas Intel has the same licence, [AGPL-3.0](LICENSE).
