# Gather

## Each search starts from a brief that carries the whole frame

Each search runs in a fresh context that sees only its brief. The brief names the full question,
the search's own sub-question, what the other sub-questions cover and the kind of source. The search
stays inside its angle and leaves the rest to the others. It only reads and changes nothing.

## A budget of about 10 queries bounds each search

The brief sets a budget of about 10 queries. When the budget runs out, the search returns the
findings it confirmed so far and names the gaps left, rather than searching on.

## A web search ranks its sources from official to secondary

Official documentation, specifications, papers, source code and the vendor's own pages are primary
sources. Articles and talks by technical writers are secondary sources, and each one is marked as
such. Pages are read as they load, without logging in or interacting with them.

## A code search reads the project as it stands

A code search reads the repository's code, tests, documents and history. The code is a primary
source for what the project does today.

## Each claim returns with its passage and its location

Each claim returns with the exact passage that supports it. A web claim cites its URL and version or
date. A code claim cites its file, line and commit. A claim inferred without a source is marked
unverified.
