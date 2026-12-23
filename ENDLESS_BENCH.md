# Avian Age: Mauri; the Endless Simulation benchmark

What hundreds of automatic runs say about Endless Simulation's goals, its populations and what the
player's tools are worth, and the preset built from them. Sits beside `LIVING_WORLD_PLAN.md` (the
mode's plan). The tool is `tools/ecobench.js`.

**Status (2026-12-23):** the main menu's Endless tab offers seven rule sets, each built on the one before:
**First build** (the default: the mode as it was, apart from the fixes in section 5), **Tuned**
(sections 1 to 4), **Tended**, **Living land** (section 7), **Emergent** (section 8) and **Hard
years** (sections 10 to 14; the default, and the journey's), and **Refugia** (section 15). The tab marks the last one
chosen; `?rules=tuned` (or `first`, `tended`, `living`, `emergent`, `hard`, `refugia`) picks one for a single visit. The old Endless and the story levels are unchanged. Thirty-year runs of Living land
and Emergent, beside two of the user's own 22-year runs, are in section 9. Stats exports now name
the rule set.

---

## 1. The short version

As the mode stood, **only two tools mattered**: storms over hunted moa, and winter food. Playing well
earned nothing that lasted, because a year's herd was topped up to 4 whoever played, and most goals
were met or missed by luck. A beginner who only used storms and food scored the same as a player
using everything.

With the tuned preset, each step up in play now meets more of the goals it is offered (12 fresh
seeds, up to 12 years each; about 3 goals a year were offered before, about 4 now):

| Player | Goals met: before | Tuned | Moa a year closes with: before | Tuned |
|---|---|---|---|---|
| Nobody playing | 30% | 17% | 3.2 | 5.3 |
| Learner (storms and food, slow) | 33% | 43% | 4.7 | 6.9 |
| Good player, every tool | 72% | 64% | 5.3 | 8.1 |

A learner used to do no better at the goals than nobody at all. Ten more seeds with the finished
preset gave the same: 16%, 43% and 65%.

**Still not solved** (section 6): a learner lasts as many years as a good player; a quadrant you
tended comes back no better than one you didn't; and two tools (guiding a walk with storms, giving
mana at a raid) make no difference that can be measured.

## 2. What the goals should be

A goal works if a good player meets it much more often than nobody playing does.

| Goal | Nobody | Good | Verdict |
|---|---|---|---|
| Moa ≥ opening + 1, at any moment | 39% | 74% | Met by an egg hatching in the first weeks. Replaced |
| Settle 1 nest | 0% | 87% | Met about 7% into the year, then forgotten. Replaced |
| Kea / kākā ≥ opening + 2 | 47% | 40% | Luck. The flock caps (7, 9) were below the goals (8, 10) |
| 400 mauri in the mast-goal year | 5% | 29% | Income hardly depends on play: about 320 to 360 for everyone who spends with care |

**Tuned: one goal for each way of helping**, judged in spring as the followers set off. Each met goal
sends one more moa on with you, and the list now says so ("+1 moa").

| Goal | Tool | Nobody | Learner | Good | Good, without that tool |
|---|---|---|---|---|---|
| Moa ≥ opening + 1 **in spring** | all of them | 14% | 60% | 67% | |
| **None of the year's moa caught** | storms | 17% | 87% | 81% | 14% |
| **A chick at a nest you founded** | two patches of their plant | 0% | 0% | 51% | 0% |
| The year's bird ≥ opening + 2 | its own tool | 38% | 21% | 60% | 34% |
| Mast: 460, each tree sown counting 3 | Forest Seed | 9% | 3% | 47% | 7% |

(`confirm`, 12 seeds; the mast row is from `final`, with the target at 460. The good player's bird
goal varied most between benches: 60%, 52% and 47%.)

**"None caught" is no longer served (2026-12-13, every rule set).** The stand-ins met it, but a real
22-year Living land run met it in 4 years of 22. A real player can't cover every moa from every
Pouākai, and stand-ins that answer every strike at once can. Storms still count toward the herd goal.

The bird goal works only because **birds now breed for being fed** (`fedClutch`). A hen the player has
fed lays for sure, and a full clutch; others lay a half to two thirds as
often as before. Fed means: a Berry
Cache this season or last (kea), five trees you have sown nearby (kākā, kōkako), or a Rimu Scramble
that summer (kākāpō). Sown trees still count when you come back four years later.

## 3. What the populations should be

- **Fewer kinds in each quadrant, more of each.** With all five moa everywhere in twos and threes, a
  fifth of grown hens had no cock of their kind to meet. Three or four kinds a quadrant, led by 6 of
  the year's moa, held the focus moa at 35 to 39 over the whole land after eight years, against 25
  to 36 with every kind. A larger opening cast (7 and 5) was mostly gone by then: the land carries
  50 to 60 moa after eight years whatever it starts with.
- **Out of view the Pouākai hunt at half the pace.** The land lost about 16 moa a
  year and hatched 7, mostly where nobody could help. With the whole preset you find 3 to 4 of the
  year's moa living there when you come back, where it was about 2.
- **Followers come on top of the floor of 4, not toward it.** This is what makes a good year
  carry over: about 3 moa go on with a good player and 1 with nobody, and years 5 to 8 open with a
  herd of 8 against 6 (before: 5 and 4).
- **Hunger a little slower** (0.6, was 0.7), winter plants a little richer (1.75, was 1.5) and Pouākai
  a little less hungry (0.0095, was 0.011).

Tried and dropped: hens laying every year (no more chicks: mates were the limit, not rest); Pouākai
turning to birds more readily (covering the moa then cost you the kea); much gentler Pouākai in view
as well (half the runs with nobody playing then reached year 12, so there was little left to do).

## 4. What each tool is worth

What a good player loses by never using one (`confirm`, 12 seeds, 12 years, tuned):

| Without | Years survived | Goals a year | Moa the year closes with |
|---|---|---|---|
| nothing (good player) | 12.0 | 2.5 | 8.1 |
| storms | 11.0 | 1.5 | 5.7 |
| winter and summer food | 11.3 | 2.4 | 7.7 |
| founded nests | 12.0 | 2.0 | 7.2 |
| bird tools | 12.0 | 2.4 | 8.0 |
| guiding storms (20 years) | same | same | same |
| mana at raids (20 years) | same | same | same |

The bird tools win the bird goal and the mast (section 2), but skipping them leaves more mauri for
the moa, so the total comes out level.

