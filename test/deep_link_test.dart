import 'package:puff/app/deep_link.dart';
import 'package:test/test.dart';

DeepLink parse(String s) => DeepLink.parse(Uri.parse(s));

void main() {
  test('play', () {
    expect(parse('puff://play'), isA<StartRun>());
    expect(parse('puff:///play'), isA<StartRun>());
    expect(parse('puff://PLAY'), isA<StartRun>());
  });

  test('palette', () {
    final link = parse('puff://palette/Vaporwave');
    expect(link, isA<SelectPalette>());
    expect((link as SelectPalette).name, 'vaporwave');
  });

  test('events', () {
    expect(parse('puff://event/weekly'), isA<StartWeekly>());
    final e = parse('puff://event/holiday-2026');
    expect((e as OpenEvent).id, 'holiday-2026');
  });

  test('anything else opens the menu', () {
    for (final s in ['puff://', 'puff://nope', 'puff://palette', 'puff://play/extra',
        'https://example.com/play', 'puff://event']) {
      expect(parse(s), isA<OpenMenu>(), reason: s);
    }
  });
}
