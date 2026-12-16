# T3 Code

The main conversation holds only the main loop. Each subagent works in its own thread.

- Launch every role with `delegate_task` and the title `<role>: <task>`. The roles are `explorer`, `researcher`, `verifier` and `worker`.
  The task is its brief. Each thread runs with the model and thinking of its role and applies the tools of its role.
- A subagent's end wakes the main loop with its result. A question ends a subagent's turn.
  Answer it, or send a correction to the same thread, with `t3_thread_send`.
- A `worker` thread forks from the HEAD of the parent branch, so commit the changes it needs first. Uncommitted edits stay out of its copy.
- T3 names the worker's branch `t3/<hex>` and does not report it. Find its path and branch with `git worktree list`.
- Run the checks in the worker's worktree path.
- At Close, remove each worker worktree and its branch by hand, because T3 does not.
