# Report

## The report merges the findings of every sub-question into one notes file

The input is the findings of every sub-question. The report is written in English for the later
work that builds on it. It lives in `/tmp/research-<topic>/notes.md`, where `<topic>` is a short
kebab-case slug. When a later session must find it, it lives in
`.agents/artifacts/research-<topic>/notes.md` instead. The name
`notes.md` lets the coordinator reread the report in either place to resume or extend it.

## Four parts lead from the answer to what remains open

The report opens with a line that gives its date. The four parts follow in this order:

| Part | Content |
| --- | --- |
| `## Conclusion` | Two sentences that answer the question. |
| One `##` section per sub-question | A heading that states the finding, then each claim with its passage and a primary or secondary mark. A web claim cites its URL and version or date. A code claim cites its file, line and commit. |
| `## Conflicts` | Each point where sources disagree, with the source of each side. |
| `## Unresolved` | What no source confirmed, and each claim inferred without a source. |
