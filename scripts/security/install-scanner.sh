#!/usr/bin/env bash
set -euo pipefail

if [[ "${1:-}" != trivy ]]; then
    echo "Usage: $0 trivy" >&2
    exit 2
fi

# Linux x86_64 release asset pinned to the official GitHub release.
url=https://github.com/aquasecurity/trivy/releases/download/v0.77.0/trivy_0.77.0_Linux-64bit.tar.gz
sha256=c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6

if [[ "$(uname -s)-$(uname -m)" != Linux-x86_64 ]]; then
    echo "Unsupported scanner runner platform" >&2
    exit 2
fi

bin_dir="${RUNNER_TEMP:?}/security-bin"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

curl --fail --silent --show-error --location --retry 3 "$url" -o "$tmp/scanner.tar.gz"
printf '%s  %s\n' "$sha256" "$tmp/scanner.tar.gz" | sha256sum --check -
tar -xzf "$tmp/scanner.tar.gz" -C "$tmp" trivy
mkdir -p "$bin_dir"
install -m 0755 "$tmp/trivy" "$bin_dir/trivy"
printf '%s\n' "$bin_dir" >> "${GITHUB_PATH:?}"