Spending on everything at random ("waste") gives 1.1 goals a year and 10.4 years, so spending alone
isn't rewarded. It is the one careless way to reach the mast goal, since it sows trees everywhere.

Score was 100 for each year and little else, so a learner (1,261) beat a good player (1,249). The
preset adds 40 for each goal met: nobody 1,108, learner 2,029, good 2,462 (`final`).

## 5. Bugs the benchmark found (fixed for both rule sets)

- The game **stopped with an error** when a new Pouākai had no free nest place
  (`Simulation._assignEagleNest`). One run in 192.
- Kea and kākā goals could ask for more birds than a flock can hold.
- In 7 of 40 runs the first year's kea were all hens or all cocks, so they could not breed.
- The glades' planting was shuffled in a way that differed between browsers for the same seed.
- *(Found in a real run, 2026-12-13.)* A Pouākai went after birds held at their floor, a kōkako say:
  it dived, the strike was refused, and it locked on again at once, back and forth. It now leaves
  them be (`mechanics.eagleSparesFloor`, every rule set).

## 6. What is still open

1. **Survival doesn't separate a learner from a good player.** Both reach year 20 in 9 runs of 10.
   Nobody playing lasts 6 to 13 years. The difference shows in goals, herds and score.
2. **A tended quadrant doesn't remember you** under Tuned: whoever played, 3 to 4 of the year's moa
   live there four years later. Tended and Living land answer this (section 7).
3. **The deep ice levels everyone.** From year 9 all herds open at about 5. The same fix would help.
4. **Guiding storms and raid mana** need a reason to exist: for example followers who can be lost on
   the walk in, and raids the herd can't win alone.
5. **Too much mauri for anyone who isn't busy.** A learner ends with about 2,100 unspent.
6. **Founded-nest chicks are hard** (about half of years). That may suit a goal; watch real players.

**How far to trust this.** The players are scripts. They show whether a rule rewards a strategy, not
whether it is fun or readable. Differences under about 0.2 goals a year, or 10 points in a goal's
percentage, are within chance at these run counts.

## 7. Tended and Living land

Tuned left one thing unsolved: a quadrant you tended came back no fuller than one you didn't. Two
rule sets were built on it to answer that, by what a place keeps rather than by a bonus.

**Tended:** lancewood seeds itself from a grown stand and speargrass from a worn-out patch, and both
are kept when the land is remade each loop. A hen well fed on her favoured plant lays as at a nest
you founded. A meal goes 1.4 times as far out of view. Young moa who leave home make for favoured
food (three plants of it count as room for one). The score counts every moa in the land at the end,
5 each, not only those in view.

**Living land:** Tended, and the lowland has stands of forest (about a quarter of it, more toward the
forest band), under which a Pouākai sees a moa only within half its reach. The pātōtara patch is the
berry cache: kea come to it from 400 away and feed there (which counts as feeding them, for the bird
goal and their clutches), and raid nests near it. The Berry Cache tool is gone. Forest Seed draws a
kākā in from the neighbouring quadrant with the most to spare, or from beyond the land, up to two a
year. It also widens that quadrant's forest band by 0.012 from the next loop, up to 0.05: six seeds
gave 0.036, and 42% of the ground just above the band was forest on the return.

What a quadrant held on the view's return, three years after the view left ("back": the year's moa
there before the followers came; `away` report), and what the run was worth. Six fresh seeds a
bench, 9 years each:

| Bench, seeds | Player | Tuned | Tended | Living land |
|---|---|---|---|---|
| `living`, 13-18: back | nobody | 4.2 | 4.4 | 4.0 |
| | learner who plants | 4.5 | 4.7 | 4.8 |
| | tender (plants, feeds, founds) | 4.1 | 5.2 | **6.4** |
| `living`: score | nobody | 1,133 | 1,271 | 1,197 |
| | tender | 1,799 | 2,019 | 1,978 |
| `living`: goals met | tender | 62% | 64% | 61% |

Under Tuned, a tended quadrant kept no more than one left alone. Under Living land the tender's comes
back with 6.4 moa against 4.0, and the gap in score between nobody and the tender grows from 670
(Tuned) to 780. The Living land tender meets the mast goal in 75% of years (33% under Tended) and the
bird goal in 57% (48%).

Two costs showed. **More of the year's moa were caught** (0.65 a year, 0.39 under Tended; the "none
caught" goal met in 74% of years, not 85%). **Fewer founded-nest chicks** (39%, 43% under Tended).
`living2` took Living land apart on the same seeds (tender):

| Living land... | Goals met | Founded | Caught a year | Bird | Mast | Back | Score |
|---|---|---|---|---|---|---|---|
| as in `living` | 61% | 39% | 0.65 | 57% | 75% | 6.4 | 1,978 |
| without the forest stands | 61% | 37% | 0.56 | 53% | 75% | 5.8 | 1,976 |
| without the berry-patch merge | 68% | 54% | 0.46 | 61% | 58% | 5.5 | 2,089 |
| **with forest cover** (now part of it) | 63% | 39% | 0.52 | 64% | 92% | 5.8 | 2,036 |
| with forest cover, floor of 3 | 59% | 33% | 0.48 | 57% | 75% | 5.5 | 1,965 |

- The **merge** is what costs founded nests: pātōtara set as winter food draws kea to the nests near
  it. That is the choice the merge asks of a player, and the stand-in players feed with it carelessly
  (they keep it 140 from their own nests; kea come from 400). A smaller pull would soften it.
- **Forest cover** won back part of the catches and raised the bird and mast goals, so Living land
  now has it, though the tender's quadrants came back a little less full with it (5.8, from 6.4).
  The `living` rows above were played before it was added.
- A **floor of 3** (focus moa topped up to 3 to open a year, not 4) cost a little everywhere and
  didn't widen the gap between players. The floor can come down later, once herds carry over on
  their own.

### Pātōtara, for kea or for moa (`berry`, `berry2`, `berry3`)

Living land's pātōtara was then made something to play either way. Kea come from 300, not 400. A
raid goes by numbers: 48% when the kea at the nest match its moa, 12 points either way for each kea
more or fewer (4 on 2 is 72%, and 80% with a mana). Kea two or more up who win take the nest
(`Simulation.keaTakeNest`): its clutch goes, its moa go to another of their nests, and through the
next season no moa lays there while kea feed round it. Grown berries feed any moa 1.3 times as well
and count toward a second egg. A kea hen in a patch's ring may lay there (`berryPatch.nest`). The
stand-in tender learnt the same play: berries by a rival nest only with the flock to take it, else
where no moa nest; mana to kea two up on a rival nest; no berries for its moa with four kea about.

