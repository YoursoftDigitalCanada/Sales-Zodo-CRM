#!/usr/bin/env bash
set -euo pipefail
RELEASE_SHA="${1:?Missing release SHA}"
STAGING_DIR="${2:?Missing staging directory}"
[[ "$RELEASE_SHA" =~ ^[a-f0-9]{40}$ ]] || exit 2
PUBLIC_DIR="/var/www/sales-zodo-public-releases/$RELEASE_SHA"
exec 9>/run/lock/sales-zodo-public.lock
flock -w 300 9
mkdir -p "$PUBLIC_DIR"
tar --no-same-owner -xzf "$STAGING_DIR/site.tgz" -C "$PUBLIC_DIR"
test -f "$PUBLIC_DIR/index.html"
test -f "$PUBLIC_DIR/assets/site-runtime.js"
node "$STAGING_DIR/deploy/install-public-site.mjs" "$PUBLIC_DIR"
curl --fail --silent --show-error --resolve sales.zodo.ca:443:127.0.0.1 https://sales.zodo.ca/ -o "$STAGING_DIR/live-home.html"
node -e 'const fs=require("fs");const html=fs.readFileSync(process.argv[1],"utf8");if(!html.includes("Think, Plan, and Track")||!html.includes("/zodo-site/assets/"))throw new Error("Live homepage verification failed");console.log("Live Sales homepage verified");' "$STAGING_DIR/live-home.html"
