# ALPINE_FLORA; background plants for the tops, by height

Which alpine plants belong in the game's Kahurangi, and where on the land each should grow.

**Last updated:** 2026-12-30. **Status:** three plants are in the game, with placeholder art: vegetable
sheep, mat daisy and edelweiss (`mauri_alpineflora.js`; section 5 says how). The rest is a plan. So are two
pieces of text: the opening tip of Endless Simulation (`es_refugia`) and the Field Guide's Alpine Plants
entry (section 6).

**Main source:** the photographed chapters of G. A. Knox (ed.), *The Natural History of Canterbury*
(Reed, 1969), mostly C. J. Burrows, "Alpine Grasslands", pp. 133–166. Page numbers below are that
book's. It describes Canterbury, so every plant was checked against Kahurangi records (section 2).

---

## 1. The short version

- **Every group asked for grows in Kahurangi**: mat daisies and vegetable sheep (*Raoulia*),
  edelweiss (*Leucogenes*), *Haastia*, alpine lilies (*Astelia*) and piripiri / bidibid (*Acaena*).
- **Haastia is not the edelweiss.** They are two genera, listed side by side on p. 135. The New Zealand
  edelweiss is *Leucogenes*. The famous giant cushion, *Haastia pulvinaris*, is not on any Kahurangi
  list read here; the loose woolly *H. sinclairii* is.
- **Leave out *Hebe haastii*.** Its range is right for Canterbury and too far south for this game. Use
  its near relative *Veronica macrocalyx* var. *humilis*, which used to be called *Hebe haastii* var.
  *humilis* and grows on Mt Arthur.
- **Add one more: tikumu (*Celmisia*).** The book calls it "particularly prominent", it is on all seven
  Kahurangi lists, and it is what most people picture as a mountain daisy.
- **The scree is where they are needed most.** The band from 0.66 to 0.80 grows no food, and it is
  about a fifth of the land in year 1. It is the natural home of cushions, mats and edelweiss.
- **Make them scenery, not `plantTypes`.** As ordinary plants they would push out moa food and feed the
  kea (section 5).

---

## 2. The plants

"Lists" counts how many of seven field lists by A. P. Druce the plant is on: Mt Arthur (marble; eastern),
Mt Owen (marble; eastern), Mt Peel and the Tablelands, Iron Hill to the Lockett Range, and the Cobb
Valley, made between 1958 and 1977.

| In the game | The real plant to draw | Lists | What it looks like |
| --- | --- | --- | --- |
| **Mat daisy** | *Raoulia grandiflora*; lower down *R. tenuicaulis*, *R. glabra* | 6 of 7 (*grandiflora*) | Flat silvery mat, to 15 cm across. White and cream heads, October to January |
| **Vegetable sheep** | *Raoulia rubra* | see below | Hard grey woolly cushion, to 25 cm across and 15 cm tall. Tiny crimson flowers, November to January |
| **Edelweiss** | *Leucogenes grandiceps* | 5 of 7 | Creeping, grey-white and woolly. A white woolly star round a yellow middle, November to March |
| **Haastia** | *Haastia sinclairii* | 2 of 7 (Mt Peel; Lockett Range) | Loose, sprawling, soft white woolly leaves. Orange-yellow heads, November to March |
| **Alpine lily** | *Astelia nervosa*, *A. nivicola*; *A. skottsbergii* is north-west Nelson's own | 6; 7; 3 | Tufts of sword leaves: silvery (*nervosa*), yellow-green and flax-like (*skottsbergii*) |
| **Piripiri** (bidibid) | *Acaena profundeincisa*; lower down *A. anserinifolia* | 7 of 7; 4 of 7 | Loose mat, to 1 m across and 10 cm high. Red-edged leaflets, burrs January to March |
| **Tikumu** | *Celmisia*, any of the 19 species on the lists | 7 of 7 | Rosette of stiff silver-backed leaves, white daisies |
| **Hebe** | *Veronica macrocalyx* var. *humilis* | 5 of 7 | Sprawling shrub to 20 cm. Fleshy leaves edged red, white flowers with magenta anthers, November to March |

