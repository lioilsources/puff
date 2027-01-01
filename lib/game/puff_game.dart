import 'dart:math' as math;
import 'dart:ui';

import 'package:flame/components.dart';
import 'package:flame_forge2d/flame_forge2d.dart';

import '../l10n/app_localizations.dart';
import 'components/background.dart';
import 'components/cloud.dart';
import 'components/core.dart';
import 'components/debug_overlay.dart';
import 'components/hud.dart';
import 'components/shape_body.dart';
import 'components/spawner.dart';
import 'components/touch_layer.dart';
import 'fx/audio.dart';
import 'fx/fx_system.dart';
import 'fx/haptics.dart';
import 'fx/jukebox.dart';
import 'fx/post_process.dart';
import 'fx/shaders.dart';
import 'input/demo_driver.dart';
import 'input/touch_controller.dart';
import 'palette.dart';
import 'physics/explosion.dart';
import 'physics/force_fields.dart';
import 'physics/fracture.dart';
import 'physics/modifiers.dart';
import 'sim/achievements.dart';
import 'sim/environment.dart';
import 'sim/explosion_event.dart';
import 'sim/fx_event.dart';
import 'sim/modifier.dart';
import 'sim/ripples.dart';
import 'sim/score.dart';
import 'sim/seeded_random.dart';
import 'sim/shapes.dart';
import 'sim/weekly.dart';
import 'tuning.dart';

enum GamePhase { menu, playing, paused, gameOver }

/// What the player is looking at: the phase, or the settings on top of it.
enum GameScreen { menu, play, pause, result, settings }

/// How a run ended.
enum RunEnd {
  /// The core (or the bottom edge) gave out: the run was played to the end.
  death,

  /// Restarted from the pause menu, or replaced by a run from a link.
  restart,

  /// Left to the main menu.
  menu,
}

/// Watches the game from the app layer (anonymous statistics). The game
/// never reads anything back.
abstract interface class PuffObserver {
  void screenChanged(GameScreen screen);

  /// A run begins; [from] is the phase it was started from.
  void runStarted(PuffGame game, GamePhase from);

  /// The current run ends, before its state is cleared.
  void runEnded(PuffGame game, RunEnd end);
}

class PuffGame extends Forge2DGame {
  PuffGame({
    Palette? palette,
    Environment? environment,
    ModifierSpec? modifier,
    this.quality = PostProcessQuality.med,
    this.startInMenu = true,
    this.hapticsEnabled = true,
    this.soundEnabled = true,
    this.musicEnabled = true,
    this.debugOverlayEnabled = false,
    this.onRunFinished,
    this.headless = false,
    this.seed,
  }) : palette = palette ?? Palette.cyberpunk,
       environment = environment ?? Environment.vacuum,
       _initialModifier = modifier ?? ModifierSpec.pressure,
       random = SeededRandom(seed),
       spawnRandom = SeededRandom(seed),
       super(gravity: (environment ?? Environment.vacuum).gravity());

  Palette palette;
  Environment environment;
  final ModifierSpec _initialModifier;
  PostProcessQuality quality;
  final bool startInMenu;
  final bool hapticsEnabled;
  final bool soundEnabled;
  final bool musicEnabled;
  final bool debugOverlayEnabled;

  /// Called with the final score when a run ends; returns true if it was a
  /// new best (shown on the game-over screen).
  final Future<bool> Function(PuffGame game, int score)? onRunFinished;

  /// No shaders and no audio engines, for the game robot
  /// (`test/game_bot_test.dart`). The rules and the physics stay the same.
  final bool headless;

  /// Fixes [random] and [spawnRandom] for the life of the game, so the same
  /// inputs replay the same runs. The app leaves it null.
  final int? seed;

  /// Physics, fracture and effects.
  final SeededRandom random;

  /// What is spawned and when. Kept apart from [random] so that a seeded run
  /// throws the same shapes at every player, however differently their
  /// blasts and fractures consume random numbers.
  final SeededRandom spawnRandom;

  static const menuOverlay = 'menu';
  static const hudOverlay = 'hud';
  static const pauseOverlay = 'pause';
  static const gameOverOverlay = 'gameOver';
  static const settingsOverlay = 'settings';

  /// Scripted input for screenshots: `--dart-define=PUFF_DEMO=true`.
  static const bool demoMode = bool.fromEnvironment('PUFF_DEMO');

