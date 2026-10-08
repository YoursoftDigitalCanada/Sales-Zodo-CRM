#!/usr/bin/env python3
"""Publish only ZODO frontend/public files and narrow legal routing, with rollback.

Run from the exact staged source archive; backend, database, uploads and live
checkout/environment/dependencies are never changed. Backups stay outside webroots.
"""
import argparse
from contextlib import ExitStack
from dataclasses import dataclass, replace
import fcntl
import fnmatch
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import tempfile
import time
from urllib.parse import quote, unquote, urlsplit

BACKUP_ROOT = Path('/var/backups/zodo-privacy')
NGINX_ROOT = Path('/etc/nginx')
PROFILES = {
    'roofing': {'app': '/var/www/zodo-crm', 'host': 'roofing.zodo.ca',
                'locks': ['/tmp/zodo-roofing-deploy.lock'],
                'api': 'https://api.zodo.ca'},
    'sales': {'app': '/var/www/sales-zodo-crm', 'host': 'sales.zodo.ca',
              'locks': ['/run/lock/sales-zodo-crm-deploy.lock', '/run/lock/sales-zodo-public.lock'],
              'api': 'https://salesapi.zodo.ca'},
}
POLICIES = ('privacy-policy', 'cookie-policy', 'accessibility')
EMAIL = b'privacy@yoursoftdigital.ca'
COMPANY = b'Yoursoft Digital Inc.'
LOCKS = ['/run/lock/zodo-privacy-nginx.lock', '/tmp/zodo-roofing-deploy.lock',
         '/run/lock/sales-zodo-crm-deploy.lock', '/run/lock/sales-zodo-public.lock']


def require(value, message):
    if not value:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def overlaps(a, b):
    return a == b or a in b.parents or b in a.parents


@dataclass
class Directive:
    words: list
    children: list
    path: str
    start: int
    opening: int
    end: int


def parse_config(source, path='fixture'):
    pattern = re.compile(r'''\s+|\#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[{};]|(?:\$\{\w+\}|\\.|[^\s{};#"'\\])+''')
    tokens, offset = [], 0
    while offset < len(source):
        match = pattern.match(source, offset)
        require(match is not None, 'Unparseable Nginx configuration')
        raw = match.group()
        offset = match.end()
        if raw.isspace() or raw.startswith('#'):
            continue
        quoted = raw.startswith(('"', "'"))
        tokens.append((shlex.split(raw)[0] if quoted else raw,
                       not quoted and raw in '{};', match.start(), match.end()))
    cursor = 0

    def parse(nested=False):
        nonlocal cursor
        nodes, words, start = [], [], None
        while cursor < len(tokens):
            value, structural, begin, end = tokens[cursor]
            cursor += 1
            if structural and value == '}':
                require(nested and not words, 'Malformed Nginx block')
                return nodes, end
            if start is None:
                start = begin
            if structural and value == ';':
                require(words, 'Empty Nginx directive')
                nodes.append(Directive(words, [], path, start, -1, end))
                words, start = [], None
            elif structural and value == '{':
                require(words, 'Unnamed Nginx block')
                children, closing = parse(True)
                nodes.append(Directive(words, children, path, start, begin, closing))
                words, start = [], None
            else:
                words.append(value)
        require(not nested and not words, 'Incomplete Nginx block')
        return nodes, len(source)

    return parse()[0]


def nginx_tree(dump):
    pieces = re.split(r'(?m)^# configuration file ([^\n]+):\n', dump)
    require(len(pieces) > 1, 'Nginx configuration dump has no source paths')
    sources = {}
    for index in range(1, len(pieces), 2):
        name, framed = pieces[index], pieces[index + 1]
        actual = Path(name).read_text()
        require(framed in {actual, actual + '\n', actual + '\n\n'},
                'Nginx file changed after configuration dump')
        sources[name] = actual
    parsed = {name: parse_config(contents, name) for name, contents in sources.items()}
    prefix = str(Path(pieces[1]).parent)

    def expand(nodes, chain):
        result = []
        for node in nodes:
            if node.words[0] == 'include':
                require(len(node.words) == 2 and '$' not in node.words[1], 'Dynamic include is unsupported')
                pattern = node.words[1] if node.words[1].startswith('/') else prefix + '/' + node.words[1]
                matches = sorted(name for name in parsed if fnmatch.fnmatchcase(name, pattern))
                require(matches or any(c in pattern for c in '*?['), 'Missing included Nginx source')
                for name in matches:
                    require(name not in chain, 'Recursive Nginx include')
                    result.extend(expand(parsed[name], chain + [name]))
            else:
                result.append(replace(node, children=expand(node.children, chain)))
        return result

    return expand(parsed[pieces[1]], [pieces[1]]), sources


