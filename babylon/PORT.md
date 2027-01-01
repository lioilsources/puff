# Puff → Babylon.js: mapa portu

Webový klient Puffu v TypeScriptu nad Babylon.js a planck.js. Zdroj pravdy je Flutter appka v kořeni repa
(simulace v `lib/game/sim/`, konstanty v `lib/game/tuning.dart`). Plán: `DevConventions/Prompts/06-PLAN-babylon-web.md`
(vlna 2, řádek Puff), kostra ze šablony `DevConventions/templates/babylon`, vzor: Kačeny (`Kaceny/babylon`).
Stav: **port hotový** (F4, 15. 12. 2026): všechno, co hráč v appce vidí, je na webu, rozdíly jsou vědomé a vypsané
v Odchylkách. Postup: F1 (všechny čisté moduly `lib/game/sim/` s TS portem a zlatými vektory), menu, pauza,
konec hry, nastavení v `localStorage`, modifikátory a síly prostředí ve fyzice, `?demo` (F2 část 1); částice, oblouky,
rázové vlny, shake, bloom s aberací, shader pozadí a oblaku, Kolos a salvy, heat toast (F2 část 2); zvuk a hudba
(Web Audio), vibrace, týdenní výzva, achievementy, sdílecí karta, vzdálený config sezón, `?demo=<id>` po funkcích (F3);
výplň tvarů se zábleskem po zásahu, jádro s pulzem a segmenty životů, HUD rozložený jako v appce, ikona (F4).
Zbývá jen měření na telefonu. Hostování: GitHub Pages repa, hra pod `/play/`, `docs/` (index, privacy, support, terms)
zůstává v kořeni. Web je demo vedle appky v obchodech (plán 06, R4): celá hra s odkazy na App Store a Google Play.

## Úrovně parity

- **P0**: diskrétní pravidla (skóre, combo, heat stupně, výběr tvaru, fraktura: kolik kusů a které jsou prach),
  shoda přes zlaté vektory z Dartu.
- **P1**: spojitá čísla simulace (energie oblaku, impuls výbuchu, geometrie tvarů a úlomků): zlaté vektory na 1e-9,
  v praxi přesně (viz Odchylky 1). Fyzika (planck.js místo Forge2D) shodu bit po bitu nedává, jen stejné chování.
- **P2**: vzhled: neonové obrysy, oblak, jádro, HUD, FX. Ne pixel po pixelu; shadery `shaders/*.frag` jsou přepsané
  řádek po řádku do `game/shaders.ts`, takže pozadí, oblak a postprocess vypadají jako v appce.

## Vrstvy

| Složka | Obsah | Hlídá |
|---|---|---|
| `src/rules/` | čistá simulace: energie, výbuch, fraktura, skóre, heat, tvary, spawner, konstanty; stav FX bez kreslení (`fx.ts`) | ESLint: bez Babylonu, planck.js, DOM, `game/`, `ui/` |
| `src/game/` | Babylon scéna (ortografická kamera v metrech, y dolů), planck.js svět, smyčka s pevným krokem 1/60 s, vstup, síly (`fields.ts`), FX a postprocess (`fx.ts`, `shaders.ts`), `?demo` (`demo.ts`) | — |
| `src/ui/` | DOM: HUD, menu, pauza, konec hry s odkazy do obchodů, nastavení, texty z ARB, generovaná paleta | ESLint: bez Babylonu a `game/` |

## Mapa Dart → TS po souborech

### Čistý Dart (`lib/game/sim/` 1 516 ř., `tuning.dart` 236 ř., jen `vector_math`) → `src/rules/`

