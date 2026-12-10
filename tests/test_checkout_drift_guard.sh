#!/bin/bash
# Throwaway-repo tests for scripts/hooks/checkout-drift-guard.sh
set -u
GUARD="$(cd "$(dirname "$0")/.." && pwd)/scripts/hooks/checkout-drift-guard.sh"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
pass=0; fail=0
check() { if printf '%s' "$2" | grep -q -- "$3"; then pass=$((pass+1)); else fail=$((fail+1)); echo "FAIL: $1 (wanted '$3', got: $2)"; fi; }
nocheck() { if printf '%s' "$2" | grep -q -- "$3"; then fail=$((fail+1)); echo "FAIL: $1 (did not want '$3')"; else pass=$((pass+1)); fi; }

git init -q --bare -b main "$T/origin.git"
git clone -q "$T/origin.git" "$T/up" 2>/dev/null
cd "$T/up" && git config user.email t@example.com && git config user.name t
mkdir -p docs/project-log .claude && echo a > docs/project-log/decisions.md && echo x > .claude/launch.json
git add -A && git commit -qm one && git push -q origin main
git clone -q "$T/origin.git" "$T/main"; cd "$T/main" && git config user.email t@example.com && git config user.name t

out=$(CLAUDE_PROJECT_DIR="$T/main" bash "$GUARD"); check "clean and current is silent" "[$out]" "^\[\]$"

cd "$T/up" && echo b >> docs/project-log/decisions.md && git commit -qam two && git push -q origin main
out=$(CLAUDE_PROJECT_DIR="$T/main" bash "$GUARD")
check "behind gets fast-forwarded" "$out" "fast-forwarded 1"
check "file actually updated" "$(cat "$T/main/docs/project-log/decisions.md")" "b"

echo y >> "$T/main/.claude/launch.json"
out=$(CLAUDE_PROJECT_DIR="$T/main" bash "$GUARD"); nocheck "local-only file ignored" "$out" "UNSAVED"

echo note >> "$T/main/docs/project-log/decisions.md"
out=$(CLAUDE_PROJECT_DIR="$T/main" bash "$GUARD"); check "unsaved note flagged" "$out" "UNSAVED NOTES: 1"
touch "$T/main/docs/project-log/new-plan.md"
out=$(CLAUDE_PROJECT_DIR="$T/main" bash "$GUARD"); check "untracked note flagged" "$out" "UNSAVED NOTES: 2"

cd "$T/up" && echo c >> docs/project-log/decisions.md && git commit -qam three && git push -q origin main
out=$(CLAUDE_PROJECT_DIR="$T/main" bash "$GUARD"); check "conflicting edit blocks ff" "$out" "could not fast-forward"
check "local note preserved" "$(cat "$T/main/docs/project-log/decisions.md")" "note"

cd "$T/main" && git worktree add -q "$T/wt" -b side 2>/dev/null
out=$(CLAUDE_PROJECT_DIR="$T/wt" bash "$GUARD"); check "worktree skipped" "[$out]" "^\[\]$"

echo "checkout-drift-guard: $pass passed, $fail failed"; [ $fail -eq 0 ]