`berry` (seeds 13-18, 9 years) came out even, and showed the tender rarely found an empty patch, so
the kea strategy wasn't being tried. With the search widened, `berry2` (seeds 13-28, 5 years) was
still even, and showed why: kea lay only in a short winter window (about 15 seconds of play), and
only when perched with a full crop, so a fed flock hardly ever laid, under any rules (about one chick
a kea year). Making the patch a nesting ground fixed that (`berry3`, same seeds):

| Tender, seeds 13-28, 5 years | Living land before | Living land now |
|---|---|---|
| Kea goal met, kea years | 12 of 32 | **25 of 32** |
| Kea gained in a kea year | -0.25 | **+1.13** (2.2 hatched, 1.1 hunted) |
| Goals met | 66% | 69% |
| Bird / grow / guard / founded / mast | 58 / 80 / 84 / 44 / 88% | 73 / 88 / 84 / 34 / 81% |
| Score | 1,361 | 1,388 |
| Pātōtara set a run | 6.3 | 4.6 |
| Nests the kea took (16 runs) | - | 2 in view, 5 away |

With nobody playing the two are the same (945 each; the kea goal 15 and 14 of 32), so the change is
in what a player can do. The cost is founded-nest chicks (44% to 34% of years): more kea in the land
raid more. Takeovers are rare: kea seldom outnumber a nest's moa by two.