| Dart | ř. | TS | Parita | Stav |
|---|---|---|---|---|
| `tuning.dart` | 236 | `tuning.ts` + `generated/tuning.json` | P0 | F0: hodnoty dumpuje Dart, ne ručně |
| `sim/energy.dart` | 85 | `energy.ts` | P1 | F0, vektory |
| `sim/blast.dart` | 83 | `blast.ts` | P1 | F0, vektory |
| `sim/score.dart` | 89 | `score.ts` | P0 | F0, vektory |
| `sim/heat.dart` | 58 | `heat.ts` | P1 | F0, vektory |
| `sim/shapes.dart` | 178 | `shapes.ts` | P1 | F0, vektory včetně `ShapeFactory` se seedem |
| `sim/fracture.dart` | 165 | `fracture.ts` | P1 | F0, vektory (i úlomky úlomků a hloubka 3) |
| `sim/environment.dart` | 102 | `tuning.ts` (`environments` v dumpu, `windAt`) | P0 | F0 data; vítr F2 |
| `sim/seeded_random.dart` | 27 | `random.ts` (`gameRandom(seed)` = Dart `LcgRandom`) | — | F0 |
| `sim/modifier.dart` | 132 | `modifier.ts` | P1 | F1, vektory (spec, gravitační studna, pořadí řetězu); síly F2 (`game/fields.ts`) |
| `sim/achievements.dart` | 144 | `achievements.ts` | P0 | F1, vektory; F3 ukládání v `localStorage` (`ui/settings.ts`), toast a seznam |
| `sim/season.dart` | 196 | `season.ts` | P0 | F1, vektory (vzdálený config, okna palet) |
| `sim/weekly.dart` | 64 | `weekly.ts` | P0 | F1, vektory (týden, seed, prostředí, modifikátor); F3 v menu, vlastní rekord týdne |
| `sim/jukebox.dart` | 63 | `jukebox.ts` | P0 | F1, vektory; F3 přehrávání (`game/audio.ts`) |
| `sim/ripples.dart` | 60 | `ripples.ts` | P1 | F1, vektory; postrčení těl (`rippleNudge`) a kreslení v shaderu pozadí F2 |
| `sim/explosion_event.dart`, `fx_event.dart` | 70 | `ExplosionKind` v `modifier.ts`, události jako volání `Fx.on*` v `game/` | — | F2 |
| `palette.dart` | 170 | `ui/generated/palette.ts` | P2 | F0, `npm run gen` čte zdroják (`dart:ui` v Dart VM neběží) |

### Flame + Forge2D (`lib/game/components`, `physics`, `fx`, `input`, `puff_game.dart`; 3 587 ř.) → `src/game/`

| Dart | ř. | TS | Stav |
|---|---|---|---|
| `puff_game.dart` | 587 | `game/main.ts` (fáze menu/hra/pauza/konec, výbuch, jádro, FX, `intensity`, týdenní běh, `runRecord`) | F3 |
| `components/spawner.dart` | 208 | `rules/spawner.ts` (čistý) | F0 běžné spawny; Kolos a salvy F2 (unit testy, ne vektory: Odchylky 12) |
| `components/shape_body.dart` | 194 | `game/physics.ts` + `game/scene.ts` | F0 obrys a kovový vnitřní obrys; F4 výplň (alfa 0,10 + 0,5 × záblesk) a obrys do `glow` po zásahu, záblesk v 5 stupních sdílených materiálů |
| `components/cloud.dart` | 157 | `game/main.ts` (nabíjení, odsávání, zpoždění, chvění) + `scene.ts` (shader `cloud.frag`) | F2 |
| `components/core.dart` | 86 | `physics.ts` (senzor) + `scene.ts` `setCore` | F4: pulzující disk, vnitřní kruh, segmenty životů (mezera 0,18 rad, od 12 hodin), červený záblesk po zásahu |
| `components/hud.dart` | 174 | `ui/hud.ts` | F0 základ, F2 tlačítko pauzy a heat toast, F3 název skladby a toast achievementu; F4 rozložení jako appka: skóre uprostřed nahoře, pod ním `hudCombo`, prostředí vlevo, lišta nabití dole (do `hazard` v posledních 40 % pojistky), životy jen na jádře |
| `components/background.dart` | 93 | `scene.ts` `setBackground` (shader `background.frag`: hvězdy, opar s větrem, kaustiky s vlnami, plazma se záblesky) | F2 |
| `components/touch_layer.dart`, `input/touch_controller.dart` | 106 | `main.ts` (pointer events) | F0 |
| `components/debug_overlay.dart` | 70 | `?debug` nebo nastavení | F0 jen FPS (Odchylky 20) |
| `physics/explosion.dart` | 89 | `main.ts` `detonateAt()` (směr, násobič, filtr) | F2 |
| `physics/fracture.dart` | 112 | `main.ts` `fractures()` | F2 (rozpočet `deepFractureBodies`, prach jako částice) |
| `physics/force_fields.dart`, `modifiers.dart` | 273 | `game/fields.ts` | F2: pět modifikátorů, studny, vítr, vlny, plazmové oblouky |
| `fx/*` (částice, rázová vlna, shake, bloom, aberace, oblouky) | 1 362 | `rules/fx.ts` (stav) + `game/fx.ts` (kreslení, postprocess) + `game/shaders.ts` | F2: řetězec průchodů jako Flutter (rázová vlna → bloom ½ → blur ¼ → složení s aberací, vinětou a zábleskem) |
| `fx/audio.dart`, `fx/jukebox.dart` | 445 | `game/audio.ts` (Web Audio: SFX z bufferů, hudba streamem přes dva `<audio>` s prolínáním) | F3 |
| `fx/haptics.dart` | 64 | `game/haptics.ts` (`navigator.vibrate`, kde je) | F3 |
| `input/demo_driver.dart` | 76 | `game/demo.ts`, `?demo`, `?demo=<id>` | F3: skript na každou funkci z tabulky níž |

