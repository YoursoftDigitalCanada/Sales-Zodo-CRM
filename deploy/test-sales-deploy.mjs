import assert from 'node:assert/strict';
import { cpSync, existsSync, lstatSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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
function pass(name) { count++; console.log(`PASS ${name}`); }

function fixture(name) {
  const dir = path.join(root, name);
  mkdirSync(dir);
  git(dir, 'init', '--bare', 'origin.git');
  git(dir, 'clone', path.join(dir, 'origin.git'), 'author');
  const author = path.join(dir, 'author');
  git(author, 'config', 'user.email', 'fixture@example.invalid');
  git(author, 'config', 'user.name', 'Deployment Fixture');
  git(author, 'checkout', '-b', 'main');
  mkdirSync(path.join(author, 'backend'));
  mkdirSync(path.join(author, 'backend', 'prisma'));
  mkdirSync(path.join(author, 'frontend'));
  mkdirSync(path.join(author, 'agent-runtime'));
  writeFileSync(path.join(author, 'tracked.txt'), 'original\n');
  writeFileSync(path.join(author, '.gitignore'), '.env\nnode_modules/\nbackend/dist/\nfrontend/dist/\nignored.txt\n');
  writeFileSync(path.join(author, 'backend', 'package.json'), '{"name":"fixture-backend"}\n');
  writeFileSync(path.join(author, 'backend', 'prisma', 'schema.prisma'), 'datasource db { provider = "postgresql" }\n');
  writeFileSync(path.join(author, 'frontend', 'package.json'), '{"name":"fixture-frontend"}\n');
  writeFileSync(path.join(author, 'agent-runtime', 'package.json'), '{"name":"fixture-agent-runtime"}\n');
  writeFileSync(path.join(author, 'agent-runtime', 'index.mjs'), 'export const ready = true;\n');
  git(author, 'add', '.');
  git(author, 'commit', '-m', 'initial');
  git(author, 'push', '-u', 'origin', 'main');
  git(dir, 'clone', '-b', 'main', path.join(dir, 'origin.git'), 'server');
  const checkout = path.join(dir, 'server');
  git(checkout, 'config', 'user.email', 'fixture@example.invalid');
  git(checkout, 'config', 'user.name', 'Deployment Fixture');
  const backend = path.join(checkout, 'backend');
  const frontend = path.join(checkout, 'frontend');
  mkdirSync(path.join(backend, 'dist', 'backend', 'src'), { recursive: true });
  mkdirSync(path.join(backend, 'node_modules'));
  mkdirSync(path.join(backend, 'uploads'));
  mkdirSync(path.join(frontend, 'dist'));
  writeFileSync(path.join(backend, 'dist', 'backend', 'src', 'server.js'), 'old backend\n');
  writeFileSync(path.join(backend, 'node_modules', 'marker'), 'old modules\n');
  const livePlaywright = path.join(backend, 'node_modules', 'playwright-core');
  mkdirSync(livePlaywright);
  writeFileSync(path.join(livePlaywright, 'package.json'), '{\"version\":\"1.65.2\"}\n');
  writeFileSync(path.join(livePlaywright, 'index.js'), 'exports.chromium = { executablePath: () => process.env.SALES_TEST_CHROMIUM_PATH, launch: async () => ({ close: async () => {} }) };\n');
  writeFileSync(path.join(livePlaywright, 'cli.js'), '# fixture\n');
  writeFileSync(path.join(backend, '.env'), 'DATABASE_URL=fixture-secret\n');
  writeFileSync(path.join(backend, 'uploads', 'customer-file'), 'old upload\n');
  writeFileSync(path.join(frontend, 'dist', 'index.html'), 'old frontend\n');

  const bin = path.join(dir, 'bin');
  mkdirSync(bin);
  const log = path.join(dir, 'commands.log');
  const pm2State = path.join(dir, 'pm2-state');
  const systemDepsReady = path.join(dir, 'system-deps-ready');
  const releaseRoot = path.join(dir, 'releases');
  writeFileSync(log, '');
  writeFileSync(pm2State, '/usr/bin/node\n');
  const browserPath = path.join(bin, 'chromium');
  writeFileSync(browserPath, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const playwrightTemplate = path.join(dir, 'playwright-template');
  mkdirSync(playwrightTemplate);
  writeFileSync(path.join(playwrightTemplate, 'package.json'), '{\"version\":\"1.65.2\"}\n');
  writeFileSync(path.join(playwrightTemplate, 'index.js'), 'exports.chromium = { executablePath: () => process.env.SALES_TEST_CHROMIUM_PATH, launch: async () => ({ close: async () => {} }) };\n');
  writeFileSync(path.join(playwrightTemplate, 'cli.js'), '# fixture\n');
  writeFileSync(path.join(bin, 'node'), [
    '#!/bin/sh',
    'if [ "$1" = --version ]; then printf "%s\\n" "${SALES_TEST_NODE_VERSION:-v22.23.3}"; exit 0; fi',
    'if [ "${1##*/}" = cli.js ] && [ "${1#*/playwright-core/}" != "$1" ]; then printf "playwright:install:%s\\n" "$*" >> "$SALES_TEST_LOG"; [ "${SALES_TEST_CHROMIUM_INSTALL_FAIL:-}" != 1 ] || exit 58; exit 0; fi',
    'if [ "$1" = -e ] && [ "${2#*chromium.launch}" != "$2" ]; then printf "playwright:smoke\\n" >> "$SALES_TEST_LOG"; [ "${SALES_TEST_CHROMIUM_SMOKE_FAIL:-}" != 1 ] || exit 59; fi',
    "if [ \"$1\" = -e ] && [ \"$2\" = \"require('./dist/backend/src/config/index.js')\" ]; then printf 'config:production-check\\n' >> \"$SALES_TEST_LOG\"; [ \"${NODE_ENV:-}\" = production ] || exit 72; [ \"${SALES_TEST_CONFIG_FAIL:-}\" != 1 ] || exit 73; exit 0; fi",
    'if [ "${1##*/}" = verify-system-smtp.cjs ]; then printf "smtp:verify\\n" >> "$SALES_TEST_LOG"; [ "${NODE_ENV:-}" = production ] || exit 74; [ "${SALES_TEST_SMTP_FAIL:-}" != 1 ] || exit 75; exit 0; fi',
    `exec "${process.execPath}" "$@"`,
    '',
  ].join('\n'), { mode: 0o755 });
  writeFileSync(path.join(bin, 'ldd'), [
    '#!/bin/sh',
    'if [ "${SALES_TEST_FORCE_MISSING_LIBS:-}" = 1 ] && [ ! -f "$SALES_TEST_SYSTEM_DEPS_READY" ]; then printf "libatk-1.0.so.0 => not found\\n"; else printf "libatk-1.0.so.0 => /usr/lib/libatk-1.0.so.0\\n"; fi',
    '',
  ].join('\n'), { mode: 0o755 });
  writeFileSync(path.join(bin, 'sudo'), [
    '#!/bin/sh',
    'printf "sudo:%s\\n" "$*" >> "$SALES_TEST_LOG"',
    '[ "${SALES_TEST_SUDO_FAIL:-}" != 1 ] || exit 77',
    '[ -n "${SALES_TEST_SYSTEM_DEPS_READY:-}" ] && : > "$SALES_TEST_SYSTEM_DEPS_READY"',
    'exit 0',
    '',
  ].join('\n'), { mode: 0o755 });
  writeFileSync(path.join(bin, 'npm'), [
    '#!/bin/sh',
    'if [ "$1" = --version ]; then printf "10.8.2\\n"; exit 0; fi',
    'step="npm:${PWD##*/}:$*"',
    'printf "%s\\n" "$step" >> "$SALES_TEST_LOG"',
    'if [ "$step" = "${SALES_TEST_FAIL_STEP:-}" ]; then exit 55; fi',
    'if [ -n "${SALES_TEST_FAIL_PREFIX:-}" ] && [ "${step#"$SALES_TEST_FAIL_PREFIX"}" != "$step" ]; then exit 55; fi',
    'if [ "$1" = ci ] && [ "${PWD##*/}" = backend ]; then mkdir -p node_modules/playwright-core; printf "release modules\\n" > node_modules/marker; cp -R "$SALES_TEST_PLAYWRIGHT_TEMPLATE/." node_modules/playwright-core/; fi',
    'if [ "$1" = run ] && [ "$2" = build ] && [ "${PWD##*/}" = backend ]; then mkdir -p dist/backend/src; printf "release backend\\n" > dist/backend/src/server.js; fi',
    'if [ "$1" = run ] && [ "$2" = build ] && [ "${PWD##*/}" = frontend ]; then mkdir -p "$5"; printf "release frontend\\n" > "$5/index.html"; fi',
    'exit 0',
    '',
  ].join('\n'), { mode: 0o755 });
  writeFileSync(path.join(bin, 'pm2'), [
    '#!/bin/sh',
    'step="pm2:$*"',
    'printf "%s\\n" "$step" >> "$SALES_TEST_LOG"',
    'if [ "$step" = "${SALES_TEST_FAIL_STEP:-}" ]; then exit 55; fi',
    'if [ -n "${SALES_TEST_FAIL_PREFIX:-}" ] && [ "${step#"$SALES_TEST_FAIL_PREFIX"}" != "$step" ]; then exit 55; fi',
    'if [ "$1" = reload ]; then',
    '  [ "$2" = sales-zodo-crm-api ] && [ "$3" = --interpreter ] && [ "$4" = "$SALES_CRM_NODE_BIN" ] && [ "$5" = --update-env ] && [ "${PRODUCT_VARIANT:-}" = sales-crm ] && [ "${COPILOT_DISCOVERY_TENANTS:-}" = "*" ] && [ "${COPILOT_DISCOVERY_SOURCES:-}" = google_maps,bbb ] && [ "${PLAYWRIGHT_BROWSERS_PATH:-}" = "$HOME/.cache/ms-playwright" ] && [ -x "${COPILOT_GOOGLE_MAPS_BROWSER_PATH:-}" ] || exit 56',
    '  [ -z "${SALES_CRM_BACKUP_CONFIRMED:-}" ] && [ -z "${SALES_CRM_BACKUP_REFERENCE:-}" ] && [ -z "${SALES_CRM_MIGRATION_FREE_WAIVER:-}" ] || exit 57',
    '  printf "%s\\n" "$SALES_CRM_NODE_BIN" > "$SALES_TEST_PM2_STATE"',
    '  printf "%s\\n" "$PRODUCT_VARIANT" > "$SALES_TEST_PM2_VARIANT"',
    'fi',
    'if [ "$1" = jlist ]; then',
    '  interpreter="$(head -n 1 "$SALES_TEST_PM2_STATE")"',
    '  variant="$(head -n 1 "$SALES_TEST_PM2_VARIANT")"',
    '  printf "[{\\"name\\":\\"sales-zodo-crm-api\\",\\"pm2_env\\":{\\"status\\":\\"online\\",\\"pm_exec_path\\":\\"%s\\",\\"pm_cwd\\":\\"%s\\",\\"exec_interpreter\\":\\"%s\\",\\"PRODUCT_VARIANT\\":\\"%s\\"}}]\\n" "${SALES_TEST_PM2_ENTRY:-$SALES_CRM_APP_DIR/backend/dist/backend/src/server.js}" "${SALES_TEST_PM2_CWD:-$SALES_CRM_APP_DIR/backend}" "${SALES_TEST_PM2_INTERPRETER:-$interpreter}" "${SALES_TEST_PM2_VARIANT_OVERRIDE:-$variant}"',
    'fi',
    'exit 0',
    '',
  ].join('\n'), { mode: 0o755 });
  writeFileSync(path.join(bin, 'python3'), [
    '#!/bin/sh',
    'if [ "$1" = -c ]; then [ "${SALES_TEST_ATOMIC_UNAVAILABLE:-}" != 1 ]; exit; fi',
    'printf "exchange:%s:%s\\n" "$2" "$3" >> "$SALES_TEST_LOG"',
    'if [ "${SALES_TEST_EXCHANGE_FAIL:-}" = 1 ]; then exit 65; fi',
    "exec \"$SALES_CRM_NODE_BIN\" -e 'const fs = require(\"node:fs\"); const a = process.argv[1], b = process.argv[2], temp = a + \".test-\" + process.pid; fs.renameSync(a, temp); fs.renameSync(b, a); fs.renameSync(temp, b);' \"$2\" \"$3\"",
    '',
  ].join('\n'), { mode: 0o755 });
  writeFileSync(path.join(bin, 'curl'), [
    '#!/bin/sh',
    'printf "curl:%s\\n" "$*" >> "$SALES_TEST_LOG"',
    'case "$*" in *https://sales.zodo.ca/login*) [ "${SALES_TEST_LOGIN_FAIL:-}" != 1 ] || exit 22;; esac',
    'if [ "${SALES_TEST_CURL_STATUS:-0}" -ne 0 ]; then exit "$SALES_TEST_CURL_STATUS"; fi',
    'printf "%s\\n" "$SALES_TEST_HEALTH_BODY"',
    '',
  ].join('\n'), { mode: 0o755 });
  const baseEnv = {
    ...process.env,
    SALES_CRM_APP_DIR: checkout,
    SALES_CRM_RELEASE_ROOT: releaseRoot,
    SALES_CRM_BRANCH: 'main',
    SALES_CRM_MIN_FREE_KIB: '0',
    SALES_CRM_NODE_BIN: path.join(bin, 'node'),
    SALES_CRM_BACKUP_CONFIRMED: 'YES',
    SALES_CRM_BACKUP_REFERENCE: 'fixture-backup-id',
    SALES_TEST_FAIL_STEP: 'npm:backend:ci --include=dev',
    SALES_TEST_HEALTH_BODY: '{"success":true,"services":{"database":"healthy"}}',
    SALES_TEST_LOG: log,
    SALES_TEST_CHROMIUM_PATH: browserPath,
    SALES_TEST_PLAYWRIGHT_TEMPLATE: playwrightTemplate,
    SALES_TEST_PM2_STATE: pm2State,
    SALES_TEST_SYSTEM_DEPS_READY: systemDepsReady,
    SALES_TEST_PM2_VARIANT: path.join(dir, 'pm2-variant'),
    PATH: `${bin}:${process.env.PATH}`,
  };
  writeFileSync(baseEnv.SALES_TEST_PM2_VARIANT, '\n');
  const runWithEnv = (extraEnv = {}, ...args) => spawnSync('bash', [script, ...args], {
    cwd: checkout, encoding: 'utf8', env: { ...baseEnv, ...extraEnv },
  });
  const run = (...args) => runWithEnv({}, ...args);
  const commands = () => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
  const releases = () => existsSync(releaseRoot) ? readdirSync(releaseRoot).map((entry) => path.join(releaseRoot, entry)) : [];
  const publish = (filename, content, force = false) => {
    writeFileSync(path.join(author, filename), content);
    git(author, 'add', ...(force ? ['-f'] : []), filename);
    git(author, 'commit', '-m', `change ${filename}`);
    git(author, 'push');
  };
  const oldRuntime = () => {
    assert(lstatSync(path.join(backend, 'dist')).isDirectory());
    assert(lstatSync(path.join(frontend, 'dist')).isDirectory());
    assert.equal(readFileSync(path.join(backend, 'dist', 'backend', 'src', 'server.js'), 'utf8'), 'old backend\n');
    assert.equal(readFileSync(path.join(backend, 'node_modules', 'marker'), 'utf8'), 'old modules\n');
    assert.equal(readFileSync(path.join(frontend, 'dist', 'index.html'), 'utf8'), 'old frontend\n');
    assert.equal(readFileSync(path.join(backend, '.env'), 'utf8'), 'DATABASE_URL=fixture-secret\n');
    assert.equal(readFileSync(path.join(backend, 'uploads', 'customer-file'), 'utf8'), 'old upload\n');
  };
  return { checkout, author, backend, frontend, releaseRoot, nodeBin: baseEnv.SALES_CRM_NODE_BIN, pm2State, pm2Variant: baseEnv.SALES_TEST_PM2_VARIANT, run, runWithEnv, commands, releases, publish, oldRuntime };
}

try {
  const copied = fixture('copied-server');
  const stagedSha = git(copied.checkout, 'rev-parse', 'HEAD');
  const stagedRelease = path.join(copied.releaseRoot, `github-${stagedSha}-fixture`);
  mkdirSync(stagedRelease, { recursive: true });
  for (const directory of ['backend', 'frontend', 'agent-runtime']) {
    cpSync(path.join(copied.author, directory), path.join(stagedRelease, directory), { recursive: true });
  }
  mkdirSync(path.join(stagedRelease, 'deploy'));
  writeFileSync(path.join(stagedRelease, 'deploy', 'verify-system-smtp.cjs'), '');
  for (const directory of ['backend', 'frontend']) writeFileSync(path.join(stagedRelease, directory, 'package-lock.json'), '{}\n');
  writeFileSync(path.join(stagedRelease, '.release-sha'), `${stagedSha}\n`);
  rmSync(path.join(copied.checkout, '.git'), { recursive: true, force: true });
  const npmFallback = path.join(root, 'copied-server', 'npm-fallback');
  mkdirSync(npmFallback);
  renameSync(path.join(path.dirname(copied.nodeBin), 'npm'), path.join(npmFallback, 'npm'));
  const stagedEnv = { SALES_CRM_STAGED_RELEASE: stagedRelease, SALES_CRM_DEPLOY_SHA: stagedSha, SALES_TEST_FAIL_STEP: '', PATH: `${path.dirname(copied.nodeBin)}:${npmFallback}:${process.env.PATH}` };
  assert.equal(copied.runWithEnv(stagedEnv, '--preflight-only').status, 0);
  const copiedResult = copied.runWithEnv(stagedEnv);
  assert.equal(copiedResult.status, 0, copiedResult.stderr);
  assert.equal(realpathSync(path.join(copied.backend, 'dist')), realpathSync(path.join(stagedRelease, 'backend', 'dist')));
  assert.equal(readFileSync(path.join(copied.backend, 'uploads', 'customer-file'), 'utf8'), 'old upload\n');
  pass('copied non-Git server deploys staged SHA with PATH npm fallback and preserves uploads');

  const releaseLayout = fixture('release-layout-playwright-resolution');
  const activeRelease = path.join(releaseLayout.releaseRoot, `${'a'.repeat(40)}-20261201T000000Z-1`);
  mkdirSync(path.join(activeRelease, 'backend', 'dist', 'backend', 'src'), { recursive: true });
  mkdirSync(path.join(activeRelease, 'backend', 'node_modules', 'playwright-core'), { recursive: true });
  mkdirSync(path.join(activeRelease, 'frontend', 'dist'), { recursive: true });
  writeFileSync(path.join(activeRelease, 'backend', 'package-lock.json'), '{}\n');
  writeFileSync(path.join(activeRelease, 'frontend', 'package-lock.json'), '{}\n');
  writeFileSync(path.join(activeRelease, 'backend', 'dist', 'backend', 'src', 'server.js'), 'active release backend\n');
  writeFileSync(path.join(activeRelease, 'frontend', 'dist', 'index.html'), 'active release frontend\n');
  writeFileSync(path.join(activeRelease, 'backend', 'node_modules', 'playwright-core', 'package.json'), '{"version":"1.65.2"}\n');
  writeFileSync(path.join(activeRelease, 'backend', 'node_modules', 'playwright-core', 'index.js'), 'exports.chromium = { executablePath: () => process.env.SALES_TEST_CHROMIUM_PATH, launch: async () => ({ close: async () => {} }) };\n');
  writeFileSync(path.join(activeRelease, 'backend', 'node_modules', 'playwright-core', 'cli.js'), '# fixture\n');
  rmSync(path.join(releaseLayout.backend, 'dist'), { recursive: true, force: true });
  rmSync(path.join(releaseLayout.frontend, 'dist'), { recursive: true, force: true });
  rmSync(path.join(releaseLayout.backend, 'node_modules', 'playwright-core'), { recursive: true, force: true });
  symlinkSync(path.join(activeRelease, 'backend', 'dist'), path.join(releaseLayout.backend, 'dist'));
  symlinkSync(path.join(activeRelease, 'frontend', 'dist'), path.join(releaseLayout.frontend, 'dist'));
  const releaseLayoutSha = git(releaseLayout.checkout, 'rev-parse', 'HEAD');
  const releaseLayoutStage = path.join(releaseLayout.releaseRoot, `github-${releaseLayoutSha}-47204518858-1`);
  mkdirSync(releaseLayoutStage, { recursive: true });
  for (const directory of ['backend', 'frontend', 'agent-runtime']) {
    cpSync(path.join(releaseLayout.author, directory), path.join(releaseLayoutStage, directory), { recursive: true });
  }
  mkdirSync(path.join(releaseLayoutStage, 'deploy'));
  writeFileSync(path.join(releaseLayoutStage, 'deploy', 'verify-system-smtp.cjs'), '');
  for (const directory of ['backend', 'frontend']) writeFileSync(path.join(releaseLayoutStage, directory, 'package-lock.json'), '{}\n');
  writeFileSync(path.join(releaseLayoutStage, '.release-sha'), `${releaseLayoutSha}\n`);
  rmSync(path.join(releaseLayout.checkout, '.git'), { recursive: true, force: true });
  const releaseLayoutResult = releaseLayout.runWithEnv({
    SALES_CRM_STAGED_RELEASE: releaseLayoutStage,
    SALES_CRM_DEPLOY_SHA: releaseLayoutSha,
    SALES_TEST_FAIL_STEP: '',
    SALES_TEST_FORCE_MISSING_LIBS: '1',
  });
  assert.equal(releaseLayoutResult.status, 0, releaseLayoutResult.stderr);
  assert.equal(realpathSync(path.join(releaseLayout.backend, 'dist')), realpathSync(path.join(releaseLayoutStage, 'backend', 'dist')));
  assert(existsSync(path.join(activeRelease, 'backend', 'node_modules', 'playwright-core', 'cli.js')));
  assert(!existsSync(path.join(releaseLayout.backend, 'node_modules', 'playwright-core')));
  assert(releaseLayout.commands().some((step) => step.startsWith('sudo:-n ') && step.includes('install-deps chromium')));
  pass('Playwright smoke guard resolves dependencies from the active release symlink');

  const missingSystemDeps = fixture('missing-chromium-system-dependencies');
  missingSystemDeps.publish('tracked.txt', 'release\n');
  const missingSystemDepsResult = missingSystemDeps.runWithEnv({ SALES_TEST_FAIL_STEP: '', SALES_TEST_FORCE_MISSING_LIBS: '1', SALES_TEST_SUDO_FAIL: '1' });
  assert.notEqual(missingSystemDepsResult.status, 0);
  assert.match(missingSystemDepsResult.stderr, /system dependencies are missing/);
  assert(!missingSystemDeps.commands().some((step) => step.startsWith('exchange:') || step.startsWith('pm2:reload')));
  missingSystemDeps.oldRuntime();
  pass('missing Chromium system libraries stop before migration and runtime switch without noninteractive sudo');

  for (const staged of [false, true]) {
    const f = fixture(staged ? 'staged' : 'unstaged');
    const head = git(f.checkout, 'rev-parse', 'HEAD');
    writeFileSync(path.join(f.checkout, 'tracked.txt'), 'server edit\n');
    if (staged) git(f.checkout, 'add', 'tracked.txt');
    f.publish('tracked.txt', 'remote edit\n');
    const result = f.run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /tracked server changes/);
    assert.equal(git(f.checkout, 'rev-parse', 'HEAD'), head);
    f.oldRuntime();
    pass(`${staged ? 'staged' : 'unstaged'} live changes preserved`);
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
  local.oldRuntime();
  pass('server-only commits block release without changing live checkout');

  const clean = fixture('gates');
  const head = git(clean.checkout, 'rev-parse', 'HEAD');
  const remoteRef = git(clean.checkout, 'rev-parse', 'refs/remotes/origin/main');
  const index = readFileSync(path.join(clean.checkout, '.git', 'index'));
  clean.publish('tracked.txt', 'release\n');
  const preflight = clean.runWithEnv({ SALES_CRM_BACKUP_CONFIRMED: '', SALES_CRM_BACKUP_REFERENCE: '' }, '--preflight-only');
  assert.equal(preflight.status, 0, preflight.stderr);
  assert.equal(git(clean.checkout, 'rev-parse', 'refs/remotes/origin/main'), remoteRef);
  assert.deepEqual(readFileSync(path.join(clean.checkout, '.git', 'index')), index);
  assert.deepEqual(clean.commands(), []);
  pass('preflight stays read-only and needs no attestation');
  for (const env of [
    { SALES_CRM_BACKUP_CONFIRMED: '', SALES_CRM_BACKUP_REFERENCE: '' },
    { SALES_CRM_BACKUP_CONFIRMED: 'YES', SALES_CRM_BACKUP_REFERENCE: ' ' },
    { SALES_CRM_MIGRATION_FREE_WAIVER: 'YES' },
    { SALES_TEST_NODE_VERSION: 'v24.11.1' },
    { SALES_CRM_NODE_BIN: path.join(root, 'missing-node') },
  ]) {
    const refused = clean.runWithEnv(env);
    assert.equal(refused.status, 1);
    assert.equal(git(clean.checkout, 'rev-parse', 'HEAD'), head);
    assert.equal(git(clean.checkout, 'rev-parse', 'refs/remotes/origin/main'), remoteRef);
    assert.deepEqual(clean.commands(), []);
  }
  pass('attestation and exact Node 22 gate before fetch and checkout');
  const earlyFailure = clean.run();
  assert.equal(earlyFailure.status, 55, earlyFailure.stderr);
  assert.equal(git(clean.checkout, 'rev-parse', 'HEAD'), head);
  assert.deepEqual(clean.commands().filter((step) => step.startsWith('npm:')), ['npm:backend:ci --include=dev']);
  clean.oldRuntime();
  assert.equal(clean.releases().length, 1);
  assert(!existsSync(path.join(clean.releases()[0], 'backend', '.env')));
  pass('failed release install leaves live checkout and runtime untouched');

  const cleanup = fixture('release-cleanup');
  const cleanupHead = git(cleanup.checkout, 'rev-parse', 'HEAD');
  const generatedName = (suffix) => `${cleanupHead}-20260101T000000Z-${suffix}`;
  const complete = path.join(cleanup.releaseRoot, generatedName(101));
  const failed = path.join(cleanup.releaseRoot, generatedName(102));
  const changed = path.join(cleanup.releaseRoot, generatedName(103));
  for (const release of [complete, failed, changed]) git(cleanup.checkout, 'worktree', 'add', '--detach', release, cleanupHead);
  mkdirSync(path.join(complete, 'backend', 'dist', 'backend', 'src'), { recursive: true });
  mkdirSync(path.join(complete, 'frontend', 'dist'), { recursive: true });
  writeFileSync(path.join(complete, 'backend', 'dist', 'backend', 'src', 'server.js'), 'rollback runtime\n');
  writeFileSync(path.join(complete, 'frontend', 'dist', 'index.html'), 'rollback frontend\n');
  mkdirSync(path.join(failed, 'backend', 'node_modules'), { recursive: true });
  writeFileSync(path.join(failed, 'backend', 'node_modules', 'partial'), 'generated\n');
  writeFileSync(path.join(changed, 'keep-me.txt'), 'user file\n');
  const cleanupResult = cleanup.run();
  assert.equal(cleanupResult.status, 55, `${cleanupResult.stdout}\n${cleanupResult.stderr}`);
  assert(existsSync(complete));
  assert(!existsSync(failed));
  assert.equal(readFileSync(path.join(changed, 'keep-me.txt'), 'utf8'), 'user file\n');
  cleanup.oldRuntime();
  pass('release cleanup retains rollback and user changes while removing failed generated builds');

  for (const ignored of [false, true]) {
    const f = fixture(ignored ? 'ignored-collision' : 'untracked-collision');
    const filename = ignored ? 'ignored.txt' : 'untracked.txt';
    writeFileSync(path.join(f.checkout, filename), 'server file\n');
    f.publish(filename, 'release file\n', ignored);
    const before = git(f.checkout, 'rev-parse', 'HEAD');
    assert.equal(f.run().status, 55);
    assert.equal(readFileSync(path.join(f.checkout, filename), 'utf8'), 'server file\n');
    assert.equal(git(f.checkout, 'rev-parse', 'HEAD'), before);
    pass(`${ignored ? 'ignored' : 'untracked'} live file preserved by isolated release`);
  }

  const pinned = fixture('pinned');
  const pinnedHead = git(pinned.checkout, 'rev-parse', 'HEAD');
  pinned.publish('tracked.txt', 'reviewed\n');
  const reviewed = git(pinned.author, 'rev-parse', 'HEAD');
  pinned.publish('tracked.txt', 'later\n');
  assert.equal(pinned.runWithEnv({ SALES_CRM_DEPLOY_SHA: reviewed }).status, 55);
  assert.match(pinned.releases()[0], new RegExp(reviewed));
  assert.equal(git(pinned.checkout, 'rev-parse', 'HEAD'), pinnedHead);
  assert.equal(pinned.runWithEnv({ SALES_CRM_DEPLOY_SHA: 'main' }).status, 1);
  pass('pinned release builds reviewed commit only');

  const healthy = fixture('healthy');
  healthy.publish('tracked.txt', 'release\n');
  const healthyHead = git(healthy.checkout, 'rev-parse', 'HEAD');
  const success = healthy.runWithEnv({ SALES_TEST_FAIL_STEP: '' });
  assert.equal(success.status, 0, success.stderr);
  assert.equal(git(healthy.checkout, 'rev-parse', 'HEAD'), healthyHead);
  const release = healthy.releases()[0];
  assert(lstatSync(path.join(healthy.backend, 'dist')).isSymbolicLink());
  assert(lstatSync(path.join(healthy.frontend, 'dist')).isSymbolicLink());
  assert.equal(realpathSync(path.join(healthy.backend, 'dist')), realpathSync(path.join(release, 'backend', 'dist')));
  assert.equal(realpathSync(path.join(healthy.frontend, 'dist')), realpathSync(path.join(release, 'frontend', 'dist')));
  assert.equal(readFileSync(path.join(healthy.backend, 'dist', 'backend', 'src', 'server.js'), 'utf8'), 'release backend\n');
  assert.equal(readFileSync(path.join(healthy.frontend, 'dist', 'index.html'), 'utf8'), 'release frontend\n');
  assert.equal(readFileSync(path.join(healthy.backend, 'node_modules', 'marker'), 'utf8'), 'old modules\n');
  assert.equal(readFileSync(path.join(release, 'backend', 'node_modules', 'marker'), 'utf8'), 'release modules\n');
  assert.equal(realpathSync(path.join(healthy.backend, 'dist', 'agent-runtime')), realpathSync(path.join(release, 'agent-runtime')));
  assert.equal(readFileSync(path.join(healthy.backend, 'uploads', 'customer-file'), 'utf8'), 'old upload\n');
  assert.equal(readFileSync(path.join(healthy.backend, '.env'), 'utf8'), 'DATABASE_URL=fixture-secret\n');
  assert.doesNotMatch(readFileSync(path.join(healthy.backend, '.env'), 'utf8'), /PRODUCT_VARIANT/);
  assert.equal(realpathSync(path.join(release, 'backend', '.env')), realpathSync(path.join(healthy.backend, '.env')));
  assert.equal(readFileSync(healthy.pm2State, 'utf8'), `${healthy.nodeBin}\n`);
  assert.equal(readFileSync(healthy.pm2Variant, 'utf8'), 'sales-crm\n');
  assert(healthy.commands().find((step) => step.startsWith('pm2:reload')));
  assert(healthy.commands().find((step) => step.startsWith('curl:') && step.endsWith('/api/health')));
  const steps = healthy.commands();
  const at = (prefix) => steps.findIndex((step) => step.startsWith(prefix));
  assert(at('npm:frontend:run build') < at('npm:backend:run prisma:migrate:prod'));
  assert(at('config:production-check') < at('npm:backend:run prisma:migrate:prod'));
  assert(at('smtp:verify') < at('npm:backend:run prisma:migrate:prod'));
  assert(at('playwright:install:') >= 0 && at('playwright:install:') < at('npm:backend:run prisma:migrate:prod'));
  assert(at('playwright:smoke') >= 0 && at('playwright:smoke') < at('npm:backend:run prisma:migrate:prod'));
  assert(steps.find(step => step.startsWith('playwright:install:')).includes('install chromium'));
  assert(at('npm:backend:run prisma:verify-schema') < at('exchange:'));
  assert(at('exchange:') < at('pm2:reload'));
  assert(at('pm2:reload') < at('curl:'));
  assert(at('curl:') < steps.findIndex((step) => step.startsWith('exchange:') && step.includes('/frontend/')));
  assert.equal(steps.at(-1), 'pm2:save');
  assert(steps.some((step) => step.startsWith('curl:') && step.endsWith('https://sales.zodo.ca/login')));
  const backendPrevious = readdirSync(healthy.backend).find((entry) => entry.startsWith('.dist-exchange-'));
  const frontendPrevious = readdirSync(healthy.frontend).find((entry) => entry.startsWith('.dist-exchange-'));
  assert.equal(readFileSync(path.join(healthy.backend, backendPrevious, 'backend', 'src', 'server.js'), 'utf8'), 'old backend\n');
  assert.equal(readFileSync(path.join(healthy.frontend, frontendPrevious, 'index.html'), 'utf8'), 'old frontend\n');
  pass('built release switches only after migration; PM2 variant, cwd and health gate frontend');

  const loginFailure = fixture('login-page-failure');
  loginFailure.publish('tracked.txt', 'release\n');
  const failedLogin = loginFailure.runWithEnv({ SALES_TEST_FAIL_STEP: '', SALES_TEST_LOGIN_FAIL: '1' });
  assert.equal(failedLogin.status, 1);
  assert.match(failedLogin.stderr, /restoring previous frontend assets/);
  assert.equal(readFileSync(path.join(loginFailure.frontend, 'dist', 'index.html'), 'utf8'), 'old frontend\n');
  assert.equal(readFileSync(path.join(loginFailure.backend, 'dist', 'backend', 'src', 'server.js'), 'utf8'), 'release backend\n');
  assert(!loginFailure.commands().includes('pm2:save'));
  pass('failed public login check restores previous frontend assets');

  const waiver = fixture('migration-free-waiver');
  waiver.publish('tracked.txt', 'first release\n');
  assert.equal(waiver.runWithEnv({ SALES_TEST_FAIL_STEP: '' }).status, 0);
  waiver.publish('tracked.txt', 'code-only release\n');
  const beforeWaiver = waiver.commands().length;
  const waived = waiver.runWithEnv({ SALES_CRM_BACKUP_CONFIRMED: '', SALES_CRM_BACKUP_REFERENCE: '', SALES_CRM_MIGRATION_FREE_WAIVER: 'YES', SALES_TEST_FAIL_STEP: '' });
  assert.equal(waived.status, 0, waived.stderr);
  const waiverSteps = waiver.commands().slice(beforeWaiver);
  assert(waiverSteps.includes('npm:backend:exec -- prisma migrate status'));
  assert(!waiverSteps.includes('npm:backend:run prisma:migrate:prod'));
  assert(waiverSteps.includes('npm:backend:run prisma:verify-schema'));
  pass('migration-free waiver checks status and schema without applying migrations');

  waiver.publish('tracked.txt', 'pending migration release\n');
  const beforePending = realpathSync(path.join(waiver.backend, 'dist'));
  const pending = waiver.runWithEnv({ SALES_CRM_BACKUP_CONFIRMED: '', SALES_CRM_BACKUP_REFERENCE: '', SALES_CRM_MIGRATION_FREE_WAIVER: 'YES', SALES_TEST_FAIL_STEP: 'npm:backend:exec -- prisma migrate status' });
  assert.equal(pending.status, 55, pending.stderr);
  assert.equal(realpathSync(path.join(waiver.backend, 'dist')), beforePending);
  pass('migration-free waiver stops before runtime switch when migration status fails');

  waiver.publish('backend/prisma/schema.prisma', 'datasource db { provider = "mysql" }\n');
  const beforeSchemaChange = waiver.commands().length;
  const schemaChange = waiver.runWithEnv({ SALES_CRM_BACKUP_CONFIRMED: '', SALES_CRM_BACKUP_REFERENCE: '', SALES_CRM_MIGRATION_FREE_WAIVER: 'YES', SALES_TEST_FAIL_STEP: '' });
  assert.equal(schemaChange.status, 1);
  assert.match(schemaChange.stderr, /Prisma schema or migration files differ/);
  assert(!waiver.commands().slice(beforeSchemaChange).some((step) => step.startsWith('npm:') || step.startsWith('exchange:')));
  assert.equal(realpathSync(path.join(waiver.backend, 'dist')), beforePending);
  pass('migration-free waiver refuses any Prisma schema or migration change');

  const invalidConfig = fixture('production-config-failure');
  invalidConfig.publish('tracked.txt', 'release\n');
  const configFailure = invalidConfig.runWithEnv({ SALES_TEST_FAIL_STEP: '', SALES_TEST_CONFIG_FAIL: '1' });
  assert.equal(configFailure.status, 73, configFailure.stderr);
  invalidConfig.oldRuntime();
  assert(!invalidConfig.commands().some((step) => step.startsWith('npm:backend:run prisma:migrate:prod')));
  assert(!invalidConfig.commands().some((step) => step.startsWith('pm2:reload')));
  pass('missing production secrets stop before migration and preserve old runtime');

  const invalidSmtp = fixture('system-smtp-failure');
  invalidSmtp.publish('tracked.txt', 'release\n');
  const smtpFailure = invalidSmtp.runWithEnv({ SALES_TEST_FAIL_STEP: '', SALES_TEST_SMTP_FAIL: '1' });
  assert.equal(smtpFailure.status, 75, smtpFailure.stderr);
  invalidSmtp.oldRuntime();
  assert(!invalidSmtp.commands().some((step) => step.startsWith('npm:backend:run prisma:migrate:prod')));
  assert(!invalidSmtp.commands().some((step) => step.startsWith('pm2:reload')));
  pass('invalid system SMTP stops before migration and preserves old runtime');

  for (const [name, env, error] of [
    ['chromium-install-failure', { SALES_TEST_CHROMIUM_INSTALL_FAIL: '1' }, /Chromium/],
    ['chromium-smoke-failure', { SALES_TEST_CHROMIUM_SMOKE_FAIL: '1' }, /Chromium/],
  ]) {
    const f = fixture(name);
    f.publish('tracked.txt', 'release\n');
    const result = f.runWithEnv({ SALES_TEST_FAIL_STEP: '', ...env });
    assert.notEqual(result.status, 0);
    assert(!f.commands().some(step => step.startsWith('npm:backend:run prisma:migrate:prod')));
    assert(!f.commands().some(step => step.startsWith('exchange:')));
    f.oldRuntime();
    pass(`${name} stops before migration and keeps active runtime`);
  }

  for (const [name, fail] of [
    ['backend-generate', 'npm:backend:run prisma:generate'],
    ['backend-build', 'npm:backend:run build'],
    ['frontend-install', 'npm:frontend:ci'],
    ['frontend-build', 'npm:frontend:run build'],
    ['migration', 'npm:backend:run prisma:migrate:prod'],
    ['schema', 'npm:backend:run prisma:verify-schema'],
  ]) {
    const f = fixture(`${name}-failure`);
    f.publish('tracked.txt', 'release\n');
    const before = git(f.checkout, 'rev-parse', 'HEAD');
    const result = f.runWithEnv({ SALES_TEST_FAIL_STEP: '', SALES_TEST_FAIL_PREFIX: fail });
    assert.equal(result.status, 55, result.stderr);
    assert.equal(git(f.checkout, 'rev-parse', 'HEAD'), before);
    f.oldRuntime();
    assert.equal(f.releases().length, 1);
    assert(!f.commands().some((step) => step.startsWith('exchange:')));
    assert(!f.commands().some((step) => step.startsWith('pm2:reload')));
    pass(`${name} failure leaves old dist and node_modules unchanged`);
  }

  const pm2Cwd = fixture('wrong-pm2-cwd');
  pm2Cwd.publish('tracked.txt', 'release\n');
  const wrongCwd = pm2Cwd.runWithEnv({ SALES_TEST_PM2_CWD: path.join(pm2Cwd.checkout, 'elsewhere') });
  assert.equal(wrongCwd.status, 1);
  assert.match(wrongCwd.stderr, /live backend cwd/);
  pm2Cwd.oldRuntime();
  assert.equal(pm2Cwd.releases().length, 0);
  pass('wrong PM2 cwd fails before migration and preserves uploads path');

  const noAtomic = fixture('no-atomic-exchange');
  noAtomic.publish('tracked.txt', 'release\n');
  const atomicFailure = noAtomic.runWithEnv({ SALES_TEST_FAIL_STEP: '', SALES_TEST_ATOMIC_UNAVAILABLE: '1' });
  assert.equal(atomicFailure.status, 1);
  assert.match(atomicFailure.stderr, /renameat2 support/);
  assert(!noAtomic.commands().includes('npm:backend:run prisma:migrate:prod'));
  noAtomic.oldRuntime();
  pass('missing atomic exchange support stops before migration');

  const exchange = fixture('exchange-failure');
  exchange.publish('tracked.txt', 'release\n');
  const failedExchange = exchange.runWithEnv({ SALES_TEST_FAIL_STEP: '', SALES_TEST_EXCHANGE_FAIL: '1' });
  assert.equal(failedExchange.status, 65);
  exchange.oldRuntime();
  assert(!exchange.commands().some((step) => step.startsWith('pm2:reload')));
  pass('failed atomic backend exchange leaves old runtime and previous assets untouched');

  const reload = fixture('reload-failure');
  reload.publish('tracked.txt', 'release\n');
  const failedReload = reload.runWithEnv({ SALES_TEST_FAIL_STEP: '', SALES_TEST_FAIL_PREFIX: 'pm2:reload' });
  assert.equal(failedReload.status, 55);
  assert.match(failedReload.stderr, /PM2 reload failed/);
  assert.equal(readFileSync(path.join(reload.frontend, 'dist', 'index.html'), 'utf8'), 'old frontend\n');
  assert.equal(readFileSync(path.join(reload.backend, 'node_modules', 'marker'), 'utf8'), 'old modules\n');
  assert(readdirSync(reload.backend).some((entry) => entry.startsWith('.dist-exchange-')));
  assert(!reload.commands().some((step) => step.startsWith('curl:')));
  pass('PM2 reload failure retains previous backend and old frontend assets');

  for (const [name, env, message] of [
    ['interpreter', { SALES_TEST_PM2_INTERPRETER: '/usr/bin/node' }, /PM2 runtime verification failed/],
    ['variant', { SALES_TEST_PM2_VARIANT_OVERRIDE: 'roofing' }, /PM2 runtime verification failed/],
    ['health', { SALES_TEST_HEALTH_BODY: '{"success":false,"services":{"database":"unhealthy"}}' }, /unhealthy API or database/],
    ['http', { SALES_TEST_CURL_STATUS: '22' }, /successful HTTP response/],
  ]) {
    const f = fixture(`${name}-failure`);
    f.publish('tracked.txt', 'release\n');
    const result = f.runWithEnv({ SALES_TEST_FAIL_STEP: '', ...env });
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
    assert.equal(readFileSync(path.join(f.frontend, 'dist', 'index.html'), 'utf8'), 'old frontend\n');
    assert.equal(readFileSync(path.join(f.backend, 'node_modules', 'marker'), 'utf8'), 'old modules\n');
    assert(!f.commands().includes('pm2:save'));
    assert(readdirSync(f.backend).some((entry) => entry.startsWith('.dist-exchange-')));
    pass(`${name} failure keeps old frontend and rollback backend assets`);
  }
  console.log(`Verified ${count} deployment safety cases using disposable local repositories only.`);
} finally {
  rmSync(root, { recursive: true, force: true });
}
