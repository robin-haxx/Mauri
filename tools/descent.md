# The winter descent, taken apart

*Method note for `tools/descent.js`. Run on 22 December 2026 on the game at commit `db20c54`, Node 18.13. The runs are kept in `tests/descent/`, one line each.*

**The question.** In Endless Simulation, moa come downhill to the forest in winter. Three rules push them that way. How much does each do?

| Rule | What it says | Kind of rule | Where |
|---|---|---|---|
| **food** | Winter takes the food off the high ground. A hungry moa with little near it moves on, in no set direction | From principles | `SEASONS` plant numbers, `winterInedibility`, `forestContraction`, the glades' green margin; the hunger test in `Moa.shouldMigrate` |
| **band** | Each season has a height moa prefer, averaged with their own kind's | Fudge | `SEASONS.*.preferredElevation`; `Moa._updateSeasonCache`, `shouldMigrate`, `findMigrationTarget` |
| **glade** | On a set day in autumn, herds are sent to a glade; in spring, home | Override | `QUADRANTS._toGlades`, `_toHomes` |

## Method

- The real game runs without being drawn (`tools/node_game.js`), on the rules players get (Hard years). Nobody plays.
- Every mix of the three rules, on or off: eight versions. Each is played on the same 24 lands (seeds 21 to 44) for two years, which makes 192 runs.
- A rule is switched off only in the running copy:
  - **food off:** every season's plants are spring's; nothing goes dormant or inedible; the forest band stands still; the glades give no winter food. Hunger still rises in winter.
  - **band off:** every height suits every moa. One that is hungry with little near it walks to the first ground it can reach, whatever is there.
  - **glade off:** no herd is sent anywhere. The glades are still there, with their winter food, and still draw moa from close by.
- For each moa alive in midsummer: its mean height then, against where it last stood in winter (or where it died). Height runs from 0 at the shore to 1 at the peaks.
- The land is the unit, not the moa: each run counts once, since its moa share one winter. Errors are standard errors over the 24 lands.
- A rule's **own effect** is the runs with it less the runs without it, averaged over every mix of the other two.

## Results: upland moa

The upland moa is the one that lives high in summer.

| Rules on | Change in height | Moa that went down by more than 0.02 |
|---|---|---|
| None | −0.016 | 43% |
| food | −0.039 | 50% |
| band | −0.035 | 54% |
| glade | −0.033 | 52% |
| food + band | −0.064 | 65% |
| food + glade | −0.057 | 62% |
| band + glade | −0.047 | 61% |
| **All three (the game)** | **−0.073** | **69%** |

| Rule | Its own effect | Error | Lower in |
|---|---|---|---|
| food | −0.026 | 0.004 | 23 of 24 lands |
| band | −0.018 | 0.004 | 20 of 24 |
| glade | −0.014 | 0.003 | 20 of 24 |
| All three together | −0.057 | 0.007 | 24 of 24 |

- **Each rule does something by itself, and food does the most.** The gap between food and band is not clear on 24 lands.
- **They add up.** The three effects sum to −0.058, and together they measure −0.057.
- **None gives a reliable descent alone.** With one rule on, about half of the moa go down, against 43% with none.
- With no rules on, upland moa still drift down a little. They start high, so wandering mostly takes them lower. That is why every figure is compared with that version.

## Results: every kind of moa

Over all five kinds the picture changes: **band −0.029** (24 of 24 lands), **food −0.009**, **glade +0.008**, all three −0.027. Most kinds live low already. For them winter food is near, and a walk to a glade is often a walk *up*. What is said of the upland moa isn't true of moa in general.

## What the walk to the glade buys

Mostly not height. It gathers moa where a player can see them. The share of the winter spent within a glade's reach:

| Rules on | Upland moa | Every moa |
|---|---|---|
| None | 49% | 45% |
| food + band (no walk) | 48% | 62% |
| **All three (the game)** | **65%** | **73%** |

| Rule | Its own effect, upland moa | Its own effect, every moa |
|---|---|---|
| glade | +11 points (error 3; up in 18 of 24 lands) | +13 (1; 24 of 24) |
| food | +7 (1; 24 of 24) | +13 (1; 24 of 24) |
| band | −3 (1; up in 7 of 24) | +2 (1; 19 of 24) |

Winter food does part of this gathering by itself, since the glades are where the green is. Nearly half the winter is spent near a glade with no rules on, because a glade's reach is wide and its water draws moa in any case.

## The older Endless mode (Free Play, *Mutunga kore*)

It has no glades, so two rules. Its yearly remaking of the animals was switched off, or it would hide where the old ones went.

| Rules on | Change in height, every moa | Starved in winter |
|---|---|---|
| None | +0.002 | 24% |
| food | −0.038 | 60% |
| band | −0.019 | 32% |
| **Both (the game)** | **−0.079** | **62%** |

Here food alone gives half the descent. In Endless Simulation 3% of moa starve in winter, not 62%. One reading is that a winter gentle enough to play makes hunger a weaker cause, and leaves more for the hand-made rules to do. The two modes differ in many other ways, so this is a guess, not a result.

## The refuge itself (`refuge` and `ice`)

**In one year.** Of the forest trees on six year-one lands, the share bearing food:

| | Summer | Winter |
|---|---|---|
| No glacial cold | 100% | 70% |
| Deepest cold | 88% | 58% |

(The older mode falls much further, from 100% to 56% and from 46% to 9%. Endless Simulation has stands of forest in its lowland that the band doesn't silence from below.)

**As the ice comes.** Eight lands, 13 years, nobody playing. Trees for each 100,000 square units, in the first year of each four-year loop:

| Year | Ice | Trees standing | Bearing in winter |
|---|---|---|---|
| 1 | 0 | 23.3 | 18.8 |
| 5 | 0.22 | 19.9 | 13.7 |
| 9 | 0.44 | 16.1 | 8.6 |
| 13 | 0.60 | 13.9 | 8.7 |

A tree a moa has eaten isn't counted until it grows back. The cold also swings from year to year (0.85 in year 9, 0.20 in year 13), which is why the last winter is no worse than the one before.

**What puts the forest back.** Trees don't seed themselves. With nobody playing, every new one comes from seed dropped by a kākā, kōkako or kākāpō: over the first four years, 10 to 14 for each hundred trees standing at the start (four lands, seeds 21 to 24, counted with a separate script; the tool doesn't do this). There are no kererū in this mode. A player's tools can sow trees too.

## What this can't show

- **It is about the model, not about moa.** The map of winter food was written by the designer too. That moa came downhill in winter is an inference in the literature.
- Two years, nobody playing, year-one ice. A player's food and storms move moa as well.
- "Food" is several settings switched together. Which of them matters most wasn't tested.
- With "band" off, moa also stop looking for forest cover and stop suffering outside their own heights. Those go with it.

## To run it again

```
node tools/descent.js run                               (192 runs on 17 of 20 threads; nine minutes on a quiet PC, 28 on a busy one)
node tools/descent.js run --level freeplay_kahurangi    (96 runs; about two minutes)
node tools/descent.js report                            (the tables, from the saved runs)
node tools/descent.js refuge
node tools/descent.js ice                               (about five minutes)
```

A run already in `tests/descent/` isn't played again: move the file away first to start afresh. The same seed gives the same run: all 288 runs here were played twice, and every moa came out the same.
