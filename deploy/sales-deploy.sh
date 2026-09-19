#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${SALES_CRM_APP_DIR:-/var/www/sales-zodo-crm}"
BRANCH="${SALES_CRM_BRANCH:-main}"
PM2_APP="${SALES_CRM_PM2_APP:-sales-zodo-crm-api}"
RELEASE_SHA="${SALES_CRM_DEPLOY_SHA:-}"

if [ -n "$RELEASE_SHA" ] && ! [[ "$RELEASE_SHA" =~ ^[a-f0-9]{40}$ ]]; then
  echo "Deployment refused: release SHA must be a full commit hash." >&2
  exit 1
fi

case "${1:-}" in
  ""|--preflight-only) ;;
  *) echo "Usage: $0 [--preflight-only]" >&2; exit 64 ;;
esac

cd "$APP_DIR"

if ! git diff --quiet --ignore-submodules=none || ! git diff --cached --quiet --ignore-submodules=none; then
  echo "Deployment refused: tracked server changes must be preserved and reviewed first." >&2
  git status --short >&2
  exit 1
fi

echo "Pulling latest Sales CRM code..."
git fetch origin "$BRANCH"
TARGET_COMMIT="$(git rev-parse --verify "${RELEASE_SHA:-origin/$BRANCH}^{commit}")"
if ! git merge-base --is-ancestor HEAD "$TARGET_COMMIT"; then
  echo "Deployment refused: server HEAD has commits absent from the requested release." >&2
  exit 1
fi
if [ "${1:-}" = "--preflight-only" ]; then
  echo "Tracked checkout preflight passed; checkout, environment and services unchanged."
  exit 0
fi

# Refuse colliding untracked/ignored files instead of discarding server edits.
git merge --ff-only --no-overwrite-ignore "$TARGET_COMMIT"
echo "Deploying Sales CRM commit $TARGET_COMMIT"

echo "Installing backend dependencies..."
for ENV_FILE in "$APP_DIR/.env" "$APP_DIR/backend/.env"; do
  touch "$ENV_FILE"
  grep -v -E '^(DEMO_LEAD_SIGNING_PUBLIC_KEY_BASE64|DEMO_LEAD_OWNER_EMAIL)=' "$ENV_FILE" > "$ENV_FILE.tmp" || true
  mv "$ENV_FILE.tmp" "$ENV_FILE"
  {
    echo "DEMO_LEAD_SIGNING_PUBLIC_KEY_BASE64=LS0tLS1CRUdJTiBQVUJMSUMgS0VZLS0tLS0KTUNvd0JRWURLMlZ3QXlFQU5ZZG44cWtzWlVjS0pjY1RtdkNmclNjbjdWWmRmeE5PZHpsRGJsTXhWb009Ci0tLS0tRU5EIFBVQkxJQyBLRVktLS0tLQo="
    echo "DEMO_LEAD_OWNER_EMAIL=admin@zodo.ca"
  } >> "$ENV_FILE"
done
cd "$APP_DIR/backend"
npm ci --include=dev

echo "Generating Prisma client and applying migrations..."
npm run prisma:generate
npm run prisma:migrate:prod

echo "Building backend..."
npm run build

echo "Installing frontend dependencies..."
cd "$APP_DIR/frontend"
npm ci

echo "Building frontend..."
npm run build

echo "Restarting API..."
pm2 restart "$PM2_APP"
pm2 save

echo "Sales CRM deployment complete."
