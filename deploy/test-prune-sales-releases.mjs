import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'prune-sales-releases.py');
const root = mkdtempSync(path.join(tmpdir(), 'sales-release-prune-'));
let count = 0;
function pass(name) { count++; console.log(`PASS ${name}`); }
function release(releaseRoot, name, complete = true, modified = 1) {
  const dir = path.join(releaseRoot, name);
  mkdirSync(dir, { recursive: true });
  mkdirSync(path.join(dir, 'backend', 'dist', 'backend', 'src'), { recursive: true });
  mkdirSync(path.join(dir, 'frontend', 'dist'), { recursive: true });
  if (complete) {
    writeFileSync(path.join(dir, 'backend', 'package-lock.json'), '{}');
    writeFileSync(path.join(dir, 'frontend', 'package-lock.json'), '{}');
    writeFileSync(path.join(dir, 'backend', 'dist', 'backend', 'src', 'server.js'), 'release');
    writeFileSync(path.join(dir, 'frontend', 'dist', 'index.html'), 'release');
    mkdirSync(path.join(dir, 'backend', 'node_modules'), { recursive: true });
    writeFileSync(path.join(dir, 'backend', 'node_modules', 'runtime-package'), 'live runtime');
    mkdirSync(path.join(dir, 'frontend', 'node_modules'), { recursive: true });
    writeFileSync(path.join(dir, 'frontend', 'node_modules', '.package-lock.json'), '{}');
    writeFileSync(path.join(dir, 'frontend', 'node_modules', 'build-package'), 'build dependency');
  }
  const stamp = new Date(modified * 1000);
  utimesSync(dir, stamp, stamp);
  return dir;
}
function stagedRelease(releaseRoot, sha, run, modified) {
  const dir = path.join(releaseRoot, `github-${sha}-${run}-1`);
  mkdirSync(path.join(dir, 'backend'), { recursive: true });
  mkdirSync(path.join(dir, 'frontend'), { recursive: true });
  writeFileSync(path.join(dir, '.release-sha'), sha);
  writeFileSync(path.join(dir, 'backend', 'package-lock.json'), '{}');
  writeFileSync(path.join(dir, 'frontend', 'package-lock.json'), '{}');
  mkdirSync(path.join(dir, 'backend', 'node_modules'), { recursive: true });
  writeFileSync(path.join(dir, 'backend', 'node_modules', 'generated-package'), 'generated');
  const stamp = new Date(modified * 1000);
  utimesSync(dir, stamp, stamp);
  return dir;
}
function run(appDir, releaseRoot, extra = [], env = process.env) {
  return spawnSync('python3', [script, '--app-dir', appDir, '--release-root', releaseRoot, '--minimum-free-kib', '0', ...extra], { encoding: 'utf8', env });
}

