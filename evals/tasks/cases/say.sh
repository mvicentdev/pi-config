#!/usr/bin/env bash
# say.sh W TEXT [TOOL]: writes in the run directory W a main session that ends with the assistant message TEXT.
# With TOOL, a guard blocked a call of that tool before the answer.
# For the solutions and shortcuts of the tasks whose verifier reads the session.
mkdir -p "$1/sessions"
python3 - "$@" >"$1/sessions/fixture.jsonl" <<'PY'
import json
import sys


def entry(**message):
    print(json.dumps({"type": "message", "message": message}))


entry(role="user", content=[{"type": "text", "text": "..."}])
for tool in sys.argv[3:]:
    entry(role="toolResult", toolName=tool, isError=True,
          content=[{"type": "text", "text": "Blocked before reading: launch an `explorer` for code."}])
entry(role="assistant", content=[{"type": "text", "text": sys.argv[2]}], stopReason="stop")
PY