  /// Force the debug overlay on: `--dart-define=PUFF_DEBUG=true`.
  static const bool debugForced = bool.fromEnvironment('PUFF_DEBUG');

  /// Runs that never end, so a recording can wait for the heat to climb:
  /// `--dart-define=PUFF_ENDLESS=true`. The core keeps its last hit point.
  static const bool endless = bool.fromEnvironment('PUFF_ENDLESS');

  /// Pin the heat for screenshots and tuning: `--dart-define=PUFF_HEAT=1.2`.
  static final double? heatForced = double.tryParse(
    const String.fromEnvironment('PUFF_HEAT'),
  );

  /// How far this run has escalated, 0..1.5. Derived from [elapsed] alone, so
  /// a seeded run escalates the same way every time.
  double get heat => heatForced ?? Tuning.heat.at(elapsed);

  int get tier => Tuning.heat.tierOf(heat);

  late final ShapeFactory shapeFactory = ShapeFactory(
    spawnRandom,
    baseBreakThreshold: Tuning.breakThreshold,
    metalChance: Tuning.metalChance,
  );
  final ScoreModel score = ScoreModel(
    pointsPerImpulse: Tuning.pointsPerImpulse,
    comboWindow: Tuning.comboWindow,
    comboStep: Tuning.comboStep,
    maxMultiplier: Tuning.maxMultiplier,
    fractureBonus: Tuning.fractureBonus,
  );
  late final Detonator detonator = Detonator(this, random);
  late final TouchController touch;
  late final Spawner spawner;
  late final Hud hud;
  late final FractureSystem fractureSystem;
  late final ModifierSystem modifiers;
  late final EnvironmentForces forces;

  /// Blast rings on the water; empty in every other environment.
  final WaterRipples ripples = WaterRipples();
  late final FxSystem fx;
  late final AudioSystem audio;
  late final JukeboxSystem jukebox;
  late final HapticsSystem haptics;
  DebugOverlay? _debugOverlay;
  Shaders? shaders;
  PuffPostProcess? postProcess;
  BackgroundLayer? background;
  Core? core;
  Cloud? cloud;

  GamePhase phase = GamePhase.playing;

  /// Live shapes, maintained by [ShapeBody] mount/remove.
  final Set<ShapeBody> shapes = {};

  /// Shapes on their way: Flame mounts an added component only at the start
  /// of the next update.
  final Set<ShapeBody> _arriving = {};

  /// Live shapes plus the ones on their way, for [Tuning.maxBodies].
  int get bodyCount => shapes.length + _arriving.length;

  int coreHp = Tuning.coreHp;
  int escapes = 0;
  double elapsed = 0;
  bool lastRunWasBest = false;

  /// The weekly challenge this run belongs to; null for a free run.
  WeeklyChallenge? weekly;

  /// Run facts for achievements, reset with the run.
  int maxTier = 0;
  double? firstCoreHitAt;
  int perfectReleases = 0;

  /// Reduced flashes: settings switch or the system's reduce motion. Damps
  /// flashes, shake, zoom pulses and aberration; leaves the gameplay alone.
  bool calm = false;

  /// Multiplier for every screen-wide flash and shake.
  double get intensity => calm ? Tuning.calmIntensity : 1;

  /// Safe-area insets in logical pixels, set by the widget layer.
  double safeTop = 0;
  double safeBottom = 0;

  /// UI strings and reading direction for the Flame HUD, set by the widget
  /// layer from the app locale.
  AppLocalizations l10n = lookupAppLocalizations(const Locale('en'));
  TextDirection textDirection = TextDirection.ltr;

  /// Visible world size in meters. Width is fixed, height follows the screen.
  Vector2 worldSize = Vector2(Tuning.worldWidth, Tuning.worldWidth);

  final List<void Function(ExplosionEvent)> explosionListeners = [];
  final List<void Function(FractureEvent)> fractureListeners = [];
  final List<void Function(ArcEvent)> arcListeners = [];
  final List<void Function(GamePhase)> phaseListeners = [];

  /// Set by the app layer before the game loads.
  PuffObserver? observer;

  GameScreen? _screen;

  /// The screen as the player sees it.
  GameScreen get screen => overlays.isActive(settingsOverlay)
      ? GameScreen.settings
      : switch (phase) {
          GamePhase.menu => GameScreen.menu,
          GamePhase.playing => GameScreen.play,
          GamePhase.paused => GameScreen.pause,
          GamePhase.gameOver => GameScreen.result,
        };