How Tended was put together (`tend` and `tend2`, seeds 1-12, the tender's "back"): self-seeding
plants, well-fed hens and longer meals took it from 4.4 to 5.0. The young making for favoured food
did the most: 4.1 to 5.6 on fresh seeds, and 6.4 when two plants counted as room for one (three is
used, the gentler of the two). Taking the longer meals away again cost 0.6. Left out: more mates for
lone hens (5.1) and lancewood as cover (5.4). Goals met hardly moved in any of them, because the grow
goal counts from the herd the year opens with, so a fuller herd on the return raises the bar with it.
That is why Tended's score counts the land's moa.

## 8. Emergent (`emergent`, `emergent2`)

From a real 22-year Living land run, the user asked for Pouākai that rise and fall with their prey,
from an eyrie they go home to; no floors for kinds other than the year's own, with a kind that dies
out quietly back the next year; kea from a full flock uphill coming down to nest in a downhill
quadrant's forest in winter; and a Rimu Scramble that seeds forest. These are the **Emergent** rule
set, built on Living land (`LIVING_WORLD_PLAN.md` has how each works). Seeds 31-42, 10 years, three
players; 216 runs.

**The first version failed.** A hen laid once she had made two kills since she last laid. Across the
land the Pouākai went from 10 to 19 while the moa fell from 67 to 16 (22 runs; stopped there). A hungry
Pouākai always finds something, a bird if not a moa, so how often it eats hardly changes with the moa's
numbers, and nothing died of age. So now a hen also needs six moa within 300 of her eyrie for each
grown Pouākai nesting near, and an old one dies at about eight. With that the Pouākai fell with their
prey, and a quadrant with more moa held more of them:

| Pouākai in the land at each year's close (all players) | 1 | 4 | 6 | 8 | 10 |
|---|---|---|---|---|---|
| Living land (counted as a share of the moa, more each loop) | 9.0 | 9.4 | 13.3 | 13.4 | 13.6 |
| Emergent | 9.3 | 9.2 | 7.6 | 7.8 | 7.6 |
| *Moa in the land, Living / Emergent* | *71 / 66* | *72 / 62* | *57 / 49* | *50 / 48* | *40 / 43* |

(By quadrant, moa against Pouākai: r = 0.32 under Emergent, 0.0 under Living land, where they are
dealt out as a share whatever happens.)

**A moa is a meal that lasts** (`eagleLife.meal`, `emergent2`). Without it, each Pouākai killed more
than the old ones, which held off hunting above their share: fewer Pouākai, but fewer of the year's
moa in the land too. A moa now feeds one 25 more than its hunger shows, so it grows no hungrier for a
while.

| Goals a year: nobody / learner / tender | Score | Year's moa in the land after 4, 8 years (tender) | Of the year's moa caught in view a year (tender) |
|---|---|---|---|
| Living land: 0.48 / 0.93 / 2.03 | 1,257 / 1,574 / 2,045 | 54, 41 | 0.63 |
| Emergent, no meal: 0.48 / 1.02 / 2.07 | 1,259 / 1,626 / 2,073 | 41, 35 | 0.29 |
| **Emergent (meal 25): 0.68 / 1.19 / 2.09** | **1,483 / 1,764 / 2,157** | **49, 49** | 0.25 |
| Emergent, meal 45: 0.67 / 1.07 / 2.09 | 1,499 / 1,729 / 2,165 | 51, 50 | 0.22 |

What a player tends lasts longer: the learner's moa of the year in the land after eight years, 33
under Living land, 43 under Emergent. Nobody playing does better too (10 years in all 12 runs, 8.8
under Living land), and meets the herd goal more often (33% against 18%), so the herd goal tells
nobody from the tender less well than before (84% for the tender). The meal of 45 changed little
more. Emergent's other parts, each taken away in turn (`emergent`, without the meal):

| Tender, 10 years | Goals a year | Year's moa in the land after 4, 8 | Moa in the land, year 10 (all players) |
|---|---|---|---|
| Emergent, no meal | 2.07 | 41, 35 | 31 |
| ... with the old Pouākai | 2.12 | 54, 45 | 36 |
| ... with the floors kept | 2.02 | 39, 32 | 40 |

The floors' going costs moa across the land (40 to 31): a kind that dies out in a quadrant is back
the next year, but as two. A single run kept watch on the returns: about three kinds brought
back across the land each year.

**A stricter herd goal** (`emergent3`, the seeds of `emergent`): asking for two more than the year
opened with, not one, made it harder for everyone alike. Met by nobody, a learner and the tender
in 9%, 48% and 70% of years, against 28%, 70% and 88% (the gap between nobody and the tender is 60
points either way), and the tender's goals fell from 2.18 to 1.96 a year. So it stays at one. (These
Emergent runs met 0.63, 1.13 and 2.18 goals a year, against 0.68, 1.19 and 2.09 in `emergent2`: the
same rules but for the downhill kea's feeding, and within chance.)

**Twenty years** (`emergentLong`, fresh seeds 43-50, nobody and the tender). Emergent's Pouākai
neither died out nor ran away: across the land they stayed between 3 and 12, mostly 6 to 10, rising
and falling in a run as its moa did (9, 5, 12, 10 in one), where Living land's were dealt up to 13
to 17. About two quadrant-years in a hundred closed with none.

| 20 years | Years lasted, nobody playing | Tender: goals a year | Tender: year's moa in the land after 4, 8, 12 | Tender: score |
|---|---|---|---|---|
| Living land | 10.9 | 1.74 | 52, 41, 24 | 3,558 |
| Emergent | 14.9 | 2.07 | 46, 51, 41 | 3,946 |

So Emergent is kinder over a long run: the Pouākai don't grow in number each loop as Living land's
do, and the deep ice is what thins the herds.

Kea coming downhill and the Scramble's young trees aren't in these benches: the stand-ins don't
play for the first, and shake the rimu once or twice a run. Watched in one run (seed 3, 4 years): a
hen came down from an uphill flock of five to the low quadrant in view, which had a cock, and flew
home in spring. She first had nothing in her crop, since a kea ate only within its band on the hills;
now one that has come down feeds in the forest and stays by her perch there. She then came to the
kea's own chance of laying, and missed it. The Scramble's two young trees, round the one rimu it
shook, were alive and growing (0.4) a year on.

## 9. Thirty years, and two real runs (`long30`)

The user sent two of their own Living land runs, both 22 years. Both ended in year 23's winter
with Little Bush Moa gone from the land. Years 18 to 23 are full glacial (cold index 0.95), apart
from a cooling year 22, and the climate's course is the same in every run. So `long30` plays Living
land and Emergent for 30 years: fresh seeds 51-58, nobody, a learner who tends, and the tender; 48
runs, 78 minutes.

**The user plays Living land about as well as the tender** (their run of 2026-12-13):

| | Years | Goals a year | Herd goal, years 1-8 / 9 on | Founded nest | Bird goal | Mast goal |
|---|---|---|---|---|---|---|
| The user | 22 | 1.45 | 75% / 13% | 39% | 68% | 5 of 6 |
| Tender | 29.5 | 1.54 | 88% / 35% | 48% | 67% | 39% |
| Learner who tends | 29.9 | 0.74 | 64% / 35% | 8% | 30% | 9% |

The user missed the herd goal every year from 15 on. That's Living land's long game, not their play:
after year 12 the land settles at about 30 moa, 8 of them little bush moa and 8 upland, under about
13 Pouākai, and nobody meets the herd goal much. The tender's runs reached year 30 in 7 of 8 and the
learner's in 7 of 8. Each run lost ended with Little Bush Moa (years 26 and 29). From year 9, the tender's land closed
each year with 5 little bush moa or more, until the one run that lost them. Two or three a patch don't
outlast many full glacial winters, and the user's two runs went over that edge sooner.

**Emergent, over thirty years:**

| 30 years | Years lasted | Goals a year | Herd goal, years 1-8 / 9 on | Founded / bird / mast | Moa in the land after 4, 12, 20, 28 | Little bush / upland moa after 20 | Pouākai after 20 | Score |
|---|---|---|---|---|---|---|---|---|
| Living land, nobody | 12.1 | 0.46 | 17% / 3% | 0 / 40 / 12% | 65, 33, -, - | - | - | 1,598 |
| Emergent, nobody | 14.1 | 0.53 | 20% / 16% | 0 / 44 / 3% | 55, 20, -, - | - | - | 1,822 |
| Living land, learner who tends | 29.9 | 0.74 | 64% / 35% | 8 / 30 / 9% | 71, 34, 32, 30 | 7.8 / 8.8 | 13.1 | 4,026 |
| Emergent, learner who tends | 30.0 | 1.44 | 83% / 78% | 25 / 51 / 5% | 61, 34, 35, 47 | 11.3 / 20.5 | 7.1 | 4,998 |
| Living land, tender | 29.5 | 1.54 | 88% / 35% | 48 / 67 / 39% | 74, 36, 31, 30 | 8.6 / 8.5 | 13.9 | 4,931 |
| Emergent, tender | 30.0 | 2.03 | 94% / 76% | 56 / 82 / 20% | 65, 45, 41, 46 | 10.8 / 26.1 | 7.5 | 5,707 |

- **Every played Emergent run lasted 30 years** (16 of 16). The herd goal holds after year 8, and the
  land's moa come back after year 12 where Living land's stay low. Pouākai stay near 7, against
  Living land's 13 dealt as a share. Of the year's moa, 0.28 a year are caught in view for the
  tender, against 1.05.
- **The upland moa pull ahead.** Under Emergent they outnumber the little bush moa two to one across
  the land from year 12. Nobody playing lost Little Bush Moa in 7 of 8 runs, and a learner's land
  fell as low as 2. So in Emergent, Little Bush Moa is still the kind to watch. Under Living land
  the two stay level.
- **Birds are easier, the mast goal harder.** The tender met 82% of bird goals (kākā 61 of 64)
  against 67%. The mast goal (mauri gained in the kākā year) was met 20% of the time against 39%;
  the bench doesn't yet say why.
- **"[X] is out-competing [Y]!"** At "twice as many, and three more" in the patch in view, it would
  have said so in 34-38% of Living land years and 57-59% of Emergent's: too often. It now asks for
  three times as many and four more: about 16-24% of Living land years and about 40% of Emergent's,
  where the upland moa really do pull ahead.

## 10. Hard years (`hard30`)

The user's 82-year Emergent run (2026-12-13) placed nothing after year 44 and lasted to year 83; its
plants grew ever denser. Benched, Emergent's tended land held 249 plants a quadrant in year 1, 405 by
year 16, 649 by 24 and 832 by 30. Grown lancewood can't be eaten, never died and kept seeding. The
herd it opened with each year never fell below 4, the floor. **Hard years** (from Emergent) gives
plants lives and a cap, and hardens the land in steps from year 9 (LIVING_WORLD_PLAN.md). `hard30`
plays both for 32 years on seeds 61-68: nobody, a learner who tends, the tender, and the tender who
stops at year 12 (`tender-idle12`, as the user did); 64 runs, about 95 minutes.

| 32 years | Years lasted (each) | Herd goal, years 1-12 / 13 on | Moa in the land, years 20 / 32 | Plants a quadrant, years 20 / 32 |
|---|---|---|---|---|
| Emergent, nobody | 21.1 (7-32, 3 of 8 to the end) | 23% / 18% | 19 / 27 | 209 / 257 |
| Hard years, nobody | 14.1 (7-19) | 24% / 19% | - | - |
| Emergent, stops at 12 | 24.3 (13, 13, 14, 26, 32 ×4) | 82% / 42% | 25 / 24 | 418 / 678 |
| Hard years, stops at 12 | 23.4 (12, 17, 20, 23, 25, 26, 32, 32) | 89% / 38% | 23 / 19 | 282 / 294 |
| Emergent, learner who tends | 32 (all) | 68% / 79% | 35 / 35 | 385 / 697 |
| Hard years, learner who tends | 32 (all) | 67% / 58% | 19 / 20 | 276 / 311 |
| Emergent, tender | 30.6 (one lost at 21) | 82% / 79% | 37 / 41 | 527 / 891 |
| Hard years, tender | 32 (all) | 89% / 74% | 30 / 26 | 344 / 433 |

- **Plants stay level.** A Hard years quadrant holds about 300 plants from year 12 on, where
  Emergent's climbs past 650.
- **The land thins, and the tender keeps up.** Every Hard years tender run reached year 32, using
  more storms (about 115 mauri a year from year 20, against 100). The learner's herd goal falls from
  79% to 58% after year 12, but all eight of its runs still reached year 32.
- **Stopping at 12 isn't punished much harder.** Six of eight runs ended between years 17 and 26,
  against five of eight between 13 and 26 under Emergent. Two still reached year 32.
- **What kept the land up: moa made from nothing.** Each year about 15 moa were made up across the
  land: about 3 to bring the year's herd to its floor, and about 8 of the other kinds back where one
  had died out of a quadrant (heavy-footed, stout-legged and giant moa mostly), each a pair from
  nowhere. A lone moa was also sent a mate "from far off" every autumn.
- **A pair hardly ever breeds.** In years a zone moa opened with two or fewer, the year's own kind
  laid in 41% of played years, and its rival (the other zone moa, not the year's) in 14%. A probe of
  each hen through her laying window (seed 61, 22 years) found why: hens made up to the floor have
  no nest and wait two years for one; a hen who laid last year rests a year in two; the only cock is
  her son or brother; there is no cock; or he is out of reach. Round 2 (section 11) answers these.

## 11. Hard years, round 2 (`hard2`, `hard3`, `hard4`)

The user's 17-year Hard years run (2026-12-14) ended at year 18, when Little Bush Moa died out. They
placed nothing in years 16-18, and their bird goals were met by birds sitting at their caps. They
found that two bush moa in an upland year (or the other way round) could hardly be made to breed,
however much they were fed. Round 2 makes a fed pair breed, and stops making zone moa from nothing
late. A new stand-in, the **pair feeder** (`pair`), places a patch of the season's food (wharariki
in winter, else pātōtara) by each grown moa of a zone kind that has three or fewer, in its laying
season and the season before.

- **A pair you feed can breed** (`tendedPair`). A moa fed at a pātōtara or wharariki the player grew
  is *tended* for a season. While tended, its mate reach is 1.5 times longer and its cock's rest after
  mating is halved. A hen also lays even in a year she would rest, settles a nest (nearby, or her own)
  without the two-year wait, and in her laying season or the one before calls a cock over from next
  door when there is none here. In a trial, a lone hen and cock of one kind were cut out of a real
  game in the season before laying (six seeds), and her nest was taken from her:

  | Lone pair, laid in | Upland | Little bush |
  |---|---|---|
  | Fed, round 2 | 6 of 6 | 6 of 6 |
  | Fed, without the round 2 rule | 3 of 4 | 1 of 6 |
  | Not fed, round 2 | 3 of 4 | 0 of 6 |

  Across `hard4`, where a zone kind opened a year with two or three, it laid in 42-46% of the year's
  rivals for the pair feeders, against 24-36% for the players who don't feed pairs, and 14-26% under
  round 1.

- **No zone moa from nowhere, late** (`hardening.nextDoor`, `nextKinds`). From year 13, an upland or
  little bush moa gone from a quadrant comes back only as a hen and a cock walking over from a
  neighbour that can spare them, and a lonely one's mate comes only from next door. In the first try
  (`hard2`) no kind at all came from nowhere: about 0.3 moa a year were made up from year 13, against
  13 before. But the Pouākai starved, from about 7 in the land to 2-4 by year 20 and none in some
  quadrants. In `hard3` the other moa kinds come back again, and only the two zone moa don't.

- **Pouākai come back to a thinned land** (`eagleLife.colonise.moa` 5, from 8). Two of `hard3`'s
  eight runs with nobody playing lasted to year 30. Their land had lost its Pouākai, never again held
  the eight moa that draw one back, and its last pairs lived on with nothing hunting them.

| 30 years, seeds 61-68 | Round 1 (`hard30`, to 32) | `hard2` | `hard3` | `hard4` (kept) |
|---|---|---|---|---|
| Nobody | 14.1 (7-19) | 14.4 (one to 30) | 16.6 (two to 30) | **12.9 (7-19)** |
| Stops at 12 | 23.4 (two to the end) | 18.1 (two to 30) | 18.0 (13-29) | **15.8 (13-21)** |
| Learner who tends | 32, all | 29.4 | 29.4 | **27.1 (five of eight to 30)** |
| Tender | 32, all | 27.9 | 28.9 | **23.9 (four of eight to 30)** |
| Tender who feeds pairs | - | 26.5 | 27.6 | **27.3 (six of eight to 30)** |
| Learner who feeds pairs | - | 28.4 | 28.4 | **26.6 (five of eight to 30)** |
| Pouākai in the land, year 20 (tender) | 7.3 | 1.7 | 4.9 | **7.2** |

- **The late game needs tending now.** Left alone from year 12, every `hard4` run is over by year 21;
  in round 1, two of eight reached the end. Even the tender, who places all season, loses half its
  runs between years 13 and 21. The stand-ins that feed the out-competed kind's pairs keep the most.
- **The herd goal is harder from year 13** (48-58%, against 58-74% in round 1), and fewer moa are in
  the land by year 28 (14-21, against 20-26).

## 12. Mauri that falls every four years (`mauri1`)

The user asked (2026-12-14) that in Hard years mauri per second fall by ×0.8 every four years, and for
a bench of ways to cut mauri or rewards so that the late game bites. Built as `mechanics.mauriDecay`
(dial `mauriDecay: { every: 4, passive: 0.8 }`, Hard years only; `Game.mauriDecay`): the rate is
multiplied by 0.8 once each loop of the four quadrants, so ×1 in years 1-4, ×0.8 in 5-8, ×0.64 in
9-12, ×0.51 in 13-16 and ×0.33 in 21-24. The on-screen rate shows it. A `rewards` factor would do the
same to every other kind of mauri (eagles fed, hatching, eating); it is off. Year records now carry
`earnedBy`, the year's mauri by source.

**Where mauri comes from** (Hard years, no cut): about 90% is the steady income. Eagles fed give 3-6%,
hatching 2-3%, and `eat` 0-5%. `eat` is paid for a meal only while the bank is under 50, a floor that
keeps a player able to act.

Seeds 61-68, 26 years, eight runs a cell:

| Years lasted (runs to year 26) | No cut | Rate ×0.8 a loop (kept) | Rewards ×0.8 too | Both ×0.7 a loop |
|---|---|---|---|---|
| Tender | 22.9 (4) | **19.8 (2)** | 19.8 (0) | 16.4 (0) |
| Tender who feeds pairs | 24.5 (6) | **20.4 (3)** | 19.9 (1) | 16.9 (0) |
| Learner who tends | 24.3 (6) | **24.5 (7)** | 24.5 (7) | 22.4 (2) |
| Stops at 12 | - | 15.9 | - | - |
| Nobody | - | 10.3 | - | - |

| Banked at a year's end (years ending under 60) | 9-12 | 13-16 | 17-20 | 21-26 |
|---|---|---|---|---|
| Tender, no cut | 370 (6%) | 378 (3%) | 296 (4%) | 201 (6%) |
| Tender, ×0.8 | 87 (25%) | 62 (42%) | 45 (81%) | 48 (67%) |
| Tender who feeds pairs, no cut | 81 (31%) | 86 (34%) | 69 (55%) | 66 (49%) |
| Tender who feeds pairs, ×0.8 | 65 (47%) | 51 (73%) | 45 (72%) | 40 (89%) |
| Learner who tends, no cut | 1664 | 2046 | 2497 | 2861 |
| Learner who tends, ×0.8 | 1137 | 1071 | 1050 | 771 |

- **×0.8 a loop does what was asked, and mostly late.** Years 1-4 are untouched, and through year 12
  the tenders meet the herd goal as often as without it (74-81%). From year 13 a tender ends most
  years with under 60 banked, and its herd goal falls from 60% to 44% (66% to 40% for the one who
  feeds pairs). It lasts three to four years less, and half as many reach year 26. Kept.
- **Cutting the rewards too changes nothing that can be measured.** They are a tenth of all mauri.
  As the rate falls, the one that grows is `eat`, 11-21% of a tender's mauri from year 13. It is the
  floor under a spent bank and softens the cut, as it should. Not kept.
- **×0.7 on both is too much.** The tenders last 16-17 years and none reaches 26, and even the learner
  loses six of eight early. The aim was a late game that needs tending by years 20-24, not one lost
  by 17.
- **A saver isn't touched.** The learner who tends spends about 150 a year against 200-350 earned,
  has 1100 banked by year 12, and with the cut still has 770 at year 26. It lasts as long as before.
  A cut in income only bites a player who spends what they earn. To reach a saver, the cost would
  have to fall on the bank itself (a slow fade of mauri above some amount) or prices would rise each
  loop. Neither is built.
- **The Pouākai fix (made at the same time, every rule set) makes early hunts surer.** In years 1-4
  the Pouākai kill about 0.6 more moa a year than in `hard4` (4.1-4.3 to 4.6-5.0), from as many hunts:
  a hunter is no longer held back near its mate at the eyrie. From year 5 they kill as many as before.
  Without the cut the stand-ins last about as long as in `hard4` (tender: four of eight to the end in
  both). Nobody lasts 10.3 years against 12.9, but seed by seed it moves both ways (4 to 16).

## 13. The sky's storms (`storms`)

The user asked (2026-12-15) that the storm come off Endless Simulation's toolbar: the sky keeps one
up over the quadrant in view, on high ground well in from the edges, and the player calls one more a
year, in a Storms mode that also moves them (`mechanics.skyStorms`, `STORM_SKY` in `mauri_skies.js`;
all rule sets). A storm of the sky's lasts 45-75 seconds, and the next gathers as it clears; the
player's lasts 60 (it was 20, with a ten-second recharge and 40 mauri). The stand-ins move the
nearest storm, as before, and call the year's only when there is none to move.

Seeds 1-6, 8 years, six runs a cell, against the code before it:

| | Years lasted | Goals met | Herd at the end | Banked | Storms called a year | Storms moved a year |
|---|---|---|---|---|---|---|
| First build, nobody | 4.7 → 4.8 | 25% → 33% | 2.8 → 2.6 | 958 → 1052 | - | - |
| First build, learner | 8 → 8 | 40% → 37% | 5.1 → 4.8 | 845 → 1160 | 1.9 → 0 | 4.9 → 6.2 |
| First build, good | 8 → 8 | 69% → 71% | 5.4 → 5.4 | 292 → 340 | 1.5 → 0.1 | 8.0 → 11.4 |
| Living land, learner | 8 → 8 | 30% → 28% | 7.4 → 7.5 | 1112 → 1279 | 1.5 → 0 | 1.7 → 4.0 |
| Living land, good | 8 → 8 | 71% → 70% | 10.6 → 10.1 | 536 → 598 | 1.3 → 0 | 5.3 → 9.9 |

- **The balance barely moves.** Goals and herds are within a few points either way, which six seeds
  can't tell from chance. The sky's storm gives a little cover to someone who does nothing (a third of
  goals met against a quarter), since it stands on the high ground where the upland moa feed.
- **Storms are moved rather than called.** With one always up, the stand-ins hardly ever call theirs
  (0.1 a year) and move storms half as often again. They save the 40 mauri a call cost: 50-300 more
  banked by year 8.

## 14. Hard years, round 3 (`hard6none`, `hard6r2`, `hard6`)

The user sent three Hard years runs (2026-12-15): one played for 16 years (128 things placed; it
ended in year 17 when Upland Moa died out), and two left to themselves that lasted 9 and 13 years.
Their ask: a land nobody tends should quite consistently not last through year 8, and a player who
engages and chooses well should be able to last to year 16 and more.

- **Why a land left alone lasted.** Each quadrant's herd held at four to six. As each year opened the
  year's own kinds were made up to four, and out of view the Pouākai hunted at half pace (Tuned's
  `awayHunt` 0.5), so a herd left at about 4.7 came back at about 3.7. A year that opened with five or
  six of the year's moa was lost 1% of the time; with three or four, 13%; with two or fewer, 39%.
