// Skyline Run — the hand-in program (Node 22, standard library only).
//
// The game is plain static files in this repository's game/ folder, plus
// the screenshots/ a browser captured of it. This program gathers both
// into the output directory and writes the dossier the judge reads, using
// the vendored make.fun library. It runs twice in the grader and both runs
// must write the same bytes, so it does nothing time- or random-dependent.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//   node serve.ts           (then open http://localhost:8080 to play it)

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const gameDir = join(repoRoot, 'game');
const shotsDir = join(repoRoot, 'screenshots');

mkdirSync(outDir, { recursive: true });
cpSync(gameDir, join(outDir, 'game'), { recursive: true });

// Screenshots are captured in a browser after the build; an empty folder
// (or none yet) is fine locally — the dossier simply lists none.
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
if (existsSync(shotsDir)) {
  cpSync(shotsDir, join(outDir, 'screenshots'), { recursive: true });
}

// The caps mirror the gate: the dossier text is capped at 160 KiB, at most
// 4 screenshots of at most 256 KiB each, game/ at most 993 files and
// 48 MiB, and no path under game/ longer than 1000 bytes. A build that
// breaks them fails here instead of at the gate.
writeFileSync(
  join(outDir, 'dossier.json'),
  buildDossier(outDir, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
    game_path_max_bytes: 1000,
  }),
);

console.log(`Skyline Run handed in to ${outDir}`);
