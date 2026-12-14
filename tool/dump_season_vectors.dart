// Golden vectors for lib/game/sim/season.dart (seasonal palettes, remote config). season.dart imports
// dart:ui through palette.dart, which the plain Dart VM lacks, so this runs under the Flutter test runner:
//
//   flutter test tool/dump_season_vectors.dart    (from the repo root)
//
// Writes babylon/test/golden/season.json; the rest comes from tool/dump_vectors.dart.
import 'dart:ui';

import 'package:flutter_test/flutter_test.dart';
import 'package:puff/game/sim/season.dart';

import 'dump_vectors.dart' show writeCases;

/// Remote config bodies, each evaluated on a few dates: palettes in season (name and colours).
List<Map<String, Object?>> seasonCases() {
  final bodies = <String>[
    '',
    'not json',
    '[]',
    '{}',
    '{"weekly": false}',
    '{"weekly": "no", "seasons": "x"}',
    '{"seasons": [{"name": "Holiday", "enabled": false}]}',
    '{"seasons": [{"name": "Holiday", "from": "2027-02-01", "until": "2027-02-10"}]}',
    '{"seasons": [{"name": "Holiday", "colors": {"bg": "#000000", "bgAlt": "#111111", "primary": "#FF0000", '
        '"secondary": "#00FF00", "accent": "#0000FF", "hazard": "#FFFF00", "glow": "FFFFFF"}}]}',
    '{"seasons": [{"name": "Spring", "from": "2027-03-20", "until": "2027-04-10", "colors": {"bg": "#05110A", '
        '"bgAlt": "#0B2416", "primary": "#7CFFB2", "secondary": "#FF8AD8", "accent": "#FFF27A", "hazard": "#FF5A3C", '
        '"glow": "#C9FFE0"}}]}',
    '{"seasons": [{"name": "Spring", "from": "2027-03-20", "until": "2027-04-10"}]}',
    '{"seasons": [{"name": "Spring", "colors": {"bg": "#05110A"}}, {"name": ""}, 5, null, '
        '{"name": "Summer", "from": "2027-06-01T10:00:00", "until": "2027-07-01", "colors": {"bg": "#000000", '
        '"bgAlt": "#111111", "primary": "#FF0000", "secondary": "#00FF00", "accent": "#0000FF", "hazard": "#FFFF00", '
        '"glow": "#zzzzzz"}}]}',
    '{"seasons": [{"name": "Autumn", "from": "2027-09-01", "until": "2027-10-01", "enabled": false, "colors": '
        '{"bg": "#000000", "bgAlt": "#111111", "primary": "#FF0000", "secondary": "#00FF00", "accent": "#0000FF", '
        '"hazard": "#FFFF00", "glow": "#ABCDEF"}}, {"name": "Holiday", "until": "2027-01-01"}]}',
  ];
  final dates = [
    DateTime.utc(2026, 11, 30, 23, 59),
    DateTime.utc(2026, 12, 1),
    DateTime.utc(2026, 12, 31, 12),
    DateTime.utc(2027, 1, 6, 23, 59),
    DateTime.utc(2027, 1, 7),
    DateTime.utc(2027, 2, 5),
    DateTime.utc(2027, 3, 20),
    DateTime.utc(2027, 4, 10),
    DateTime.utc(2027, 6, 15),
    DateTime.utc(2027, 9, 15),
  ];
  String hex(Color c) => c.toARGB32().toRadixString(16);
  return [
    for (final b in bodies)
      () {
        final c = RemoteConfig.parse(b);
        return {
          'in': {'body': b, 'dates': [for (final d in dates) d.millisecondsSinceEpoch]},
          'out': {
            'weekly': c.weekly,
            'seasons': c.seasons.length,
            'at': [
              for (final d in dates)
                [
                  for (final p in c.palettesAt(d))
                    {'name': p.name, 'colors': [p.bg, p.bgAlt, p.primary, p.secondary, p.accent, p.hazard, p.glow].map(hex).join(' ')},
                ],
            ],
          },
        };
      }(),
  ];
}

void main() {
  test('dump season.json', () => writeCases('season.json', seasonCases()));
}
