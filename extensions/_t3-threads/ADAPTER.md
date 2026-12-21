# T3 Code

The main conversation holds only the main loop. Each subagent works in its own thread.

- Launch every role with `delegate_task` and the title `<role>: <task>`. The roles are `explorer`, `researcher`, `verifier` and `worker`.
  The task is its brief. Each thread runs with the model and thinking of its role and applies the tools of its role.
  Pass `target` only when the user asks for a model or thinking, or to raise after a failure
  or for the final review before publishing. The caller's `target` overrides the configured table.
  When a failed wake ends with a relaunch line, relaunch once as that line says.
- A subagent's end wakes the main loop with its result. A question ends a subagent's turn.
  Answer it, or send a correction to the same thread, with `t3_thread_send`.
- A `worker` thread forks from the HEAD of the parent branch, so commit the changes it needs first. Uncommitted edits stay out of its copy.
- `delegate_task` always launches in async mode and returns at once. The foreground rule for `Agent` does not apply here.
  `Agent` is blocked for these roles.
- T3 creates the worker's worktree with `isolation: worktree` by default, and a branch that starts with `t3/`.
  It does so only when the conversation's project is the repository being changed. It does not report them.
  After the launch, find both with `git worktree list` and record the branch in the register.
- When the conversation runs in another folder, the main loop creates the worktree and the branch before the launch.
  It passes `isolation: shared` and puts the absolute path of the worktree in the brief.
  The other roles share the parent checkout.
- Run the checks in the worker's worktree path.
- At Close, remove each worker worktree and its branch by hand, because T3 does not.