### Flutter UI a služby (`lib/app/`, `main.dart`; 1 851 ř.) → `src/ui/`

| Dart | ř. | Web |
|---|---|---|
| `app/overlays.dart` | 494 | `ui/overlays.ts`: menu (prostředí, modifikátor, paleta), pauza, konec hry, nastavení: F2. Týdenní výzva, další skladba, sdílení, seznam achievementů (místo Game Center), zvuk kliknutí: F3 |
| `app/settings.dart` | 189 | `ui/settings.ts`, `localStorage` (kvalita, zvuk, hudba, klidný režim, debug, volby menu, rekord po prostředí): F2. Vibrace, rekord týdne, achievementy: F3 |
| `app/theme.dart` | 252 | CSS proměnné z palety (`applyTheme`): F2 |
| `app/deep_link.dart` | 63 | URL parametry (`?seed`, `?env`, `?palette`, `?modifier`, platí jen pro návštěvu): F2 |
| `app/share_card.dart` | 178 | `ui/share.ts`: stejná karta na 2D canvasu, Web Share API se souborem, jinak stažení PNG a text do schránky: F3 |
| `app/game_center.dart` | 305 | **vypouští se** (Game Center / Play Games na webu nejsou), jen místní rekord |
| `app/review_policy.dart` | 26 | **vypouští se** (in_app_review) |
| `app/remote_config.dart` | 51 | `ui/remote.ts`: F3, uložená kopie hned, čerstvá po prvním snímku (olin.now posílá CORS `*`) |
| `l10n/` (15 jazyků ARB) | — | F2: `npm run gen` → `ui/generated/l10n.ts` (jen použité klíče), webové texty v `babylon/l10n/web_*.arb`; F3 plurály (ICU, `Intl.PluralRules`) |

## Zlaté vektory

`dart run tool/dump_vectors.dart` a `flutter test tool/dump_season_vectors.dart` (z kořene repa, po `flutter pub get`;
`season.dart` potřebuje `dart:ui`, který Dart VM nemá). CI job `golden` je přegeneruje, diskrétní sady porovná bajt
po bajtu a TS je přehraje všechny.

