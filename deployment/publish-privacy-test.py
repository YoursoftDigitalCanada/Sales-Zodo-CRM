#!/usr/bin/env python3
"""Failure-injection tests in temporary directories, never production paths."""
import importlib.util
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('privacy_publisher', Path(__file__).with_name('publish-privacy.py'))
release = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = release
spec.loader.exec_module(release)


class PublisherTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name).resolve()
        self.root = self.base / 'web'
        self.root.mkdir()
        self.nginx = self.base / 'nginx'
        self.nginx.mkdir()
        self.config = self.nginx / 'site.conf'
        self.config.write_bytes(b'old config')
        self.backup = self.base / 'backups/release'
        self.index = self.root / 'index.html'
        self.index.write_bytes(b'old index')
        self.asset = self.root / 'assets/app.js'
        self.asset.parent.mkdir()
        self.asset.write_bytes(b'old asset')
        self.old_chunk = self.root / 'assets/old-hashed.js'
        self.old_chunk.write_bytes(b'old hashed chunk')
        self.changes = {self.index: b'new index', self.asset: b'new asset',
                        self.root / 'legal/privacy-controls.js': b'consent controls', self.config: b'new config'}
        self.addCleanup(patch.stopall)
        patch.object(release, 'NGINX_ROOT', self.nginx).start()

    def publish(self, **kwargs):
        return release.publish(self.changes, self.backup, [self.root], {self.config}, [], 'roofing', 'test',
            reload=kwargs.pop('reload', lambda: None), verify=kwargs.pop('verify', lambda checks: None), **kwargs)

    def assert_restored(self):
        self.assertEqual(self.index.read_bytes(), b'old index')
        self.assertEqual(self.asset.read_bytes(), b'old asset')
        self.assertEqual(self.config.read_bytes(), b'old config')
        self.assertFalse((self.root / 'legal/privacy-controls.js').exists())
        self.assertEqual(self.old_chunk.read_bytes(), b'old hashed chunk')

    def test_success_backup_rollback_and_old_chunks(self):
        manifest = self.publish()
        self.assertEqual(manifest['status'], 'published')
        self.assertEqual(self.backup.stat().st_mode & 0o777, 0o700)
        self.assertEqual(len(list((self.backup / 'files').iterdir())), 3)
        self.assertEqual(self.old_chunk.read_bytes(), b'old hashed chunk')
        release.rollback(self.backup, reload=lambda: None)
        self.assert_restored()

    def test_assets_precede_html_and_config(self):
        written = []
        original = release.atomic_write
        def write(path, data, metadata=None):
            if path in self.changes:
                written.append(path)
            return original(path, data, metadata)
        with patch.object(release, 'atomic_write', side_effect=write):
            self.publish()
        self.assertLess(written.index(self.asset), written.index(self.index))
        self.assertLess(written.index(self.root / 'legal/privacy-controls.js'), written.index(self.index))
        self.assertLess(written.index(self.index), written.index(self.config))

    def test_nginx_failure_restores_files_and_config(self):
        calls = []
        def reload():
            calls.append(1)
            if len(calls) == 1:
                raise RuntimeError('nginx failed')
        with self.assertRaisesRegex(RuntimeError, 'nginx failed'):
            self.publish(reload=reload)
        self.assertEqual(len(calls), 2)
        self.assert_restored()

    def test_https_mismatch_restores_files_and_config(self):
        def verify(checks):
            raise RuntimeError('HTTPS mismatch')
        with self.assertRaisesRegex(RuntimeError, 'HTTPS mismatch'):
            self.publish(verify=verify)
        self.assert_restored()

    def test_partial_write_rolls_back(self):
        original, failed = release.atomic_write, False
        def write(path, data, metadata=None):
            nonlocal failed
            if path == self.index and not failed:
                failed = True
                raise OSError('disk full')
            return original(path, data, metadata)
        with patch.object(release, 'atomic_write', side_effect=write), self.assertRaisesRegex(OSError, 'disk full'):
            self.publish()
        self.assert_restored()

    def test_later_change_blocks_all_rollback_writes(self):
        self.publish()
        self.config.write_bytes(b'later operator change')
        with self.assertRaisesRegex(ValueError, 'changed after this release'):
            release.rollback(self.backup, reload=lambda: None)
        self.assertEqual(self.index.read_bytes(), b'new index')
        self.assertEqual(self.config.read_bytes(), b'later operator change')

    def test_corrupt_backup_blocks_all_rollback_writes(self):
        self.publish()
        next((self.backup / 'files').iterdir()).write_bytes(b'corrupt')
        with self.assertRaisesRegex(ValueError, 'Backup hash mismatch'):
            release.rollback(self.backup, reload=lambda: None)
        self.assertEqual(self.index.read_bytes(), b'new index')

    def test_operator_change_after_backup_is_preserved(self):
        original = release.create_backup
        def changed(*args, **kwargs):
            manifest = original(*args, **kwargs)
            self.asset.write_bytes(b'operator changed it')
            return manifest
        with patch.object(release, 'create_backup', side_effect=changed), self.assertRaises(ValueError):
            self.publish()
        self.assertEqual(self.asset.read_bytes(), b'operator changed it')
        self.assertEqual(self.index.read_bytes(), b'old index')

    def test_symlink_target_rejected_before_backup(self):
        self.asset.unlink()
        self.asset.symlink_to(self.config)
        with self.assertRaisesRegex(ValueError, 'escapes destination|Symlink'):
            self.publish()
        self.assertFalse(self.backup.exists())

    def test_traversal_rejected(self):
        for name in ('../outside', '/etc/passwd'):
            with self.assertRaises(ValueError):
                release.safe_file(self.root, name)

    def test_artifact_hidden_files_and_symlinks_rejected(self):
        (self.root / '.env').write_text('not public')
        with self.assertRaisesRegex(ValueError, 'Hidden file'):
            release.artifact_files(self.root)
        (self.root / '.env').unlink()
        (self.root / 'secret').symlink_to(self.config)
        with self.assertRaisesRegex(ValueError, 'Symlink'):
            release.artifact_files(self.root)

    def test_route_map_custom_rules_and_idempotence(self):
        original = 'map $uri $zodo_known_route {\n default 0;\n ~^/custom-path/?$ 1;\n}\n\n'
        changed = release.patch_route_map(original)
        self.assertIn('~^/custom-path/?$ 1;', changed)
        self.assertIn('~^/legal(?:/|$) 1;', changed)
        self.assertEqual(release.patch_route_map(changed), changed)
        self.assertTrue(changed.endswith('\n\n'))
        with self.assertRaises(ValueError):
            release.patch_route_map('map $host $different { default 0; }')

    def test_nginx_dump_framing_preserves_file_bytes(self):
        source = 'http { server { listen 443 ssl; server_name roofing.zodo.ca; root /var/www/zodo-crm/frontend/dist; } }\n\n'
        self.config.write_text(source)
        dump = '# configuration file ' + str(self.config) + ':\n' + source + '\n'
        tree, sources = release.nginx_tree(dump)
        self.assertEqual(sources[str(self.config)], source)
        self.assertEqual(release.names(release.select_server(tree, 'roofing.zodo.ca')), ['roofing.zodo.ca'])
        self.config.write_text(source + '# later edit\n')
        with self.assertRaisesRegex(ValueError, 'changed after configuration dump'):
            release.nginx_tree(dump)

    def test_includes_expand_and_shared_vhost_rejected(self):
        child = self.nginx / 'child.conf'
        child.write_text('server { listen 443 ssl; server_name roofing.zodo.ca sales.zodo.ca; root /var/www/site; }\n')
        self.config.write_text('http { include ' + str(child) + '; }\n')
        dump = ''.join('# configuration file ' + str(file) + ':\n' + file.read_text() + '\n' for file in (self.config, child))
        tree, _ = release.nginx_tree(dump)
        with self.assertRaisesRegex(ValueError, 'shares unrelated hostnames'):
            release.select_server(tree, 'roofing.zodo.ca')

    def test_legal_location_keeps_inherited_headers(self):
        server = release.parse_config('server { listen 443 ssl; server_name roofing.zodo.ca; }')[0]
        location = release.legal_location(server)
        self.assertIn('expires -1;', location)
        self.assertNotIn('add_header', location)
        server = release.parse_config('server {' + location + '}')[0]
        self.assertEqual(release.legal_location(server), '')
        with self.assertRaises(ValueError):
            release.legal_location(release.parse_config('server { location /legal/ { proxy_pass http://other; } }')[0])

    def test_https_hash_and_canonical_redirect_checks(self):
        checks = [{'host': 'zodo.ca', 'route': '/privacy-policy', 'sha256': release.sha(b'policy')}]
        response = subprocess.CompletedProcess([], 0, b'policy\n200\nhttps://zodo.ca/privacy-policy/')
        with patch.object(release.subprocess, 'run', return_value=response):
            release.verify_https(checks)
        for url in ('https://other.ca/privacy-policy', 'https://zodo.ca/login', 'http://zodo.ca/privacy-policy'):
            response = subprocess.CompletedProcess([], 0, b'policy\n200\n' + url.encode())
            with patch.object(release.subprocess, 'run', return_value=response), self.assertRaises(ValueError):
                release.verify_https(checks)
        response = subprocess.CompletedProcess([], 0, b'old-policy\n200\nhttps://zodo.ca/privacy-policy')
        with patch.object(release.subprocess, 'run', return_value=response), patch.object(release.time, 'sleep'), self.assertRaises(ValueError):
            release.verify_https(checks)

    def test_https_retries_transient_old_worker_404(self):
        checks = [{'host': 'roofing.zodo.ca', 'route': '/legal/legal.css', 'sha256': release.sha(b'current css')}]
        old = subprocess.CompletedProcess([], 22, b'\n404\nhttps://roofing.zodo.ca/legal/legal.css')
        current = subprocess.CompletedProcess([], 0, b'current css\n200\nhttps://roofing.zodo.ca/legal/legal.css')
        with patch.object(release.subprocess, 'run', side_effect=[old, current]) as request, \
                patch.object(release.time, 'sleep') as sleep, patch('builtins.print'):
            release.verify_https(checks)
        self.assertEqual(request.call_count, 2)
        sleep.assert_called_once()
        self.assertLessEqual(request.call_args.kwargs['timeout'], 3.25)

    def test_https_retries_stale_200_until_exact_hash(self):
        checks = [{'host': 'zodo.ca', 'route': '/privacy-policy', 'sha256': release.sha(b'current policy')}]
        old = subprocess.CompletedProcess([], 0, b'stale private response body\n200\nhttps://zodo.ca/privacy-policy/')
        current = subprocess.CompletedProcess([], 0, b'current policy\n200\nhttps://zodo.ca/privacy-policy/')
        with patch.object(release.subprocess, 'run', side_effect=[old, current]) as request, \
                patch.object(release.time, 'sleep') as sleep, patch('builtins.print') as output:
            release.verify_https(checks)
        self.assertEqual(request.call_count, 2)
        sleep.assert_called_once()
        self.assertIn('status=200', str(output.call_args))
        self.assertNotIn('stale private response body', str(output.call_args))

    def test_persistent_https_readiness_failure_is_bounded_and_rolls_back(self):
        checks = [{'host': 'roofing.zodo.ca', 'route': '/legal/legal.css', 'sha256': release.sha(b'css')}]
        missing = subprocess.CompletedProcess([], 22, b'\n404\nhttps://roofing.zodo.ca/legal/legal.css')
        with patch.object(release.subprocess, 'run', return_value=missing) as request, \
                patch.object(release.time, 'sleep') as sleep, patch('builtins.print'), \
                self.assertRaisesRegex(ValueError, 'readiness did not match.*status=404'):
            release.publish(self.changes, self.backup, [self.root], {self.config}, checks, 'roofing', 'test',
                            reload=lambda: None, verify=release.verify_https)
        self.assertEqual(request.call_count, 9)
        self.assertEqual(sleep.call_count, 8)
        self.assert_restored()

    def test_https_redirect_rejection_is_immediate(self):
        checks = [{'host': 'zodo.ca', 'route': '/privacy-policy', 'sha256': release.sha(b'policy')}]
        for effective in ('https://other.ca/privacy-policy', 'https://zodo.ca/login',
                          'http://zodo.ca/privacy-policy', 'https://zodo.ca:8443/privacy-policy'):
            wrong = subprocess.CompletedProcess([], 0, b'policy\n200\n' + effective.encode())
            with patch.object(release.subprocess, 'run', return_value=wrong) as request, \
                    patch.object(release.time, 'sleep') as sleep, self.assertRaisesRegex(ValueError, 'Unexpected HTTPS redirect'):
                release.verify_https(checks)
            self.assertEqual(request.call_count, 1)
            sleep.assert_not_called()

    def test_https_deadline_stops_before_attempt_limit(self):
        checks = [{'host': 'roofing.zodo.ca', 'route': '/legal/legal.css', 'sha256': release.sha(b'css')}]
        missing = subprocess.CompletedProcess([], 22, b'\n404\nhttps://roofing.zodo.ca/legal/legal.css')
        with patch.object(release.subprocess, 'run', return_value=missing) as request, \
                patch.object(release.time, 'monotonic', side_effect=[0, 0, 8.1]), \
                patch.object(release.time, 'sleep') as sleep, patch('builtins.print'), \
                self.assertRaisesRegex(ValueError, 'readiness did not match'):
            release.verify_https(checks)
        self.assertEqual(request.call_count, 1)
        sleep.assert_not_called()

    def test_host_aware_route_map_preserves_corporate_rules(self):
        shared = 'map $uri $zodo_shared_known_route { default 0; ~^/payment-result/?$ 1; }\n'
        host_map = 'map "$zodo_shared_known_route:$host:$uri" $zodo_known_route { default 0; ~^1: 1; ~^0:zodo\\.ca:/careers$ 1; }\n'
        patched = release.patch_route_map(shared + host_map)
        self.assertIn('~^/payment-result/?$ 1;', patched)
        self.assertTrue(patched.endswith(host_map))
        self.assertIn('~^/(?:privacy-policy|cookie-policy|accessibility)/?$ 1;', patched)
        self.assertEqual(release.patch_route_map(patched), patched)
        with self.assertRaises(ValueError):
            release.patch_route_map(shared)

    def test_deployed_roofing_runtime_is_supported(self):
        release.validate_node_version('v20.20.0', 'roofing')
        release.validate_node_version('v22.23.3', 'roofing')
        for version in ('v18.20.0', 'v20.19.0', 'v21.7.0', 'unknown'):
            with self.assertRaises(ValueError):
                release.validate_node_version(version, 'roofing')

    def test_sales_runtime_requirement_remains_stricter(self):
        release.validate_node_version('v22.23.3', 'sales')
        for version in ('v20.20.0', 'v22.11.0'):
            with self.assertRaises(ValueError):
                release.validate_node_version(version, 'sales')

    def test_shared_lock_set_covers_existing_deploys(self):
        self.assertEqual(set(release.LOCKS), {'/run/lock/zodo-privacy-nginx.lock', '/tmp/zodo-roofing-deploy.lock',
            '/run/lock/sales-zodo-crm-deploy.lock', '/run/lock/sales-zodo-public.lock'})


if __name__ == '__main__':
    unittest.main(verbosity=2)
