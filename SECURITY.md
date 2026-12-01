# Security

The study validator reads submitted files as data, uses the base revision's
item rules, and caps input bytes and chess search work. The workflow fetches
the proposed merge, checks its identity and both parents against the event,
and runs the gate and validator from the base checkout with read-only access.
Repository transfer and runner startup occur before the study's work limit
applies.

Public automatic merging depends on the desk enforcing a trusted check
definition and a passing result for the current head and base at merge time.
The repository's CODEOWNERS file lists protected paths. Required review and
required-check enforcement are hosting settings. The index build rechecks
the complete merged collection for duplicate positions before publication.

## Removals

A study that was already merged can be removed only by the project's creator,
through the desk. The desk's GitHub App then opens a pull request from a
`desk/remove-<item>` branch of this repository that deletes exactly one study
file. `desk-check` accepts a deletion only when the pull request's author is
that App (its user id is `desk_bot_id` in `desk/project.json` on the base
branch), the branch is in this repository and has that name, and nothing else
changes. A removal pull request from anyone else is rejected by the check.

## Reporting a problem

If you find a way to do any of the above, **report it privately**. Do not open
a public issue or a pull request that demonstrates it, because pull requests
are public the moment they are opened.

1. Use GitHub's private vulnerability reporting on this repository
   ("Security" tab, then "Report a vulnerability"), or
2. contact the project creator, `@msanchezgrice`, directly.

Include the exact file name, file contents and pull request title you would
use, and what you expected to happen. A minimal reproduction in a fork is
ideal; please keep the fork private or delete it after reporting.

## Scope

In scope: `.github/workflows/`, `tools/`, `desk/project.json`, `desk/items/`,
and anything those run. Out of scope: the content of merged files (report those
as a normal issue), and GitHub itself.
