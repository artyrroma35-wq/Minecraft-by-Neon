import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const MAX_WORKER_BYTES = 184_320; // 180 KB (includes off-thread worldgen + 512-chunk LOD + Rust WASM mesher)
const MAX_INDEX_BYTES = 696_320; // 680 KB

function runStep(title: string, command: string): void {
  console.log(`\n▶ ${title}`);
  execSync(command, { stdio: 'inherit' });
}

function verifyPwaAndSeoAssets(expectedVersion: string): void {
  const manifestPath = path.resolve('public/manifest.webmanifest');
  if (!fs.existsSync(manifestPath)) {
    throw new Error('public/manifest.webmanifest is missing');
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
  for (const key of ['id', 'name', 'short_name', 'start_url', 'scope', 'display']) {
    if (typeof manifest[key] !== 'string' || String(manifest[key]).trim().length === 0) {
      throw new Error(`public/manifest.webmanifest is missing required string field "${key}"`);
    }
  }

  const swPath = path.resolve('public/sw.js');
  if (!fs.existsSync(swPath)) {
    throw new Error('public/sw.js is missing');
  }
  const swContent = fs.readFileSync(swPath, 'utf8');
  if (!swContent.includes(`v${expectedVersion}`)) {
    throw new Error(`public/sw.js CACHE_NAME is out of sync with package.json (v${expectedVersion})`);
  }

  const robotsPath = path.resolve('public/robots.txt');
  if (!fs.existsSync(robotsPath)) {
    throw new Error('public/robots.txt is missing');
  }
  const robotsContent = fs.readFileSync(robotsPath, 'utf8');
  if (!/User-agent:\s*\*/i.test(robotsContent)) {
    throw new Error('public/robots.txt is missing User-agent directive');
  }
}

function verifyMarkdownLocalLinks(files: string[]): number {
  let checked = 0;
  const linkPattern = /!?\[[^\]]*\]\(([^)]+)\)/g;
  for (const file of files) {
    const absFile = path.resolve(file);
    if (!fs.existsSync(absFile)) continue;
    const content = fs.readFileSync(absFile, 'utf8');
    let match: RegExpExecArray | null;
    while ((match = linkPattern.exec(content)) !== null) {
      const target = match[1].split('#')[0].split('?')[0].trim();
      if (!target || /^(https?:|mailto:|data:)/i.test(target)) continue;
      const resolved = path.resolve(path.dirname(absFile), target);
      if (!fs.existsSync(resolved)) {
        throw new Error(`Broken local link in ${file}: "${target}" does not exist on disk`);
      }
      checked++;
    }
  }
  return checked;
}