| Soubor | Co pokrývá |
|---|---|
| `blast.json` | 80 výbuchů: uvnitř i mimo dosah, tělo ve středu, vlastní poloměr, obrácený směr |
| `energy.json` | 12 nabíjení s náhodným `dt` a odsáváním těly: energie, přetlak, výsledná energie |
| `fracture.json` | 24 tvarů z továrny a jejich první úlomky, impuls podél os i šikmo, hloubka 2 a 3 |
| `heat.json` | heat po 2,5 s do 300 s: stupeň, škála poloměru a impulsu výbuchu, `heatLerp` |
| `score.json` | 12 časových os s výbuchy, impulsy, zásahy a frakturami: skóre, combo, násobič |
| `shapes.json` | 8 × 12 tvarů z `ShapeFactory` se seedem: spec, vrcholy, plocha, těžiště |
| `modifier.json` | 10 gravitačních studen po 16 krocích, 10 řetězů, popisy modifikátorů |
| `ripples.json` | 6 × 40 kroků přidání a stárnutí vln (strop 3) |
| `weekly.json` | týden kolem startu a hranic týdnů, náhodná data až 270 let dopředu, náhled |
| `jukebox.json` | 6 × 20 výběrů skladby se seedem, seznam skladeb |
| `achievements.json` | 6 sérií 12–61 běhů: co který odemkl, celkový stav; `isPerfect`, ID |
| `season.json` | 13 těl vzdáleného configu (i rozbitých) × 10 dat: palety v sezóně |
| `generated/tuning.json` | konstanty z `Tuning` a prostředí, modifikátorů, vln, Kolosu, salv a FX (TS je importuje) |

## Funkce

Jedna řádka na funkci = jedno video (plán 06, kap. 5a). Id funkce = `?demo=<id>` (F3, `game/demo.ts`): skript drží
a pouští podle funkce (u `fracture` těsně pod přetlakem, u `core` vůbec, `modifiers`, `environments` a `palettes`
přepínají za běhu, `heat` přeskočí 150 s, `weekly` hraje týdenní výzvu). Hudba v demu mlčí jako `PUFF_DEMO`.

| Id | Funkce | W | F |
|---|---|---|---|
| `hold` | podrž: oblak roste, tlak stoupá | | |
| `release` | pusť: výbuch rozmetá tvary, body za impuls | | |
| `drag` | táhni: oblak jde za prstem se zpožděním podle velikosti | | |
| `overpressure` | držíš moc dlouho: přetlak, oblak vybuchne slabě sám | | |
| `drain` | tvary uvnitř oblaku mu ujídají tlak | | |
| `fracture` | silný zásah tvar rozbije, úlomky se dají rozbít znovu | | |
| `combo` | srážky tvarů po výbuchu zvedají combo | | |
| `core` | tvar, který doletí k jádru, ubere život | | |
| `heat` | běh se rozpaluje: víc, větších a rychlejších tvarů, Kolos, salvy | | |
| `modifiers` | tlak, imploze, magnet, studna, řetěz, plazma | | |
| `environments` | vakuum, vzduch, voda, plazma | | |
| `palettes` | sedm neonových palet | | |
| `weekly` | týdenní výzva: stejné spawny pro všechny | | |
| `web-play` | odkaz z olin.now → hraje se za pár vteřin | | |

## Co se na webu vypouští

- **Game Center / Play Games** (`games_services`): žebříčky a achievementy obchodů. Na webu jen místní rekord.
- **Hodnocení v obchodě** (`in_app_review`).
- **Shadery Impelleru** (`shaders/*.frag`): bloom, aberace, rázová vlna a oblak se v F2 přepíšou na postprocess
  Babylonu (glow layer je už v F0). Kód GLSL je podobný, ale Flutter `FragmentProgram` se nekopíruje.
- **Nákupy**: Puff v `pubspec.yaml` žádné nemá (plán 06 uvádí IAP omylem). Web je celá hra zdarma s odkazy do
  obchodů na konci běhu.

## Assety

| Co | Velikost | Web |
|---|---|---|
| `assets/audio/music/` (10 skladeb OGG) | 24 MB | F3: stream jen hrající skladby, až po prvním gestu |
| `assets/audio/*.wav` (21 SFX) | 1,2 MB | F3: stažené po prvním snímku, dekódované po prvním gestu |
| `assets/icon/` | 6,9 MB | ne; favicon a ikona na plochu z `docs/icon.png` (25 kB, F4) |
| `shaders/` | 32 kB | ne, přepsané do `game/shaders.ts` (F2) |
| tvary, oblak, jádro | kód | F0 obrysy, F2 oblak, F4 výplň a jádro |