- **Round 3's numbers** (in Hard years itself, as round 2 was): the year's own kinds made up to three
  (`floors.focus` 3); the hardening from year 5, not 9 (steps at 5, 9, 13 and 17; at year 5 the floor
  falls to two, and stays there); Pouākai that hunt as hard out of view as in it (`awayHunt` 1), and
  get hungry three quarters faster again (`eagleHungerRate` 0.0165, from 0.0095). Storms still turn
  the hunts in view away.
- **Three faults that ended runs, played or not** (fixed in Hard years only):
  - *The herd in view walked off the land* (`keepHerd`). The year's own kinds in view could be sent
    next door, a hen or cock to be a lonely moa's mate, or a pair late in the hardening. In 41 of 176
    losses benched with nobody playing, the herd ended with fewer deaths than moa: the last of it had
    walked off (seed 77: a little bush hen and her chick, in autumn).
  - *A walk that got nowhere was never given up* (`walkGain`). A walk counted as getting on when it
    was 400 nearer in distance squared: half a unit, 480 units off. Now it must be ten units nearer;
    twelve seconds four times running without that and the walk is given up, and the moa makes its
    home where it stands.
  - *Moa were brought in where the land leads nowhere* (`entryReach`). The way in over an edge was
    checked against the land's coarse regions, which take a pocket behind a thin ridge, or a sliver
    by a corner, for open ground. Seed 62: a made-up upland pair came in to a walled pocket in the
    south-east's north-east corner with nothing to eat, and pushed all year for a glade beyond the
    ridge (the walk above), starving. Seed 67: a little bush pair set down by the north-east corner
    never moved. Now the way in must lead 120 units onto the land, by a flood in six-unit steps. With
    a floor of two the year's herd is often just that pair: before this check, five of the six runs
    the stand-ins who tend lost before year 16 ended with a pair or three starving in view, hunted by
    nothing.
  - In First build the first fix alone kept a land left to itself 6.0 years against 4.8, and the
    good stand-in met 80% of its goals against 71% (seeds 1-6, 8 years), so the other rule sets keep
    the faults as built. With the switches off, First build and Living land replay those 30 runs of
    `storms` exactly.

