// The game robot: plays the real game with random touches, pauses, restarts
// and exits, checks after every frame what must always hold, and plays each
// run twice to see that the same seed and inputs give the same run.
//
//   flutter test test/game_bot_test.dart                      every combination
//   GAME_BOT_RUNS=500 flutter test test/game_bot_test.dart    a long night
//   GAME_BOT_SEED=7 flutter test test/game_bot_test.dart      one run again
//
// The seed decides everything: environment, modifier, how hot the run starts
// and every input.

import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:flame/components.dart' show Vector2;
import 'package:flutter_test/flutter_test.dart';
import 'package:puff/game/components/shape_body.dart';
import 'package:puff/game/puff_game.dart';
import 'package:puff/game/sim/environment.dart';
import 'package:puff/game/sim/modifier.dart';
import 'package:puff/game/sim/weekly.dart';
import 'package:puff/game/tuning.dart';

import 'support/headless_game.dart';

/// Four environments times five modifiers.
const _combinations = 20;
const _framesPerRun = 1500;

enum _Do {
  down,
  move,
  up,
  cancel,
  secondDown,
  secondUp,
  pause,
  resume,

  /// PLAY or AGAIN; does nothing during a run.
  play,
  restart,
  menu,
  weekly,
  openSettings,
  closeSettings,
}

class _Input {
  _Input(this.frame, this.action, [this.x = 0, this.y = 0]);

  final int frame;
  final _Do action;
  final double x;
  final double y;

  @override
  String toString() => switch (action) {
    _Do.down ||
    _Do.move ||
    _Do.secondDown => '$frame:${action.name}(${x.round()},${y.round()})',
    _Do.weekly => '$frame:weekly(${x.round()})',
    _ => '$frame:${action.name}',
  };
}

/// Everything a run is made of, derived from the seed before it starts.
class _Script {
  _Script(this.seed) {
    final random = math.Random(seed);
    int? releaseAt;
    int? resumeAt;
    Vector2 point() => Vector2(
      // A little beyond the edges too.
      (random.nextDouble() * 1.1 - 0.05) * screenWidth,
      (random.nextDouble() * 1.1 - 0.05) * screenHeight,
    );
    for (var f = 0; f < _framesPerRun; f++) {
      void add(_Do action, [Vector2? at]) =>
          inputs.add(_Input(f, action, at?.x ?? 0, at?.y ?? 0));
      bool chance(double p) => random.nextDouble() < p;

      final speed = random.nextDouble();
      dts.add(
        speed < 0.9
            ? frame
            : speed < 0.96
            ? 1 / 30
            : speed < 0.98
            ? 1 / 120
            : speed < 0.995
            ? 0.5
            : 0,
      );
      if (releaseAt == null) {
        if (chance(0.06)) {
          add(_Do.down, point());
          // Up to 3.7 s: long enough to overpressure.
          releaseAt = f + 1 + random.nextInt(220);
        }
      } else if (f >= releaseAt) {
        add(chance(0.1) ? _Do.cancel : _Do.up);
        releaseAt = null;
      } else if (chance(0.2)) {
        add(_Do.move, point());
      }
      if (chance(0.01)) {
        add(chance(0.5) ? _Do.secondDown : _Do.secondUp, point());
      }
      if (resumeAt != null && f >= resumeAt) {
        add(_Do.resume);
        resumeAt = null;
      } else if (chance(0.008)) {
        add(_Do.pause);
        resumeAt ??= f + 1 + random.nextInt(60);
      }
      if (chance(0.03)) {
        add(_Do.play);
      }
      if (chance(0.001)) {
        add(_Do.restart);
      }
      if (chance(0.0007)) {
        add(_Do.menu);
      }
      if (chance(0.0007)) {
        add(_Do.weekly, Vector2(random.nextInt(40).toDouble(), 0));
      }
      if (chance(0.002)) {
        add(chance(0.5) ? _Do.openSettings : _Do.closeSettings);
      }
    }
  }

  final int seed;
  final List<double> dts = [];
  final List<_Input> inputs = [];

  EnvironmentKind get environment => EnvironmentKind.values[seed % 4];
  ModifierKind get modifier => ModifierKind.values[seed ~/ 4 % 5];

