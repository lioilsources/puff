import 'package:flame/components.dart' show Vector2;
import 'package:flutter/widgets.dart' show SizedBox;
import 'package:puff/game/components/shape_body.dart';
import 'package:puff/game/puff_game.dart';
import 'package:puff/game/sim/environment.dart';
import 'package:puff/game/sim/modifier.dart';

/// Logical size of the phone the headless game pretends to run on.
const double screenWidth = 390;
const double screenHeight = 844;

const double frame = 1 / 60;

/// The real game without a widget, shaders and audio. Call [closeGame] when
/// done: Box2D allows 128 live worlds per process.
Future<PuffGame> openGame({
  required int seed,
  EnvironmentKind environment = EnvironmentKind.vacuum,
  ModifierKind modifier = ModifierKind.pressure,
  bool startInMenu = false,
  Future<bool> Function(PuffGame game, int score)? onRunFinished,
}) async {
  final game = PuffGame(
    seed: seed,
    headless: true,
    environment: Environment.byKind(environment),
    modifier: ModifierSpec.byKind(modifier),
    startInMenu: startInMenu,
    hapticsEnabled: false,
    soundEnabled: false,
    musicEnabled: false,
    onRunFinished: onRunFinished,
  );
  for (final name in [
    PuffGame.menuOverlay,
    PuffGame.hudOverlay,
    PuffGame.pauseOverlay,
    PuffGame.gameOverOverlay,
    PuffGame.settingsOverlay,
  ]) {
    game.overlays.addEntry(name, (_, _) => const SizedBox());
  }
  // What GameWidget does when it attaches a game.
  game.onGameResize(Vector2(screenWidth, screenHeight));
  // ignore: invalid_use_of_internal_member
  await game.load();
  // ignore: invalid_use_of_internal_member
  game.mount();
  await step(game, dt: 0);
  return game;
}

void closeGame(PuffGame game) => game.world.physicsWorld.destroy();

/// One frame, then everything it started to load (new bodies) finishes, as it
/// does between two frames on a device.
Future<void> step(PuffGame game, {double dt = frame}) async {
  game.update(dt);
  await Future<void>.delayed(Duration.zero);
}

Future<void> steps(PuffGame game, int count, {double dt = frame}) async {
  for (var i = 0; i < count; i++) {
    await step(game, dt: dt);
  }
}

/// Everything the physics knows about a body.
List<double> bodyState(ShapeBody shape) {
  final body = shape.body;
  final p = body.position;
  final v = body.linearVelocity;
  return [p.x, p.y, body.angle, v.x, v.y, body.angularVelocity];
}

/// The run boiled down to one number; two equal runs give equal digests in
/// every frame.
int digest(PuffGame game) {
  var h = 17;
  void mix(Object value) => h = (h * 31 + value.hashCode) & 0x3fffffff;
  mix(game.phase.index);
  mix(game.elapsed);
  mix(game.score.score);
  mix(game.score.combo);
  mix(game.coreHp);
  mix(game.cloud?.energy ?? -1.0);
  for (final shape in game.shapes) {
    bodyState(shape).forEach(mix);
  }
  return h;
}