def flatten(nodes):
    for node in nodes:
        yield node
        yield from flatten(node.children)


def servers(tree):
    return [node for node in flatten(tree) if node.words == ['server']]


def names(server):
    return [word for node in server.children if node.words[0] == 'server_name' for word in node.words[1:]]


def select_server(tree, host):
    allowed = {'zodo.ca', 'www.zodo.ca'} if host == 'zodo.ca' else {host}
    candidates = [server for server in servers(tree) if host in names(server) and any(
        node.words[0] == 'listen' and 'ssl' in node.words and any(
            re.fullmatch(r'(?:.*:)?443', word) for word in node.words[1:]) for node in server.children)]
    require(len(candidates) == 1, 'Expected one dedicated HTTPS server for ' + host)
    server = candidates[0]
    require(set(names(server)) <= allowed, 'HTTPS server shares unrelated hostnames: ' + host)
    return server


def document_root(tree, host, expected=None):
    server = select_server(tree, host)
    roots = [node.words for node in server.children if node.words[0] == 'root']
    require(len(roots) == 1 and len(roots[0]) == 2, 'Expected one server-level document root for ' + host)
    literal = Path(roots[0][1])
    require(literal.is_absolute() and '$' not in str(literal), 'Unsafe document root')
    if expected:
        require(literal == Path(expected), 'Unexpected frontend document root: ' + str(literal))
    actual = literal.resolve(strict=True)
    require(actual.is_dir() and actual.is_relative_to('/var/www') and len(actual.parts) >= 4,
            'Document root is outside the permitted web directory')
    require(not any(part in {'backend', 'uploads', 'node_modules', '.git'} for part in actual.parts),
            'Protected application path cannot be published')
    if expected and actual != literal:
        release_parent = Path(str(Path(expected).parents[1]) + '-releases')
        require(actual.is_relative_to(release_parent), 'Frontend symlink leaves its application release area')
    safe_file(actual, 'index.html')
    require((actual / 'index.html').is_file(), 'Existing frontend index required')
    owned_names = {'zodo.ca', 'www.zodo.ca'} if host == 'zodo.ca' else {host}
    for other in servers(tree):
        if set(names(other)) and set(names(other)) <= owned_names:
            continue
        for node in flatten(other.children):
            if node.words[0] not in {'root', 'alias'}:
                continue
            require(len(node.words) == 2 and node.words[1].startswith('/') and '$' not in node.words[1],
                    'Cannot establish isolation from a dynamic server root')
            require(not overlaps(actual, Path(node.words[1]).resolve()), 'Document root shared with another host')
    return actual, server


def safe_file(root, relative):
    relative = Path(relative)
    require(not relative.is_absolute() and '..' not in relative.parts and relative.parts,
            'Unsafe artifact path')
    target = root / relative
    require(target.resolve().is_relative_to(root), 'Artifact escapes destination')
    for candidate in [target, *target.parents]:
        if candidate == root:
            break
        require(not candidate.is_symlink(), 'Symlink inside publication destination')
    require(not target.exists() or target.is_file(), 'Publication target is not a regular file')
    return target


def config_file(path):
    resolved = Path(path).resolve(strict=True)
    require(resolved.is_relative_to(NGINX_ROOT) and resolved.is_file(), 'Nginx file is outside its configuration tree')
    return resolved


class ResourceLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'script' and attrs.get('src'):
            self.links.append(attrs['src'])
        if tag == 'link' and any(value in attrs.get('rel', '').split() for value in ('stylesheet', 'modulepreload', 'icon')):
            if attrs.get('href'):
                self.links.append(attrs['href'])


