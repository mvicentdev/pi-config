---
name: research
description: Research a broad topic in official documentation, technical writing and the project's code, and leave a verified report that later work builds on. Use for a survey, a comparison or a question with several angles. Not for a single fact.
---

# Research

## The report is the verified knowledge that later work starts from

A research produces the knowledge that later work starts from. While the user carries on the
conversation, all later work on the topic builds on the report instead of searching again. The
report therefore holds only claims that a search sourced and an independent check confirmed. It
states openly what remains unresolved.

## The coordinator splits and writes while isolated searches gather and isolated checks confirm

The coordinator keeps its context for the user. It splits the question, launches each search and
each check, writes the report and tells the user the outcome. It never searches or reads a source
itself. Each search and each check runs in its own fresh context, which sees only the brief its
module defines. Independent searches and checks run at the same time.

## Four modules take a question to a verified report

Each module stands alone, with its own input, behaviour and output.

| Phase | Module | Done when |
| --- | --- | --- |
| Scope | [SCOPE.md](references/SCOPE.md) | Every part of the request falls under exactly one sub-question. |
| Gather | [GATHER.md](references/GATHER.md) | Each sub-question has its findings. |
| Report | [REPORT.md](references/REPORT.md) | Each claim that bears on the question appears once in the report. |
| Verify | [VERIFY.md](references/VERIFY.md) | Every claim passes or sits in the unresolved part. |

After Gather, run Gather once more only for the gaps that would change the conclusion. Every other
gap goes to the unresolved part of the report.

## The hand-off gives the user the conclusion and later work the report

Give the user a short summary with the reading taken, the conclusion, the report's path and what
remains unresolved.
Each later brief on the topic names that path, so the work starts from verified claims.

## Each later doubt reuses the modules on the point the report lacks

Answer each later doubt from the report while the conversation deepens the topic. When the report
lacks the answer, run Gather and Verify on that point, then add the confirmed claims to the report.
When a code claim's commit differs from the repository's, run Verify on it before an answer uses it.