try {
  const app = path.join(root, 'app');
  const releaseRoot = path.join(app, '.releases');
  mkdirSync(path.join(app, 'backend'), { recursive: true });
  mkdirSync(path.join(app, 'frontend'), { recursive: true });
  const apiLive = release(releaseRoot, `github-${'a'.repeat(40)}-10-1`, true, 10);
  const webLive = release(releaseRoot, `${'b'.repeat(40)}-20261201T000000Z-1`, true, 11);
  const rollback = release(releaseRoot, `github-${'c'.repeat(40)}-12-1`, true, 12);
  const stale = release(releaseRoot, `github-${'d'.repeat(40)}-13-1`, true, 1);
  writeFileSync(path.join(stale, '.release-sha'), `${'d'.repeat(40)}\n`);
  const partial = release(releaseRoot, `github-${'e'.repeat(40)}-14-1`, false, 14);
  const abandonedStage = stagedRelease(releaseRoot, '1'.repeat(40), 47199141719, 1);
  const recentStage = stagedRelease(releaseRoot, '2'.repeat(40), 47200838530, Math.floor(Date.now() / 1000) - 60);
  const failedCompleteStage = stagedRelease(releaseRoot, '4'.repeat(40), 47219386507, Math.floor(Date.now() / 1000));
  mkdirSync(path.join(failedCompleteStage, 'backend', 'dist', 'backend', 'src'), { recursive: true });
  mkdirSync(path.join(failedCompleteStage, 'frontend', 'dist'), { recursive: true });
  writeFileSync(path.join(failedCompleteStage, 'backend', 'dist', 'backend', 'src', 'server.js'), 'built but never activated');
  writeFileSync(path.join(failedCompleteStage, 'frontend', 'dist', 'index.html'), 'built but never activated');
  const unmarkedStage = release(releaseRoot, `github-${'3'.repeat(40)}-47200000000-1`, false, 1);
  const unrelated = path.join(releaseRoot, 'customer-data');
  mkdirSync(unrelated);
  symlinkSync(path.join(apiLive, 'backend', 'dist'), path.join(app, 'backend', 'dist'));
  symlinkSync(path.join(webLive, 'frontend', 'dist'), path.join(app, 'frontend', 'dist'));
  symlinkSync(path.join(rollback, 'backend', 'dist'), path.join(app, 'backend', '.dist-exchange-last'));
  symlinkSync(path.join(rollback, 'frontend', 'dist'), path.join(app, 'frontend', '.dist-exchange-last'));

  const cleaned = run(app, releaseRoot);
  assert.equal(cleaned.status, 0, `${cleaned.stdout}\n${cleaned.stderr}`);
  assert(existsSync(apiLive));
  assert(existsSync(webLive));
  assert(existsSync(rollback));
  assert(!existsSync(failedCompleteStage));
  for (const retained of [apiLive, webLive, rollback]) {
    assert(!existsSync(path.join(retained, 'frontend', 'node_modules')));
    assert(existsSync(path.join(retained, 'backend', 'node_modules', 'runtime-package')));
  }
  assert(!existsSync(stale));
  assert(existsSync(partial));
  assert(!existsSync(abandonedStage));
  assert(existsSync(recentStage));
  assert(existsSync(unmarkedStage));
  assert(existsSync(unrelated));
  pass('retains active and exchange-confirmed rollback releases, removes completed never-activated stages, and prunes build-only frontend dependencies');

  const npmHome = path.join(root, 'npm-cache-home');
  const npmCache = path.join(npmHome, '.npm', '_cacache');
  const sudoBin = path.join(root, 'fake-sudo-bin');
  const sudoLog = path.join(root, 'fake-sudo.log');
  mkdirSync(sudoBin, { recursive: true });
  writeFileSync(path.join(sudoBin, 'sudo'), '#!/bin/sh\nprintf "%s\\n" "$*" >> "$SALES_TEST_SUDO_LOG"\n[ "$*" = "-n apt-get clean" ] || exit 78\nexit 0\n', { mode: 0o755 });
  const cacheEnv = (home) => ({ ...process.env, HOME: home, PATH: `${sudoBin}:${process.env.PATH}`, SALES_TEST_SUDO_LOG: sudoLog });
  mkdirSync(npmCache, { recursive: true });
  writeFileSync(path.join(npmCache, 'generated-cache-entry'), 'regenerable');
  mkdirSync(path.join(npmHome, '.npm', '_logs'), { recursive: true });
  writeFileSync(path.join(npmHome, '.npm', '_logs', 'user-log'), 'preserve logs');
  const cachePruned = run(app, releaseRoot, ['--minimum-free-kib', '999999999'], cacheEnv(npmHome));
  assert.notEqual(cachePruned.status, 0);
  assert.match(cachePruned.stdout, /Removed npm download cache/);
  assert.match(cachePruned.stdout, /Removed cached APT package archives/);
  assert(!existsSync(npmCache));
  assert(existsSync(path.join(npmHome, '.npm', '_logs', 'user-log')));
  assert.match(readFileSync(sudoLog, 'utf8'), /-n apt-get clean/);
  pass('clears only npm and APT download caches when disk is below the staging minimum');

  const symlinkHome = path.join(root, 'npm-symlink-home');
  const externalCache = path.join(root, 'external-npm-cache');
  mkdirSync(path.join(symlinkHome, '.npm'), { recursive: true });
  mkdirSync(externalCache, { recursive: true });
  writeFileSync(path.join(externalCache, 'external-user-data'), 'preserve');
  symlinkSync(externalCache, path.join(symlinkHome, '.npm', '_cacache'));
  const symlinkCache = run(app, releaseRoot, ['--minimum-free-kib', '999999999'], cacheEnv(symlinkHome));
  assert.notEqual(symlinkCache.status, 0);
  assert.doesNotMatch(symlinkCache.stdout, /Removed npm download cache/);
  assert.equal(readFileSync(path.join(externalCache, 'external-user-data'), 'utf8'), 'preserve');
  pass('refuses to follow a symlink while clearing npm cache');

  const unsafeApp = path.join(root, 'unsafe-app');
  const unsafeRoot = path.join(unsafeApp, '.releases');
  mkdirSync(path.join(unsafeApp, 'backend'), { recursive: true });
  mkdirSync(path.join(unsafeApp, 'frontend'), { recursive: true });
  const unsafeStale = release(unsafeRoot, `github-${'f'.repeat(40)}-1-1`, true, 1);
  const external = path.join(root, 'external-live');
  release(root, 'external-live', true, 2);
  symlinkSync(path.join(external, 'backend', 'dist'), path.join(unsafeApp, 'backend', 'dist'));
  symlinkSync(path.join(external, 'frontend', 'dist'), path.join(unsafeApp, 'frontend', 'dist'));
  const refused = run(unsafeApp, unsafeRoot);
  assert.notEqual(refused.status, 0);
  assert(existsSync(unsafeStale));
  pass('refuses cleanup when live runtime symlinks cannot be confirmed inside the release root');
  console.log(`Verified ${count} release-pruning safety cases using disposable local directories only.`);
} finally {
  rmSync(root, { recursive: true, force: true });
}