`npm run assets` kopíruje před buildem, v gitu je jen Flutter kopie. Build F3: 1,8 MB kód (gzip ≈ 0,4 MB) + 25 MB
zvuku, který se do prvního snímku nestahuje.

## Měření F0 (lokálně, 24. 11. 2026)

Chromium headless, viewport 430×932, mediány ze 3 běhů, statický server bez komprese.
Pomalá síť = 4 Mbit/s, RTT 100 ms, CPU ×4. Flutter web = `flutter build web --release` v zahozené kopii
(repo nemá platformu web).

| | Flutter web | Babylon spike |
|---|---|---|
| Build | 68 MB (z toho 24 MB hudba, 36 MB CanvasKit/Skwasm) | 1,8 MB (gzip 0,43 MB) |
| Přeneseno do 1. snímku | 4,5 MB | 1,5 MB (gzip ≈ 0,4 MB) |
| 1. snímek, rychlá síť | 0,49 s | 0,08 s |
| 1. snímek, pomalá síť + CPU ×4 | 10,3 s | 3,2 s |

GitHub Pages posílá gzip, takže na Pages bude Babylon stahovat zhruba čtvrtinu. Měření na telefonu a FPS zbývá.

## Odchylky

1. **float32 vektory:** `Vector2` z `vector_math` ukládá `Float32List`. Každý zápis (`Vector2(…)`, `-`, `+`, `*`, `/`)
   se v Dartu zaokrouhlí na float32, aritmetika mezi tím je double, a `v / s` je `v * (1 / s)`. TS to dělá
   stejně přes `Math.fround` (`rules/vec.ts`). Zlaté vektory sedí napoprvé.
2. **Fyzika:** planck.js místo Forge2D. Obojí je Box2D se stejnými jednotkami, tělesy a impulsy, ale krok solveru
   není bit po bitu stejný. Pevný krok 1/60 s místo Flame `dt` za snímek (strop 1/30 s zůstává).
3. **Náhoda:** `SeededRandom` nad `dart:math` se nekopíruje. Web bere `gameRandom(seed)` (stejný LCG jako dump),
   `?seed=` dává opakovatelné spawny. Hra bez seedu bere `Math.random`.
4. **Paleta** se čte ze zdrojáku `palette.dart` (`dart:ui` v Dart VM nejde spustit), ne z dumpu. Hlídá ji `config-sync`.
5. **Spawner** je ve Flutteru Flame komponenta; web ho má jako čistou třídu v `rules/`, která vrací požadavky
   na spawn. Pořadí náhodných tahů je stejné jako v Dartu.
6. **Kořen repa:** Flutter appka je v kořeni (jako u Kačen), Pages běží z workflow `web.yml` (`docs/` v kořeni webu, hra pod `/play/`).
7. **Sezóny bez `dart:ui`:** `season.ts` v `rules/` nesmí importovat `ui/`, takže sezóna nese jméno palety
   a barvy jen u palet ze vzdáleného configu; vestavěnou paletu dohledá `ui/` podle jména. `DateTime.tryParse`
   je zúžený na datum (s časem za ním), jiné tvary Dart bere, web ne. Config je náš, píše jen data.
8. **Texty:** web bere stringy z ARB Flutter appky včetně plurálů (`{n, plural, =0{…} few{…} other{…}}`, kategorie
   z `Intl.PluralRules` jako `intl`); `select` generátor odmítne. Webové texty navíc (odkazy do obchodů, popisek pauzy,
   názvy a popisy achievementů z `store/APP_STORE.md`) jsou v `babylon/l10n/web_{en,cs}.arb`, ostatní jazyky
   ukazují angličtinu. Jazyk podle prohlížeče, záloha angličtina.
