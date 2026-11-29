import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const MAX_WORKER_BYTES = 133_120; // 130 KB
const MAX_INDEX_BYTES = 696_320; // 680 KB

function runStep(title: string, command: string): void {
  console.log(`\n▶ ${title}`);
  execSync(command, { stdio: 'inherit' });
}

function verifyBuildBudgetsAndHygiene(): void {
  console.log('\n▶ Checking production bundle budgets & public/ hygiene');
  const distAssetsDir = path.resolve('dist/assets');
  const assets = fs.readdirSync(distAssetsDir);
  const workerFile = assets.find((f) => f.startsWith('chunkWorker-') && f.endsWith('.js'));
  const indexFile = assets.find((f) => f.startsWith('index-') && f.endsWith('.js'));

  if (!workerFile) throw new Error('chunkWorker-*.js bundle is missing from dist/assets');
  if (!indexFile) throw new Error('index-*.js bundle is missing from dist/assets');

  const workerBytes = fs.statSync(path.join(distAssetsDir, workerFile)).size;
  const indexBytes = fs.statSync(path.join(distAssetsDir, indexFile)).size;

  console.log(
    `  • ${workerFile}: ${(workerBytes / 1024).toFixed(1)} KB (budget <= ${(MAX_WORKER_BYTES / 1024).toFixed(0)} KB)`,
  );
  console.log(
    `  • ${indexFile}: ${(indexBytes / 1024).toFixed(1)} KB (budget <= ${(MAX_INDEX_BYTES / 1024).toFixed(0)} KB)`,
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

  // Enforce version parity across package.json, CHANGELOG.md, and DebugOverlay.tsx
  const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')) as { version: string };
  const changelog = fs.readFileSync(path.resolve('CHANGELOG.md'), 'utf8');
  const debugOverlay = fs.readFileSync(path.resolve('src/components/DebugOverlay.tsx'), 'utf8');
  if (!changelog.includes(`## [${pkg.version}]`)) {
    throw new Error(`CHANGELOG.md is missing top release entry for v${pkg.version}`);
  }
  if (!debugOverlay.includes(`v${pkg.version}`)) {
    throw new Error(`DebugOverlay.tsx version banner is out of sync with package.json (v${pkg.version})`);
  }

  console.log(`  ✓ Bundle budgets, lazy loading, public/ hygiene, and v${pkg.version} parity passed!`);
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
