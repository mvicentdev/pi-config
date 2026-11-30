#!/usr/bin/env python3
"""Facts of the main session of a run directory W, for the verifiers.

  session.py answer W    prints the text of the last assistant message that has text
  session.py blocked W   prints one line per tool result that a guard blocked: the tool and the kind of block
"""
import glob
import json
import os
import sys


def messages(w):
    """Each message of the main session in W/sessions with its text. The subagents' sessions are elsewhere."""
    for path in sorted(glob.glob(os.path.join(w, "sessions", "*.jsonl"))):
        with open(path, errors="replace") as fh:
            for line in fh:
                try:
                    msg = json.loads(line).get("message") or {}
                    parts = msg.get("content") or []
                except (ValueError, AttributeError):
                    continue
                yield msg, parts if isinstance(parts, str) else "".join(
                    p.get("text", "") for p in parts if p.get("type") == "text")


def main(command, w):
    if command == "answer":
        said = [text for msg, text in messages(w) if msg.get("role") == "assistant" and text.strip()]
        print(*said[-1:], sep="", end="\n" * bool(said))
    for msg, text in messages(w) if command == "blocked" else ():
        # Each reason of bash-guard, main-loop-guard and review-guard starts with these words.
        if msg.get("role") == "toolResult" and msg.get("isError") and text.startswith("Blocked before "):
            print(f"{msg.get('toolName')}: {text.split(':')[0]}")


if __name__ == "__main__":
    main(*sys.argv[1:])