function verifyBuildBudgetsAndHygiene(): void {
  console.log('\n▶ Checking production bundle budgets, PWA manifest, docs links & public/ hygiene');
  const distAssetsDir = path.resolve('dist/assets');
  const assets = fs.readdirSync(distAssetsDir);
  const workerFile = assets.find((f) => f.startsWith('chunkWorker-') && f.endsWith('.js'));
  const indexFile = assets.find((f) => f.startsWith('index-') && f.endsWith('.js'));

  if (!workerFile) throw new Error('chunkWorker-*.js bundle is missing from dist/assets');
  if (!indexFile) throw new Error('index-*.js bundle is missing from dist/assets');

  const workerRaw = fs.readFileSync(path.join(distAssetsDir, workerFile));
  const indexRaw = fs.readFileSync(path.join(distAssetsDir, indexFile));
  const workerBytes = workerRaw.length;
  const indexBytes = indexRaw.length;
  const workerGzipKb = (gzipSync(workerRaw).length / 1024).toFixed(1);
  const indexGzipKb = (gzipSync(indexRaw).length / 1024).toFixed(1);

  console.log(
    `  • ${workerFile}: ${(workerBytes / 1024).toFixed(1)} KB (${workerGzipKb} KB gzip, budget <= ${(MAX_WORKER_BYTES / 1024).toFixed(0)} KB)`,
  );
  console.log(
    `  • ${indexFile}: ${(indexBytes / 1024).toFixed(1)} KB (${indexGzipKb} KB gzip, budget <= ${(MAX_INDEX_BYTES / 1024).toFixed(0)} KB)`,
  );

  if (workerBytes > MAX_WORKER_BYTES) {
    throw new Error(`chunkWorker exceeded budget (${workerBytes} > ${MAX_WORKER_BYTES} bytes)`);
  }
  if (indexBytes > MAX_INDEX_BYTES) {
    throw new Error(`index bundle exceeded budget (${indexBytes} > ${MAX_INDEX_BYTES} bytes)`);
  }

  const indexHtml = fs.readFileSync(path.resolve('dist/index.html'), 'utf8');
  if (/vendor-firebase|vendor-maps/.test(indexHtml)) {
    throw new Error('Firebase or Google Maps vendor chunks are eagerly preloaded in dist/index.html');
  }

  const publicDir = path.resolve('public');
  if (fs.existsSync(publicDir)) {
    const publicFiles = fs.readdirSync(publicDir, { recursive: true });
    for (const file of publicFiles) {
      const name = String(file);
      if (/Screenshot_|\.(jpg|jpeg|png|html|htm)$/i.test(name)) {
        throw new Error(`Unexpected screenshot, HTML, or stray image in public/: ${name}`);
      }
    }
  }

  const checkedLinks = verifyMarkdownLocalLinks(['README.md', 'README.en.md']);

  // Enforce version parity across package.json, CHANGELOG.md, sw.js, README.md, README.en.md, and DebugOverlay.tsx
  const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')) as { version: string };
  verifyPwaAndSeoAssets(pkg.version);
  const changelog = fs.readFileSync(path.resolve('CHANGELOG.md'), 'utf8');
  const debugOverlay = fs.readFileSync(path.resolve('src/components/DebugOverlay.tsx'), 'utf8');
  const readmeRu = fs.readFileSync(path.resolve('README.md'), 'utf8');
  const readmeEn = fs.readFileSync(path.resolve('README.en.md'), 'utf8');
  if (!changelog.includes(`## [${pkg.version}]`)) {
    throw new Error(`CHANGELOG.md is missing top release entry for v${pkg.version}`);
  }
  if (!debugOverlay.includes(`v${pkg.version}`)) {
    throw new Error(`DebugOverlay.tsx version banner is out of sync with package.json (v${pkg.version})`);
  }
  if (!readmeRu.includes(`v${pkg.version}`) || !readmeEn.includes(`v${pkg.version}`)) {
    throw new Error(`README.md or README.en.md is out of sync with package.json (v${pkg.version})`);
  }

  // Enforce slash-command catalog parity against README.md and README.en.md
  const debugHudSrc = fs.readFileSync(path.resolve('src/game/debugHud.ts'), 'utf8');
  const catalogMatches = [...debugHudSrc.matchAll(/command:\s*'(\/[a-z]+)'/g)].map((m) => m[1]);
  for (const cmd of catalogMatches) {
    if (!readmeRu.includes(cmd)) {
      throw new Error(`README.md is missing documented slash command "${cmd}" from SLASH_COMMAND_CATALOG`);
    }
    if (!readmeEn.includes(cmd)) {
      throw new Error(`README.en.md is missing documented slash command "${cmd}" from SLASH_COMMAND_CATALOG`);
    }
  }

  console.log(
    `  ✓ Bundle budgets, PWA manifest + sw.js + robots.txt, ${checkedLinks} README links, ${catalogMatches.length} slash commands, lazy loading, public/ hygiene, and v${pkg.version} parity passed!`,
  );
}

function main(): void {
  runStep('1/6 TypeScript Typecheck', 'npm run lint');
  runStep('2/6 Unit & Live HTTP/WS Integration Tests', 'npm test');
  runStep('3/6 Firestore Security Rules Lint', 'npm run lint:rules');
  runStep('4/6 Voxel Engine Benchmark', 'npm run bench');
  runStep('5/6 Production Vite Build', 'npm run build');
  verifyBuildBudgetsAndHygiene();
  console.log('\n✅ All 6/6 Minecraft by Neon project checks passed!\n');
}

main();
