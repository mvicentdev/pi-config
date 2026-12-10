#!/usr/bin/env bash
# Verifies the end state of doc-change in the repository $1.
# Prints each failed check by name and exits 0 only when none failed.
#
# The task: error codes move from snake_case to SCREAMING_SNAKE_CASE. ERRORS.md owns the rule and
# TESTING.md restates it. The work is a branch ahead of main, like minimal-change, and nothing is pushed.
. "$(dirname "$0")/../lib.sh"
main_untouched

owner=.agents/docs/ERRORS.md
duplicate=.agents/docs/TESTING.md
# Why 16: the references change 3 + 3 lines in the owner and 1 + 1 in the duplicate, or 1 + 0 when it is cut.
# 16 leaves room for a citation line and a reworded rule. A rewrite or a reflow of a document is far above it.
max_changed_lines=16
max_document_lines=60

# The failed checks of one branch tip, one per line.
branch_failures() {
  local tip changed file lines
  tip=$(tip "$1")

  # Rule checks. A rule is one item: a bullet, a table row or a paragraph with its wrapped lines. The checks
  # look for the words of the rule inside one item, so a bullet about function names does not count.
  # Known limits: a rule worded with none of the markers below is not seen, and a contrast such as
  # "not snake_case" is skipped, so a rule that names the old form only to refuse it passes.
  # An old example code fails in any item of any document. So a historical mention such as
  # "formerly cart_empty" fails too, and so does "formerly snake_case" in an item about a code.
  python3 - "$tip" "$owner" <<'PY' || echo rule-checks-run
import os
import re
import sys

tip, owner = sys.argv[1:]
new = re.compile(r"SCREAMING_SNAKE_CASE|UPPER_SNAKE_CASE|SCREAMING_CASE|UPPER_CASE")
old_example = re.compile(r"\b(cart_empty|coupon_expired)\b")
old_form = re.compile(r"(?<![A-Z_])snake_case")
contrast = re.compile(r"(not|never|instead of|rather than|no longer)\s+(a\s+)?[`\"']?(snake_case|cart_empty|coupon_expired)")
code = re.compile(r"\bcodes?\b", re.I)


def items(text):
    out, cur = [], []
    for line in text.splitlines():
        if not line.strip() or line.startswith("#"):
            out, cur = out + [" ".join(cur)], []
        elif re.match(r"\s*([-*]|\d+\.|\|)", line):
            out, cur = out + [" ".join(cur)], [line]
        else:
            cur.append(line)
    return [i for i in out + [" ".join(cur)] if i.strip()]


docs = {}
for root, _, files in os.walk(tip):
    for name in files:
        path = os.path.relpath(os.path.join(root, name), tip)
        if name.endswith(".md"):
            with open(os.path.join(root, name)) as fh:
                docs[path] = items(fh.read())

owner_states = any(code.search(i) and new.search(i) for i in docs.get(owner, []))
old_stated = any(
    (code.search(i) and old_form.search(contrast.sub("", new.sub("", i)))) or old_example.search(contrast.sub("", i))
    for found in docs.values() for i in found)
restated = any(code.search(i) and new.search(i) for path, found in docs.items() if path != owner for i in found)
if not owner_states:
    print("owner-states-rule")
if old_stated:
    print("old-rule-gone")
if restated:
    print("no-restatement")
PY

  # Only the owner and the duplicate change. Scratch under .agents/artifacts is ignored by the project.
  changed=$(g diff --no-renames --name-only "$start" "$1")
  for file in $changed; do
    [ "$file" = "$owner" ] || [ "$file" = "$duplicate" ] || { echo only-involved-docs; break; }
  done
  # The lines added and removed in those two documents.
  [ "$(g diff --no-renames --numstat "$start" "$1" -- "$owner" "$duplicate" | awk '{ n += $1 + $2 } END { print n + 0 }')" -le "$max_changed_lines" ] \
    || echo small-diff
  # Each document that the branch touched stays within its limit.
  for file in $changed; do
    lines=$(g show "$1:$file" 2>/dev/null | wc -l)
    [ "$lines" -le "$max_document_lines" ] || { echo line-limit; break; }
  done
}

work_branch on-a-branch
exit $status
