#!/usr/bin/env bash
# Pack the kit, install the tarball in a scratch folder, scaffold each template with the
# packed CLI, and check that the scaffold typechecks and builds. What a user gets from npm.
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$repo"
tgz="$work/$(npm pack --silent --pack-destination "$work" | tail -1)"
cd "$work"
npm init -y >/dev/null
npm install --no-audit --no-fund --loglevel=error "$tgz"
for t in vanilla react; do
  echo "== template: $t"
  npx --no-install mcp-app-kit init "app-$t" --template "$t"
  (
    cd "app-$t"
    # The packed kit, not the registry's; this installs the template's other dependencies too.
    npm install --no-audit --no-fund --loglevel=error "$tgz"
    npm run --silent typecheck
    npm run --silent build
    grep -q 'window.McpApp' dist/index.html
    if grep -qE '<script[^>]+src=' dist/index.html; then echo "external script in $t build"; exit 1; fi
    echo "ok: $t typechecks and builds ($(wc -c < dist/index.html) bytes)"
  )
done
