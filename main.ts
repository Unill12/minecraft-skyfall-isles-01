// Skyfall Isles — the hand-in program (Node 22, standard library only).
//
// The entry is this directory: game/ (static files, no build step, no network) and screenshots/
// (four renders of the game itself). Running this copies both to the output directory and writes
// dossier.json with the vendored make.fun library, exactly as the scorer reads it.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Everything written here is a pure function of the files in this directory, so two runs produce
// byte-identical output: no timestamps, no ordering by directory listing, no randomness.

import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });

// game/ first, screenshots/ second: the dossier reads both back from the output directory.
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
if (!existsSync(join(here, 'screenshots'))) throw new Error('screenshots/: no renders to hand in');
cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

// The scorer's caps (reference/gate.json). text_max_bytes is the only one that shapes the dossier's
// bytes; the rest make this program refuse what the scorer would refuse.
const dossier = buildDossier(out, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000
});
writeFileSync(join(out, 'dossier.json'), dossier);

const shots = readdirSync(join(out, 'screenshots')).sort();
const gameFiles = readdirSync(join(out, 'game'), { recursive: true }).length;
console.log(`wrote ${join(out, 'dossier.json')} (${dossier.length} bytes): ${gameFiles} game entries, screenshots ${shots.join(', ')}`);