**Vegetable sheep.** Druce lists *Raoulia eximia*, the big Canterbury one, at Mt Arthur, Mt Peel and
Iron Hill. The NZ Plant Conservation Network now puts *eximia* mostly east of the main divide, from
Marlborough south, and names *R. rubra* at Mt Arthur and the Haupiri Range. For a generalised plant,
call it "Vegetable sheep" and draw it at *rubra*'s size: a football, not a sheep.

**Hebe haastii in full.** Burrows has it among the species confined to 42–45° S (p. 138). Today's range
is narrower: the Craigieburn Range to the Hunters Hills, with one outlying record on Mt Terako in
Marlborough, at 1,200 to 2,154 m. Mt Arthur is at about 41.2° S. (Hebes are now classed as *Veronica*;
"hebe" is still the everyday name.)

**"The Marlborough flora reaches south."** It does, to the **Waiau** River in North Canterbury (p. 142);
Wainui is a different river, in Golden Bay. But that is how far northern plants spread *south*, and it
says nothing of whether they grow in Kahurangi, to the *west*. Of the book's examples, *Celmisia traversii*
does (five of the lists) and *Haastia pulvinaris* does not appear on any. So check each one.

---

## 3. What the game's heights mean in metres

The game's heights run from 0 to 1 and are nowhere tied to metres. The treeline ties them together:

- **Today** Kahurangi's treeline is about 1,310 m at Mt Arthur Hut and up to 1,550 m in the Anatoki Range.
- **At the height of the ice** it was about 5 °C colder, which lowers the vegetation zones by about 800 m
  (McGlone et al. 2010). That gives a treeline of 500 to 750 m. This guide takes 650 m.
- **In the game** the forest stops at 0.48, and the sea at 0.10.

So, with today's altitude in metres: **game height = 0.10 + (metres − 800) / 1710**

| Game height | Band | Metres in the ice age | Same climate today |
| --- | --- | --- | --- |
| 0.15–0.28 | Glacial Flats | 85–310 | 890–1,110 |
| 0.28–0.33 | Frost Shrubland | 310–390 | 1,110–1,190 |
| 0.33–0.48 | Forest Refuge | 390–650 | 1,190–1,450 |
| 0.48–0.66 | Subalpine Tussock | 650–960 | 1,450–1,760 |
| 0.66–0.80 | Alpine Scree | 960–1,200 | 1,760–2,000 |
| 0.80–1.00 | Glacier & Ice | above 1,200 | above 2,000 |

This is an estimate built on two points, but it holds up against a third: it puts the ice at about
1,200 m, and the ice line of the Tararua Range, at the same latitude, was near 1,100 m.

Put through the same sum, real altitudes land where they should (averages over New Zealand's alpine
species, Heenan & McGlone 2013, unless named):

| Lives in | Metres today | Game height |
| --- | --- | --- |
| Snow tussock | 1,021–1,830 | 0.23–0.70 |
| Cushion vegetation | 985–1,728 | 0.21–0.64 |
| Scree | 918–1,854 | 0.17–0.72 |
| Fellfield (stony ground with scattered plants) | 1,124–1,936 | 0.29–0.76 |
| *Acaena profundeincisa* | 900–1,900 | 0.16–0.74 |
| *Raoulia eximia* in Canterbury (p. 137) | 1,370–1,980 | 0.43–0.79 |

**So plants should thin out from about 0.72 and stop near 0.78**, a little short of the ice.

---

## 4. Where to put them

The shares are the mix within each row, and add to 100. Both they and the densities are starting
numbers to tune by eye. They follow the ranges above and the habitats in the book; they are not measured.

**What the game uses now is `ALPINE_FLORA.BANDS`:** these rows for the three plants built, at the same shares
to each other. On the scree they stand thicker than the table says (1.4 and 1.0, not 0.8 and 0.4), because at
the table's numbers a mountainside of cushions this small still looked bare.

| Game height | Patches per 1,000 px² | Mat daisy | Veg. sheep | Edelweiss | Haastia | Alpine lily | Piripiri | Tikumu | Hebe |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0.15–0.28 flats | 0.3 | 60 | | | | | 30 | 10 | |
| 0.28–0.33 shrubland | 0.5 | 35 | | | | 5 | 45 | 15 | |
| 0.33–0.48 forest, gaps and edges only | 0.2 | | | | | 35 | 65 | | |
| 0.48–0.58 lower tussock | 0.6 | 10 | | | | 30 | 25 | 25 | 10 |
| 0.58–0.66 upper tussock | 0.9 | 20 | 5 | 10 | | 20 | 10 | 30 | 5 |
| 0.66–0.72 lower scree | 0.8 | 25 | 35 | 20 | 10 | | | 5 | 5 |
| 0.72–0.78 upper scree | 0.4 | 35 | 45 | 15 | 5 | | | | |
| above 0.78 | 0 | | | | | | | | |

