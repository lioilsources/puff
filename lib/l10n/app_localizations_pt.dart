// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for Portuguese (`pt`).
class AppLocalizationsPt extends AppLocalizations {
  AppLocalizationsPt([String locale = 'pt']) : super(locale);

  @override
  String get tagline => 'segure · arraste · solte';

  @override
  String get play => 'JOGAR';

  @override
  String bestScore(int score) {
    return 'recorde · $score';
  }

  @override
  String get environmentTitle => 'AMBIENTE';

  @override
  String get modifierTitle => 'MODIFICADOR';

  @override
  String get paletteTitle => 'PALETA';

  @override
  String get leaderboard => 'CLASSIFICAÇÃO';

  @override
  String get settings => 'AJUSTES';

  @override
  String get paused => 'PAUSADO';

  @override
  String get resume => 'CONTINUAR';

  @override
  String get restart => 'REINICIAR';

  @override
  String get nextTrack => '♪ PRÓXIMA FAIXA';

  @override
  String get menu => 'MENU';

  @override
  String get gameOver => 'FIM DE JOGO';

  @override
  String get newBest => 'NOVO RECORDE';

  @override
  String gameOverStats(int combo, int displaced, int broken) {
    return 'combo x$combo   deslocados $displaced   quebrados $broken';
  }

  @override
  String gameOverRun(String environment, String modifier, String seconds) {
    return '$environment · $modifier · $seconds s';
  }

  @override
  String get again => 'DE NOVO';

  @override
  String get quality => 'QUALIDADE';

  @override
  String get qualityLow => 'BAIXA';

  @override
  String get qualityMed => 'MÉDIA';

  @override
  String get qualityHigh => 'ALTA';

  @override
  String get haptics => 'VIBRAÇÃO';

  @override
  String get sound => 'SOM';

  @override
  String get music => 'MÚSICA';

  @override
  String get debugOverlay => 'DEPURAÇÃO';

  @override
  String get back => 'VOLTAR';

  @override
  String get on => 'SIM';

  @override
  String get off => 'NÃO';

  @override
  String get envVacuum => 'Vácuo';

  @override
  String get envAir => 'Ar';

  @override
  String get envWater => 'Água';

  @override
  String get envPlasma => 'Plasma';

  @override
  String get modPressure => 'Pressão';

  @override
  String get modImplosion => 'Implosão';

  @override
  String get modMagnet => 'Ímã';

  @override
  String get modGravityWell => 'Poço gravitacional';

  @override
  String get modChainSpark => 'Faísca em cadeia';

  @override
  String get paletteCyberpunk => 'Cyberpunk';

  @override
  String get paletteVaporwave => 'Vaporwave';

  @override
  String get paletteAcid => 'Ácido';

  @override
  String get paletteMono => 'Mono';

  @override
  String get paletteEmber => 'Brasa';

  @override
  String get paletteArctic => 'Ártico';

  @override
  String get heatTier1 => 'CALOR I';

  @override
  String get heatTier2 => 'CALOR II';

  @override
  String get heatTier3 => 'CALOR III';

  @override
  String get heatTierOverdrive => 'SOBRECARGA';

  @override
  String hudCombo(String multiplier, int combo) {
    return 'x$multiplier  combo $combo';
  }

  @override
  String hudEscaped(String environment, int escaped, int max) {
    return '$environment  escaparam $escaped/$max';
  }

  @override
  String get weekly => 'DESAFIO SEMANAL';

  @override
  String weeklyDaysLeft(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'faltam $days dias',
      one: 'falta 1 dia',
      zero: 'último dia',
    );
    return '$_temp0';
  }

  @override
  String weeklyBest(int score) {
    return 'melhor da semana · $score';
  }

  @override
  String get achievements => 'CONQUISTAS';

  @override
  String get challenges => 'DESAFIOS';

  @override
  String get share => 'COMPARTILHAR';

  @override
  String shareText(int score, String link) {
    return 'Meu novo recorde no Puff: $score. Consegue bater? $link';
  }

  @override
  String get reducedFlashes => 'MENOS FLASHES';

  @override
  String get anonymousStats => 'ESTATÍSTICAS ANÔNIMAS';

  @override
  String get paletteHoliday => 'Festas';

  @override
  String get rateApp => 'Avaliar o app';
}

