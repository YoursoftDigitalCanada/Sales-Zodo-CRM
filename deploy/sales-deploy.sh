#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${SALES_CRM_APP_DIR:-/var/www/sales-zodo-crm}"
BRANCH="${SALES_CRM_BRANCH:-main}"
PM2_APP="${SALES_CRM_PM2_APP:-sales-zodo-crm-api}"
RELEASE_SHA="${SALES_CRM_DEPLOY_SHA:-}"
STAGED_RELEASE="${SALES_CRM_STAGED_RELEASE:-}"

if [ -n "$RELEASE_SHA" ] && ! [[ "$RELEASE_SHA" =~ ^[a-f0-9]{40}$ ]]; then
  echo "Deployment refused: release SHA must be a full commit hash." >&2
  exit 1
fi

case "${1:-}" in
  ""|--preflight-only) ;;
  *) echo "Usage: $0 [--preflight-only]" >&2; exit 64 ;;
esac

if [ "${1:-}" = "--preflight-only" ]; then
  export GIT_OPTIONAL_LOCKS=0
fi

cd "$APP_DIR"

if [ -z "$STAGED_RELEASE" ] && { ! git diff --quiet --ignore-submodules=none || ! git diff --cached --quiet --ignore-submodules=none; }; then
  echo "Deployment refused: tracked server changes must be preserved and reviewed first." >&2
  git status --short >&2
  exit 1
fi

if [ "${1:-}" = "--preflight-only" ] && [ -n "$STAGED_RELEASE" ]; then
  [ -d "$STAGED_RELEASE" ] && [ -s "$STAGED_RELEASE/backend/package-lock.json" ] && [ -s "$STAGED_RELEASE/frontend/package-lock.json" ] || {
    echo "Preflight failed: staged release is incomplete." >&2; exit 1;
  }
  echo "Read-only preflight passed: staged release exists."
  exit 0
fi
if [ "${1:-}" = "--preflight-only" ]; then
  if ! git ls-remote --exit-code origin "refs/heads/$BRANCH" >/dev/null; then
    echo "Preflight failed: origin/$BRANCH is unavailable." >&2
    exit 1
  fi
  echo "Read-only preflight passed: tracked checkout clean and origin/$BRANCH reachable."
  echo "Release ancestry and isolated build checks happen during deployment; checkout, environment and services unchanged."
  exit 0
fi

