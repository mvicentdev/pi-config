# T3 Code

The main conversation holds only the main loop. Each subagent works behind its own thread.

- Launch a subagent with `delegate_task` and the title `<role>: <task>`. The task is the subagent's
  brief as for `Agent`.
- An `explorer`, `researcher` or `verifier` goes by `delegate_task`; a `worker` stays a native `Agent`
  with `cwd`.
- A subagent's end wakes the main loop with its result. A question ends a subagent's turn; answer or
  follow it up with `t3_thread_send`.
