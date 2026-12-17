# T3 Code

The main conversation holds only the main loop. Each subagent works in its own thread.

- Launch every role with `delegate_task` and the title `<role>: <task>`. The roles are `explorer`, `researcher`, `verifier` and `worker`.
  The task is its brief. Each thread runs with the model and thinking of its role and applies the tools of its role.
  Pass `target` only to raise the model or thinking, because the caller's `target` overrides the configured table.
  Raise only when the user asks, after a failure, or for the final review before publishing.
- A subagent's end wakes the main loop with its result. A question ends a subagent's turn.
  Answer it, or send a correction to the same thread, with `t3_thread_send`.
- A `worker` thread forks from the HEAD of the parent branch, so commit the changes it needs first. Uncommitted edits stay out of its copy.
- T3 creates the worker's worktree and a branch that starts with `t3/`, and does not report them.
  After the launch, find both with `git worktree list` and record the branch in the register.
- Run the checks in the worker's worktree path.
- At Close, remove each worker worktree and its branch by hand, because T3 does not.
