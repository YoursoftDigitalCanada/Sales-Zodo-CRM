# Read-only look at what fills the Sales VPS disk. Changes nothing.
section() { printf '\n===== %s =====\n' "$1"; }

section "running apps (pm2)"
pm2 jlist 2>/dev/null | python3 -c 'import json,sys
for p in json.load(sys.stdin):
    e=p.get("pm2_env",{}); print(p["name"], e.get("status"), e.get("pm_cwd"), e.get("pm_exec_path"))' 2>/dev/null || pm2 ls 2>/dev/null

section "other services and ports"
systemctl list-units --type=service --state=running --no-pager --no-legend 2>/dev/null | awk '{print $1}' | grep -v -E '^(systemd|dbus|cron|ssh|getty|polkit|rsyslog|udisks|unattended|user@|networkd|multipathd|ModemManager|snapd)' | head -40
ss -ltnp 2>/dev/null | awk 'NR>1 {print $4, $6}' | head -40

section "nginx sites -> folders"
grep -rhoE '^\s*(server_name|root|proxy_pass)\s+[^;]+' /etc/nginx/sites-enabled/ 2>/dev/null | sed 's/^\s*//' | head -60

section "sales-zodo-crm live links and releases"
ls -la /var/www/sales-zodo-crm | grep -- '->'
ls -la --time-style=long-iso /var/www/sales-zodo-crm/.releases 2>/dev/null
du -sh /var/www/sales-zodo-crm/.releases/* 2>/dev/null

section "talentconnectors"
ls -la --time-style=long-iso /var/www/talentconnectors /var/www/talentconnectors/releases 2>/dev/null | head -40
du -sh /var/www/talentconnectors/releases/* 2>/dev/null | head -30

section "zodo-crm (second copy)"
ls -la --time-style=long-iso /var/www/zodo-crm | head -40
git -C /var/www/zodo-crm log -1 --format='%h %ci %s' 2>/dev/null

section "ai-roof-service contents"
du -sh /var/www/sales-zodo-crm/ai-roof-service/* /var/www/sales-zodo-crm/ai-roof-service/.[!.]* 2>/dev/null | sort -rh | head -12
du -sh /var/www/zodo-crm/ai-roof-service/* /var/www/zodo-crm/ai-roof-service/.[!.]* 2>/dev/null | sort -rh | head -12

section "outside /var/www"
du -xsh /home/zodo/.npm /home/zodo/.cache /home/zodo/.cache/* /home/zodo/.pm2/logs /var/log /var/log/journal /tmp /root 2>/dev/null
du -xh -d 1 /home/zodo 2>/dev/null | sort -rh | head -15
ls -la --time-style=long-iso /home/zodo/*.sql* /home/zodo/*.tar* /home/zodo/*.zip /home/zodo/backup* 2>/dev/null | head -20
find / -xdev -type f -size +300M -printf '%s\t%p\n' 2>/dev/null | sort -rn | head -20 | awk -F'\t' '{printf "%.1fG\t%s\n", $1/1073741824, $2}'

section "disk"
df -h /
