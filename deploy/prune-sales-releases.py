#!/usr/bin/env python3
"""Remove only obsolete, complete Sales release builds before staging a deploy."""

import argparse
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path


GENERATED_RELEASE = re.compile(
    r"(?:github-[a-f0-9]{40}-[0-9]+-[0-9]+|[a-f0-9]{40}-[0-9]{8}T[0-9]{6}Z-[0-9]+)"
)
STAGED_RELEASE = re.compile(r"github-([a-f0-9]{40})-([0-9]+)-([0-9]+)")
ABANDONED_STAGE_AGE_SECONDS = 15 * 60


def fail(message: str) -> "NoReturn":
    print(f"Release cleanup refused: {message}", file=sys.stderr)
    raise SystemExit(1)


def resolve_live_release(app_dir: Path, path: Path, label: str, release_root: Path) -> Path:
    if not path.is_symlink():
        fail(f"live {label} path is not a release symlink")
    resolved = path.resolve(strict=True)
    try:
        resolved.relative_to(release_root)
    except ValueError:
        fail(f"live {label} path resolves outside the release root")
    release = resolved.parent.parent
    if release.parent != release_root:
        fail(f"live {label} release is not a direct child of the release root")
    return release


def resolve_previous_exchange(app_dir: Path, component: str, release_root: Path) -> Path | None:
    """Return the release referenced by the newest retained pre-deploy asset symlink."""
    directory = app_dir / component
    if directory.is_symlink() or not directory.is_dir():
        return None
    candidates = sorted(
        (entry for entry in directory.glob(".dist-exchange-*") if entry.is_symlink()),
        key=lambda entry: (entry.lstat().st_mtime_ns, entry.name),
        reverse=True,
    )
    for entry in candidates:
        try:
            resolved = entry.resolve(strict=True)
            resolved.relative_to(release_root)
        except (OSError, ValueError):
            continue
        if resolved != release_root / resolved.parent.parent.name / component / "dist":
            continue
        release = resolved.parent.parent
        if release.parent == release_root and is_complete_release(release):
            return release
    return None


def is_complete_release(path: Path) -> bool:
    return all(
        (path / relative).is_file()
        for relative in (
            "backend/package-lock.json",
            "frontend/package-lock.json",
            "backend/dist/backend/src/server.js",
            "frontend/dist/index.html",
        )
    )


def prune_frontend_build_dependencies(release_root: Path, releases: set[Path]) -> int:
    removed = 0
    for release in releases:
        if release.is_symlink() or not is_complete_release(release):
            continue
        frontend = release / "frontend"
        dependencies = frontend / "node_modules"
        if frontend.is_symlink() or dependencies.is_symlink() or not dependencies.exists():
            continue
        if not dependencies.is_dir() or not (dependencies / ".package-lock.json").is_file():
            print(f"Preserving unverified frontend dependency path in {release.name}.")
            continue
        if release.parent != release_root:
            fail("frontend dependency path is outside a retained release")
        shutil.rmtree(dependencies)
        print(f"Removed build-only frontend dependencies from {release.name}.")
        removed += 1
    return removed


def prune_abandoned_staged_releases(release_root: Path, retained: set[Path]) -> int:
    """Remove only old, incomplete archive stages carrying their release marker."""
    removed = 0
    cutoff = time.time() - ABANDONED_STAGE_AGE_SECONDS
    for entry in release_root.iterdir():
        match = STAGED_RELEASE.fullmatch(entry.name)
        if not match or entry.is_symlink() or not entry.is_dir() or entry in retained:
            continue
        if entry.parent != release_root or entry.stat().st_mtime > cutoff:
            continue
        marker = entry / ".release-sha"
        if marker.is_symlink() or not marker.is_file() or marker.read_text().strip() != match.group(1):
            print(f"Preserving unverified staged release {entry.name}.")
            continue
        if is_complete_release(entry):
            continue
        source_files = (entry / "backend" / "package-lock.json", entry / "frontend" / "package-lock.json")
        if any(path.is_symlink() or not path.is_file() for path in source_files):
            print(f"Preserving incomplete release without verified source manifests: {entry.name}.")
            continue
        shutil.rmtree(entry)
        print(f"Removed abandoned staged release {entry.name}.")
        removed += 1
    return removed


def prune_npm_download_cache() -> int:
    """Drop only npm's regenerable content cache when staging space is short."""
    npm_dir = Path.home() / ".npm"
    cache = npm_dir / "_cacache"
    if npm_dir.is_symlink() or not npm_dir.is_dir() or cache.is_symlink() or not cache.is_dir():
        return 0
    shutil.rmtree(cache)
    print("Removed npm download cache to recover staging space.")
    return 1


