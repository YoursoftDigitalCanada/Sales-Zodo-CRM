#!/usr/bin/env bash
# Read only. Shows whether anything on the server still uses the folders proposed for clearing.
set -uo pipefail
S="sudo -n"; APP=/var/www/sales-zodo-crm; ROOF=/var/www/zodo-crm
LIVE=$(basename "$(dirname "$(dirname "$(readlink -f $APP/backend/dist)")")")
LIVE_WEB=$(basename "$(dirname "$(dirname "$(readlink -f $APP/frontend/dist)")")")
echo "live release: $LIVE / $LIVE_WEB"
echo '== previous-release links kept for going back'
$S find $APP/backend $APP/frontend -maxdepth 1 -name '.dist-exchange-*' -type l -printf '%TY-%Tm-%Td %TH:%TM %f -> %l\n' | sort | tail -12
paths=("$APP/ai-roof-service")
for r in "$APP"/.releases/*/; do r=${r%/}; n=$(basename "$r"); [ "$n" = "$LIVE" ] || [ "$n" = "$LIVE_WEB" ] || paths+=("$r"); done
for n in migration-copy sales-agent-live-candidate sales-backups sales-agent-work chandan-latest-review .npm/_cacache .cache/pnpm; do paths+=("$HOME/$n"); done
links=$(mktemp); trap 'rm -f "$links"' EXIT
$S find /var/www /home /etc /opt /usr/local -xdev -type l -not -path '*/node_modules/*' -printf '%p\t%l\n' 2>/dev/null > "$links"
for p in "${paths[@]}"; do
  n=$(basename "$p"); echo; echo "## $p  $($S du -sh "$p" 2>/dev/null | cut -f1)  $($S stat -c '%U %y %F' "$p" 2>/dev/null | cut -c1-60)"
  echo "running programs: $($S bash -c 'for d in /proc/[0-9]*; do { readlink $d/cwd; readlink $d/exe; readlink $d/fd/*; cat $d/maps; tr "\0" "\n" < $d/cmdline; } 2>/dev/null | grep -qF "$1/" && echo -n "$(cat $d/comm 2>/dev/null) "; done' _ "$p" | tr ' ' '\n' | grep -vE '^(bash|sudo)?$' | sort | uniq -c | tr '\n' ' ')"
  echo "settings and schedules: $($S grep -rlF "$n" /etc/nginx /etc/systemd/system /etc/cron.d /etc/cron.daily /etc/crontab /var/spool/cron "$HOME/.pm2/dump.pm2" 2>/dev/null | tr '\n' ' ')"
  echo "app settings or scripts: $($S grep -lF "$n" /var/www/*/.env /var/www/*/backend/.env /var/www/*/shared/.env /var/www/*/*.sh /var/www/*/*.js "$HOME"/*.sh 2>/dev/null | tr '\n' ' ')"
  echo "links into it: $(awk -F'\t' -v p="$p" 'index($2,p)==1 && index($1,p)!=1 {print $1}' "$links" | head -5 | tr '\n' ' ')"
done
echo; echo '== what the work copies hold'
for n in migration-copy sales-agent-live-candidate sales-backups sales-agent-work chandan-latest-review; do echo "-- $n"; $S du -hd2 "$HOME/$n" 2>/dev/null | sort -rh | head -14; done
echo; echo '== Sales roof files compared with the Roofing copy (differences only)'
nice -n 19 ionice -c3 diff -rq "$APP/ai-roof-service" "$ROOF/ai-roof-service" 2>&1 | head -30; echo "compare finished: ${PIPESTATUS[0]} (0 means identical)"
echo 'done: nothing was changed'