9. **Kvalita:** jako `PostProcessQuality` ve Flutteru: nízká bez postprocessu (záblesk pak kreslí DOM vrstva),
   střední s jedním průchodem bluru, vysoká se dvěma a s 4× MSAA (WebGL 2). Navíc proti appce: nízká emituje
   polovinu částic a kreslí v CSS pixelech, střední nejvýš v 1,5× DPR. Klidný režim (nebo systémové omezení pohybu)
   = `Tuning.calmIntensity` na shake, záblesky, aberaci a záblesk plazmy, bez zoom pulzu.
10. **Menu nad hrou:** v menu a po konci hry svět běží dál a tvary dopadají do jádra bez ztráty životů; skóre
    a život se počítají jen při hře. Přepnutí karty pauzuje (jako `AppLifecycleState.paused`).
11. **Gravitační studna je vidět:** appka studnu nekreslí; web ukazuje slabý přerušovaný kruh, který se s doznívající
    studnou stahuje, aby bylo poznat, kam tělesa padají.
12. **Kolos a salvy bez zlatých vektorů:** Dart `Spawner` je Flame komponenta nad `PuffGame`, dump ho nespustí bez
    přepsání appky. TS kopíruje pořadí náhodných tahů řádek po řádku a hlídají ho unit testy (`test/fx.test.ts`).
    Konstanty jdou z dumpu. Počet živých těl se v rámci jednoho kroku nezvyšuje; appka těla na cestě počítá
    (`PuffGame.bodyCount`), takže web smí strop `maxBodies` o pár těl přelézt, appka ne.
13. **Kamera a dotyk:** shake posouvá, natáčí a oddaluje kameru jako Flame viewfinder; dotyk se ale přepočítává
    bez shaku (Flame `globalToLocal` ho započítá), takže oblak se při otřesu necuká. Rozdíl je nejvýš 0,35 m.
14. **Vzdálené palety:** sezónu ze vzdáleného configu web zapne, vypne nebo posune, ale paletu, kterou config definuje
    vlastními barvami, nenabízí (paleta webu je generovaná z `palette.dart`). Dnes config žádnou takovou nemá.
15. **Hudba jen s Ogg Vorbis:** skladby jsou OGG z appky beze změny. Prohlížeč, který Ogg nepřehraje (starší Safari),
    hraje bez hudby, SFX (WAV) zní všude. Zvuk začne až po prvním dotyku nebo klávese (pravidlo prohlížečů);
    `AudioPool` appky nahrazuje strop souběžných hlasů na soubor.
16. **Týdenní výzva:** spawny týdne jdou z `gameRandom(week.seed)` (LCG, Odchylky 3), takže jsou stejné pro všechny
    na webu, ne stejné jako v appce. Žebříček týdne na webu není (Game Center), jen místní rekord týdne.
17. **Achievementy místo Game Center:** pravidla jsou `AchievementRules` beze změny, ukládají se do `localStorage`
    a ukazují toastem, na konci běhu a v seznamu v menu. Skriptované běhy (`?demo`) se nepočítají.
18. **Vibrace:** `HapticFeedback` (selection, light, medium, heavy) jsou pulzy 6, 10, 20 a 35 ms. iOS Safari
    `navigator.vibrate` nemá, přepínač se tam neukazuje.
19. **Sdílení:** odkaz ve sdíleném textu vede na webovou hru (adresa stránky bez parametrů), ne do obchodu podle
    platformy. Kde prohlížeč neumí sdílet soubor, karta se stáhne jako PNG a text jde do schránky. Náhoda karty je
    `gameRandom(score)`, takže tahy se liší od `dart:math Random(score)`, tvar karty je stejný.
20. **Ladicí panel:** `debug_overlay.dart` (FPS, těla, částice, oblak, konstanty výbuchu, heat) je na webu jen FPS v `?debug`; je to nástroj
    pro vývoj, hráč ho neuvidí. `PUFF_ENDLESS` (nekonečný běh pro natáčení) web nemá, videa točí `?demo=<id>`.
21. **Psaní zprava doleva:** HUD drží prostředí na začátku řádku přes `inset-inline-start`, ale stránka `dir="rtl"`
    pro arabštinu, hebrejštinu a urdštinu nenastavuje, takže menu i HUD zůstávají zleva doprava. Texty jsou přeložené.