  /// A third of the seeds dies quickly, a third starts in the heat, a third
  /// starts in overdrive and hardly dies, so that bodies pile up.
  int get startHp => const [2, Tuning.coreHp, 100000][seed % 3];
  double get startElapsed => const [0.0, 160.0, 245.0][seed % 3];
}

class _Finding {
  _Finding(this.kind, this.frame, this.detail);

  final String kind;
  final int frame;
  final String detail;
}

class _Coverage {
  final Set<String> combinations = {};
  final Set<String> tiers = {};
  final Set<String> explosions = {};
  final Set<String> shapes = {};
  final Map<String, int> actions = {};
  int frames = 0;
  int pausedFrames = 0;
  int runs = 0;
  int weeklyRuns = 0;
  int deaths = 0;
  int fractures = 0;
  int maxBodies = 0;

  Map<String, Object> toJson() => {
    'combinations': '${combinations.length}/$_combinations',
    'tiers': tiers.toList()..sort(),
    'explosions': explosions.toList()..sort(),
    'shapes': shapes.toList()..sort(),
    'actions': actions,
    'frames': frames,
    'pausedFrames': pausedFrames,
    'runs': runs,
    'weeklyRuns': weeklyRuns,
    'deaths': deaths,
    'fractures': fractures,
    'maxBodies': maxBodies,
  };
}

/// Run starts and ends have to alternate; the statistics count on it.
class _Observer implements PuffObserver {
  bool running = false;
  String? problem;

  @override
  void runStarted(PuffGame game, GamePhase from) {
    if (running) {
      problem = 'a run started inside another';
    }
    running = true;
  }

  @override
  void runEnded(PuffGame game, RunEnd end) {
    if (!running) {
      problem = 'a run ended twice (${end.name})';
    }
    running = false;
  }

  @override
  void screenChanged(GameScreen screen) {}
}

class _Bot {
  _Bot(this.script, this.coverage);

  final _Script script;
  final _Coverage coverage;
  final List<int> trace = [];
  final _observer = _Observer();

  late final PuffGame game;
  int _score = 0;
  double _elapsed = 0;
  int _hp = Tuning.coreHp;
  int? _finalScore;

  /// Bodies as they were when the pause began.
  Map<ShapeBody, List<double>>? _frozen;
  List<double> _frozenWells = const [];

  /// No update since the last run was cleared.
  bool _fresh = false;

  List<double> get _wellAges => [for (final w in game.modifiers.wells) w.age];

  Future<_Finding?> run() async {
    game = await openGame(
      seed: script.seed,
      environment: script.environment,
      modifier: script.modifier,
      startInMenu: true,
      onRunFinished: (_, score) async {
        _finalScore = score;
        coverage.deaths++;
        return false;
      },
    );
    game.observer = _observer;
    game.explosionListeners.add((e) => coverage.explosions.add(e.kind.name));
    game.fractureListeners.add((_) => coverage.fractures++);
    var next = 0;
    try {
      for (var f = 0; f < _framesPerRun; f++) {
        try {
          while (next < script.inputs.length &&
              script.inputs[next].frame == f) {
            _apply(script.inputs[next++]);
          }
          await step(game, dt: script.dts[f]);
        } catch (error, stack) {
          return _Finding('exception', f, '$error\n$stack');
        }
        final problem = _check();
        if (problem != null) {
          return _Finding(problem.$1, f, problem.$2);
        }
        trace.add(digest(game));
      }
      return null;
    } finally {
      closeGame(game);
    }
  }