NODE_RUNTIME="${SALES_CRM_NODE_BIN:-$APP_DIR/.runtime/node-v22.23.3-linux-x64/bin/node}"
if [[ "$NODE_RUNTIME" != /* ]] || [ ! -x "$NODE_RUNTIME" ]; then
  echo "Deployment refused: the reviewed absolute Node.js runtime is missing or not executable: $NODE_RUNTIME" >&2
  exit 1
fi
export PATH="$(dirname "$NODE_RUNTIME"):$PATH"
if ! NODE_VERSION="$("$NODE_RUNTIME" --version)"; then
  echo "Deployment refused: the reviewed Node.js runtime could not report its version." >&2
  exit 1
fi
if ! [[ "$NODE_VERSION" =~ ^v22\.([0-9]+)\.[0-9]+$ ]] || (( ${BASH_REMATCH[1]:-0} < 12 )); then
  echo "Deployment refused: this release requires Node.js 22.12.0 or newer before checkout or migration." >&2
  exit 1
fi
NPM_RUNTIME="$(dirname "$NODE_RUNTIME")/npm"
if [ ! -x "$NPM_RUNTIME" ]; then
  NPM_RUNTIME="${SALES_CRM_NPM_BIN:-$(command -v npm || true)}"
fi
if [[ "$NPM_RUNTIME" != /* ]] || [ ! -x "$NPM_RUNTIME" ] || ! "$NPM_RUNTIME" --version >/dev/null; then
  echo "Deployment refused: no executable npm is available under the reviewed Node.js runtime." >&2
  exit 1
fi

BACKUP_REFERENCE="${SALES_CRM_BACKUP_REFERENCE:-}"
MIGRATION_FREE_WAIVER="${SALES_CRM_MIGRATION_FREE_WAIVER:-}"
if [ "$MIGRATION_FREE_WAIVER" = "YES" ]; then
  if [ "${SALES_CRM_BACKUP_CONFIRMED:-}" = "YES" ] || [ -n "$BACKUP_REFERENCE" ]; then
    echo "Deployment refused: choose either a verified backup or the migration-free waiver." >&2
    exit 1
  fi
  echo "Operator waived a new backup for a migration-free release; verifying that restriction before any runtime change."
elif [ "${SALES_CRM_BACKUP_CONFIRMED:-}" != "YES" ] || ! [[ "$BACKUP_REFERENCE" =~ [^[:space:]] ]]; then
  echo "Deployment refused: an operator must confirm a verified, restorable production backup/snapshot before checkout or migration." >&2
  echo "After verifying it outside this script, set SALES_CRM_BACKUP_CONFIRMED=YES and SALES_CRM_BACKUP_REFERENCE=<backup-or-snapshot-id>, or explicitly choose the migration-free waiver." >&2
  echo "Hostinger hPanel snapshots are manual and cannot be verified from SSH; this script does not verify them." >&2
  exit 1
else
  echo "Operator attested a backup/snapshot reference (not verified by this script)."
fi
unset SALES_CRM_BACKUP_CONFIRMED SALES_CRM_BACKUP_REFERENCE SALES_CRM_MIGRATION_FREE_WAIVER
unset BACKUP_REFERENCE

BACKEND_LIVE="$APP_DIR/backend/dist"
FRONTEND_LIVE="$APP_DIR/frontend/dist"
EXPECTED_ENTRY="$BACKEND_LIVE/backend/src/server.js"
if [ ! -s "$EXPECTED_ENTRY" ] || [ ! -d "$APP_DIR/backend/node_modules" ] || [ ! -s "$FRONTEND_LIVE/index.html" ]; then
  echo "Deployment refused: existing backend runtime or frontend assets are missing; no live paths were changed." >&2
  exit 1
fi

pm2_cwd() {
  local expected_interpreter="${1:-}"
  pm2 jlist | SALES_CRM_PM2_APP_NAME="$PM2_APP" SALES_CRM_PM2_ENTRY="$EXPECTED_ENTRY" \
    SALES_CRM_PM2_EXPECTED_CWD="$APP_DIR/backend" \
    SALES_CRM_PM2_EXPECTED_INTERPRETER="$expected_interpreter" "$NODE_RUNTIME" -e '
    let input = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", chunk => { input += chunk; });
    process.stdin.on("end", () => {
      try {
        const matches = JSON.parse(input).filter(item => item.name === process.env.SALES_CRM_PM2_APP_NAME);
        if (matches.length !== 1) throw new Error("expected exactly one API process");
        const env = matches[0].pm2_env || {};
        if (env.status !== "online" || env.pm_exec_path !== process.env.SALES_CRM_PM2_ENTRY ||
            env.pm_cwd !== process.env.SALES_CRM_PM2_EXPECTED_CWD ||
            (process.env.SALES_CRM_PM2_EXPECTED_INTERPRETER &&
             (env.exec_interpreter !== process.env.SALES_CRM_PM2_EXPECTED_INTERPRETER ||
              env.PRODUCT_VARIANT !== "sales-crm"))) {
          throw new Error("PM2 script, live backend cwd, status, interpreter, or product variant does not match");
        }
        process.stdout.write(env.pm_cwd);
      } catch (error) {
        console.error(`PM2 verification failed: ${error.message}`);
        process.exitCode = 1;
      }
    });
  '
}

if ! PM2_CWD="$(pm2_cwd)"; then
  echo "Deployment refused: PM2 must run $EXPECTED_ENTRY from the live backend cwd before migration." >&2
  exit 1
fi

RELEASE_ROOT="${SALES_CRM_RELEASE_ROOT:-${APP_DIR%/}-releases}"
if [[ "$RELEASE_ROOT" != /* ]]; then
  echo "Deployment refused: release root must be an absolute path." >&2
  exit 1
fi
mkdir -p "$RELEASE_ROOT"
RELEASE_ROOT="$(cd "$RELEASE_ROOT" && pwd -P)"
APP_PHYSICAL="$(pwd -P)"
if [ -z "$STAGED_RELEASE" ] && [[ "$RELEASE_ROOT" == "$APP_PHYSICAL" || "$RELEASE_ROOT" == "$APP_PHYSICAL/"* ]]; then
  echo "Deployment refused: release worktrees must be outside the live checkout." >&2
  exit 1
fi

# Retain the live release and one complete rollback release. Failed and older
# generated worktrees can otherwise exhaust the disk before the next build.
LIVE_RELEASE=""
if [ -L "$BACKEND_LIVE" ]; then
  LIVE_RELEASE="$(readlink -f "$BACKEND_LIVE")"
  LIVE_RELEASE="${LIVE_RELEASE%/backend/dist}"
fi
PREVIOUS_RELEASE=""
PREVIOUS_STAMP=""
for candidate in "$RELEASE_ROOT"/*; do
  [ -d "$candidate" ] && [ ! -L "$candidate" ] || continue
  [[ "${candidate##*/}" =~ ^[a-f0-9]{40}-[0-9]{8}T[0-9]{6}Z-[0-9]+$ ]] || continue
  [ "$candidate" != "$LIVE_RELEASE" ] || continue
  [ -s "$candidate/backend/dist/backend/src/server.js" ] && [ -s "$candidate/frontend/dist/index.html" ] || continue
  stamp="${candidate##*/}"
  stamp="${stamp#*-}"
  stamp="${stamp%-*}"
  if [[ "$stamp" > "$PREVIOUS_STAMP" ]]; then
    PREVIOUS_RELEASE="$candidate"
    PREVIOUS_STAMP="$stamp"
  fi
done
echo "Checking generated release worktrees for safe disk cleanup..."
if [ -z "$STAGED_RELEASE" ]; then
for candidate in "$RELEASE_ROOT"/*; do
  [ -d "$candidate" ] && [ ! -L "$candidate" ] || continue
  [[ "${candidate##*/}" =~ ^[a-f0-9]{40}-[0-9]{8}T[0-9]{6}Z-[0-9]+$ ]] || continue
  [ "$candidate" != "$LIVE_RELEASE" ] && [ "$candidate" != "$PREVIOUS_RELEASE" ] || continue
  if ! git worktree list --porcelain | grep -Fx "worktree $candidate" >/dev/null; then
    echo "Skipping unknown release directory $candidate"
    continue
  fi
  if [ -n "$(git -C "$candidate" status --porcelain --untracked-files=normal)" ]; then
    echo "Preserving release with tracked or untracked changes: $candidate"
    continue
  fi
  echo "Removing old generated release $candidate"
  git worktree remove --force "$candidate"