  void _notifyScreen() {
    final now = screen;
    if (now == _screen) {
      return;
    }
    _screen = now;
    observer?.screenChanged(now);
  }

  /// Opens the settings on top of the menu or the pause screen.
  void openSettings() {
    overlays.add(settingsOverlay);
    _notifyScreen();
  }

  void closeSettings() {
    overlays.remove(settingsOverlay);
    _notifyScreen();
  }

  /// A run is on screen (playing or paused).
  bool get _inRun => phase == GamePhase.playing || phase == GamePhase.paused;

  bool get isPlaying => phase == GamePhase.playing;

  /// Shapes that have a valid physics body right now.
  List<ShapeBody> get liveShapes => [
    for (final s in shapes)
      if (s.isLoaded && !s.isRemoving && s.body.isValid) s,
  ];

  @override
  Color backgroundColor() => palette.bg;

  @override
  void onGameResize(Vector2 size) {
    super.onGameResize(size);
    metersToPixels = size.x / Tuning.worldWidth;
    worldSize = Vector2(Tuning.worldWidth, size.y / metersToPixels);
  }

  @override
  Future<void> onLoad() async {
    await super.onLoad();
    camera.viewfinder.position = Vector2.zero();
    camera.viewfinder.anchor = Anchor.center;

    shaders = headless ? null : await Shaders.load();

    touch = TouchController(
      onDown: _startCharge,
      onMove: _moveCharge,
      onUp: _release,
      onCancel: _release,
    );
    spawner = Spawner(spawnRandom);
    hud = Hud();
    fractureSystem = FractureSystem(random);
    modifiers = ModifierSystem(random)..spec = _initialModifier;
    forces = EnvironmentForces(random);
    fx = FxSystem(random);
    audio = AudioSystem(random)..enabled = soundEnabled;
    // Its own generator: music must not shift the seeded gameplay sequence.
    jukebox = JukeboxSystem(math.Random())..enabled = musicEnabled;
    haptics = HapticsSystem()..enabled = hapticsEnabled;

    background = BackgroundLayer();
    world.add(background!);
    if (Tuning.loseRule == LoseRule.core) {
      core = Core();
      world.add(core!);
    }
    camera.viewport.addAll([TouchLayer(), hud]);
    await addAll([spawner, fractureSystem, modifiers, forces, fx, audio, jukebox, haptics]);
    if (demoMode) {
      add(DemoDriver(random));
    }
    _applyQuality();
    showDebugOverlay(debugOverlayEnabled || debugForced);

    phase = startInMenu ? GamePhase.menu : GamePhase.playing;
    _syncOverlays();
    _notifyScreen();
  }

  void showDebugOverlay(bool show) {
    final existing = _debugOverlay;
    if (show && existing == null) {
      _debugOverlay = DebugOverlay();
      camera.viewport.add(_debugOverlay!);
    } else if (!show && existing != null) {
      existing.removeFromParent();
      _debugOverlay = null;
    }
  }

  void _applyQuality() {
    final s = shaders;
    if (s == null || quality == PostProcessQuality.low) {
      postProcess = null;
      camera.postProcess = null;
      return;
    }
    final existing = postProcess;
    if (existing != null) {
      existing.quality = quality;
      return;
    }
    postProcess = PuffPostProcess(game: this, shaders: s, quality: quality);
    camera.postProcess = postProcess;
  }

  void setQuality(PostProcessQuality value) {
    quality = value;
    _applyQuality();
  }

  @override
  void update(double dt) {
    final clamped = math.min(dt, Tuning.maxDt);
    if (phase == GamePhase.paused) {
      _updatePaused(clamped);
      return;
    }
    super.update(clamped);
    if (isPlaying) {
      elapsed += clamped;
      score.update(clamped);
      maxTier = math.max(maxTier, tier);
    }
    final shake = fx.shake;
    camera.viewfinder.position = shake.offset;
    camera.viewfinder.angle = shake.angle;
    camera.viewfinder.zoom = shake.zoom;
  }

  /// The world stands still, physics, forces and effects alike. Updating them
  /// with a zero step instead would let the forces pile up for the first
  /// frame after the pause. Only what the pause screen needs goes on: the
  /// removed cloud leaves the tree, the next track is announced.
  void _updatePaused(double dt) {
    processLifecycleEvents();
    for (final component in [hud, audio, jukebox, ?_debugOverlay]) {
      if (component.isMounted) {
        component.updateTree(dt);
      }
    }
  }

