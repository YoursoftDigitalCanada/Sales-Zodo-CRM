import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'sales-deploy.sh');
const root = mkdtempSync(path.join(tmpdir(), 'sales-deploy-safety-'));
const git = (cwd, ...args) => {
  const result = spawnSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};
let count = 0;
function fixture(name) {
  const dir = path.join(root, name);
  mkdirSync(dir);
  git(dir, 'init', '--bare', 'origin.git');
  git(dir, 'clone', path.join(dir, 'origin.git'), 'author');
  const author = path.join(dir, 'author');
  git(author, 'config', 'user.email', 'fixture@example.invalid');
  git(author, 'config', 'user.name', 'Deployment Fixture');
  git(author, 'checkout', '-b', 'main');
  writeFileSync(path.join(author, 'tracked.txt'), 'original\n');
  writeFileSync(path.join(author, '.gitignore'), '.env\nbackend/.env\nignored.txt\n');
  writeFileSync(path.join(author, 'backend-placeholder'), 'fixture\n');
  git(author, 'add', '.');
  git(author, 'commit', '-m', 'initial');
  git(author, 'push', '-u', 'origin', 'main');
  git(dir, 'clone', '-b', 'main', path.join(dir, 'origin.git'), 'server');
  const checkout = path.join(dir, 'server');
  git(checkout, 'config', 'user.email', 'fixture@example.invalid');
  git(checkout, 'config', 'user.name', 'Deployment Fixture');
  mkdirSync(path.join(checkout, 'backend'));
  const bin = path.join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(path.join(bin, 'npm'), '#!/bin/sh\nexit 55\n', { mode: 0o755 });
  const run = (...args) => spawnSync('bash', [script, ...args], {
    cwd: checkout, encoding: 'utf8',
    env: { ...process.env, SALES_CRM_APP_DIR: checkout, SALES_CRM_BRANCH: 'main', PATH: `${bin}:${process.env.PATH}` },
  });
  const runPinned = (sha) => spawnSync('bash', [script], {
    cwd: checkout, encoding: 'utf8',
    env: { ...process.env, SALES_CRM_APP_DIR: checkout, SALES_CRM_BRANCH: 'main', SALES_CRM_DEPLOY_SHA: sha, PATH: `${bin}:${process.env.PATH}` },
  });
  const publish = (filename, content, force = false) => {
    writeFileSync(path.join(author, filename), content);
    git(author, 'add', ...(force ? ['-f'] : []), filename);
    git(author, 'commit', '-m', `change ${filename}`);
    git(author, 'push');
  };
  return { checkout, author, run, runPinned, publish };
}
function pass(name) { count++; console.log(`PASS ${name}`); }
try {
  for (const staged of [false, true]) {
    const f = fixture(staged ? 'staged' : 'unstaged');
    const before = git(f.checkout, 'rev-parse', 'HEAD');
    writeFileSync(path.join(f.checkout, 'tracked.txt'), 'server user edit\n');
    if (staged) git(f.checkout, 'add', 'tracked.txt');
    f.publish('tracked.txt', 'remote edit\n');
    const result = f.run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /tracked server changes/);
    assert.equal(readFileSync(path.join(f.checkout, 'tracked.txt'), 'utf8'), 'server user edit\n');
    assert.equal(git(f.checkout, 'rev-parse', 'HEAD'), before);
    pass(`${staged ? 'staged' : 'unstaged'} changes preserved`);
  }
  const local = fixture('local-commit');
  writeFileSync(path.join(local.checkout, 'tracked.txt'), 'local commit\n');
  git(local.checkout, 'add', 'tracked.txt');
  git(local.checkout, 'commit', '-m', 'server-only work');
  const localHead = git(local.checkout, 'rev-parse', 'HEAD');
  local.publish('tracked.txt', 'remote divergence\n');
  const divergent = local.run();
  assert.equal(divergent.status, 1);
  assert.match(divergent.stderr, /commits absent/);
  assert.equal(git(local.checkout, 'rev-parse', 'HEAD'), localHead);
  pass('server-only commits preserved');
  for (const ignored of [false, true]) {
    const f = fixture(ignored ? 'ignored' : 'untracked');
    const filename = ignored ? 'ignored.txt' : 'untracked.txt';
    writeFileSync(path.join(f.checkout, filename), 'server file\n');
    f.publish(filename, 'incoming tracked file\n', ignored);
    const before = git(f.checkout, 'rev-parse', 'HEAD');
    const result = f.run();
    assert.notEqual(result.status, 0);
    assert.notEqual(result.status, 55, 'must fail before installation');
    assert.equal(readFileSync(path.join(f.checkout, filename), 'utf8'), 'server file\n');
    assert.equal(git(f.checkout, 'rev-parse', 'HEAD'), before);
    pass(`${ignored ? 'ignored' : 'untracked'} collisions preserved`);
  }
  const clean = fixture('clean');
  const before = git(clean.checkout, 'rev-parse', 'HEAD');
  clean.publish('tracked.txt', 'release\n');
  const preflight = clean.run('--preflight-only');
  assert.equal(preflight.status, 0, preflight.stderr);
  assert.equal(git(clean.checkout, 'rev-parse', 'HEAD'), before);
  pass('preflight does not change checkout');
  const result = clean.run();
  assert.equal(result.status, 55, 'stops at mocked npm; no services are called');
  assert.equal(readFileSync(path.join(clean.checkout, 'tracked.txt'), 'utf8'), 'release\n');
  assert.equal(git(clean.checkout, 'rev-parse', 'HEAD'), git(clean.author, 'rev-parse', 'HEAD'));
  pass('clean checkout fast-forwards');
  const pinned = fixture('pinned');
  pinned.publish('tracked.txt', 'tested release\n');
  const release = git(pinned.author, 'rev-parse', 'HEAD');
  pinned.publish('tracked.txt', 'later unreviewed release\n');
  const pinnedResult = pinned.runPinned(release);
  assert.equal(pinnedResult.status, 55, pinnedResult.stderr);
  assert.equal(git(pinned.checkout, 'rev-parse', 'HEAD'), release);
  assert.equal(readFileSync(path.join(pinned.checkout, 'tracked.txt'), 'utf8'), 'tested release\n');
  pass('pinned release ignores a later branch update');
  const invalid = pinned.runPinned('main');
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /full commit hash/);
  assert.equal(git(pinned.checkout, 'rev-parse', 'HEAD'), release);
  pass('invalid pinned release is rejected before checkout');
  console.log(`Verified ${count} deployment safety cases using disposable local repositories only.`);
} finally {
  rmSync(root, { recursive: true, force: true });
}
