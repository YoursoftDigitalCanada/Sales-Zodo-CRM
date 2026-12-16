// Adds a location that passes live call audio (websocket) to the calling app, in the agent-api https server only.
const fs = require('fs');
const file = process.argv[2];
let text = fs.readFileSync(file, 'utf8');
if (/location \/ws\//.test(text)) { console.log('live audio was already passed through'); process.exit(0); }
const blocks = [];
for (const m of text.matchAll(/^[ \t]*server\s*\{/gm)) {
  let depth = 0, i = text.indexOf('{', m.index);
  for (; i < text.length; i++) { if (text[i] === '{') depth++; else if (text[i] === '}' && --depth === 0) break; }
  blocks.push([m.index, i + 1]);
}
const target = blocks.filter(([a, b]) => { const t = text.slice(a, b); return /server_name[^;]*\bagent-api\.zodo\.ca/.test(t) && /listen[^;]*443/.test(t) && /proxy_pass http:\/\/127\.0\.0\.1:4100;/.test(t); });
if (target.length !== 1) { console.error('could not find exactly one agent-api https server'); process.exit(1); }
const [a, b] = target[0];
const at = text.slice(a, b).search(/^[ \t]*location \/ \{/m);
if (at < 0) { console.error('no main location found'); process.exit(1); }
const add = `    location /ws/ {
        proxy_pass http://127.0.0.1:4100;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }

`;
fs.writeFileSync(file, text.slice(0, a + at) + add + text.slice(a + at));
console.log('live audio is now passed through');