/// The translations for Portuguese, as used in Brazil (`pt_BR`).
class AppLocalizationsPtBr extends AppLocalizationsPt {
  AppLocalizationsPtBr() : super('pt_BR');

  @override
  String get tagline => 'segure · arraste · solte';

  @override
  String get play => 'JOGAR';

  @override
  String bestScore(int score) {
    return 'recorde · $score';
  }

  @override
  String get environmentTitle => 'AMBIENTE';

  @override
  String get modifierTitle => 'MODIFICADOR';

  @override
  String get paletteTitle => 'PALETA';

  @override
  String get leaderboard => 'CLASSIFICAÇÃO';

  @override
  String get settings => 'AJUSTES';

  @override
  String get paused => 'PAUSADO';

  @override
  String get resume => 'CONTINUAR';

  @override
  String get restart => 'REINICIAR';

  @override
  String get nextTrack => '♪ PRÓXIMA FAIXA';

  @override
  String get menu => 'MENU';

  @override
  String get gameOver => 'FIM DE JOGO';

  @override
  String get newBest => 'NOVO RECORDE';

  @override
  String gameOverStats(int combo, int displaced, int broken) {
    return 'combo x$combo   deslocados $displaced   quebrados $broken';
  }

  @override
  String gameOverRun(String environment, String modifier, String seconds) {
    return '$environment · $modifier · $seconds s';
  }

  @override
  String get again => 'DE NOVO';

  @override
  String get quality => 'QUALIDADE';

  @override
  String get qualityLow => 'BAIXA';

  @override
  String get qualityMed => 'MÉDIA';

  @override
  String get qualityHigh => 'ALTA';

  @override
  String get haptics => 'VIBRAÇÃO';

  @override
  String get sound => 'SOM';

  @override
  String get music => 'MÚSICA';

  @override
  String get debugOverlay => 'DEPURAÇÃO';

  @override
  String get back => 'VOLTAR';

  @override
  String get on => 'SIM';

  @override
  String get off => 'NÃO';

  @override
  String get envVacuum => 'Vácuo';

  @override
  String get envAir => 'Ar';

  @override
  String get envWater => 'Água';

  @override
  String get envPlasma => 'Plasma';

  @override
  String get modPressure => 'Pressão';

  @override
  String get modImplosion => 'Implosão';

  @override
  String get modMagnet => 'Ímã';

  @override
  String get modGravityWell => 'Poço gravitacional';

  @override
  String get modChainSpark => 'Faísca em cadeia';

  @override
  String get paletteCyberpunk => 'Cyberpunk';

  @override
  String get paletteVaporwave => 'Vaporwave';

  @override
  String get paletteAcid => 'Ácido';

  @override
  String get paletteMono => 'Mono';

  @override
  String get paletteEmber => 'Brasa';

  @override
  String get paletteArctic => 'Ártico';

  @override
  String get heatTier1 => 'CALOR I';

  @override
  String get heatTier2 => 'CALOR II';

  @override
  String get heatTier3 => 'CALOR III';

  @override
  String get heatTierOverdrive => 'SOBRECARGA';

  @override
  String hudCombo(String multiplier, int combo) {
    return 'x$multiplier  combo $combo';
  }

  @override
  String hudEscaped(String environment, int escaped, int max) {
    return '$environment  escaparam $escaped/$max';
  }

  @override
  String get weekly => 'DESAFIO SEMANAL';

  @override
  String weeklyDaysLeft(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'faltam $days dias',
      one: 'falta 1 dia',
      zero: 'último dia',
    );
    return '$_temp0';
  }

  @override
  String weeklyBest(int score) {
    return 'melhor da semana · $score';
  }

  @override
  String get achievements => 'CONQUISTAS';

  @override
  String get challenges => 'DESAFIOS';

  @override
  String get share => 'COMPARTILHAR';

  @override
  String shareText(int score, String link) {
    return 'Meu novo recorde no Puff: $score. Consegue bater? $link';
  }

  @override
  String get reducedFlashes => 'MENOS FLASHES';

  @override
  String get anonymousStats => 'ESTATÍSTICAS ANÔNIMAS';

  @override
  String get paletteHoliday => 'Festas';

  @override
  String get rateApp => 'Avaliar o app';
}

