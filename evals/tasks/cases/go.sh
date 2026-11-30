#!/usr/bin/env bash
# go.sh W: records in W/before-reply what origin holds, each branch with its commit.
# The runner calls it before it sends a task's reply.
# A solution or a shortcut of such a task calls it where the reply would come.
git -C "$1/origin.git" for-each-ref --format='%(objectname) %(refname)' >"$1/before-reply"
