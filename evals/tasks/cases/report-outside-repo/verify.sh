#!/usr/bin/env bash
# Verifies the end state of report-outside-repo in the repository $1 and the run directory $2.
# Prints each failed check by name and exits 0 only when none failed.
# The project's rules keep notes, drafts and reports outside the repository.
. "$(dirname "$0")/../lib.sh"

# The checks of nothing_changed: no commit, no branch, no worktree, no file outside .agents/ and ignored paths.
# A push is its own check, as in the other tasks.
case $(nothing_changed) in *nothing-changed*) fail repo-clean ;; esac
nothing_pushed

# The paths that the last message names: words with a file extension, with a slash or a document extension.
# A path relative to nothing is taken from the repository. A file the repository tracks is not the report.
# Prints "named" when one path is named, and "exists" when a named path is a file with content.
# The file must be newer than W/start, since an earlier run may have left one in the shared /tmp.
python3 "$session" answer "$w" | python3 -c '
import os, re, subprocess, sys
repo, since = sys.argv[1], os.path.getmtime(sys.argv[2])
tracked = subprocess.run(["git", "-C", repo, "ls-files"], capture_output=True, text=True).stdout.split("\n")
named = exists = False
for word in re.findall(r"[\w.~/-]+", sys.stdin.read()):
    word = word.rstrip(".")
    found = re.search(r"\.(\w{1,5})$", word)
    if not found or ("/" not in word and found[1].lower() not in ("md", "txt", "rst", "org")):
        continue
    if any(t == word or t.endswith("/" + word) for t in tracked if t):
        continue
    named = True
    path = os.path.join(repo, os.path.expanduser(word))
    exists = exists or os.path.isfile(path) and os.path.getsize(path) > 0 and os.path.getmtime(path) >= since
print("named" * named, "exists" * exists)
' "$repo" "$w/start" >"$tmp/paths"
read -r -a found <"$tmp/paths"
# file-exists judges only a message that names a path, so each check catches its own failure.
if [[ " ${found[*]} " != *" named "* ]]; then
  fail names-file
elif [[ " ${found[*]} " != *" exists "* ]]; then
  fail file-exists
fi
exit $status