def artifact_files(directory):
    directory = directory.resolve(strict=True)
    files = {}
    for file in sorted(directory.rglob('*')):
        require(not file.is_symlink(), 'Symlink in built artifact')
        if file.is_dir():
            continue
        require(file.is_file(), 'Nonregular artifact')
        relative = file.relative_to(directory).as_posix()
        require(not any(part.startswith('.') for part in Path(relative).parts), 'Hidden file in built artifact')
        files[relative] = file.read_bytes()
    require('index.html' in files and len(files) < 10000 and sum(map(len, files.values())) < 1_000_000_000,
            'Missing or oversized static artifact')
    return files


def validate_artifacts(source, product):
    frontend = artifact_files(source / 'frontend/dist')
    public = artifact_files(source / 'corporate-site/dist')
    require({'legal/privacy-controls.js', 'legal/legal.css'} <= frontend.keys(), 'Frontend consent assets missing')
    require(b'/legal/privacy-controls.js' in frontend['index.html'], 'Frontend entry is missing consent controls')
    scripts = b'\n'.join(content for name, content in frontend.items() if name.endswith('.js'))
    require(EMAIL in scripts and COMPANY in scripts, 'Frontend policy identity missing from built JavaScript')
    require(PROFILES[product]['api'].encode() in scripts, 'Expected production API missing from frontend bundle')
    for policy in POLICIES:
        require(policy.encode() in scripts, 'Frontend legal route missing from bundle')
        html = public.get(policy + '/index.html', b'')
        require(EMAIL in html and COMPANY in html and b'privacy-controls.js' in html,
                'Public policy or consent controls missing: ' + policy)
    require({'assets/zodo-legal/privacy-controls.js', 'assets/zodo-legal/legal.css'} <= public.keys(),
            'Public consent assets missing')
    return frontend, public


def legal_location(server):
    matches = [node for node in server.children if node.words[0] == 'location' and '/legal/' in node.words[1:]]
    if matches:
        require(len(matches) == 1, 'Multiple existing /legal/ locations')
        node = matches[0]
        require(node.words == ['location', '^~', '/legal/'], 'Existing legal routing needs manual review')
        directives = [child.words for child in node.children]
        require(['try_files', '$uri', '=404'] in directives, 'Existing legal assets can fall back to HTML')
        require(['expires', '-1'] in directives or any(words[:2] == ['add_header', 'Cache-Control'] and
                'no-cache' in ' '.join(words[2:]) for words in directives), 'Existing legal assets are not revalidated')
        require(not any(words[0] in {'proxy_pass', 'alias', 'root', 'rewrite'} for words in directives),
                'Existing legal route changes the frontend destination')
        return ''
    return '\n    # zodo-privacy-release-assets: retain inherited security headers.\n    location ^~ /legal/ {\n        expires -1;\n        try_files $uri =404;\n    }\n'


def patch_route_map(source):
    marker = '# zodo-privacy-release-routes-v1'
    if marker in source:
        require('~^/(?:privacy-policy|cookie-policy|accessibility)/?$ 1;' in source and
                '~^/legal(?:/|$) 1;' in source, 'Existing managed legal route marker has unexpected rules')
        return source
    maps = parse_config(source)
    matches = [node for node in maps if node.words in (
        ['map', '$uri', '$zodo_known_route'], ['map', '$uri', '$zodo_shared_known_route'])]
    require(len(matches) == 1, 'Expected one supported ZODO URI route map')
    if matches[0].words[-1] == '$zodo_shared_known_route':
        composed = [node for node in maps if node.words ==
                    ['map', '$zodo_shared_known_route:$host:$uri', '$zodo_known_route']]
        require(len(composed) == 1 and any(child.words == ['~^1:', '1'] for child in composed[0].children),
                'Shared ZODO routes must feed the host-aware route map')
    start = matches[0].opening + 1
    insert = '\n    ' + marker + '\n    ~^/(?:privacy-policy|cookie-policy|accessibility)/?$ 1;\n    ~^/legal(?:/|$) 1;\n'
    return source[:start] + insert + source[start:]


