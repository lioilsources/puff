// lib/game/sim/jukebox.dart: which track plays next. Rules only, no audio:
// an environment never repeats the track it played last.
import type { GameRandom } from './random';
import type { EnvironmentKind } from './tuning';

export interface Track {
  /** File stem under assets/audio/music/. */
  id: string;
  /** Shown in the HUD when the track starts; empty for stings. */
  title: string;
  environment: EnvironmentKind | null;
  loops: boolean;
}

const t = (id: string, title: string, environment: EnvironmentKind | null = null, loops = true): Track => ({ id, title, environment, loops });

export const TRACKS: readonly Track[] = [
  t('menu', 'Pressure Rising'),
  t('vacuum_1', 'Orbit Decay', 'vacuum'),
  t('vacuum_2', 'Nebula Band', 'vacuum'),
  t('air_1', 'Updraft', 'air'),
  t('air_2', 'Tailwind', 'air'),
  t('water_1', 'Caustics', 'water'),
  t('water_2', 'Thermocline', 'water'),
  t('plasma_1', 'Arc Jump', 'plasma'),
  t('plasma_2', 'High Voltage', 'plasma'),
  t('game_over', '', null, false),
];

export const tracksOf = (env: EnvironmentKind): Track[] => TRACKS.filter((x) => x.environment === env);

export class Jukebox {
  private readonly last = new Map<EnvironmentKind, Track>();

  constructor(private readonly random: GameRandom) {}

  /** A random track the first time, afterwards whichever was not played on the previous visit. */
  pickFor(env: EnvironmentKind): Track {
    const tracks = tracksOf(env);
    const last = this.last.get(env);
    const choice = last === undefined ? tracks[this.random.nextInt(tracks.length)] : tracks[(tracks.indexOf(last) + 1) % tracks.length];
    this.last.set(env, choice);
    return choice;
  }

  /** Skip: the track after the current one. */
  next(env: EnvironmentKind): Track { return this.pickFor(env); }
}
