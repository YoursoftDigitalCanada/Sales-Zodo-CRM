#!/usr/bin/env bash
# Shows what uses the server's disk. Read only: it lists sizes and paths, changes nothing and reads no file contents.
set -uo pipefail
S=""; sudo -n true 2>/dev/null && S="sudo -n"
echo "admin rights: ${S:-no}"
top() { # title, count, paths...
  local title=$1 count=$2; shift 2
  printf '\n== %s\n' "$title"
  $S du -xhd1 "$@" 2>/dev/null | sort -rh | head -n "$count"
}
echo '== space and file count'; df -h /; df -i / | tail -1
echo '== memory'; free -h | head -3
top 'whole server' 18 /
top '/var' 14 /var
top '/var/www' 25 /var/www
top '/var/lib' 14 /var/lib
top '/home' 8 /home
top 'home folder' 25 "$HOME"
top 'home .cache' 12 "$HOME/.cache"
top 'home .local/share' 8 "$HOME/.local/share"
for app in /var/www/*/; do top "app ${app}" 12 "$app"; done
for dir in $($S find /var/www -maxdepth 4 -type d \( -name '.releases' -o -name 'releases' -o -name 'backups' -o -name '.dist-exchange*' \) -not -path '*/node_modules/*' 2>/dev/null | head -40); do
  top "releases or copies in ${dir}" 14 "$dir"
  $S ls -ldt --time-style=long-iso "$dir"/*/ 2>/dev/null | awk '{print $6, $8}' | head -14
done
printf '\n== which release each app uses now\n'
for link in /var/www/*/current /var/www/*/app /var/www/*/backend/dist /var/www/*/frontend/dist; do [ -L "$link" ] && echo "$link -> $(readlink -f "$link")"; done
printf '\n== logs\n'
$S du -sh /var/log /var/log/journal "$HOME/.pm2/logs" /root/.pm2/logs 2>/dev/null
$S find /var/log "$HOME/.pm2/logs" -type f -size +20M -printf '%s %TY-%Tm-%Td %p\n' 2>/dev/null | sort -rn | head -15
printf '\n== swap files\n'; swapon --show 2>/dev/null
printf '\n== package caches\n'
$S du -sh /var/cache/apt /var/lib/snapd /var/lib/docker /tmp /var/tmp "$HOME/.npm" "$HOME/.cache/ms-playwright" "$HOME/.local/share/pnpm" 2>/dev/null
command -v docker >/dev/null && $S docker system df 2>/dev/null
printf '\n== databases\n'
$S du -sh /var/lib/postgresql /var/lib/mysql /var/lib/redis 2>/dev/null
$S -u postgres psql -Atc "select pg_size_pretty(pg_database_size(datname)), datname from pg_database order by pg_database_size(datname) desc" 2>/dev/null | head -15
printf '\n== files over 100 MB\n'
$S find / -xdev -type f -size +100M -printf '%s %TY-%Tm-%Td %p\n' 2>/dev/null | sort -rn | head -40 | awk '{printf "%6.0f MB  %s  %s\n", $1/1048576, $2, $3}'
printf '\n== deleted files still held open\n'
$S lsof -nP +L1 2>/dev/null | awk 'NR>1 && $7 ~ /^[0-9]+$/ && $7>52428800 {print $1, $7}' | sort | uniq | head
echo; echo 'done: nothing was changed'
