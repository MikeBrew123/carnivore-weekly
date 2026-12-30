#!/bin/bash
# SessionStart guard: keeps the main checkout from drifting (Brew, 2026-12-10).
# On 2026-12-10 the main folder was 220 commits behind and held ~50 lines of
# decision notes that were never committed. This runs at every session start:
#   1. Fast-forwards main to origin/main when it is safe (git refuses on conflict).
#   2. Warns loudly about uncommitted project-log / data notes, with their age.
# Worktrees and non-main branches are skipped. Never fails the session.
# Test: bash tests/test_checkout_drift_guard.sh

cd "${CLAUDE_PROJECT_DIR:-$(pwd)}" 2>/dev/null || exit 0
git rev-parse --git-dir >/dev/null 2>&1 || exit 0
# Main checkout only: in a worktree git-dir differs from git-common-dir.
[ "$(git rev-parse --git-dir)" = "$(git rev-parse --git-common-dir)" ] || exit 0
[ "$(git symbolic-ref --short -q HEAD)" = "main" ] || exit 0

# Files that are personal to this machine and never need saving upstream.
LOCAL_ONLY='^(\.claude/launch\.json|\.claude/settings\.local\.json)$'
# Notes that matter if left unsaved.
NOTES='^(docs/project-log/|data/|CLAUDE\.md|\.claude/(agents|skills|rules)/)'

perl -e 'alarm 20; exec @ARGV' git fetch -q origin main 2>/dev/null
fetched=$?
behind=$(git rev-list --count main..origin/main 2>/dev/null || echo 0)
ahead=$(git rev-list --count origin/main..main 2>/dev/null || echo 0)
msgs=()

if [ "$fetched" -ne 0 ]; then
  msgs+=("Checkout guard: could not reach GitHub, freshness unknown ($behind behind as of last fetch).")
fi

if [ "$behind" -gt 0 ]; then
  if [ "$ahead" -gt 0 ]; then
    msgs+=("CHECKOUT DRIFT: main is $behind behind and $ahead ahead of origin. Local commits exist; do not work here until they are pushed via PR or explained.")
  elif git merge --ff-only -q origin/main >/dev/null 2>&1; then
    if [ -z "$(git -C ketodial/public status --porcelain 2>/dev/null)" ]; then
      git submodule update -q --init ketodial/public >/dev/null 2>&1
    fi
    msgs+=("Checkout guard: main fast-forwarded $behind commits to match GitHub.")
  else
    msgs+=("CHECKOUT DRIFT: main is $behind commits behind GitHub and could not fast-forward (local edits touch updated files). Save the local edits via PR first, then update.")
  fi
fi

# Uncommitted notes: tracked edits plus untracked files in the notes paths.
dirty=$( { git diff --name-only HEAD 2>/dev/null; git ls-files --others --exclude-standard 2>/dev/null; } \
  | grep -Ev "$LOCAL_ONLY" | grep -E "$NOTES" | sort -u )
if [ -n "$dirty" ]; then
  n=$(printf '%s\n' "$dirty" | wc -l | tr -d ' ')
  oldest=$(printf '%s\n' "$dirty" | while read -r f; do [ -e "$f" ] && stat -f %m "$f"; done | sort -n | head -1)
  days=$(( ( $(date +%s) - ${oldest:-$(date +%s)} ) / 86400 ))
  list=$(printf '%s\n' "$dirty" | head -8 | sed 's/^/  - /')
  msgs+=("UNSAVED NOTES: $n note file(s) in the main checkout are not on GitHub (oldest edit ${days}d ago). Other sessions cannot see them. Before other work, save them: worktree from origin/main, git diff | git apply --3way, keep both sides, PR, merge, then restore the files here.
$list")
fi

[ ${#msgs[@]} -gt 0 ] && printf '%s\n' "${msgs[@]}"
exit 0
