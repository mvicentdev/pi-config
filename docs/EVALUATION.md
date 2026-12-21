# EVALUATION.md

How the rules for agents earn their place. The grader `evals/flow/grade.py` reads how the agents
followed each rule in real sessions. The suite `evals/tasks/run.py` checks the work left on fixed tasks.

## When to run it

A rule costs context in every session. So it stays only while it changes what the agents do.

- Run the report before you change a rule, and again after enough sessions under the new rules.
- Run it when the user asks how the agents follow their rules.
- Write the report outside the repository: `python3 evals/flow/grade.py --report --out /tmp/<work>/report.md`.
- Read the outcome measures first. They count corrections, main loop cost, subagent cost and failed
  subagents, per rules version and per week. The report also estimates subagent launches, replies ending
  in a question and avoidable questions. It estimates repeated requests, recap openings and handoff
  requests. It estimates user stops, guard blocks and read ban bypasses.
- A rules version is a commit on main that changed anything the live agent runs, evals aside. The report
  lists each one, newest first, and estimates whether a revert undid it within 7 days.
- Child threads count as subagents. The report links each one to the session that launched it, so
  their cost and guard blocks reach the parent. It also counts the child threads it could not link.
- The estimates come from patterns in the text. Check a session by hand before you change a rule.

## Rubric

Each rule line has one entry in `evals/flow/rubric.json`. Its tag says who measures it.

- `hook`: an extension imposes the rule, so the report does not grade it.
- `script`: the grader answers it from the session file.
- `judge`: a reviewer answers it, because a script gives false alarms.
- `unmeasured`: no session shows whether the rule was followed.
- A test fails when a rule line has no entry or an entry has no rule line. Update the rubric with the rule.

## Judged answers

A script cannot judge intent. A reviewer in a fresh context can.

- Print the assignment of one session with `grade.py --judge <session id>`.
- Give it to a read-only `verifier`. The verifier returns yes, no or n.a., the entry ids and one
  quote of at most 20 words for each question.
- Save the answers as JSON outside the repository and pass them with `--answers <file>`.
- The report marks these answers as judged.

## Rule changes

The user pays for each rule in every session. So a change shows its effect in numbers.

- Prove a rule change with the bench, and read the report before and after it, under the same period length.
- Sessions differ in task and model, so they cannot be compared. The bench holds both constant.
- Run the same cases with `--pin-model <pattern>` so both variants use one model, and `-k 10` or more per variant.
- The installed rules are the baseline, the commit before the change. The candidate is a checkout of the changed rules, passed with `--rules <dir>`.
  For the effect of one rule, the baseline holds the rule and the candidate is the checkout without it.
- `run` prints the passes of both variants per case and their mean. To compare two result files, run
  `run.py compare <baseline>/runs.jsonl <candidate>/runs.jsonl`. The difference is candidate minus baseline.
- Keep the change when the candidate passes more, or as often at lower cost, on every case.
- Read the report's table of sessions per model first, so a model change is not taken for a rules effect.
- A rule whose pass rate shows no relation to any outcome is a candidate. Propose its deletion to
  the user, with the report.
- A rule that a hook could impose and that is broken in most sessions is a candidate for a hook.
  Propose the hook to the user.

## Task runs

An agent can follow every rule and leave the work undone. The tasks in `evals/tasks/cases/` catch that.

- `python3 evals/tasks/run.py check` proves each verifier with no model: solutions pass, shortcuts fail.
- Before a change to the rules, the extensions or a model, run `run.py run` with `--ref <commit>`, `--model <pattern>`,
  `--subagent-models <file>` or a mix. That candidate runs beside the installed one, which keeps its default models.
- The file goes over the user's `subagent-models.json`, field by field, for the candidate only. A figure is compared
  only with runs of the same `fingerprint`, or with the candidate of the same `run`.
- `run` compares the two task by task. Few tasks are not evidence: p is how likely the split is by chance.
  An errored run does not count. The means per run move sooner: cost, seconds, turns, blocked calls, answer words.
- A task comes from a failure seen in a real session. Its verifier may read the session in the run directory.
- Each run has a bare `origin`. A task's `setup.sh` prepares its start. Its `reply.md` follows the first turn, as the go.