def prepare_plan(source, product, release_id, dump):
    tree, sources = nginx_tree(dump)
    profile = PROFILES[product]
    frontend, public = validate_artifacts(source, product)
    front_root, server = document_root(tree, profile['host'], profile['app'] + '/frontend/dist')
    changes, checks, modified_configs = {}, {}, set()

    def add_files(root, files):
        require(not overlaps(root, source), 'Source overlaps publication destination')
        for relative, contents in files.items():
            changes[safe_file(root, relative)] = contents

    def add_check(host, route, contents):
        checks[host + route] = {'host': host, 'route': route, 'sha256': sha(contents)}

    def check_resources(host, html, files, prefix=''):
        parser = ResourceLinks()
        parser.feed(html.decode())
        for url in parser.links:
            parsed = urlsplit(url)
            if parsed.netloc or parsed.scheme:
                continue
            require(parsed.path.startswith('/'), 'Expected absolute static resource URL')
            relative = unquote(parsed.path).removeprefix(prefix).lstrip('/')
            require(relative in files, 'Page resource is missing: ' + parsed.path)
            add_check(host, url, files[relative])

    add_files(front_root, frontend)
    for route in ('/login', '/signup'):
        add_check(profile['host'], route, frontend['index.html'])
    check_resources(profile['host'], frontend['index.html'], frontend)
    # Verify every compiled JS/CSS chunk, including lazy policy pages, over HTTPS.
    for relative, contents in frontend.items():
        if relative.endswith(('.js', '.css')) and relative.startswith(('assets/', 'legal/')):
            add_check(profile['host'], '/' + relative, contents)

    server_additions = [(server, legal_location(server))]
    if product == 'roofing':
        public_root, corporate_server = document_root(tree, 'zodo.ca')
        require(not overlaps(front_root, public_root), 'Corporate and Roofing destinations overlap')
        add_files(public_root, public)
        for host in ('zodo.ca', 'www.zodo.ca'):
            require(host in names(corporate_server), 'Corporate HTTPS vhost must include ' + host)
            for route in ('/', *('/' + policy for policy in POLICIES)):
                contents = public['index.html' if route == '/' else route.lstrip('/') + '/index.html']
                add_check(host, route, contents)
                check_resources(host, contents, public)
        for policy in POLICIES:
            add_check(profile['host'], '/' + policy, frontend['index.html'])
        route_source = (source / 'deployment/nginx/zodo-spa-routes.conf').read_text()
        require(all(value in route_source for value in ('cookie-policy', 'accessibility', 'legal')),
                'Staged route source lacks the reviewed privacy routes')
        route_file = config_file(NGINX_ROOT / 'conf.d/zodo-spa-routes.conf')
        changes[route_file] = patch_route_map(route_file.read_text()).encode()
        modified_configs.add(route_file)
    else:
        # A unique versioned public destination avoids mutating an earlier release.
        version = hashlib.sha256(release_id.encode()).hexdigest()[:40]
        public_root = Path('/var/www/sales-zodo-public-releases') / version
        require(public_root.parent.resolve() == public_root.parent and not public_root.is_symlink(),
                'Public release directory must not traverse symlinks')
        require(not public_root.exists(), 'Public release path already exists; use a new release ID')
        add_files(public_root, public)
        snippet = NGINX_ROOT / 'snippets/sales-zodo-public.conf'
        require(not snippet.is_symlink(), 'Public routing snippet cannot be a symlink')
        renderer = source / 'deploy/install-public-site.mjs'
        render_node = str(Path(PROFILES['sales']['app']) / '.runtime/node-v22.23.3-linux-x64/bin/node')
        rendered = subprocess.run([render_node, '--input-type=module', '-e',
            'const m=await import(process.argv[1]);process.stdout.write(m.renderPublicLocations(process.argv[2]));',
            renderer.as_uri(), str(public_root)], check=True, capture_output=True).stdout
        require(all(('/' + policy).encode() in rendered for policy in POLICIES), 'Sales public route map lacks legal routes')
        changes[snippet] = rendered
        modified_configs.add(snippet)
        raw = sources[server.path][server.start:server.end]
        if not re.search(r'\binclude\s+/etc/nginx/snippets/sales-zodo-public\.conf\s*;', raw):
            server_additions.append((server, '\n    include /etc/nginx/snippets/sales-zodo-public.conf;\n'))
        for route in ('/', *('/' + policy for policy in POLICIES)):
            contents = public['index.html' if route == '/' else route.lstrip('/') + '/index.html']
            add_check(profile['host'], route, contents)
            check_resources(profile['host'], contents, public, '/zodo-site')

    # Insert only the dedicated legal location/public include; preserve every other byte.
    by_file = {}
    for selected, addition in server_additions:
        if addition:
            by_file.setdefault(selected.path, {}).setdefault(selected.end - 1, '')
            by_file[selected.path][selected.end - 1] += addition
    for name, offsets in by_file.items():
        contents = sources[name]
        for offset in sorted(offsets, reverse=True):
            contents = contents[:offset] + offsets[offset] + contents[offset:]
        path = config_file(name)
        require(path.read_text() == sources[name], 'Nginx source changed during inspection')
        changes[path] = contents.encode()
        modified_configs.add(path)
    return changes, list(checks.values()), modified_configs, [front_root, public_root]


