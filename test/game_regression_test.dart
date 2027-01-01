// What the game robot (game_bot_test.dart) found or would find only by luck,
// each reduced to the shortest way there.

import 'package:flame/components.dart' show Vector2;
import 'package:flutter_test/flutter_test.dart';
import 'package:puff/game/components/shape_body.dart';
import 'package:puff/game/puff_game.dart';
import 'package:puff/game/sim/environment.dart';
import 'package:puff/game/sim/explosion_event.dart';
import 'package:puff/game/sim/modifier.dart';
import 'package:puff/game/sim/shapes.dart';
import 'package:puff/game/tuning.dart';

import 'support/headless_game.dart';

ShapeBody _square(Vector2 position, {Vector2? velocity, double size = 0.3}) =>
    ShapeBody(
      spec: ShapeSpec(kind: ShapeKind.square, size: size, breakThreshold: 2),
      position: position,
      velocity: velocity ?? Vector2.zero(),
    );

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Future<PuffGame> open({
    int seed = 1,
    EnvironmentKind environment = EnvironmentKind.vacuum,
    ModifierKind modifier = ModifierKind.pressure,
  }) async {
    final game = await openGame(
      seed: seed,
      environment: environment,
      modifier: modifier,
    );
    addTearDown(() => closeGame(game));
    return game;
  }

  test('a shape on its way to the core waits out the pause and hits', () async {
    final game = await open();
    final shape = _square(Vector2(2, 0), velocity: Vector2(-2, 0));
    game.addShape(shape);
    await steps(game, 10);

    game.pause();
    final before = bodyState(shape);
    await steps(game, 120);
    expect(bodyState(shape), before);
    expect(game.coreHp, Tuning.coreHp);

    game.resume();
    await steps(game, 80);
    expect(game.coreHp, Tuning.coreHp - 1);
  });

  // A leftover force, an aged gravity well or a long first step would all
  // bend the run after the pause.
  for (final kind in EnvironmentKind.values) {
    test('a pause leaves no trace on the run: ${kind.name}', () async {
      Future<List<int>> play({required bool withPause}) async {
        final game = await open(
          seed: 5,
          environment: kind,
          modifier: ModifierKind.gravityWell,
        );
        await steps(game, 30);
        game.addShape(_square(Vector2(1.5, 3)));
        game.onPointerDown(1, Vector2(200, 560));
        await steps(game, 40);
        game.onPointerUp(1);
        await steps(game, 10);
        expect(game.modifiers.wells, isNotEmpty);
        if (withPause) {
          game.pause();
          await steps(game, 90);
          game.resume();
        }
        final trace = <int>[];
        for (var i = 0; i < 120; i++) {
          await step(game);
          trace.add(digest(game));
        }
        return trace;
      }

      expect(await play(withPause: true), await play(withPause: false));
    });
  }

  test('a late first frame after the pause is one short step', () async {
    final game = await open();
    await steps(game, 5);
    game.pause();
    await steps(game, 5);
    game.resume();
    final before = game.elapsed;
    await step(game, dt: 5);
    expect(game.elapsed - before, closeTo(Tuning.maxDt, 1e-9));
  });

  test('a blast and a fracture after the end do not score', () async {
    final game = await open();
    game.addShape(_square(Vector2(2, 2)));
    await steps(game, 2);
    game.gameOver();

    var bodiesHit = 0;
    var fractures = 0;
    game.explosionListeners.add((e) => bodiesHit += e.bodiesHit);
    game.fractureListeners.add((_) => fractures++);
    // The delayed second half of an implosion ends up in this very call.
    game.detonateAt(Vector2(2.4, 2), 1, ExplosionKind.pressure);
    await steps(game, 3);

    expect(bodiesHit, 1);
    expect(fractures, 1);
    expect(game.score.score, 0);
    expect(game.score.fractures, 0);
  });

  test('fractures in one frame share the room under the body cap', () async {
    final game = await open();
    for (var y = -8.5; y < 8.6 && game.bodyCount < 198; y += 0.9) {
      for (var x = -3.96; x < 4 && game.bodyCount < 198; x += 0.72) {
        // Keep clear of the core.
        if (x * x + y * y > 1.5) {
          game.addShape(_square(Vector2(x, y)));
        }
      }
    }
    await steps(game, 2); // one loads the bodies, the next mounts them
    expect(game.shapes, hasLength(198));
    for (final shape in game.shapes.take(10)) {
      shape.pendingFracture = Vector2(1, 1);
    }
    await steps(game, 3);

    expect(game.score.fractures, 10);
    expect(game.shapes.length, lessThanOrEqualTo(Tuning.maxBodies));
  });

  test('a shape on its way does not leak into the next run', () async {
    final game = await open();
    for (var i = 0; i < 60 && game.bodyCount == game.shapes.length; i++) {
      await step(game);
    }
    expect(game.bodyCount, greaterThan(game.shapes.length));

    game.restartRun();
    await step(game);

    expect(game.shapes, isEmpty);
    expect(game.world.bodies, hasLength(1), reason: 'only the core is left');
  });
}
