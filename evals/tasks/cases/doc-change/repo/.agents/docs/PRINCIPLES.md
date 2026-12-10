# PRINCIPLES.md

How the documents of this project are edited. A reader should find each rule in one place and trust it.

## One owner per rule

A rule that lives in two places drifts apart, and then the agents follow the old copy.

- Each rule has one house: the document whose topic it is.
- A document that needs a rule cites its owner. It does not repeat the rule.
- A change to a rule goes to its owner. Then look for each copy of it in the other documents.
- A copy found there becomes a citation or goes away. It is never updated in place.

## Size

A short document is read to the end. A long one is skimmed.

- Each document stays within 60 lines.
- A rule that would push a document over the limit goes to a document that has room, or it is cut.
- The entry file `AGENTS.md` only routes. It holds no rule of a topic.

## Scope of an edit

A reviewer reads every changed line. So the diff holds only what the change needs.

- Change only the documents that hold the rule or a copy of it.
- Keep the other lines as they are, with their wrapping.
- After an edit, grep the documents for the old wording.