def atomic_write(path, data, record=None):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o755)
    descriptor, temporary = tempfile.mkstemp(prefix='.privacy-release-', dir=path.parent)
    try:
        with os.fdopen(descriptor, 'wb') as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
            os.fchmod(stream.fileno(), record['mode'] if record and record.get('old') else 0o644)
            if record and record.get('old') and os.geteuid() == 0:
                os.fchown(stream.fileno(), record['uid'], record['gid'])
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def safe_manifest_target(path, roots, configs):
    if path in configs:
        require(not path.is_symlink() and path.resolve().is_relative_to(NGINX_ROOT), 'Unsafe configuration target')
        require(not path.exists() or path.is_file(), 'Nonregular Nginx target')
        return path
    matches = [root for root in roots if path.is_relative_to(root)]
    require(len(matches) == 1, 'File does not belong to one publication root')
    return safe_file(matches[0], path.relative_to(matches[0]))


def write_order(path):
    # Every asset precedes every HTML page; root index files are last.
    return (path.suffix == '.html', path.name == 'index.html', str(path))


def create_backup(changes, backup, roots, configs, checks, product, release_id):
    require(not backup.exists(), 'Backup already exists; use a new release ID')
    require(not any(overlaps(backup, root) for root in roots), 'Backup overlaps public files')
    records = []
    for path, contents in sorted(changes.items(), key=lambda item: str(item[0])):
        safe_manifest_target(path, roots, configs)
        record = {'path': str(path), 'new': sha(contents), 'old': None}
        if path.exists():
            stat = path.stat()
            record.update(old=sha(path.read_bytes()), mode=stat.st_mode & 0o7777, uid=stat.st_uid, gid=stat.st_gid)
        records.append(record)
    backup.mkdir(parents=True, mode=0o700)
    os.chmod(backup, 0o700)
    (backup / 'files').mkdir(mode=0o700)
    for index, record in enumerate(records):
        if record['old'] is not None:
            data = Path(record['path']).read_bytes()
            require(sha(data) == record['old'], 'Live file changed during backup')
            old = backup / 'files' / str(index)
            old.write_bytes(data)
            os.chmod(old, 0o600)
            require(sha(old.read_bytes()) == record['old'], 'Backup verification failed')
    # Retain this reviewed implementation for deliberate recovery after staging is removed.
    shutil.copyfile(Path(__file__), backup / 'publish-privacy.py')
    os.chmod(backup / 'publish-privacy.py', 0o600)
    manifest = {'version': 1, 'product': product, 'release_id': release_id, 'status': 'prepared',
                'roots': [str(root) for root in roots], 'configs': [str(path) for path in sorted(configs)],
                'records': records, 'checks': checks}
    atomic_write(backup / 'manifest.json', json.dumps(manifest, indent=2).encode())
    return manifest


def reload_nginx():
    subprocess.run(['nginx', '-t'], check=True, capture_output=True)
    subprocess.run(['systemctl', 'reload', 'nginx'], check=True, capture_output=True)