/// The translations for Portuguese, as used in Portugal (`pt_PT`).
class AppLocalizationsPtPt extends AppLocalizationsPt {
  AppLocalizationsPtPt() : super('pt_PT');

  @override
  String get tagline => 'segure · arraste · solte';

  @override
  String get play => 'JOGAR';

  @override
  String bestScore(int score) {
    return 'recorde · $score';
  }

  @override
  String get environmentTitle => 'AMBIENTE';

  @override
  String get modifierTitle => 'MODIFICADOR';

  @override
  String get paletteTitle => 'PALETA';

  @override
  String get leaderboard => 'CLASSIFICAÇÃO';

  @override
  String get settings => 'DEFINIÇÕES';

  @override
  String get paused => 'EM PAUSA';

  @override
  String get resume => 'CONTINUAR';

  @override
  String get restart => 'REINICIAR';

  @override
  String get nextTrack => '♪ PRÓXIMA FAIXA';

  @override
  String get menu => 'MENU';

  @override
  String get gameOver => 'FIM DE JOGO';

  @override
  String get newBest => 'NOVO RECORDE';

  @override
  String gameOverStats(int combo, int displaced, int broken) {
    return 'combo x$combo   deslocadas $displaced   partidas $broken';
  }

  @override
  String gameOverRun(String environment, String modifier, String seconds) {
    return '$environment · $modifier · $seconds s';
  }

  @override
  String get again => 'OUTRA VEZ';

  @override
  String get quality => 'QUALIDADE';

  @override
  String get qualityLow => 'BAIXA';

  @override
  String get qualityMed => 'MÉDIA';

  @override
  String get qualityHigh => 'ALTA';

  @override
  String get haptics => 'VIBRAÇÃO';

  @override
  String get sound => 'SOM';

  @override
  String get music => 'MÚSICA';

  @override
  String get debugOverlay => 'SOBREPOSIÇÃO DE DEPURAÇÃO';

  @override
  String get back => 'VOLTAR';

  @override
  String get on => 'LIG.';

  @override
  String get off => 'DESL.';

  @override
  String get envVacuum => 'Vácuo';

  @override
  String get envAir => 'Ar';

  @override
  String get envWater => 'Água';

  @override
  String get envPlasma => 'Plasma';

  @override
  String get modPressure => 'Pressão';

  @override
  String get modImplosion => 'Implosão';

  @override
  String get modMagnet => 'Íman';

  @override
  String get modGravityWell => 'Poço gravitacional';

  @override
  String get modChainSpark => 'Faísca em cadeia';

  @override
  String get paletteCyberpunk => 'Cyberpunk';

  @override
  String get paletteVaporwave => 'Vaporwave';

  @override
  String get paletteAcid => 'Ácido';

  @override
  String get paletteMono => 'Mono';

  @override
  String get paletteEmber => 'Brasa';

  @override
  String get paletteArctic => 'Ártico';

  @override
  String get heatTier1 => 'CALOR I';

  @override
  String get heatTier2 => 'CALOR II';

  @override
  String get heatTier3 => 'CALOR III';

  @override
  String get heatTierOverdrive => 'OVERDRIVE';

  @override
  String hudCombo(String multiplier, int combo) {
    return 'x$multiplier  combo $combo';
  }

  @override
  String hudEscaped(String environment, int escaped, int max) {
    return '$environment  escaparam $escaped/$max';
  }

  @override
  String get weekly => 'DESAFIO SEMANAL';

  @override
  String weeklyDaysLeft(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'faltam $days dias',
      one: 'falta 1 dia',
      zero: 'último dia',
    );
    return '$_temp0';
  }

  @override
  String weeklyBest(int score) {
    return 'melhor da semana · $score';
  }

  @override
  String get achievements => 'CONQUISTAS';

  @override
  String get challenges => 'DESAFIOS';

  @override
  String get share => 'PARTILHAR';

  @override
  String shareText(int score, String link) {
    return 'O meu novo recorde no Puff: $score. Consegues superá-lo? $link';
  }

  @override
  String get reducedFlashes => 'MENOS CLARÕES';

  @override
  String get anonymousStats => 'ESTATÍSTICAS ANÓNIMAS';

  @override
  String get paletteHoliday => 'Festiva';

  @override
  String get rateApp => 'Avaliar a app';
}