  void _apply(_Input input) {
    coverage.actions.update(input.action.name, (n) => n + 1, ifAbsent: () => 1);
    final at = Vector2(input.x, input.y);
    switch (input.action) {
      case _Do.down:
        game.onPointerDown(1, at);
      case _Do.move:
        game.onPointerMove(1, at);
      case _Do.up:
        game.onPointerUp(1);
      case _Do.cancel:
        game.onPointerCancel(1);
      case _Do.secondDown:
        game.onPointerDown(2, at);
      case _Do.secondUp:
        game.onPointerUp(2);
      case _Do.pause:
        final wasPlaying = game.isPlaying;
        game.pause();
        if (wasPlaying) {
          _frozen = {
            for (final s in game.shapes)
              if (!s.isRemoving) s: bodyState(s),
          };
          _frozenWells = _wellAges;
          // A release between the last frame and the pause has just scored.
          _score = game.score.score;
        }
      case _Do.resume:
        game.resume();
      case _Do.play:
        if (game.phase == GamePhase.menu || game.phase == GamePhase.gameOver) {
          game.restartRun();
          _started();
        }
      case _Do.restart:
        game.restartRun();
        _started();
      case _Do.weekly:
        game.startGame(
          challenge: WeeklyChallenge.at(
            WeeklyChallenge.launch.add(Duration(days: 7 * input.x.round())),
          ),
        );
        coverage.weeklyRuns++;
        _started();
      case _Do.menu:
        game.backToMenu();
        _cleared();
      case _Do.openSettings:
        // Reachable from the menu and the pause screen only.
        if (game.phase == GamePhase.menu || game.phase == GamePhase.paused) {
          game.openSettings();
        }
      case _Do.closeSettings:
        game.closeSettings();
    }
  }

  void _cleared() {
    _fresh = true;
    _score = game.score.score;
    _elapsed = game.elapsed;
    _hp = game.coreHp;
    _finalScore = null;
  }

  void _started() {
    _cleared();
    coverage.runs++;
    coverage.combinations.add(
      '${game.environment.kind.name}+${game.modifiers.spec.kind.name}',
    );
    game
      ..coreHp = script.startHp
      ..elapsed = script.startElapsed;
    _elapsed = game.elapsed;
    _hp = game.coreHp;
  }

  (String, String)? _check() {
    final score = game.score.score;
    final elapsed = game.elapsed;
    final phase = game.phase;
    coverage.frames++;
    coverage.tiers.add('${game.tier}');
    coverage.maxBodies = math.max(coverage.maxBodies, game.shapes.length);

    if (_observer.problem != null) {
      return ('run-bookkeeping', _observer.problem!);
    }
    if (_fresh) {
      _fresh = false;
      if (game.shapes.isNotEmpty) {
        return ('leftover', '${game.shapes.length} shapes of the run before');
      }
    }
    if (game.shapes.length > Tuning.maxBodies) {
      return ('body-cap', '${game.shapes.length} > ${Tuning.maxBodies}');
    }
    // The core is a body too.
    if (game.world.bodies.length != game.bodyCount + 1) {
      return (
        'orphan-body',
        '${game.world.bodies.length} bodies for ${game.bodyCount} shapes',
      );
    }
    for (final shape in game.shapes) {
      coverage.shapes.add(shape.spec.kind.name);
      final state = bodyState(shape);
      if (state.any((v) => !v.isFinite)) {
        return ('not-finite', 'shape ${shape.spec.kind.name}: $state');
      }
    }
    final cloud = game.cloud;
    final view = game.camera.viewfinder;
    if (![
      elapsed,
      view.position.x,
      view.position.y,
      view.angle,
      view.zoom,
      if (cloud != null) ...[
        cloud.position.x,
        cloud.position.y,
        cloud.radius,
        cloud.energy,
      ],
    ].every((v) => v.isFinite)) {
      return ('not-finite', 'time, camera or cloud');
    }
    if (score < _score || game.coreHp > _hp || elapsed < _elapsed) {
      return (
        'backwards',
        'score $_score -> $score, hp $_hp -> ${game.coreHp}, '
            'time $_elapsed -> $elapsed',
      );
    }
    if (elapsed - _elapsed > Tuning.maxDt + 1e-9) {
      return ('long-step', 'time $_elapsed -> $elapsed in one frame');
    }
    switch (phase) {
      case GamePhase.playing:
        break;
      case GamePhase.paused:
        coverage.pausedFrames++;
        final problem = _checkFrozen();
        if (problem != null) {
          return ('moves-in-pause', problem);
        }
        if (score != _score || game.coreHp != _hp || elapsed != _elapsed) {
          return (
            'counts-in-pause',
            'score $_score -> $score, hp $_hp -> ${game.coreHp}, '
                'time $_elapsed -> $elapsed',
          );
        }
      case GamePhase.gameOver:
        if (score != _finalScore) {
          return ('scores-after-end', 'sent $_finalScore, shows $score');
        }
        if (cloud != null) {
          return ('cloud-after-end', 'energy ${cloud.energy}');
        }
      case GamePhase.menu:
        if (score != 0 || cloud != null) {
          return ('menu-not-clean', 'score $score, cloud ${cloud != null}');
        }
    }
    _score = score;
    _elapsed = elapsed;
    _hp = game.coreHp;
    return null;
  }

