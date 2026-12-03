import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { SLASH_COMMANDS } from '../src/core/commands';

const ROOT = process.cwd();

function runStage(label: string, cmd: string): void {
  console.log(`\n[CI] ${label}...`);
  execSync(cmd, { stdio: 'inherit', cwd: ROOT });
}

function assertIncludes(fileRel: string, needle: string, label: string): void {
  const full = path.join(ROOT, fileRel);
  const content = fs.readFileSync(full, 'utf8');
  if (!content.includes(needle)) {
    throw new Error(`[CI FAIL] Missing ${label} ("${needle}") in ${fileRel}`);
  }
}

function checkNoBackdropBlurInSrc(): void {
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
        const text = fs.readFileSync(full, 'utf8');
        if (/backdrop-blur|backdrop-filter/i.test(text)) {
          throw new Error(`[CI FAIL] Forbidden backdrop-filter/backdrop-blur found in ${path.relative(ROOT, full)}`);
        }
      }
    }
  };
  walk(path.join(ROOT, 'src'));
}

function checkBundleBudgets(): void {
  const assetsDir = path.join(ROOT, 'dist', 'assets');
  const files = fs.readdirSync(assetsDir);
  for (const file of files) {
    if (!file.endsWith('.js')) continue;
    const kb = fs.statSync(path.join(assetsDir, file)).size / 1024;
    if (file.startsWith('chunkWorker') && kb > 130) {
      throw new Error(`[CI FAIL] chunkWorker exceeds 130 KB budget (${kb.toFixed(1)} KB)`);
    }
    if (file.startsWith('index-') && kb > 680) {
      throw new Error(`[CI FAIL] Main index chunk exceeds 680 KB budget (${kb.toFixed(1)} KB)`);
    }
  }
}

try {
  runStage('1/6 TypeScript strict check', 'npm run lint');
  runStage('2/6 Unit & Server integration tests', 'npm test');
  runStage('3/6 Firestore security rules lint', 'npm run lint:rules');
  runStage('4/6 Voxel engine performance benchmark', 'npm run bench');
  runStage('5/6 Production Vite build', 'npm run build');

  console.log('\n[CI] 6/6 Bundle budgets, v5.0.0 parity & 20 slash-command checks...');
  checkBundleBudgets();
  checkNoBackdropBlurInSrc();

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version: string };
  if (pkg.version !== '5.0.0') {
    throw new Error(`[CI FAIL] package.json version must be 5.0.0, got ${pkg.version}`);
  }

  assertIncludes('public/sw.js', 'v5.0.0', 'SW cache version');
  assertIncludes('src/ui/OverlayModals.tsx', "APP_VERSION = '5.0.0'", 'OverlayModals version');
  assertIncludes('CHANGELOG.md', '## [5.0.0]', 'CHANGELOG v5.0.0 entry');
  assertIncludes('README.md', '5.0.0', 'README.md version');
  assertIncludes('README.en.md', '5.0.0', 'README.en.md version');

  for (const entry of SLASH_COMMANDS) {
    assertIncludes('README.md', entry.command, `README.md slash command ${entry.command}`);
    assertIncludes('README.en.md', entry.command, `README.en.md slash command ${entry.command}`);
  }

  console.log('\n✅ ALL 6/6 vNEON 5.0 QUALITY GATES PASSED!');
} catch (err) {
  console.error('\n❌ Quality gate failed:', err instanceof Error ? err.message : err);
  process.exit(1);
}
