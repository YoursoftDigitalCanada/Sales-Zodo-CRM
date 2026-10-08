#!/usr/bin/env bash
# Entry point run as the existing SSH deploy user. Staging contains no live backend data.
set -euo pipefail
PRODUCT="${1:?product required}"
STAGE="${2:?private staging directory required}"
RELEASE_ID="${3:?release id required}"
ARCHIVE_SHA256="${4:?source archive digest required}"
[[ "$PRODUCT" == roofing || "$PRODUCT" == sales ]]
[[ "$STAGE" =~ ^/tmp/zodo-privacy-release\.[a-zA-Z0-9]+$ ]]
[[ "$RELEASE_ID" =~ ^[a-f0-9]{40}-[0-9]+-[0-9]+$ ]]
[[ "$ARCHIVE_SHA256" =~ ^[a-f0-9]{64}$ ]]
test -d "$STAGE" && test ! -L "$STAGE"
chmod 700 "$STAGE"
printf '%s  %s\n' "$ARCHIVE_SHA256" "$STAGE/source.tgz" | sha256sum --check --status
mkdir -m 700 "$STAGE/source"
tar --no-same-owner -xzf "$STAGE/source.tgz" -C "$STAGE/source"
if [[ "$PRODUCT" == sales ]]; then
  NODE_RUNTIME=/var/www/sales-zodo-crm/.runtime/node-v22.23.3-linux-x64/bin/node
else
  NODE_RUNTIME="$(command -v node)"
fi
ARGS=(publish --product "$PRODUCT" --source "$STAGE/source" --release-id "$RELEASE_ID" --node-runtime "$NODE_RUNTIME")
if [[ "$PRODUCT" == roofing ]]; then
  test -f "$STAGE/build-settings.json"
  chmod 600 "$STAGE/build-settings.json"
  ARGS+=(--build-settings "$STAGE/build-settings.json")
fi
if [[ "$(id -u)" == 0 ]]; then
  python3 "$STAGE/source/deployment/publish-privacy.py" "${ARGS[@]}"
else
  sudo -S -p '' python3 "$STAGE/source/deployment/publish-privacy.py" "${ARGS[@]}"
fi
