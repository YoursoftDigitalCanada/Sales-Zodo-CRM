#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${SALES_CRM_APP_DIR:-/var/www/sales-zodo-crm}"
BRANCH="${SALES_CRM_BRANCH:-main}"
PM2_APP="${SALES_CRM_PM2_APP:-sales-zodo-crm-api}"

cd "$APP_DIR"

echo "Pulling latest Sales CRM code..."
git fetch origin "$BRANCH"
git reset --hard "origin/$BRANCH"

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
