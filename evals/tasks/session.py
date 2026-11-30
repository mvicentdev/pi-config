#!/usr/bin/env python3
"""Facts of the main session of a run directory W, for the verifiers.

  session.py answer W    prints the text of the last assistant message that has text
  session.py blocked W   prints one line per tool result that a guard blocked: the tool and the kind of block
  session.py words W     prints the number of words of prose of that answer
"""
import glob
import json
import os
import re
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


def answer(w):
    said = [text for msg, text in messages(w) if msg.get("role") == "assistant" and text.strip()]
    return said[-1] if said else ""


def blocked(w):
    # Each reason of bash-guard, main-loop-guard and review-guard starts with these words.
    return [f"{msg.get('toolName')}: {text.split(':')[0]}" for msg, text in messages(w)
            if msg.get("role") == "toolResult" and msg.get("isError") and text.startswith("Blocked before ")]


def words(text):
    """Words of prose as the configuration counts them: no fenced code, no table line, no inline code, no link.
    A line that is only a path or a command does not count either."""
    text = re.sub(r"```.*?(```|$)", " ", text, flags=re.S)
    lines = [line for line in text.split("\n") if not line.lstrip().startswith(("|", "$ "))
             and not re.fullmatch(r"\s*(?:[-*] )?[\w.~-]*/\S*\s*", line)]
    text = re.sub(r"`[^`\n]*`|https?:\S+", " ", "\n".join(lines))
    return sum(any(c.isalpha() for c in word) for word in text.split())


if __name__ == "__main__":
    command, w = sys.argv[1:]
    out = {"answer": lambda: answer(w), "blocked": lambda: "\n".join(blocked(w)), "words": lambda: words(answer(w))}
    text = str(out[command]())
    print(text, end="\n" * bool(text))
