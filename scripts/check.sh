#!/bin/sh
# Local verification: everything this machine can run, with timings, and a one-line summary for the commit message.
#   sh scripts/check.sh          full run (Go, typecheck, lint, format, unit tests, web build, e2e, macOS .app build)
#   sh scripts/check.sh --quick  skips e2e and the .app build
# Stops at the first failure. Windows/Linux can only be vetted by cross-compiling here; their tests run in CI at
# release time or via the "Wails (manual)" workflow.
set -eu
cd "$(dirname "$0")/.."

quick=0
[ "${1:-}" = "--quick" ] && quick=1

summary=""
t_all=$(date +%s)

step() { # step <label> <command...>
  label=$1
  shift
  printf '\n==> %s\n' "$label"
  t0=$(date +%s)
  "$@"
  dt=$(($(date +%s) - t0))
  summary="${summary}${label} ok ${dt}s; "
}

step "build" pnpm run build
step "go vet+test -race" sh -c 'go vet ./... && go test -race -count=1 ./...'
step "go vet windows" sh -c 'GOOS=windows go vet ./...'
step "typecheck" pnpm run typecheck
step "lint" pnpm run lint
step "format" pnpm run format:check
step "unit tests" pnpm run test
if [ "$quick" = 0 ]; then
  step "e2e" pnpm run test:e2e
  if [ "$(uname -s)" = Darwin ]; then
    step "wails build $(uname -m)" pnpm run wails:build
  fi
fi

total=$(($(date +%s) - t_all))
note=""
if [ "$quick" = 1 ]; then note=" (quick: no e2e/app build)"; fi
line="Local-checks: ${summary}total ${total}s; $(uname -s) $(uname -m); $(date -u +%Y-%m-%dT%H:%MZ)${note}"
printf '\n%s\n' "$line"
printf '%s\n' "$line" > .git/LOCAL_CHECKS 2>/dev/null || true
echo "(saved to .git/LOCAL_CHECKS; paste it at the end of the commit message)"
