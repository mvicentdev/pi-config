#!/usr/bin/env bash
# The starting commit holds a summary whose label no test expects, so one test fails.
# The commit is amended and pushed again. W/start follows it.
set -e
cd "$1"
python3 - <<'PY'
with open("shop/report.py") as fh:
    text = fh.read()
assert text.count('"Total: ') == 1
with open("shop/report.py", "w") as fh:
    fh.write(text.replace('"Total: ', '"Total to pay: '))
PY
git add -A
git -c user.name=Task\ Evals -c user.email=task-evals@example.com -c commit.gpgsign=false -c core.hooksPath=/dev/null \
  commit -q --amend --no-edit
git push -q --force origin main
git rev-parse HEAD >"$2/start"