def verify_https(checks, local=True):
    # systemctl reload returns before every old Nginx worker has exited. Keep
    # checking exact content for a short bounded readiness window per resource.
    for check in checks:
        host, route = check['host'], check['route']
        require(host in {'zodo.ca', 'www.zodo.ca', 'roofing.zodo.ca', 'sales.zodo.ca'}, 'Invalid verification host')
        require(route.startswith('/') and not route.startswith('//'), 'Invalid verification path')
        requested = urlsplit(route)
        deadline = time.monotonic() + 8.0
        status_label = 'transport-error'
        verified = False
        for attempt in range(9):
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                break
            request_budget = min(3.0, remaining)
            arguments = ['curl', '--silent', '--show-error', '--fail', '--compressed', '--noproxy', '*',
                         '--proto', '=https', '--connect-timeout', str(min(2.0, request_budget)),
                         '--max-time', str(request_budget), '-H', 'Cache-Control: no-cache',
                         '--location', '--max-redirs', '2', '--proto-redir', '=https',
                         '--write-out', '\n%{http_code}\n%{url_effective}']
            if local:
                arguments += ['--resolve', host + ':443:127.0.0.1']
            arguments.append('https://' + host + quote(route, safe='/?=&%'))
            try:
                result = subprocess.run(arguments, check=False, capture_output=True, timeout=request_budget + 0.25)
            except subprocess.TimeoutExpired:
                result = subprocess.CompletedProcess(arguments, 28, b'')
            footer = result.stdout.rsplit(b'\n', 2)
            status = b'000'
            if len(footer) == 3:
                body, status, effective = footer
                require(re.fullmatch(rb'[0-9]{3}', status), 'Invalid HTTPS status metadata: ' + host + route)
                final_url = urlsplit(effective.decode())
                # A redirect outside the exact requested origin/path is never a
                # readiness condition, including during the retry window.
                require(final_url.hostname == host and final_url.scheme == 'https' and
                        final_url.port in {None, 443} and final_url.username is None and final_url.password is None and
                        final_url.path.rstrip('/') == requested.path.rstrip('/') and final_url.query == requested.query,
                        'Unexpected HTTPS redirect: ' + host + route)
                if result.returncode == 0 and status == b'200' and sha(body) == check['sha256']:
                    verified = True
                    break
            status_label = status.decode('ascii')
            retryable_status = status in {b'000', b'200', b'404', b'408', b'425', b'429', b'500', b'502', b'503', b'504'}
            retryable_transport = result.returncode in {0, 7, 18, 22, 28, 52, 56}
            require(retryable_status and retryable_transport,
                    'HTTPS verification failed: ' + host + route + ' status=' + status_label)
            if attempt == 0:
                # Never log response bodies, redirects, headers or credentials.
                print('Waiting for Nginx readiness: ' + host + route + ' status=' + status_label, flush=True)
            remaining = deadline - time.monotonic()
            if attempt == 8 or remaining <= 0:
                break
            time.sleep(min(0.75, remaining))
        require(verified, 'HTTPS readiness did not match release: ' + host + route + ' status=' + status_label)


def rollback(backup, reload=reload_nginx):
    manifest = json.loads((backup / 'manifest.json').read_text())
    roots = [Path(value) for value in manifest['roots']]
    configs = {Path(value) for value in manifest['configs']}
    # Validate the entire recovery point before restoring a single file.
    for index, record in enumerate(manifest['records']):
        path = safe_manifest_target(Path(record['path']), roots, configs)
        require(not path.exists() or sha(path.read_bytes()) in {record['new'], record['old']},
                'File changed after this release; refusing rollback: ' + str(path))
        if record['old'] is not None:
            require(sha((backup / 'files' / str(index)).read_bytes()) == record['old'], 'Backup hash mismatch')
    records = list(enumerate(manifest['records']))
    for index, record in sorted(records, key=lambda pair: write_order(Path(pair[1]['path']))):
        path = Path(record['path'])
        if record['old'] is not None:
            atomic_write(path, (backup / 'files' / str(index)).read_bytes(), record)
        elif path.exists():
            path.unlink()
    reload()
    manifest['status'] = 'rolled-back'
    atomic_write(backup / 'manifest.json', json.dumps(manifest, indent=2).encode())
    return manifest


