#!/usr/bin/env bash
# Read only. Will every app return after a server restart, and why does the Sales API restart?
set -uo pipefail
S="sudo -n"
clean() { sed -E 's/[[:alnum:]._%+-]+@[[:alnum:].-]+/<email>/g; s#(postgres(ql)?|redis|https?)://[^ "]+#<address>#g; s/\+?[0-9]{10,}/<number>/g; s/(eyJ|sk-|Bearer )[A-Za-z0-9._-]+/<secret>/g' | cut -c1-220; }
echo '== machine'; uptime; nproc; free -h; systemd-detect-virt; cat /sys/class/dmi/id/sys_vendor /sys/class/dmi/id/product_name 2>/dev/null
echo '== starts by itself after a restart'
for u in $(systemctl list-unit-files --no-legend 2>/dev/null | awk '{print $1}' | grep -E '^(pm2|nginx|postgresql|redis|minio|docker|csf|lfd|cron|ssh)[^ ]*\.service$'); do echo "$u $(systemctl is-enabled $u 2>/dev/null) $(systemctl is-active $u 2>/dev/null)"; done
echo '== failed services'; systemctl --failed --no-legend
echo '== swap and disks at start'; grep -vE '^#|^$' /etc/fstab | awk '{print $2,$3,$4}'
echo '== earlier server starts'; last -x reboot 2>/dev/null | head -5
echo '== web server settings valid'; $S nginx -t 2>&1 | tail -2
echo '== listening ports and their services'; $S ss -ltnp | awk 'NR>1{print $4,$6}' | sed -E 's/pid=[0-9]+,fd=[0-9]+//g' | sort -u
echo '== saved app list compared with running apps'; ls -l --time-style=long-iso ~/.pm2/dump.pm2 | awk '{print $6,$7}'
pm2 jlist > /dev/null; node - <<'N'
const fs=require('fs'),cp=require('child_process'),os=require('os');
const run=JSON.parse(cp.execSync('pm2 jlist',{maxBuffer:1e8}));const saved=JSON.parse(fs.readFileSync(os.homedir()+'/.pm2/dump.pm2'));
for(const p of run){const e=p.pm2_env,m=saved.filter(s=>s.name===p.name&&s.pm_exec_path===e.pm_exec_path&&s.pm_cwd===e.pm_cwd);
 console.log(p.name,'|',e.status,'| saved:',m.length?m.map(s=>s.status).join(','):'NO','| restarts',e.restart_time,'unstable',e.unstable_restarts,'| created',new Date(e.created_at).toISOString(),'| last start',new Date(e.pm_uptime).toISOString(),'| exit code',e.exit_code,'| memory MB',Math.round(p.monit.memory/1048576),'| limit',e.max_memory_restart||'none','| watch',!!e.watch,'| cron',e.cron_restart||'none')}
for(const s of saved) if(!run.some(p=>p.name===s.name)) console.log('saved but not present:',s.name);
N
echo '== Sales API restarts recorded by the app manager, by day'
grep -hE 'App \[sales-zodo-crm-api' ~/.pm2/pm2.log* 2>/dev/null | grep -E 'exited with code' | sed -E 's/^([0-9-]{10}).*(exited with code.*)$/\1 \2/' | sort | uniq -c | tail -25
echo '== last 12 events'; grep -hE 'sales-zodo-crm-api' ~/.pm2/pm2.log 2>/dev/null | tail -12 | clean
echo '== killed for lack of memory'; $S journalctl -k --no-pager 2>/dev/null | grep -iE 'out of memory|oom-kill' | tail -8 | cut -c1-200
echo '== most common Sales API errors'
for f in $(node -e 'const r=JSON.parse(require("child_process").execSync("pm2 jlist",{maxBuffer:1e8})).find(p=>p.name==="sales-zodo-crm-api");console.log(r.pm2_env.pm_err_log_path)'); do ls -l --time-style=long-iso "$f" | awk '{print $5,$6,$7}'; tail -n 8000 "$f" | grep -E 'Error|error:|FATAL|EADDR|Cannot find|heap' | clean | sed -E 's/[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9:.,Z]+//g' | sort | uniq -c | sort -rn | head -15; echo '-- newest lines'; tail -n 25 "$f" | clean; done
echo 'done: nothing was changed'