Nobody playing, seeds 61-84, 12 years at most. Years lived are whole years; "by year 8" counts runs
that lived seven or fewer.

| Nobody, 24 seeds | Years lived, mean (median) | Over by year 8 | Over by year 10 | Longest |
|---|---|---|---|---|
| Round 2, as it was | 10.0 (11) | 5 | 7 | 10 to the end |
| Round 2's numbers, the three fixes in | 10.2 (12) | 3 | 9 | 14 to the end |
| Round 3, Pouākai at 0.0143 | 5.7 (5) | 16 | 24 | 9 |
| Round 3, Pouākai at 0.0155 | 6.0 (6) | 17 | 21 | 2 to the end |
| **Round 3, Pouākai at 0.0165 (kept)** | **5.4 (5)** | **18** | **22** | **10** |

| Nobody, years 1-4 / 5-8 | Herd it opens with | Killed in view | Starved | Hatched |
|---|---|---|---|---|
| Round 2 | 7.1 / 6.0 | 1.9 / 1.3 | 0.2 / 0.5 | 1.3 / 0.9 |
| Round 3 | 5.2 / 2.4 | 2.5 / 1.6 | 0.0 / 0.1 | 1.0 / 0.4 |

The stand-ins who tend, seeds 61-68, 24 years at most, Pouākai at 0.0165:

| 24 years | Years lived | Goals met, years 1-8 / 9-16 / 17-24 | Herd at the year's end, same |
|---|---|---|---|
| Tender who feeds pairs | 24, all | 63% / 51% / 41% | 6.0 / 3.3 / 2.6 |
| Tender | 24, all | 56% / 45% / 40% | 5.7 / 2.9 / 2.5 |
| Learner who tends | 24, all | 35% / 29% / 27% | 5.6 / 2.6 / 2.6 |
| Learner | 24, all | 31% / 19% / 19% | 5.0 / 2.5 / 2.5 |
| Tender who stops at year 12 | 13.6 (12-17) | - | - |

- **A land left alone is over by year 8 three times in four, and by year 10 eleven in twelve.** Round
  2 left alone lasted ten years on average, and ten of 24 runs reached the end. The fixes alone make a
  land left alone last a little longer (no herd walks off, no pair starves in a pocket), so the
  numbers carry the change: a herd made up to three, then two from year 5, hunted out of view as in it.
- **The hungers are close.** From 0.0143 to 0.0165 is two runs in 24 over by year 8, about what the
  seeds alone move. 0.0165 is kept as the surer: none of its runs reached the end, and the stand-ins
  who tend lost none of 32 runs (at 0.0155, five ended before year 24, two of them in year 8).
- **Tending keeps a pair, not a herd, from year 9.** The tenders' herds end the year at two or three
  from year 9 on, and they meet 40-50% of goals. A tender who stops at year 12 is over within one to
  six years of stopping.
- **The stand-ins storm every hunt they see.** A real player moves storms less, so a real run that
  engages will end sooner than theirs. If the user's own runs that engage now end well before year
  16, 0.0143 is the gentler setting benched here.

## 15. Refugia (`refugiaNone`, `refugia`)

The trial of 2026-12-23: causes in place of set numbers (LIVING_WORLD_PLAN.md has the rules). The question
here is whether it is as hard as Hard years, and whether planting shows. A new stand-in, the **keeper**, is
the tender who feeds pairs and also reads what Refugia shows: Forest Seed only where two or more birds carry it, on
the spot where most trees will outlast the ice, and a hungry visitor's own plant set down beside it.

Nobody playing, seeds 61-84, 12 years at most ("by year 8" counts runs that lived seven or fewer):