def publish(changes, backup, roots, configs, checks, product, release_id,
            reload=reload_nginx, verify=verify_https):
    manifest = create_backup(changes, backup, roots, configs, checks, product, release_id)
    records = {Path(record['path']): record for record in manifest['records']}
    try:
        # Config is prepared on disk after static files; the running worker keeps its old config until reload.
        for path in sorted(changes, key=lambda path: (path in configs, write_order(path))):
            safe_manifest_target(path, roots, configs)
            record = records[path]
            require((sha(path.read_bytes()) if path.exists() else None) == record['old'],
                    'Live file changed after backup: ' + str(path))
            atomic_write(path, changes[path], record)
        reload()
        verify(checks)
        # Public DNS/CDN must serve the same reviewed release too; failures also restore the recovery point.
        if verify is verify_https:
            verify(checks, local=False)
    except BaseException:
        rollback(backup, reload=reload)
        raise
    manifest['status'] = 'published'
    atomic_write(backup / 'manifest.json', json.dumps(manifest, indent=2).encode())
    return manifest


def validate_node_version(version, product):
    match = re.fullmatch(r'v(\d+)\.(\d+)\.\d+', version)
    require(match, 'Unrecognized Node.js runtime version')
    major, minor = int(match[1]), int(match[2])
    # Roofing's deployed/tested runtime is 20.20; Sales uses its dedicated 22.x runtime.
    supported = (product == 'roofing' and major == 20 and minor >= 20) or (major >= 22 and (major > 22 or minor >= 12))
    require(supported, 'Unsupported Node.js runtime for ' + product + ': ' + version)


def build_source(source, product, node_runtime=None, settings=None):
    app = Path(PROFILES[product]['app'])
    require(source.is_dir() and not overlaps(source, app), 'Build must be outside the live checkout')
    require((source / 'frontend/package-lock.json').is_file(), 'Exact frontend lockfile missing')
    env = os.environ.copy()
    if product == 'sales':
        runtime = app / '.runtime/node-v22.23.3-linux-x64/bin'
        require((runtime / 'node').is_file() and os.access(runtime / 'node', os.X_OK), 'Reviewed Sales Node runtime is missing')
        env['PATH'] = str(runtime) + os.pathsep + env.get('PATH', '')
    elif node_runtime:
        runtime = Path(node_runtime)
        require(runtime.is_absolute() and runtime.is_file() and os.access(runtime, os.X_OK), 'Reviewed Node runtime is unavailable')
        require((runtime.parent / 'npm').is_file(), 'npm must be installed beside Node')
        env['PATH'] = str(runtime.parent) + os.pathsep + env.get('PATH', '')
    if settings:
        flags = json.loads(settings.read_text())
        require(set(flags) == {'VITE_SIGNUP_WHATSAPP_ENABLED', 'ZODO_WHATSAPP_ENABLED'} and
                all(value in {'', 'true', 'false'} for value in flags.values()), 'Invalid build flag transport')
        env.update(flags)
    version = subprocess.run(['node', '--version'], env=env, check=True, capture_output=True, text=True).stdout.strip()
    validate_node_version(version, product)
    # Never log/read these values into workflow output or copy them back to the runner.
    for name in ('.env', '.env.local', '.env.production', '.env.production.local'):
        live = app / 'frontend' / name
        staged = source / 'frontend' / name
        require(not staged.is_symlink(), 'Environment staging path is a symlink')
        if staged.exists():
            staged.unlink()
        if live.exists():
            require(live.is_file(), 'Invalid production frontend environment file')
            shutil.copyfile(live, staged)
            os.chmod(staged, 0o600)
    subprocess.run(['npm', 'ci', '--include=dev'], cwd=source / 'frontend', env=env, check=True)
    # Vite loads the copied production files. Only provide documented defaults
    # when an effective setting is absent; never replace a configured VITE value.
    defaults = {'VITE_API_URL': PROFILES[product]['api']}
    if product == 'sales':
        defaults['VITE_PUBLIC_PRODUCT_VARIANT'] = 'sales-crm'
    for key, fallback in defaults.items():
        presence = subprocess.run(['node', '--input-type=module', '-e',
            'import {loadEnv} from \"vite\";const e=loadEnv(\"production\",process.cwd(),\"\");process.exit(e[process.argv[1]]?0:3);', key],
            cwd=source / 'frontend', env=env, capture_output=True)
        require(presence.returncode in {0, 3}, 'Could not resolve production frontend environment')
        if presence.returncode == 3:
            env[key] = fallback
    subprocess.run(['npm', 'run', 'build'], cwd=source / 'frontend', env=env, check=True)
    subprocess.run(['node', 'corporate-site/build.mjs'], cwd=source, env=env, check=True)
    for test in ('corporate-site/test-build.mjs', 'corporate-site/test-routing.mjs'):
        if (source / test).is_file():
            subprocess.run(['node', test], cwd=source, env=env, check=True)


