# WORKFLOW.md

How a change travels from the request to its close, with the tool each step uses. The user specifies,
approves and discards. A project's skill that defines its own procedure outranks this file.

## 1. Classify

A change built on a wrong reading of the request wastes the user's review.

- Open the notes file, `notes.md`, in `.agents/artifacts/<work>/` when the project ignores that directory, or in `/tmp/<work>/` otherwise.
- Write there the triage, the outcome the user will see and the checks that will prove it.
- A direct change goes to Plan. When the user vetoes it, stop, keep what is built and ask.
- A direct change that uncovers a product decision moves to Specify.

Done when the notes file holds the triage, the outcome and each check.

## 2. Specify

Only the user knows what the product must do. Only a change with open product decisions takes this step.

- The `vault` skill writes it, with the criteria, the user's decisions, the scope left out and the assumptions.

Done when the user approves the specification in writing.

## 3. Plan

Two workers that share a file undo each other's work, so each one gets its own worktree.

- Size the design first.
- One `worker` takes the work by default. Up to five take tasks that share no file and no contract.
- Tasks that depend on one another go to one worker, resumed for each next task.
- Each worker works in its own worktree and branch, forked from the parent branch, where the task
  started. A branch the host creates at launch is recorded in the register after the launch.
- When the host creates no worktree, use the repository's worktree command and branch rules if it
  has them, else the `worktrunk` skill. Run its `wt` commands as `git wt`: `wt` is another program.
- Without rules, the branch is `<conventional-commit-type>/<concept>-<operation>` in kebab-case.
- Before a parallel launch, write to the notes file the names, interfaces and form the workers share.
- Open the register, `register.md`, beside the notes file: one line per thing the flow creates.

Done when any design the change takes is approved, each task has its written assignment, and the
register lists each worktree and branch.

## 4. Build

A test written after the code proves only what the code already does.

- The worker's prompt lists each acceptance criterion and names the notes file. While building, the worker runs only the tests of the area it touches.
- Each behaviour leaves a test of its real use. A fix's test or run takes the user's failing path.
- Each process starts tethered to its worktree.
- With a specification, the worker writes one test per criterion and sees it fail before the code.
- Those tests stay as written. The worker reports any change to them, and it is reviewed apart.
- An open product decision stops the worker. The user's answer joins the decisions, and work goes on.

Done when each report gives the failing run of each criterion test and what the worker started.

## 5. Check

An author tends to confirm its own work, so the main loop runs the checks.

- Read the diff against the request first, and add to the register what the worker started.
- The project's tests are the gate. Run them with static analysis and style check once in the worktree, and commit what passes.
- A criterion without a test that proves it is named as a gap before Review.
- With several workers, merge their branches into one integration branch and run the checks there.
- Keep the exit code and the output of each command as the evidence.

Done when every check exits 0 on the branch to integrate. A failure goes to Correct, and Review waits.

## 6. Review

The user gives the go on the reviewer's word, so a `verifier` starts without the worker's context.

- Its prompt carries the base of the diff and the depth, which follows the risk.
- Full depth applies to a change the user could not undo alone or that touches money, permissions, stored data, published history or a guard.
  Any other change gets one pass: the verifier runs the tests itself and reads the diff against the request.
- Full depth reviews the diff of the branch against the parent branch, criterion by criterion. Without a specification, it reviews the diff
  against the request and its declared outcome. It gives one verdict per criterion with the test that proves it, and one for the change.
- A finding is also a test that does not prove its criterion, or one that does not match the failing run the worker reported.
- After a correction, it reviews only the diff of the correction and re-runs the tests, unless that touches a risk area.
- A change that cannot be undone gets its final review on a model from another vendor than the author's, if configured.
- The main loop names each finding it discards, with the reason. One that breaks the request blocks.

Done when the change has a passing verdict, and each criterion has one at full depth. A failure goes to Correct.

## Correct

Repeated attempts cost more than the user's guidance, so they have a limit.

- Resume the worker that wrote the change. On an integration branch, resume the owner of the failing file.
- One correction follows the first attempt, so a change has two reviews at most. Check and Review failures count together.
- A correction the user asks for and a new product decision stay out of that count.
- After the failed correction, commit the work as it stands on its branch, unpublished.
- Write the failure report in a note beside the specification, or in the report to the user. Then remove the worktree and the processes.
- The user chooses: another correction with guidance, the user's own hands or discard.

Done when the failed step passes, or the user has chosen.

## 7. Integrate

The user answers for what is published.

- The `review-guard` extension refuses a push, a merge request or a merge into the default branch until a user message follows the last change.
- Ask for the go in the form the `feedback-reminder` extension sets. The destination is the parent branch, unless the user names another.
- Ask once, after each criterion has evidence or is a manual check. Ask no more until the user answers.
- After the go, merge the branch into the destination and push it, unless the user keeps it local.
  The project's merge request skill does it when the project has one.
- A correction the user asks for resumes the same worker. Check runs again, and Review covers the fix.

Done when the change is integrated where the user said, or discarded.

## 8. Close

Leftover worktrees and processes confuse the next task, so Close runs by itself, without asking.

- Walk the register and remove each entry, with the repository's own cleanup command when it ships one.
- Force a process that will not stop, and report it.
- Then the `worktrunk` skill prunes each merged or stale worktree left behind.
- Until the user says discard, every branch and every entry that holds unpublished work stays.

Done when the register holds only such work, and the report names what was removed and kept.