done
fi
df -h "$RELEASE_ROOT"

if [ -n "$STAGED_RELEASE" ]; then
  [ -n "$RELEASE_SHA" ] && [[ "$STAGED_RELEASE" == /* ]] && [ -d "$STAGED_RELEASE" ] && [ ! -L "$STAGED_RELEASE" ] || {
    echo "Deployment refused: staged release needs an absolute directory and full SHA." >&2; exit 1;
  }
  RELEASE_DIR="$(cd "$STAGED_RELEASE" && pwd -P)"
  [[ "$RELEASE_DIR" == "$RELEASE_ROOT/"* ]] && [ -s "$RELEASE_DIR/backend/package-lock.json" ] && [ -s "$RELEASE_DIR/frontend/package-lock.json" ] || {
    echo "Deployment refused: staged release is outside the release root or incomplete." >&2; exit 1;
  }
  [ "$(cat "$RELEASE_DIR/.release-sha" 2>/dev/null)" = "$RELEASE_SHA" ] || {
    echo "Deployment refused: staged release SHA mismatch." >&2; exit 1;
  }
  TARGET_COMMIT="$RELEASE_SHA"
else
echo "Fetching the reviewed Sales CRM release..."
git fetch origin "$BRANCH"
TARGET_COMMIT="$(git rev-parse --verify "${RELEASE_SHA:-origin/$BRANCH}^{commit}")"
if ! git merge-base --is-ancestor HEAD "$TARGET_COMMIT"; then
  echo "Deployment refused: server HEAD has commits absent from the requested release." >&2
  exit 1
fi
if ! git merge-base --is-ancestor "$TARGET_COMMIT" "origin/$BRANCH"; then
  echo "Deployment refused: requested release is not on origin/$BRANCH." >&2
  exit 1
fi

RELEASE_DIR="$RELEASE_ROOT/$TARGET_COMMIT-$(date -u +%Y%m%dT%H%M%SZ)-$$"
echo "Preparing isolated release $RELEASE_DIR"
git worktree add --detach "$RELEASE_DIR" "$TARGET_COMMIT"
fi

# npm installs and builds need room for a second dependency tree. Refuse before
# touching production if the copied VPS cannot hold an isolated release.
FREE_KIB="$(df -Pk "$RELEASE_ROOT" | awk 'NR==2 { print $4 }')"
if [ "$FREE_KIB" -lt "${SALES_CRM_MIN_FREE_KIB:-1572864}" ]; then
  echo "Deployment refused: at least 1.5 GiB free disk space is required for an isolated build." >&2
  exit 1
fi

if [ "$MIGRATION_FREE_WAIVER" = "YES" ]; then
  if [ ! -L "$BACKEND_LIVE" ]; then
    echo "Deployment refused: cannot identify the currently deployed backend release for a migration-free comparison." >&2
    exit 1
  fi
  CURRENT_DIST="$(readlink -f "$BACKEND_LIVE")"
  CURRENT_BACKEND="$(dirname "$CURRENT_DIST")"
  if [ "$CURRENT_DIST" != "$CURRENT_BACKEND/dist" ] ||
     [ ! -f "$CURRENT_BACKEND/prisma/schema.prisma" ] ||
     [ ! -f "$RELEASE_DIR/backend/prisma/schema.prisma" ] ||
     ! diff -qr "$CURRENT_BACKEND/prisma" "$RELEASE_DIR/backend/prisma" >/dev/null; then
    echo "Deployment refused: Prisma schema or migration files differ from the live release; a verified backup is required." >&2
    exit 1
  fi
  echo "Verified Prisma schema and migration files match the live release."
fi

echo "Installing and building backend in the release worktree..."
cd "$RELEASE_DIR/backend"
"$NPM_RUNTIME" ci --include=dev
if [ -f "$APP_DIR/backend/.env" ]; then
  ln -s "$APP_DIR/backend/.env" "$RELEASE_DIR/backend/.env"
fi
"$NPM_RUNTIME" run prisma:generate
"$NPM_RUNTIME" run build
if [ ! -s "$RELEASE_DIR/backend/dist/backend/src/server.js" ]; then
  echo "Deployment failed: release backend entrypoint is missing." >&2
  exit 1
fi
echo "Installing isolated read-only agent runtime in the release worktree..."
cd "$RELEASE_DIR/agent-runtime"
"$NPM_RUNTIME" ci --omit=dev
"$NODE_RUNTIME" --check index.mjs
ln -s "$RELEASE_DIR/agent-runtime" "$RELEASE_DIR/backend/dist/agent-runtime"
cd "$RELEASE_DIR/backend"
echo "Validating production secrets before migration or runtime changes..."
NODE_ENV=production "$NODE_RUNTIME" -e "require('./dist/backend/src/config/index.js')"
echo "Verifying automated CRM sender before migration or runtime changes..."
NODE_ENV=production "$NODE_RUNTIME" "$RELEASE_DIR/deploy/verify-system-smtp.cjs"

echo "Installing and building frontend in the release worktree..."
cd "$RELEASE_DIR/frontend"
"$NPM_RUNTIME" ci
VITE_PUBLIC_PRODUCT_VARIANT=sales-crm VITE_API_URL=https://salesapi.zodo.ca \
  "$NPM_RUNTIME" run build -- --outDir "$RELEASE_DIR/frontend/dist"
if [ ! -s "$RELEASE_DIR/frontend/dist/index.html" ]; then
  echo "Deployment failed: release frontend index.html is missing." >&2
  exit 1
fi
FRONTEND_NODE_MODULES="$RELEASE_DIR/frontend/node_modules"
if [ -e "$FRONTEND_NODE_MODULES" ] || [ -L "$FRONTEND_NODE_MODULES" ]; then
  if [ ! -d "$FRONTEND_NODE_MODULES" ] || [ -L "$FRONTEND_NODE_MODULES" ] || [ ! -f "$FRONTEND_NODE_MODULES/.package-lock.json" ]; then
    echo "Deployment refused: frontend dependencies are not a verified generated npm tree." >&2
    exit 1
  fi
  echo "Removing build-only frontend dependencies after the static site build..."
  rm -rf -- "$FRONTEND_NODE_MODULES"
fi

echo "Installing and smoke-testing the Playwright Chromium used by the live PM2 runtime..."
RELEASE_PLAYWRIGHT_MODULE="$RELEASE_DIR/backend/node_modules/playwright-core"
if [ -L "$BACKEND_LIVE" ]; then
  LIVE_BACKEND_DIST="$(readlink -f "$BACKEND_LIVE")"
  case "$LIVE_BACKEND_DIST" in
    "$RELEASE_ROOT"/*/backend/dist) ;;
    *) echo "Deployment refused: live backend symlink resolves outside the release root." >&2; exit 1 ;;
  esac
