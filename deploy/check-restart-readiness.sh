#!/usr/bin/env bash
# Read only. Which manager starts each listening program, and why certificate renewal fails.
set -uo pipefail
S="sudo -n"
echo '== who starts each listening program'
$S ss -ltnp | grep -oE ':[0-9]+ .*pid=[0-9]+' | sed -E 's/^:([0-9]+) .*pid=([0-9]+).*/\1 \2/' | sort -un | while read -r port pid; do
  unit=$($S cat /proc/$pid/cgroup 2>/dev/null | sed -E 's#.*/##'); p=$pid; chain=
  for _ in 1 2 3 4 5; do chain="$chain <- $($S cat /proc/$p/comm 2>/dev/null)"; p=$($S awk '/^PPid/{print $2}' /proc/$p/status 2>/dev/null); [ "${p:-1}" -gt 1 ] || break; done
  echo "port $port | $($S readlink /proc/$pid/cwd) | $unit $chain"
done
echo '== app manager start service'; systemctl cat "pm2-$(whoami).service" | grep -E '^(User|Type|ExecStart|After|Restart|PIDFile)='
ls -l "$(command -v pm2)" "$(command -v node)"
echo '== certificates'; $S certbot certificates 2>/dev/null | grep -E 'Certificate Name|Domains|Expiry'
echo '== renewal problem'; systemctl list-timers --all --no-legend 2>/dev/null | grep -i certbot
$S journalctl -u certbot --no-pager -n 40 2>/dev/null | cut -c1-260 | sed -E 's/[[:alnum:]._%+-]+@[[:alnum:].-]+/<email>/g'
$S grep -hE '^(authenticator|installer|webroot_path)' /etc/letsencrypt/renewal/*.conf | sort | uniq -c
echo 'done: nothing was changed'