In an average first year that is about 130 patches, beside the 205 or so food plants there now. (Measured
over five seeds, 7 and 21 to 24, on the Hard years rules. They differ a lot: the scree alone was 4 to 41%
of the land.)

**Height is only half of it.** What makes it look like Kahurangi:

1. **Blur the edges.** The belts are irregular (p. 145). Shift each patch's height by a random ±0.03 so no
   plant stops along a contour line.
2. **Let alpine plants stray downhill where there is no forest.** Without trees, high plants "descend well
   below" their usual limits (p. 137). That is why mat daisies and tikumu are in the two lowest rows. It
   is also the most ice-age thing on this list.
3. **Rock or hollow.** Cushions, edelweiss and hebe on steep and bulging ground; tikumu and alpine lilies in
   hollows and on gentler slopes; mats on gravel, by lakes and below the ice. The height map gives both
   slope and bulge.
4. **Patches, not a sprinkle.** Two to five of one kind together, then a gap. Leave whole faces bare: loose
   scree really is.
5. **More cushions in the alps quadrants** (years 1 and 4). Vegetable sheep favour the drier eastern ranges
   (p. 208).
6. **Forest floor stays quiet.** Only piripiri and lilies, and only where the canopy opens.

**Through the year**

| Season | What shows |
| --- | --- |
| Summer | Everything flowers: white tikumu and edelweiss, crimson specks on the sheep |
| Autumn | Flowers gone; piripiri burrs turn the mats red-brown |
| Winter | Silver-grey and dull green. Snow covers the highest (the line starts at 0.77 and drops as years harden) |
| Spring | Mat daisies first, from October |

---

## 5. Building it

**Built so far (2026-12-30):** vegetable sheep, mat daisy and edelweiss, as the scenery pass described below.

| | |
| --- | --- |
| Where | Every level with the bare glacial scree (from 0.66): Endless Simulation, Free Play, Level 2, the modules and the journey. Level 1's rock starts higher and has none. `mechanics.alpineFlora: false` turns it off |
| How many | 8 to 126 a quadrant, by how much high ground it has (seeds 7 and 21 to 24, Hard years) |
| Twice as many | In Endless Simulation, in a quadrant whose last year ended with every goal in the GOALS panel met. They come up as the view leaves, and stand until a year there ends without that. The mast bar doesn't count |
| The western quadrants | Little or no scree. What grows there, and doubles, is mostly the mat daisies of the flats |
| Through the year | Mat daisies flower in spring and summer, the other two in summer. Snow covers them where it lies |
| Art | `sprites/Alpine/<name>_<1 or 2>.png`, and the same with `_flower`. 32 × 32. All placeholders: new files under the same names replace them |
| Cost | About 0.1 ms of a 5 ms frame. Seeded runs play out exactly as before |

Hollows, gentler slopes and the eastern leaning of the sheep (section 4) are not in it: only steep or bulging
ground for cushions and edelweiss, against gravel for mats.

**Why not add them to `plantTypes`?** Four things in the code would go wrong:

- `Simulation.spawnPlants` chooses among a biome's `plantTypes`, so each new kind takes ground from tussock,
  inaka and pātōtara, which moa eat. (`plantWeights` can shrink this, not remove it.)
- Kea eat **any** grown plant at the height they keep to (0.48 to 0.66 in the warm seasons, lower in the
  cold), whatever its food value (`_findFruitTree` in `mauri_kea.js`).
- In Refugia, those same plants count toward how many kea the land keeps (`NICHES.food`), so scenery would
  quietly make the kea goals easier.
- A moa's sense of how much food is near counts every plant, even one worth nothing (`localFoodScore`).

**Instead, a scenery pass of its own:**

- A table per level: for each kind, its heights, share, clump size and ground (rock, hollow, gravel).
- Placed from the land's seed with its own random stream, never p5's `random()`, so seeded runs, saves and
  the benches in `ENDLESS_BENCH.md` do not change. `SCENERY._aside` in `mauri_landview.js` already does this.
