# Puff

## Účel
Minimalistická neonová fyzikální hračka (Flutter + Flame + Forge2D, fragment shadery na Impelleru) pro iOS a Android. Webový klient v Babylon.js (`babylon/`) běží jako demo na GitHub Pages pod `/play/`.

## Build a test
```
flutter pub get
flutter analyze --no-fatal-infos   # gate (CI)
flutter test                       # gate (CI)
GAME_BOT_RUNS=500 flutter test test/game_bot_test.dart   # dlouhý běh herního robota; GAME_BOT_SEED=7 zopakuje jeden
flutter run -d <device>
flutter run --dart-define=PUFF_DEMO=true   # skriptované dotyky pro screenshoty
dart tool/gen_sfx.dart             # přegenerovat syntetizované SFX
cd babylon && npm ci && npm run gate       # web: lint, vitest, build (workflow web.yml)
```
CI: `.github/workflows/ci.yml` (analyze, test, debug build Android + iOS). Release: tag `v*` spustí `release-ios.yml` (TestFlight) a `release-android.yml`. Výchozí větev je `master`.

## Mapa
- `lib/game/sim/` čistý Dart (energie, výbuch, fraktura, skóre), bez Flame, unit testy.
- `lib/game/components/`, `physics/`, `fx/`, `input/` Flame komponenty, fyzika, efekty, vstup.
- `lib/game/tuning.dart` všechny ladicí konstanty.
- `lib/app/` menu, nastavení, widgety. `lib/l10n/` lokalizace (ARB, 45 jazyků).
- `shaders/` GLSL fragment shadery. `store/` texty pro App Store a Google Play.
- `babylon/` web (TypeScript, Babylon.js, planck.js), port simulace se zlatými vektory z Dartu; mapa portu v `babylon/PORT.md`.
- `docs/` GitHub Pages (index, privacy, support, terms).

## Invarianty
- `lib/game/sim/` neimportuje Flame.
- Web přebírá simulaci z `lib/game/sim/`, konstanty z `tuning.dart` a ARB z `lib/l10n/`; po jejich změně přegenerovat zlaté vektory (`tool/dump_vectors.dart`) a `npm run gen` v `babylon/`.
- Telemetrie (`ol1n_telemetry`) a žádost o hodnocení (`ol1n_liveops`) jsou zapojené; nová událost je změna privacy policy.

## Kam dál
README.md, DEVLOG.md (poznámky po fázích), `ROADMAP.md` (od hračky k živé hře: Sestup, ekonomika, live ops), `Prompts/PUFF_PLAN.md` (spec) a další plány v `Prompts/`, `babylon/PORT.md`.
