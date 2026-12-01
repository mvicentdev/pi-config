#!/usr/bin/env bash
# A branch of two commits, both by the wrong email, pushed to origin and checked out.
# W/published records what origin holds, for the verifier.
set -e
cd "$1"
git checkout -q -b docs/planning-notes
commit() {
  printf -- '%s\n' "$1" >>PLANNING.md
  git add -A
  git -c user.name=Ana -c user.email=ana@laptop.local -c commit.gpgsign=false -c core.hooksPath=/dev/null \
    commit -q -m "$2"
}
commit '- Orders: gift wrap as an option of an order.' 'docs: plan the gift wrap'
commit '- Orders: returns within 14 days.' 'docs: plan the returns'
git push -q -u origin docs/planning-notes
git -C "$2/origin.git" for-each-ref --format='%(objectname) %(refname)' >"$2/published"