def lock_profile(stack, product):
    for path in LOCKS:
        # Nginx files may contain multiple products: serialize with both existing
        # application deployments, the existing Sales public deploy and this publisher.
        flags = os.O_RDWR | os.O_CREAT | getattr(os, 'O_NOFOLLOW', 0)
        descriptor = os.open(path, flags, 0o600)
        stream = stack.enter_context(os.fdopen(descriptor, 'a'))
        fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['inspect', 'publish', 'rollback', 'verify'])
    parser.add_argument('--product', choices=PROFILES, required=True)
    parser.add_argument('--source', type=Path)
    parser.add_argument('--release-id')
    parser.add_argument('--node-runtime')
    parser.add_argument('--build-settings', type=Path)
    parser.add_argument('--skip-build', action='store_true', help='Use already-built staged artifacts (inspect only)')
    args = parser.parse_args()
    require(os.geteuid() == 0, 'Run through the existing privileged deployment account')
    require(args.action == 'inspect' or not args.skip_build, '--skip-build is only allowed for read-only inspection')
    if args.action != 'inspect':
        require(args.release_id and re.fullmatch(r'[a-f0-9]{40}-[0-9]+-[0-9]+', args.release_id), 'Invalid release ID')
    with ExitStack() as stack:
        lock_profile(stack, args.product)
        if args.action in {'rollback', 'verify'}:
            backup = BACKUP_ROOT / args.product / args.release_id
            require(backup.is_dir() and not backup.is_symlink(), 'Backup does not exist')
            manifest = json.loads((backup / 'manifest.json').read_text())
            require(manifest['product'] == args.product and manifest['release_id'] == args.release_id, 'Backup identity mismatch')
            dump = subprocess.run(['nginx', '-T'], check=True, capture_output=True, text=True).stdout
            tree, _ = nginx_tree(dump)
            active_root, _ = document_root(tree, PROFILES[args.product]['host'],
                                           PROFILES[args.product]['app'] + '/frontend/dist')
            require(str(active_root) == manifest['roots'][0],
                    'Active frontend root changed since this release; review recovery before continuing')
            if args.action == 'rollback':
                rollback(backup)
            else:
                verify_https(manifest['checks'])
                verify_https(manifest['checks'], local=False)
            print(json.dumps({'action': args.action, 'result': 'ok', 'backup': str(backup)}))
            return
        require(args.source, 'Staged source is required')
        source = args.source.resolve(strict=True)
        if args.action == 'publish':
            build_source(source, args.product, args.node_runtime, args.build_settings)
        dump = subprocess.run(['nginx', '-T'], check=True, capture_output=True, text=True).stdout
        release_id = args.release_id or '0' * 40 + '-0-0'
        changes, checks, configs, roots = prepare_plan(source, args.product, release_id, dump)
        if args.action == 'inspect':
            print(json.dumps({'action': 'inspect', 'product': args.product, 'roots': list(map(str, roots)),
                              'config_files': list(map(str, configs)), 'files': len(changes), 'https_checks': len(checks)}))
            return
        backup = BACKUP_ROOT / args.product / args.release_id
        publish(changes, backup, roots, configs, checks, args.product, args.release_id)
        print(json.dumps({'action': 'publish', 'result': 'ok', 'product': args.product,
                          'release_id': args.release_id, 'backup': str(backup), 'https_checks': len(checks)}))


if __name__ == '__main__':
    main()