- The scree keeps `canHavePlants: false` and `walkable: false`. Only the new pass draws there.
- Drawn on the land beyond the view too (`SCENERY` in `mauri_landview.js`), or the plants will stop at the
  quadrant's edge.
- They never move, so they can be drawn with the ground. Halve or drop them in performance mode, and time it
  before and after.

**Art:** about 10 to 18 px a patch against tussock's 24, two or three versions of each, with a flowering and
a plain state. The Sandbox project already has a tikumu entry (`Sandbox/flora/sb_flora.js`).

**Order:** vegetable sheep, mat daisy and edelweiss were first, since those three fill the empty scree. Next
tikumu and piripiri, then lilies, hebe and Haastia. Each is a row in `KINDS`, a share in `BANDS` and its art.

**A free extra:** butterflies visit whatever is named in `BUTTERFLY.PLANTS`. They look at real plants, so
they would need to be shown the scenery too.

---

## 6. The two quotations

Both are the book's own words, checked against the photographs.

### The opening of Endless Simulation (p. 138)

> With the onset of more frigid conditions during later ice advances there were extinctions in the central
> South Island and numbers of species were confined to refugia in the north and south.

**How it stands today: a real hypothesis, still argued over.**

- *For the north:* forest survived the ice best northward. Holloway says so in the same book (p. 219), and
  later genetic work on silver beech points to the northern South Island as the one region that kept
  large beech populations.
- *Against a tidy version:* McGlone (1985) and McGlone et al. (2010) find little sign of plants spreading back
  from a few northern refuges. They see small patches surviving nearly everywhere.
- Burrows is writing about **alpine plants**, not forest or moa.

A northern refuge as the ice comes on is a sound setting. The date in the attribution matters: it shows this is
a 1969 account. For the exegesis, cite McGlone beside it.

The tip's title and its last line ("Kahurangi is one of those refuges in the north, and the ice is
advancing.") are placeholders, not from the book.

### The Field Guide's Alpine Plants (p. 137)

> Altogether our alpine flora (as part of the New Zealand flora) and consequently our vegetation, is distinct,
> with its closest links in the Sub-antarctic, the Australian Alps (Costin, 1954) and more remote relationships
> with the floras of the mountains of New Guinea (see Robbins, 1961) and South America.

The guide cuts the three brackets, marked with dots. New Guinea and South America are the **more remote**
links, not among the closest.

**How it stands today: yes for who the relatives are, no for where they came from.**

- *Still good:* the ties to Australia, New Guinea, South America and the subantarctic are all still recognised.
- *Changed:* Burrows thought links with the northern hemisphere "more apparent than real" (same page). DNA
  says otherwise: many alpine groups began in the Northern Hemisphere or southern South America and
  arrived within the last 15 million years or so (Winkworth et al. 2005). Some have since gone from New
  Zealand *to* Australia. The entry's last paragraph says this.

### The treeline

The guide's Forest Refuge entry now says that in a deep glacial "the treeline creeps down", as it does in life
and in the game (`forestBandBySeason` lowers the top of the forest from 0.48 to 0.42 in winter).

---

## 7. What is not certain

- **Heights for each plant in Kahurangi itself.** Druce's lists give none. The bands rest on national averages
  and Canterbury figures. Kahurangi is further north, so its plants may sit a little higher.
- **Some counts in section 2.** The later part of several lists (mostly *Raoulia* and *Veronica*) was read
  through an automatic summary. Check a list before citing it.
- **Which vegetable sheep** Druce saw (section 2).
- **Papers not read in full.** Winkworth et al. 2005 was read through Winkworth's own 2009 review. The silver
  beech study and the Te Ara page were read through search summaries only, and Shulmeister et al. as an
  abstract. Read them before citing them in the exegesis.
- **The lists are 50 to 70 years old.**
- The book's full species table and distribution maps (pp. 139–141 and 152–166) were not photographed.

---

## 8. Sources

**The book** (all in Knox 1969): Burrows, "Alpine Grasslands"; Wardle, "Subalpine Scrub"; Holloway, "The Native
Forests".