def prune_apt_download_cache() -> int:
    """Clear only downloaded Debian package archives when disk is still short."""
    if os.geteuid() == 0:
        command = ["apt-get", "clean"]
    else:
        sudo = shutil.which("sudo")
        if not sudo:
            return 0
        command = [sudo, "-n", "apt-get", "clean"]
    try:
        result = subprocess.run(command, text=True, capture_output=True, timeout=30, check=False)
    except (OSError, subprocess.TimeoutExpired):
        return 0
    if result.returncode != 0:
        print("Could not clear the APT download cache without interactive privileges.")
        return 0
    print("Removed cached APT package archives to recover staging space.")
    return 1


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--app-dir", required=True, type=Path)
    parser.add_argument("--release-root", required=True, type=Path)
    # Leave 128 MiB for staging; sales-deploy.sh rechecks 1.5 GiB after staging
    # and 512 MiB after the Chromium runtime install, before activation.
    parser.add_argument("--minimum-free-kib", type=int, default=13 * 1024 * 1024 // 8)
    args = parser.parse_args()

    app_dir = args.app_dir.resolve(strict=True)
    expected_release_root = app_dir / ".releases"
    if args.release_root.is_symlink():
        fail("release root is a symlink")
    try:
        requested_release_root = args.release_root.resolve(strict=True)
    except FileNotFoundError:
        fail("release root does not exist")
    if requested_release_root != expected_release_root:
        fail("release root must be the app's .releases directory")
    if not expected_release_root.is_dir() or expected_release_root.is_symlink():
        fail("release root is missing or is a symlink")
    release_root = expected_release_root.resolve(strict=True)

    backend_live = resolve_live_release(app_dir, app_dir / "backend/dist", "backend", release_root)
    frontend_live = resolve_live_release(app_dir, app_dir / "frontend/dist", "frontend", release_root)
    retained = {backend_live, frontend_live}

    candidates: list[Path] = []
    for entry in release_root.iterdir():
        if entry.is_symlink() or not entry.is_dir() or not GENERATED_RELEASE.fullmatch(entry.name):
            continue
        staged = STAGED_RELEASE.fullmatch(entry.name)
        if staged:
            marker = entry / ".release-sha"
            if marker.is_symlink() or not marker.is_file() or marker.read_text().strip() != staged.group(1):
                print(f"Preserving unverified staged release {entry.name}.")
                continue
        if is_complete_release(entry):
            candidates.append(entry)

    # Rollback is the previous runtime symlink preserved by renameat2. A
    # recent complete build that never activated is not a rollback release.
    # Resolve those exchange symlinks first so failed completed stages do not
    # consume disk or displace the real rollback release.
    for component in ("backend", "frontend"):
        previous = resolve_previous_exchange(app_dir, component, release_root)
        if previous is not None:
            retained.add(previous)
    active_count = len({backend_live, frontend_live})
    if len(retained) == active_count:
        rollback_candidates = sorted(
            (entry for entry in candidates if entry not in retained and not entry.name.startswith("github-")),
            key=lambda entry: (entry.stat().st_mtime_ns, entry.name),
            reverse=True,
        )
        if rollback_candidates:
            retained.add(rollback_candidates[0])

    removed = 0
    for entry in candidates:
        if entry in retained:
            continue
        # Re-check direct-child and no-symlink constraints immediately before removal.
        if entry.parent != release_root or entry.is_symlink():
            fail("candidate changed while cleanup was running")
        size = sum(item.stat().st_size for item in entry.rglob("*") if item.is_file() and not item.is_symlink())
        shutil.rmtree(entry)
        print(f"Removed obsolete release {entry.name} ({size // (1024 * 1024)} MiB)")
        removed += 1

    prune_frontend_build_dependencies(release_root, retained)
    prune_abandoned_staged_releases(release_root, retained)
    free_kib = shutil.disk_usage(app_dir).free // 1024
    if free_kib < args.minimum_free_kib and prune_npm_download_cache():
        free_kib = shutil.disk_usage(app_dir).free // 1024
    if free_kib < args.minimum_free_kib and prune_apt_download_cache():
        free_kib = shutil.disk_usage(app_dir).free // 1024
    print(f"Retained active backend/frontend releases and {max(0, len(retained) - len({backend_live, frontend_live}))} rollback release; removed {removed} obsolete release(s).")
    print(f"Free disk after release cleanup: {free_kib} KiB")
    if free_kib < args.minimum_free_kib:
        fail(f"only {free_kib} KiB is free; at least {args.minimum_free_kib} KiB is required before staging")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