else
  LIVE_BACKEND_DIST="$BACKEND_LIVE"
fi
LIVE_BACKEND_ROOT="${LIVE_BACKEND_DIST%/dist}"
if [ "$LIVE_BACKEND_ROOT" = "$LIVE_BACKEND_DIST" ]; then
  echo "Deployment refused: could not resolve the active backend dependency directory." >&2
  exit 1
fi
LIVE_PLAYWRIGHT_MODULE="$LIVE_BACKEND_ROOT/node_modules/playwright-core"
PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"
if [[ "$PLAYWRIGHT_BROWSERS_PATH" != /* ]]; then
  echo "Deployment refused: Playwright browser cache path must be absolute." >&2
  exit 1
fi
export PLAYWRIGHT_BROWSERS_PATH
if [ ! -s "$RELEASE_PLAYWRIGHT_MODULE/package.json" ] || [ ! -s "$RELEASE_PLAYWRIGHT_MODULE/cli.js" ] || [ ! -s "$LIVE_PLAYWRIGHT_MODULE/package.json" ]; then
  echo "Deployment refused: Playwright Core must exist in both the built release and live runtime dependencies." >&2
  exit 1
fi
RELEASE_PLAYWRIGHT_VERSION="$(PLAYWRIGHT_MODULE_DIR="$RELEASE_PLAYWRIGHT_MODULE" "$NODE_RUNTIME" -p 'require(process.env.PLAYWRIGHT_MODULE_DIR + "/package.json").version')"
LIVE_PLAYWRIGHT_VERSION="$(PLAYWRIGHT_MODULE_DIR="$LIVE_PLAYWRIGHT_MODULE" "$NODE_RUNTIME" -p 'require(process.env.PLAYWRIGHT_MODULE_DIR + "/package.json").version')"
if [ "$RELEASE_PLAYWRIGHT_VERSION" != "$LIVE_PLAYWRIGHT_VERSION" ]; then
  echo "Deployment refused: built and live Playwright versions differ; live node_modules are intentionally preserved." >&2
  exit 1
fi
"$NODE_RUNTIME" "$RELEASE_PLAYWRIGHT_MODULE/cli.js" install chromium
GOOGLE_MAPS_BROWSER_PATH="$(PLAYWRIGHT_MODULE_DIR="$LIVE_PLAYWRIGHT_MODULE" "$NODE_RUNTIME" -p 'require(process.env.PLAYWRIGHT_MODULE_DIR).chromium.executablePath()')"
if [ ! -x "$GOOGLE_MAPS_BROWSER_PATH" ]; then
  echo "Deployment refused: Playwright Chromium was not installed at the path expected by the live runtime." >&2
  exit 1
fi
if ! command -v ldd >/dev/null 2>&1; then
  echo "Deployment refused: ldd is required to verify Chromium system libraries before activation." >&2
  exit 1
fi
MISSING_CHROMIUM_LIBRARIES="$(ldd "$GOOGLE_MAPS_BROWSER_PATH" | awk '/not found/ { print $1 }' || true)"
if [ -n "$MISSING_CHROMIUM_LIBRARIES" ]; then
  echo "Installing missing Chromium system dependencies through Playwright: $MISSING_CHROMIUM_LIBRARIES"
  if ! command -v sudo >/dev/null 2>&1 || ! sudo -n "$NODE_RUNTIME" "$RELEASE_PLAYWRIGHT_MODULE/cli.js" install-deps chromium; then
    echo "Deployment refused: Chromium system dependencies are missing and could not be installed with noninteractive sudo." >&2
    exit 1
  fi
  if [ "$(id -u)" -eq 0 ]; then
    apt-get clean || echo "APT cache cleanup was unavailable after installing Chromium dependencies."
  else
    sudo -n apt-get clean || echo "APT cache cleanup was unavailable after installing Chromium dependencies."
  fi
  MISSING_CHROMIUM_LIBRARIES="$(ldd "$GOOGLE_MAPS_BROWSER_PATH" | awk '/not found/ { print $1 }' || true)"
  if [ -n "$MISSING_CHROMIUM_LIBRARIES" ]; then
    echo "Deployment refused: Chromium libraries are still missing after dependency installation: $MISSING_CHROMIUM_LIBRARIES" >&2
    exit 1
  fi
fi
NODE_ENV=production PLAYWRIGHT_MODULE_DIR="$LIVE_PLAYWRIGHT_MODULE" COPILOT_GOOGLE_MAPS_BROWSER_PATH="$GOOGLE_MAPS_BROWSER_PATH" \
  "$NODE_RUNTIME" -e 'const { chromium } = require(process.env.PLAYWRIGHT_MODULE_DIR); (async () => { const browser = await chromium.launch({ executablePath: process.env.COPILOT_GOOGLE_MAPS_BROWSER_PATH, headless: true, args: ["--no-sandbox"] }); await browser.close(); })().catch(error => { console.error(`Chromium smoke test failed: ${error.message}`); process.exitCode = 1; });'
FREE_AFTER_BROWSER_KIB="$(df -Pk "$RELEASE_ROOT" | awk 'NR==2 { print $4 }')"
if [ "$FREE_AFTER_BROWSER_KIB" -lt "${SALES_CRM_MIN_POST_BROWSER_KIB:-524288}" ]; then
  echo "Deployment refused: at least 512 MiB must remain free after the Chromium runtime is installed." >&2
  exit 1
fi

if ! command -v python3 >/dev/null || ! python3 -c 'import ctypes; assert hasattr(ctypes.CDLL(None), "renameat2")'; then
  echo "Deployment refused: Linux renameat2 support is required for atomic runtime exchange." >&2
  exit 1
fi

RELEASE_ID="${RELEASE_DIR##*/}"
BACKEND_SWAP="$APP_DIR/backend/.dist-exchange-$RELEASE_ID"
FRONTEND_SWAP="$APP_DIR/frontend/.dist-exchange-$RELEASE_ID"
for path in "$BACKEND_SWAP" "$FRONTEND_SWAP"; do
  if [ -e "$path" ] || [ -L "$path" ]; then
    echo "Deployment refused: release exchange path already exists: $path" >&2
    exit 1
  fi
done
ln -s "$RELEASE_DIR/backend/dist" "$BACKEND_SWAP"
ln -s "$RELEASE_DIR/frontend/dist" "$FRONTEND_SWAP"

atomic_exchange() {
  python3 - "$1" "$2" <<'PY'
import ctypes
import os
import sys

libc = ctypes.CDLL(None, use_errno=True)
renameat2 = libc.renameat2
renameat2.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
if renameat2(-100, os.fsencode(sys.argv[1]), -100, os.fsencode(sys.argv[2]), 2) != 0:
    error = ctypes.get_errno()
    raise OSError(error, os.strerror(error), f"{sys.argv[1]} <-> {sys.argv[2]}")
PY
}

cd "$RELEASE_DIR/backend"
if [ "$MIGRATION_FREE_WAIVER" = "YES" ]; then
  echo "Checking that production has no pending migrations; the waiver never applies migrations."
  "$NPM_RUNTIME" exec -- prisma migrate status
else
  echo "Applying production migrations from the built release..."
  "$NPM_RUNTIME" run prisma:migrate:prod
fi
echo "Verifying the deployed database matches Prisma schema..."
"$NPM_RUNTIME" run prisma:verify-schema

echo "Atomically switching backend runtime assets..."
atomic_exchange "$BACKEND_SWAP" "$BACKEND_LIVE"
if [ "$(readlink "$BACKEND_LIVE")" != "$RELEASE_DIR/backend/dist" ]; then
  echo "Deployment failed: backend runtime did not point to the built release after exchange." >&2
  exit 1
fi
echo "Reloading API under the reviewed Node.js runtime..."
if PLAYWRIGHT_BROWSERS_PATH="$PLAYWRIGHT_BROWSERS_PATH" COPILOT_GOOGLE_MAPS_BROWSER_PATH="$GOOGLE_MAPS_BROWSER_PATH" COPILOT_DISCOVERY_TENANTS='*' \
  COPILOT_DISCOVERY_SOURCES='google_maps,bbb' PRODUCT_VARIANT=sales-crm \
  pm2 reload "$PM2_APP" --interpreter "$NODE_RUNTIME" --update-env; then
  :
else
  status=$?
  echo "Deployment failed: PM2 reload failed; previous backend assets remain at $BACKEND_SWAP. Assess migration compatibility before rollback." >&2
  exit "$status"
fi
if ! CURRENT_PM2_CWD="$(pm2_cwd "$NODE_RUNTIME")" || [ "$CURRENT_PM2_CWD" != "$PM2_CWD" ]; then
  echo "Deployment failed: PM2 runtime verification failed; previous backend assets remain at $BACKEND_SWAP." >&2
  exit 1
fi
echo "Checking production API and database health..."
if ! HEALTH_RESPONSE="$(curl --fail --silent --show-error --connect-timeout 5 --max-time 10 --retry 25 --retry-all-errors --retry-delay 3 --retry-max-time 90 https://salesapi.zodo.ca/api/health)"; then
  echo "Deployment failed: https://salesapi.zodo.ca/api/health did not return a successful HTTP response after reload." >&2
  exit 1
fi
if ! printf '%s' "$HEALTH_RESPONSE" | "$NODE_RUNTIME" -e '
  let body = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => { body += chunk; });
  process.stdin.on("end", () => {
    try {
      const health = JSON.parse(body);
      if (health.success !== true || health.services?.database !== "healthy") {
        throw new Error("API or database health is not healthy");
      }
    } catch (error) {
      console.error(`Invalid /api/health response: ${error.message}`);
      process.exitCode = 1;
    }
  });
'; then
  echo "Deployment failed: https://salesapi.zodo.ca/api/health reported an unhealthy API or database after reload." >&2
  exit 1
fi

echo "Atomically publishing frontend after API health..."
atomic_exchange "$FRONTEND_SWAP" "$FRONTEND_LIVE"
if [ "$(readlink "$FRONTEND_LIVE")" != "$RELEASE_DIR/frontend/dist" ]; then
  echo "Deployment failed: frontend assets did not point to the built release after exchange." >&2
  exit 1
fi
echo "Checking production login page..."
if ! curl --fail --silent --show-error --connect-timeout 5 --max-time 10 --retry 2 --retry-delay 2 https://sales.zodo.ca/login >/dev/null; then
  echo "Deployment failed: login page is unavailable; restoring previous frontend assets." >&2
  atomic_exchange "$FRONTEND_SWAP" "$FRONTEND_LIVE"
  exit 1
fi
pm2 save
echo "Previous backend assets retained at $BACKEND_SWAP"
echo "Previous frontend assets retained at $FRONTEND_SWAP"
echo "Release worktree retained at $RELEASE_DIR"
echo "Sales CRM deployment complete."
