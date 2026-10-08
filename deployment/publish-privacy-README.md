# Scoped privacy and accessibility publication

`privacy-release.yml` runs only on `codex/privacy-accessibility` in its named repository. A branch push publishes that exact commit; manual dispatch is also restricted to the same branch. It does not run or modify the existing main deployment workflow.

The runner tests the publisher, uploads a SHA-256 verified `git archive`, and uses the existing deployment credentials and pinned Ed25519 host identity. The VPS builds in a private temporary directory. The four live frontend environment files are copied only within the VPS, without being logged or returned to the runner. Existing effective Vite settings are retained; the documented production API/product defaults are supplied only when absent. Roofing's existing signup/WhatsApp build flags travel in a private JSON file. Sales uses its reviewed absolute Node.js runtime.

Both profiles acquire a common publication lock and all existing Roofing, Sales CRM and Sales public-site deployment locks. This prevents concurrently updating a shared Nginx source file or reloading half-prepared configuration. A busy lock aborts before building or publishing; rerun after the other release completes.

## Scope and recovery

Only compiled frontend/public files, the dedicated legal-asset location and required public/legal route configuration are published. Live source checkouts, backend dependencies, API processes, databases, migrations, uploaded customer files and live environment files are unchanged. No database snapshot attestation is supplied or bypassed.

The publisher discovers dedicated HTTPS virtual hosts, validates destination isolation, and rejects symlinks inside publication roots. Existing Sales frontend release symlinks are resolved only within that application's release directory. Roofing's live route map receives narrow, idempotent legal-path additions that preserve custom rules. Sales public routes come from the reviewed branch's existing public renderer and use a new versioned public directory.

Every overwritten static file and changed Nginx source/include is backed up, with original ownership/mode and SHA-256, under:

```
/var/backups/zodo-privacy/<roofing|sales>/<commit-sha>-<run-id>-<run-attempt>/
```

Assets are installed before HTML; previously hashed assets are retained. After `nginx -t` and reload, both direct local HTTPS and public DNS HTTPS must return the exact built entry pages, policy pages, consent scripts/styles and compiled JS/CSS. Canonical trailing-slash redirects are allowed only on the same host/path. Built policies must contain Yoursoft Digital Inc. and privacy@yoursoftdigital.ca. A publication, Nginx or HTTP verification failure restores the verified file/config recovery point and reloads Nginx.

A successful release retains `manifest.json`, old file bytes and the reviewed `publish-privacy.py` in its private backup directory. Staged source, copied frontend environment files and temporary dependencies are removed by the workflow cleanup. To deliberately roll back, use the retained script through the existing privileged SSH account:

```sh
sudo python3 /var/backups/zodo-privacy/roofing/RELEASE_ID/publish-privacy.py rollback --product roofing --release-id RELEASE_ID
# For Sales, change both profile occurrences to sales.
```

Rollback refuses a changed active frontend root, corrupted backup or file changed by a later release/operator. Restore the latest release first, and investigate any refusal rather than overwriting another release. Machine interruption/power loss cannot be made transactional across files and Nginx; the persistent manifest supports reviewed recovery if a process cannot perform automatic rollback.

## Verification

Run `python3 deployment/publish-privacy-test.py` and `bash -n deployment/publish-privacy.sh`. Tests cover partial-write and HTTPS/Nginx failure recovery, later-edit/corrupt-backup refusal, symlink/traversal rejection, asset-before-HTML ordering, preservation of old chunks and custom routes, real Nginx dump framing, shared-vhost rejection and restricted redirects. These tests use temporary directories and do not require the VPS.

`inspect --product PROFILE --source BUILT_STAGING --skip-build` performs read-only plan validation on the VPS; it needs existing built frontend/public output and privileged Nginx configuration access. It does not replace the required build during `publish`.
