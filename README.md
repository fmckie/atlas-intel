# Atlas Intel: a geospatial analyser for world events

<img src="assets/atlas-intel.webp" width="100%" alt="A walkthrough of the Atlas Intel app. Clicking an aircraft on the globe flies down to it and opens a file with its airline, route, height and speed. The walkthrough then visits a cargo ship in the Baltic, a fire in Australia, an earthquake in Argentina and the Strait of Hormuz, where ships a day have fallen from 60 a year ago to 2.">

**Atlas Intel puts data on ships, aircraft, earthquakes, fires and news onto one globe. It's built to spot when separate sources point to the same event.**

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

**Start walkthrough** visits one real example of each. The globe shows day and night as they are right now, with recent cloud cover, and switches to satellite imagery as you get closer.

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
| News | BBC, Al Jazeera, NPR and France 24 | Latest headlines |
| Botnet servers | abuse.ch | Current list |

None of these need a key. Each one updates when you run the refresh script. If a source is down, Atlas keeps the last real data and never fills the gap with made-up numbers.

**Some panels aren't connected yet.** Nine of them, including markets, energy and webcams, still show example figures and are marked "SAMPLE DATA". The military base, pipeline and trade route lists are fixed reference data, and GPS jamming zones are estimates. The country instability scores mostly start from preset values, so treat them as a placeholder. Radiation readings come from Safecast volunteers and are mostly several years old.

## What I learned

**A confident score can mean nothing.** My first version gave a 90% confidence score whenever ships were parked near a route and there was any news about oil, even if the two had nothing to do with each other. Now each source has to move away from its own normal level, and Atlas shows the evidence instead of a percentage.

**Missing data has to look missing.** Early on, some feeds filled gaps with sample events, which looked just like real ones on the map. I took that out.

## What's next

1. Make the news check stricter, so ordinary news days don't count as a match.
2. Connect the sample panels to real sources.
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

<sub>Python, FastAPI, TypeScript, Three.js, deck.gl.</sub>