| Nobody, 24 seeds | Years lived, mean (median) | Over by year 8 | Over by year 10 |
|---|---|---|---|
| Hard years | 4.8 (4) | 21 | 22 |
| **Refugia** | **4.5 (4)** | **20** | **24** |

The stand-ins who play, seeds 61-68, 10 years:

| 10 years, 8 seeds | Reached year 10 | Goals met, years 1-5 / 6-10 | Kākā and kōkako in the land, same | Planted trees standing, same |
|---|---|---|---|---|
| Hard years, tender who feeds pairs | 6 | 59% / 52% | 24 / 33 | 27 / 21 |
| Refugia, tender who feeds pairs | 7 | 60% / 57% | 27 / 41 | 23 / 48 |
| Refugia, keeper | 7 | 57% / 57% | 25 / 39 | 45 / 90 |
| Hard years, learner (plants no trees) | 8 | 33% / 28% | 24 / 31 | 0 / 0 |
| Refugia, learner (plants no trees) | 8 | 35% / 30% | 23 / 26 | 0 / 0 |

- **As hard as Hard years.** Left alone, and with the same player, the two are within what the seeds move.
- **What the tuning round changed.** Before it every quadrant kept five of each forest bird and sent the rest
  away, so a planted forest didn't show: 4.5 kākā and 4.8 kōkako where 30 or more planted trees stood, 3.1 and 3.0 where
  hardly any did. With a bird to every 12 grown trees it is 10.6 and 6.1 against 3.4 and 2.4 (years 4-10). A
  land where nobody plants trees holds fewer than it did (learner, 26 against 31).
- **Visitors.** One who wanted twice a resident's food stayed half the time with nothing planted. Runs
  where none could settle gave the whole curve at once: at 2.5 times, 30% would stay with nothing planted, 53% with one patch
  set by them and 65% with two, the widest gap between planting and not. Played at 2.5: 34% and 71%.
- **Kākā are not won by planting under them.** They stay 6 times in 24 with nothing planted and 6 in 17 with two
  Forest Seeds: a seed is about five trees, and they come up as the visit ends. Kea answer best (5 of 15,
  18 of 18). A forest planted the year before is what holds a kākā.
- **Reading the ice keeps trees, not goals.** The keeper has twice the planted trees standing of the tender who
  plants anywhere, and no more birds or goals in ten years. It won one run (the kōkako stretch goal, year 4); the others won none.
  If planting for the ice should pay more than that, it is the next thing to tune.
- Eight seeds are few: a run or two lost, or five points of goals, is about what they move alone.

## 16. Running it

```
node tools/ecobench.js run --name confirm       plays a plan (about 45 minutes on 18 of 20 threads)
node tools/ecobench.js detail --name confirm    goals, herds and the land, by player
node tools/ecobench.js run --name mine --players none,learner,good --seeds 1-8 --years 8 --set awayHunt=0.7
```

- `tools/node_game.js` runs the real game, undrawn, in Node: about 5 seconds a game-year.
- `tools/ecobench_players.js` is the stand-ins; `tools/ecobench_plans.js` the benches, and rules tried
  before they were built.
- Results go to `_bench/` (not in the repository). A stopped bench carries on where it was. Don't
  edit game files while one runs: each run loads them afresh.
- The rule sets are `ENDLESS_SIM_RULES` in `levels/level_endless_simulation.js`, each a set of changes
  to `ENDLESS_SIM_DIAL` (and the cast) over the one it is built `from`; `ENDLESS_SIM.use(key)` puts
  one in force. A bench variant names one with `rules: 'tended'` and changes dial keys beside it
  (`'floors.focus': 3`, `lowlandForest: null`); `--rules living` does the same from the command line.
- `node tools/ecobench.js away --name living` shows what each quadrant kept while the view was away:
  its own moa as the view went on, after each year away, and on the view's return ("back").

| Bench | Runs | What it asked |
|---|---|---|
| `baseline` | 192 | 16 players on the mode as it was |
| `world`, `world2` | 312 | Pouākai, breeding, food and herd sizes |
| `cast` | 136 | Opening populations; first version of the goals and fed birds |
| `confirm` | 192 | The preset against the mode as it was, each main tool taken away; fresh seeds |
| `long` | 70 | Twenty years |
| `final` | 60 | The finished preset, fresh seeds again |
| `tend` | 96 | What a tended quadrant keeps: self-seeding plants, mates, meals out of view |
| `tend2` | 90 | The same on fresh seeds, a part at a time |
| `living` | 72 | Living land against Tended and Tuned; a floor of 3 |
| `living2` | 48 | Living land a part at a time, and forest cover |
| `berry` | 48 | Pātōtara for kea or moa: Living land before and after, without the takeover, without the berry meal |
| `berry2` | 64 | Before and after on 16 seeds, 5 years, the empty-patch search widened |
| `berry3` | 64 | Again, with the patch a nesting ground for kea |
| `emergent` | 144 | Emergent against Living land; without its Pouākai, without its returns |
| `emergent2` | 72 | A moa a meal that lasts, two sizes |
| `emergentLong` | 32 | Emergent and Living land over twenty years |
| `emergent3` | 72 | Emergent's herd goal at one more and at two more |
| `long30` | 48 | Living land and Emergent over thirty years, beside the user's own runs |
| `hard30` | 64 | Hard years against Emergent over 32 years; a tender who stops at year 12 |
| `hard2` | 64 | Round 2 of Hard years (fed pairs breed; no moa from nowhere from year 13); pair feeders |
| `hard3` | 48 | The same, with only the zone moa kept from coming from nowhere |
| `hard4` | 48 | The same, with Pouākai drawn back to five moa (kept) |
| `mauri1` | 112 | Hard years' mauri per second ×0.8 a loop (kept); rewards cut too; ×0.7 on both; none |
| `refugiaNone` | 48 | Refugia against Hard years, nobody playing, 24 seeds, 12 years |
| `refugia` | 40 | Refugia, tuned, against Hard years with the stand-ins who play, and the keeper, who goes by what Refugia shows; 8 seeds, 10 years |
| `storms` | 60 | The sky's storms and the year's call against the Storm tool, First build and Living land |
| `hard6none` | 72 | Hard years round 3 left alone, the Pouākai at three hungers (0.0165 kept) |
| `hard6r2` | 48 | Round 2 as it was, and with round 3's three fixes, left alone |
| `hard6` | 80 | Round 3 with the stand-ins who tend, and one who stops at year 12, 24 years |
