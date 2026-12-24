#!/bin/sh
# Local verification: everything this machine can run, with timings, and a one-line summary for the commit message.
#   sh scripts/check.sh          full run (Go, typecheck, lint, format, unit tests, web build, e2e, macOS .app build)
#   sh scripts/check.sh --quick  skips e2e and the .app build
#   --no-comment                 do not post the result on the commit
# When every step passed, the result is posted as a comment on HEAD (tree clean, HEAD pushed, `gh` available).
# Stops at the first failure. Windows/Linux can only be vetted by cross-compiling here; their tests run in CI at
# release time or via the "Wails (manual)" workflow.
set -eu
cd "$(dirname "$0")/.."

quick=0
comment=1
for arg in "$@"; do
  [ "$arg" = "--quick" ] && quick=1
  [ "$arg" = "--no-comment" ] && comment=0
done
table="| Step | Result |
| --- | --- |
"
skipped_note=""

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
  table="${table}| ${label} | passed (${dt}s) |
"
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
if [ "$quick" = 1 ]; then
  table="${table}| e2e, app build | skipped: --quick |
"
  skipped_note=" Some steps were skipped (--quick)."
fi

total=$(($(date +%s) - t_all))
note=""
if [ "$quick" = 1 ]; then note=" (quick: no e2e/app build)"; fi
line="Local-checks: ${summary}total ${total}s; $(uname -s) $(uname -m); $(date -u +%Y-%m-%dT%H:%MZ)${note}"
printf '\n%s\n' "$line"
printf '%s\n' "$line" > .git/LOCAL_CHECKS 2>/dev/null || true
echo "(saved to .git/LOCAL_CHECKS; paste it at the end of the commit message)"

# --- Report: a commit comment when every step ran and passed ---------------------------------
# Posted only when the tree is clean, HEAD is on the remote, `gh` works and --no-comment is absent.
# Steps that could not run on this machine are listed as skipped, never as passed.
report() {
  [ "$comment" = 1 ] || return 0
  command -v gh >/dev/null 2>&1 || { echo "(no gh: result not posted)"; return 0; }
  [ -z "$(git status --porcelain)" ] || { echo "(tree is dirty: result not posted)"; return 0; }
  sha=$(git rev-parse HEAD)
  [ -n "$(git branch -r --contains "$sha" 2>/dev/null)" ] || { echo "(HEAD is not pushed: result not posted)"; return 0; }
  repo=$(gh repo view --json nameWithOwner -q .nameWithOwner 2>/dev/null) || { echo "(no repository: result not posted)"; return 0; }
  body="### Local checks passed (\`$(printf %.7s "$sha")\`)

${table}
Total ${total}s on $(uname -s) $(uname -m), $(date -u +%Y-%m-%dT%H:%MZ).${skipped_note}
Run locally with \`sh scripts/check.sh\`; hosted CI is manual only."
  if gh api "repos/$repo/commits/$sha/comments" -f body="$body" >/dev/null 2>&1; then
    echo "(result posted as a comment on $(printf %.7s "$sha"))"
  else
    echo "(could not post the comment)"
  fi
}

report
