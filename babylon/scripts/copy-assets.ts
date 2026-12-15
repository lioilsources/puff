// npm run assets (runs before dev/build): copies what the web uses from the Flutter app's assets/
// unchanged into public/assets/ (gitignored), so the web never keeps a second copy in git.
// SFX (assets/audio/*.wav, 1.2 MB) load after the first frame; music (assets/audio/music/*.ogg, 24 MB) is
// streamed one track at a time when it starts playing (game/audio.ts), never up front.
import { cpSync, readdirSync, rmSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../../assets/audio/', import.meta.url));
const dst = fileURLToPath(new URL('../public/assets/audio/', import.meta.url));
rmSync(fileURLToPath(new URL('../public/assets/', import.meta.url)), { recursive: true, force: true });
cpSync(src, dst, { recursive: true, filter: (p) => statSync(p).isDirectory() || /\.(wav|ogg)$/.test(p) });
const count = (dir: string): number => readdirSync(dir).filter((f) => /\.(wav|ogg)$/.test(f)).length;
console.log(`assets: ${count(dst)} SFX, ${count(dst + 'music/')} music tracks → public/assets/audio/`);
