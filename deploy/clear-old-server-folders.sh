#!/usr/bin/env bash
# One-off clean-up approved on 16 December 2026. Deletes only the exact folders below, each rechecked first.
set -uo pipefail
S="sudo -n"; APP=/var/www/sales-zodo-crm; REL=$APP/.releases; H=/home/zodo
COPIED_AT='2026-12-16 11:40:23 UTC'
KEEP=(github-91af54faf1d14f4617b464faaf71386a65f49fa3-49619396946-1 github-bf18797ca64d6449a460901cf6dbc67beca096a2-48309264902-1)
refuse() { echo "Stopped before deleting anything: $1"; exit 1; }

users_of() { # prints the programs that have anything under the folder open, loaded or on their command line
  $S bash -c 'for d in /proc/[0-9]*; do { readlink $d/cwd; readlink $d/exe; readlink $d/fd/*; cat $d/maps; tr "\0" "\n" < $d/cmdline; } 2>/dev/null | sed "s|\$|/|" | grep -qF "$1/" && cat $d/comm 2>/dev/null; done' _ "$1" | grep -vxE 'bash|sudo' | sort -u | tr '\n' ' '
}
# The check must be able to see a folder that is certainly in use, and the live version must be the expected one.
[ -n "$(users_of $APP/.runtime)" ] || refuse 'the in-use check does not work'
for part in backend frontend; do
  [ "$(readlink -f $APP/$part/dist)" = "$REL/${KEEP[0]}/$part/dist" ] || refuse "the live $part version has changed"
  [ -d "$REL/${KEEP[1]}/$part/dist" ] || refuse 'the previous version is missing'
done

remove() { # folder, [copied]
  local p=$1 who
  if $S test -L "$p" || ! $S test -d "$p"; then echo "SKIPPED (not a folder) $p"; return; fi
  [ "$(readlink -f "$p")" = "$p" ] || { echo "SKIPPED (path is a link) $p"; return; }
  who=$(users_of "$p"); [ -z "$who" ] || { echo "SKIPPED (in use by $who) $p"; return; }
  if $S grep -rqF "$p" /etc/nginx /etc/systemd/system /etc/cron.d /etc/crontab /var/spool/cron $H/.pm2/dump.pm2 2>/dev/null; then echo "SKIPPED (named in server settings) $p"; return; fi
  if [ "${2:-}" = copied ] && [ -n "$($S find "$p" -newermt "$COPIED_AT" -not -path '*/node_modules/*' -print -quit)" ]; then echo "SKIPPED (changed since it was copied) $p"; return; fi
  local size; size=$($S du -sh "$p" | cut -f1)
  $S rm -rf --one-file-system -- "$p" && echo "deleted $size $p" || echo "PROBLEM deleting $p"
}
echo 'before:'; df -h / | tail -1
if [ "$($S find $APP/ai-roof-service -type f -size +1M -printf '%P %s\n' | sort)" = "$($S find /var/www/zodo-crm/ai-roof-service -type f -size +1M -printf '%P %s\n' | sort)" ]; then
  remove $APP/ai-roof-service
else echo 'SKIPPED roof files: the Roofing copy is not the same'; fi
for n in github-c8e16c0e85397d1cf264a92afa2ee337f74a2dea-47704537562-1 agent-history-235ca50b agent-ffa32036 \
  calendar-ui-80009c6b23ac05c2bf771ed5400259ec4136b3fd compose-2e929228 lead-detail-9c66917d perf-68cd6616 \
  planora-ui-4cbd2fb8 planora-ui-4d8781a8 planora-ui-7cc63a2d planora-ui-7d75d0dc planora-ui-9a9739ff planora-ui-b0d9b659 planora-ui-eba77759; do remove "$REL/$n"; done
for n in migration-copy sales-agent-live-candidate sales-backups sales-agent-work chandan-latest-review; do remove "$H/$n" copied; done
remove $H/.npm/_cacache; remove $H/.cache/pnpm
$S apt-get clean && echo 'cleared system package downloads'
echo 'after:'; df -h / | tail -1
echo 'versions kept:'; ls $REL
echo 'apps:'; pm2 jlist | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{for(const p of JSON.parse(s))console.log(p.name,p.pm2_env.status,"restarts",p.pm2_env.restart_time)})'