**Kahurangi plant lists** (A. P. Druce, NZ Plant Conservation Network):
[Mt Arthur, marble](https://www.nzpcn.org.nz/publications/plant-lists/lists/mt-arthur-twins-marble-areas-artm/) ·
[Mt Arthur, east](https://www.nzpcn.org.nz/publications/plant-lists/lists/mt-arthur-eastern-sedimentary-areas-arts/) ·
[Mt Owen, marble](https://www.nzpcn.org.nz/publications/plant-lists/lists/mt-owen-marble-areas-owem/) ·
[Mt Owen, east](https://www.nzpcn.org.nz/publications/plant-lists/lists/mt-owen-eastern-sedimentary-areas-ownt/) ·
[Mt Peel and Tablelands](https://www.nzpcn.org.nz/publications/plant-lists/lists/mt-peel-and-tablelands-mtpe/) ·
[Iron Hill to Lockett Range](https://www.nzpcn.org.nz/publications/plant-lists/lists/iron-hill-mt-bensen-diamond-lakes-l-sylvester-lockett-ra-f218/) ·
[Cobb Valley](https://www.nzpcn.org.nz/publications/plant-lists/lists/cobb-valley-sedimentary-areas-cobs/)

**Species pages:**
[*Veronica haastii*](https://www.nzpcn.org.nz/flora/species/veronica-haastii/) ([altitudes](https://www.nzflora.info/factsheet/Taxon/Veronica-haastii.html)) ·
[*V. macrocalyx* var. *humilis*](https://nzpcn.org.nz/flora/species/veronica-macrocalyx-var-humilis) ·
[*Raoulia rubra*](https://www.nzpcn.org.nz/flora/species/raoulia-rubra/) ·
[*R. eximia*](https://www.nzpcn.org.nz/flora/species/raoulia-eximia/) ·
[*R. grandiflora*](https://www.nzpcn.org.nz/flora/species/raoulia-grandiflora/) ·
[*Leucogenes grandiceps*](https://www.nzpcn.org.nz/flora/species/leucogenes-grandiceps/) ·
[*Haastia sinclairii*](https://nzpcn.org.nz/flora/species/haastia-sinclairii-var-sinclairii) ·
[*H. pulvinaris*](https://nzpcn.org.nz/flora/species/haastia-pulvinaris) ·
[*Astelia skottsbergii*](https://floraseries.landcareresearch.co.nz/taxa/9c7b8ed1-ae0d-4019-a498-8c960696d2bf) ·
[*Acaena profundeincisa*](https://www.nzpcn.org.nz/flora/species/acaena-profundeincisa/) ·
[*A. anserinifolia*](https://www.nzpcn.org.nz/flora/species/acaena-anserinifolia/)

**Ice age, heights and origins:**

- McGlone, Newnham & Moar 2010, [The vegetation cover of New Zealand during the Last Glacial
  Maximum](https://press-files.anu.edu.au/downloads/press/p18701/pdf/ch0417.pdf) (quotes McGlone 1985)
- Heenan & McGlone 2013, [Evolution of New Zealand alpine and open-habitat plant
  species](https://newzealandecology.org/nzje/3066_.pdf) (Table 2: heights)
- [Silver beech genetics](https://pmc.ncbi.nlm.nih.gov/articles/PMC11459739) (the northern South Island as its ice-age home)
- Winkworth 2000, [thesis on the alpine flora](https://mro.massey.ac.nz/items/1454a785-8d40-4087-9047-2f5fedde1c83/full)
  (abstract: spread both to and from New Zealand)
- Winkworth 2009, [Darwin and DNA: explaining the New Zealand
  flora](https://ojs.victoria.ac.nz/nzsr/article/download/9411/8321/14571)
- Eaves et al. 2016, [The Last Glacial Maximum in central North
  Island](https://cp.copernicus.org/preprints/cp-2016-1/cp-2016-1-manuscript-version4.pdf) (the Tararua ice line)
- Shulmeister et al. 2005, [the last glacial transition in north-west
  Nelson](https://apo.ansto.gov.au/dspace/handle/10238/12466) (Cobb Valley free of ice by 14,000 years ago)
- Te Ara, [New Zealand's alpine flora and its origins](https://teara.govt.nz/en/alpine-plants/page-5)
- [Mt Arthur track notes](https://nelsontrails.co.nz/?p=1720) (treeline at the hut)
