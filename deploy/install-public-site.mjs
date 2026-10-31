import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, readdirSync, existsSync, writeFileSync, renameSync, rmSync, copyFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { publicRoutes } from "../corporate-site/public-routes.mjs";

export function serverBlocks(source) {
  const tokens = [...source.matchAll(/#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[{};]|[^\s{};"'#]+/g)]
    .filter((match) => !match[0].startsWith("#"));
  const blocks = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    if (tokens[i][0] !== "server" || tokens[i + 1][0] !== "{") continue;
    let depth = 1;
    let end = i + 2;
    for (; end < tokens.length && depth; end++) {
      if (tokens[end][0] === "{") depth++;
      if (tokens[end][0] === "}") depth--;
    }
    if (depth) throw new Error("Unbalanced nginx server block");
    const start = tokens[i].index;
    const closing = tokens[end - 1].index;
    const directives = tokens.slice(i + 2, end - 1).map((token) => token[0]).join(" ");
    blocks.push({ start, closing, directives });
    i = end - 1;
  }
  return blocks;
}

export function addPublicInclude(source, includePath) {
  let result = source;
  let matched = 0;
  for (const block of serverBlocks(source).reverse()) {
    if (!/\bserver_name\s+[^;]*\bsales\.zodo\.ca(?=\s|;)/.test(block.directives)) continue;
    if (!/\blisten\s+(?:[^\s;]+:)?443(?:\s|;)/.test(block.directives)) continue;
    if (/\bserver_name\s+[^;]*\b(?:roofing|www)\.zodo\.ca(?=\s|;)/.test(block.directives)) throw new Error("Sales shares a server block with another product; refusing to modify it");
    matched++;
    if (block.directives.includes(includePath)) continue;
    result = result.slice(0, block.closing) + `\n    include ${includePath};\n` + result.slice(block.closing);
  }
  return { source: result, matched };
}

export function renderPublicLocations(publicDir) {
  if (!/^\/var\/www\/sales-zodo-public-releases\/[a-f0-9]{40}$/.test(publicDir)) throw new Error("Invalid public release directory");
  const types = { ".html": "text/html", ".xml": "application/xml", ".txt": "text/plain", ".png": "image/png", ".ico": "image/x-icon" };
  const routes = [...publicRoutes].map(([route, relative]) => `location = ${route} {\n    root ${publicDir};\n    try_files /${relative} =404;\n    ${route === "/rss.xml" ? "types {};\n    " : ""}default_type ${route === "/rss.xml" ? "application/rss+xml" : types[path.extname(relative)]};\n    expires -1;\n}`);
  return `# Generated Sales marketing routes. All other locations remain unchanged.\n${routes.join("\n")}\nlocation ^~ /zodo-site/assets/ {\n    alias ${publicDir}/assets/;\n    expires 1h;\n}\n`;
}

function install(publicDir) {
  const includePath = "/etc/nginx/snippets/sales-zodo-public.conf";
  const originals = new Map();
  const changes = new Map();
  let matched = 0;
  const paths = new Set();
  for (const directory of ["/etc/nginx/sites-enabled", "/etc/nginx/conf.d"]) {
    if (!existsSync(directory)) continue;
    for (const file of readdirSync(directory)) paths.add(realpathSync(path.join(directory, file)));
  }
  for (const file of paths) {
    const source = readFileSync(file, "utf8");
    const updated = addPublicInclude(source, includePath);
    matched += updated.matched;
    if (updated.source !== source) changes.set(file, updated.source);
  }
  if (!matched) throw new Error("Could not find a dedicated HTTPS Sales nginx server");
  const snippet = renderPublicLocations(publicDir);
  const previousSnippet = existsSync(includePath) ? readFileSync(includePath, "utf8") : null;
  const backupDir = `/var/backups/sales-zodo-public/${path.basename(publicDir)}`;
  mkdirSync(backupDir, { recursive: true });
  mkdirSync(path.dirname(includePath), { recursive: true });
  if (previousSnippet !== null) copyFileSync(includePath, path.join(backupDir, "previous-public.conf"));
  const atomicWrite = (file, contents) => { writeFileSync(`${file}.public-tmp`, contents); renameSync(`${file}.public-tmp`, file); };
  try {
    for (const [file, source] of changes) {
      originals.set(file, readFileSync(file, "utf8"));
      copyFileSync(file, path.join(backupDir, path.basename(file)));
      atomicWrite(file, source);
    }
    atomicWrite(includePath, snippet);
    execFileSync("nginx", ["-t"], { stdio: "inherit" });
    execFileSync("systemctl", ["reload", "nginx"], { stdio: "inherit" });
  } catch (error) {
    for (const [file, source] of originals) atomicWrite(file, source);
    if (previousSnippet !== null) atomicWrite(includePath, previousSnippet);
    else rmSync(includePath, { force: true });
    execFileSync("nginx", ["-t"], { stdio: "inherit" });
    execFileSync("systemctl", ["reload", "nginx"], { stdio: "inherit" });
    throw error;
  }
  console.log(`Published public pages only to ${matched} Sales HTTPS server(s); CRM and API locations unchanged.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) install(process.argv[2]);