  String? _checkFrozen() {
    if (game.cloud != null) {
      return 'a cloud is charging';
    }
    if ('$_wellAges' != '$_frozenWells') {
      return 'gravity wells $_frozenWells -> $_wellAges';
    }
    final frozen = _frozen!;
    for (final shape in game.shapes) {
      final now = bodyState(shape);
      // Shapes thrown in the last frame mount in the first paused one.
      final before = frozen.putIfAbsent(shape, () => now);
      if ('$now' != '$before') {
        return 'shape ${shape.spec.kind.name} $before -> $now';
      }
    }
    return null;
  }
}

String _gameVersion() => RegExp(
  r'^version:\s*(\S+)',
  multiLine: true,
).firstMatch(File('pubspec.yaml').readAsStringSync())!.group(1)!;

/// Plays [script] twice. The finding of the first run, or the first frame in
/// which the two runs differ.
Future<_Finding?> _playTwice(_Script script, _Coverage coverage) async {
  final first = _Bot(script, coverage);
  final finding = await first.run();
  if (finding != null) {
    return finding;
  }
  final second = _Bot(script, _Coverage());
  final other = await second.run();
  if (other != null) {
    return _Finding('twin-${other.kind}', other.frame, other.detail);
  }
  for (var f = 0; f < first.trace.length; f++) {
    if (first.trace[f] != second.trace[f]) {
      return _Finding('twins-differ', f, 'same seed and inputs, another run');
    }
  }
  return null;
}

Future<String> _report(_Script script, _Finding finding) async {
  var repeated = 1;
  for (var i = 0; i < 2; i++) {
    final again = await _playTwice(script, _Coverage());
    if (again?.kind == finding.kind && again?.frame == finding.frame) {
      repeated++;
    }
  }
  final json = jsonEncode({
    'game': 'Puff',
    'version': _gameVersion(),
    'robot': 'chaos-twin',
    'seed': script.seed,
    'kind': finding.kind,
    'frame': finding.frame,
    'repeated': '$repeated/3',
    'environment': script.environment.name,
    'modifier': script.modifier.name,
  });
  final inputs = script.inputs.where((i) => i.frame <= finding.frame).join(' ');
  return 'GAME_BOT $json\n'
      '${finding.detail}\n'
      'Again: GAME_BOT_SEED=${script.seed} flutter test test/game_bot_test.dart\n'
      'Inputs (frame:action): $inputs';
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  final env = Platform.environment;
  final only = int.tryParse(env['GAME_BOT_SEED'] ?? '');
  final runs = int.tryParse(env['GAME_BOT_RUNS'] ?? '') ?? 3 * _combinations;
  final seeds = only != null ? [only] : List.generate(runs, (i) => i);
  final coverage = _Coverage();

  for (final seed in seeds) {
    test('robot, seed $seed', () async {
      final script = _Script(seed);
      final finding = await _playTwice(script, coverage);
      if (finding != null) {
        fail(await _report(script, finding));
      }
    }, timeout: const Timeout(Duration(minutes: 2)));
  }

  test('robot coverage', () {
    final json = jsonEncode({
      'game': 'Puff',
      'version': _gameVersion(),
      'robot': 'chaos-twin',
      'seeds': seeds.length,
      'coverage': coverage.toJson(),
    });
    // ignore: avoid_print
    print('GAME_BOT $json');
    if (seeds.length < _combinations) {
      return;
    }
    // A robot that never gets anywhere would pass every check.
    expect(coverage.combinations, hasLength(_combinations));
    expect(coverage.pausedFrames, greaterThan(0));
    expect(coverage.deaths, greaterThan(0));
    expect(coverage.fractures, greaterThan(0));
  });
}