  // ---- Input (canvas coordinates, forwarded by TouchLayer) -----------------

  void onPointerDown(int pointerId, Vector2 canvasPosition) {
    switch (phase) {
      case GamePhase.playing:
        touch.pointerDown(pointerId, camera.globalToLocal(canvasPosition));
      case GamePhase.gameOver:
      case GamePhase.menu:
      case GamePhase.paused:
        break;
    }
  }

  void onPointerMove(int pointerId, Vector2 canvasPosition) {
    touch.pointerMove(pointerId, camera.globalToLocal(canvasPosition));
  }

  void onPointerUp(int pointerId) => touch.pointerUp(pointerId);

  void onPointerCancel(int pointerId) => touch.pointerCancel(pointerId);

  // ---- Charge / detonate ---------------------------------------------------

  void _startCharge(Vector2 position) {
    cloud?.removeFromParent();
    final c = Cloud(position: position, random: random);
    cloud = c;
    world.add(c);
  }

  void _moveCharge(Vector2 position) => cloud?.target.setFrom(position);

  void _release() {
    final c = cloud;
    if (c == null) {
      return;
    }
    _detonateCloud(c);
  }

  /// Called by the cloud itself when it has been held too long.
  void onOverpressure(Cloud c) {
    if (cloud != c) {
      return;
    }
    _detonateCloud(c);
  }

  void _detonateCloud(Cloud c) {
    cloud = null;
    c.removeFromParent();
    if (isPlaying &&
        AchievementRules.isPerfect(c.charge.energy, overpressured: c.charge.overpressured)) {
      perfectReleases++;
    }
    modifiers.release(
      c.position,
      c.charge.releaseEnergy(),
      fizzle: c.charge.overpressured,
    );
  }

  ExplosionEvent detonateAt(
    Vector2 position,
    double energy,
    ExplosionKind kind, {
    double directionSign = 1,
    double impulseMultiplier = 1,
    double? radiusOverride,
    bool Function(ShapeBody)? filter,
  }) {
    final event = detonator.detonate(
      position: position,
      energy: energy,
      kind: kind,
      directionSign: directionSign,
      impulseMultiplier: impulseMultiplier,
      radiusOverride: radiusOverride,
      filter: filter,
    );
    for (final listener in explosionListeners) {
      listener(event);
    }
    return event;
  }

  void emitFracture(FractureEvent event) {
    for (final listener in fractureListeners) {
      listener(event);
    }
  }

  void emitArc(ArcEvent event) {
    for (final listener in arcListeners) {
      listener(event);
    }
  }

  // ---- World events --------------------------------------------------------

  /// The only way to put a shape into the world, so that [bodyCount] holds.
  void addShape(ShapeBody shape) {
    _arriving.add(shape);
    world.add(shape);
  }

  void registerShape(ShapeBody shape) {
    if (_arriving.remove(shape)) {
      shapes.add(shape);
    } else {
      // Its run was cleared while it was on its way.
      shape.removeFromParent();
    }
  }

  void unregisterShape(ShapeBody shape) => shapes.remove(shape);

  void onShapeHit(ShapeBody a, ShapeBody b, double relativeSpeed) {
    if (isPlaying) {
      score.onShapeHit();
    }
  }

  void onCoreHit(ShapeBody shape) {
    if (!isPlaying) {
      return;
    }
    shape.removeFromParent();
    firstCoreHitAt ??= elapsed;
    coreHp = endless ? math.max(coreHp - 1, 1) : coreHp - 1;
    fx.shake.addTrauma(0.35 * intensity);
    postProcess?.addFlash(0.25 * intensity, PaletteRole.hazard);
    audio.onCoreHit();
    haptics.onCoreHit();
    if (coreHp <= 0) {
      gameOver();
    }
  }

  void onShapeLeftBottom(ShapeBody shape) {
    if (Tuning.loseRule == LoseRule.bottomEscape && isPlaying) {
      escapes = endless ? math.min(escapes + 1, Tuning.maxEscapes - 1) : escapes + 1;
      if (escapes >= Tuning.maxEscapes) {
        gameOver();
      }
    }
  }

  // ---- Phase control -------------------------------------------------------

  void _setPhase(GamePhase next) {
    if (phase == next) {
      return;
    }
    phase = next;
    for (final listener in phaseListeners) {
      listener(next);
    }
    _syncOverlays();
    _notifyScreen();
  }

