# NAMING.md

How things are named, so that a name tells what a thing is without opening it.

## Code

A reader scans names far more often than bodies. So a name carries the meaning.

- Functions, variables and files are snake_case.
- Classes are PascalCase.
- A function is named for what it returns or what it does, as a verb for an action.
- A boolean reads as a question, for example `is_paid` or `has_stock`.
- A unit goes in the name when a number has one, for example `delay_seconds`.
- An abbreviation is spelled out unless the whole team says it aloud, such as `id` or `url`.
- A name keeps one meaning in the whole project. A second meaning gets a second name.

## Storage

A table outlives the code that first used it. So its names are plain and stable.

- A table is plural and a column is singular, both in snake_case.
- A foreign key is the singular table name followed by `_id`.
- A timestamp column ends in `_at` and a date column ends in `_on`.
- A column is renamed only with a migration that the user approved.

## Failures

- Error codes follow `.agents/docs/ERRORS.md`.
- A test name follows `.agents/docs/TESTING.md`.
