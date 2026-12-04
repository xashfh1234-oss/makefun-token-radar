import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const rootDir = fileURLToPath(new URL('.', import.meta.url));
const VALID_IMG = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function readCliFlag(flag: string, defaultVal: string): string {
  const idx = process.argv.indexOf(`--${flag}`);
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1]!;
  }
  const prefix = `--${flag}=`;
  const eqArg = process.argv.find((item) => item.startsWith(prefix));
  return eqArg !== undefined ? eqArg.slice(prefix.length) : defaultVal;
}

function mirrorDirFiles(srcDir: string, dstDir: string): string[] {
  if (!existsSync(srcDir)) return [];
  mkdirSync(dstDir, { recursive: true });
  const names: string[] = [];
  for (const entry of readdirSync(srcDir)) {
    if (entry.startsWith('.')) continue;
    const full = join(srcDir, entry);
    if (!statSync(full).isFile()) continue;
    copyFileSync(full, join(dstDir, entry));
    names.push(entry);
  }
  return names;
}

function main(): void {
  const rawIn = readCliFlag('input', '/input');
  const snapPath = rawIn.endsWith('.json') ? rawIn : join(rawIn, 'snapshot.json');
  if (!existsSync(snapPath)) {
    process.stderr.write(`missing snapshot file: ${snapPath}\n`);
    process.exit(2);
  }

  const outDir = readCliFlag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
  const snapshot = parseSnapshot(readFileSync(snapPath, 'utf8'));
  const { board, radar } = buildRadar(snapshot);

  const err = boardIssue(board, snapshot);
  if (err !== null) {
    process.stderr.write(`invalid board: ${err}\n`);
    process.exit(1);
  }

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'board.json'), JSON.stringify({ rows: board }) + '\n');
  writeFileSync(join(outDir, 'data.js'), dataScript(radar));

  const dashFiles = mirrorDirFiles(join(rootDir, 'dashboard'), join(outDir, 'dashboard'));
  const shotFiles = mirrorDirFiles(join(rootDir, 'screenshots'), join(outDir, 'screenshots'));

  if (shotFiles.length < 3) {
    process.stderr.write(`need at least 3 screenshots, found ${shotFiles.length}\n`);
    process.exit(1);
  }
  for (const img of shotFiles) {
    if (!VALID_IMG.test(img)) {
      process.stderr.write(`invalid screenshot filename: ${img}\n`);
      process.exit(1);
    }
  }

  const dossier = buildDossier(outDir, {
    text_max_bytes: 65_536,
    screenshots: { max: 4, max_bytes: 524_288 },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  });
  writeFileSync(join(outDir, 'dossier.json'), dossier);

  process.stdout.write(
    `token-radar: ${snapshot.protocols.length} protocols, ${board.length} ranked (${radar.early_size} early), ${dashFiles.length} dashboard files, ${shotFiles.length} screenshots\n`,
  );
}

main();