  void _syncOverlays() {
    final wanted = switch (phase) {
      GamePhase.menu => {menuOverlay},
      GamePhase.playing => {hudOverlay},
      GamePhase.paused => {hudOverlay, pauseOverlay},
      GamePhase.gameOver => {gameOverOverlay},
    };
    for (final name in [menuOverlay, hudOverlay, pauseOverlay, gameOverOverlay, settingsOverlay]) {
      if (wanted.contains(name)) {
        overlays.add(name);
      } else {
        overlays.remove(name);
      }
    }
  }

  /// The player's own environment and modifier while a weekly run borrows
  /// the week's; put back when they return to free play.
  (Environment, ModifierSpec)? _freeSetup;

  /// Starts a run. With [challenge] it is the week's run: its environment,
  /// its modifier and its spawn seed.
  void startGame({WeeklyChallenge? challenge}) {
    final from = phase;
    if (_inRun) {
      observer?.runEnded(this, RunEnd.restart);
    }
    if (challenge != null) {
      _freeSetup ??= (environment, modifiers.spec);
      setEnvironment(Environment.byKind(challenge.environment));
      setModifier(ModifierSpec.byKind(challenge.modifier));
      spawnRandom.reseed(challenge.seed);
    } else {
      _restoreFreeSetup();
      if (seed == null) {
        spawnRandom.shuffle();
      }
    }
    weekly = challenge;
    _clearRun();
    _setPhase(GamePhase.playing);
    observer?.runStarted(this, from);
  }

  void _restoreFreeSetup() {
    final free = _freeSetup;
    if (free == null) {
      return;
    }
    _freeSetup = null;
    setEnvironment(free.$1);
    setModifier(free.$2);
  }

  /// Plays the same kind of run again: the same week if this was one.
  void restartRun() => startGame(challenge: weekly);

  /// What this run did, for achievements.
  RunRecord runRecord() => RunRecord(
    environment: environment.kind,
    modifier: modifiers.spec.kind,
    palette: palette.name,
    score: score.score,
    bestCombo: score.bestCombo,
    maxTier: maxTier,
    seconds: elapsed,
    fractures: score.fractures,
    perfectReleases: perfectReleases,
    firstCoreHitAt: firstCoreHitAt,
    weekly: weekly != null,
  );

  void pause() {
    if (!isPlaying) {
      return;
    }
    touch.reset();
    cloud?.removeFromParent();
    cloud = null;
    _setPhase(GamePhase.paused);
  }

  void resume() {
    if (phase == GamePhase.paused) {
      _setPhase(GamePhase.playing);
    }
  }

  void gameOver() {
    if (_inRun) {
      observer?.runEnded(this, RunEnd.death);
    }
    touch.reset();
    cloud?.removeFromParent();
    cloud = null;
    lastRunWasBest = false;
    final callback = onRunFinished;
    if (callback != null) {
      callback(this, score.score).then((best) {
        lastRunWasBest = best;
        // Re-show so the overlay picks up the flag.
        if (phase == GamePhase.gameOver) {
          overlays.remove(gameOverOverlay);
          overlays.add(gameOverOverlay);
        }
      });
    }
    _setPhase(GamePhase.gameOver);
  }

  void backToMenu() {
    if (_inRun) {
      observer?.runEnded(this, RunEnd.menu);
    }
    weekly = null;
    _restoreFreeSetup();
    _clearRun();
    _setPhase(GamePhase.menu);
  }

  void _clearRun() {
    touch.reset();
    for (final shape in shapes.toList()) {
      shape.removeFromParent();
    }
    _arriving.clear();
    cloud?.removeFromParent();
    cloud = null;
    score.reset();
    coreHp = Tuning.coreHp;
    escapes = 0;
    elapsed = 0;
    maxTier = 0;
    firstCoreHitAt = null;
    perfectReleases = 0;
    spawner.reset();
    modifiers.reset();
    forces.reset();
    fx.reset();
  }

  // ---- Run configuration ---------------------------------------------------

  void setEnvironment(Environment env) {
    environment = env;
    ripples.clear();
    world.gravity = env.gravity();
    for (final shape in liveShapes) {
      shape.body.linearDamping = env.linearDamping;
      shape.body.angularDamping = env.angularDamping;
    }
  }

  void setModifier(ModifierSpec spec) {
    modifiers.spec = spec;
  }

  void setPalette(Palette value) {
    palette = value;
  }
}
