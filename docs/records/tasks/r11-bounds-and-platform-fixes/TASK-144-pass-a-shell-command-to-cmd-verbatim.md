---
status: closed
release: r11-bounds-and-platform-fixes
number: 144
size: S
prd: PRD-002.R16
---

# TASK-144 — Pass a `!` command to cmd.exe verbatim

Lives in `docs/work/tasks/<rNN-slug>/` with status `planned` or `active`;
`make close DOC=<this file>` in the landing commit sets `closed` and moves it to
`docs/records/tasks/`.

## Spec

Size S, `fix`, the owner's decision of 2026-10-17 (1.0.0 known issue; risk
row 4). On native Windows `shellInvocation` (`src/bash.ts`) spawns
`%ComSpec% /d /s /c <command>` with array arguments and `shell: false`; Node
quotes the command for the Windows command line and escapes `"` as `\"`,
which cmd.exe does not read, so a command containing `"` may be cut short.
PRD-002.R16 and DES-004 Shell escape state the intended shape.

Acceptance:

- AC-1: On native Windows, `!echo "a b"` and a command holding `%`, `&` or `|`
  behave as the same line typed in cmd.exe.
- AC-2: The WSL and POSIX shapes are unchanged.
- AC-3: A unit test asserts that the win32 invocation carries
  `windowsVerbatimArguments: true` and the command as one quoted argument,
  and that the other platforms carry neither.
- AC-4: The owner's run on Windows is recorded; the notes' known issue is dropped.

## Scope

Expected files: `src/bash.ts`, `tests/bash.test.mjs`, DES-004 Shell escape,
`RELEASE_NOTES.md`.

Negative scope: the `claude.cmd` launch quoting (`windowsQuote`,
`src/protocol/client.ts`, PRD-001 launch arguments), the WSL shape.

## Plan

Build the win32 line as `/d /s /c "<command>"` with
`windowsVerbatimArguments: true`, the form cmd.exe's `/s` rule strips. Test
first, `make verify`, then a manual row on the F15's native profile recorded
in `docs/records/verification/`.

Rejected: refusing `"` (quoting is legitimate in a shell line); escaping it
(cmd.exe has no escape for `"` inside a `/c` string).

## Run log

No Windows host was available to the implementer: the run of AC-1 and its record in `docs/records/verification/` are owed to the owner.

## Independent review

Not required (S)

## Outcome

- [x] AC-1: run on Windows 11 (f15) through `runShellCommand` with Windows Node: `"a b"`, `&`, `|`, `%OS%` behave as typed in cmd.exe ([record](../../verification/2026-12-20-task-144-windows-cmd.md)); a multi-line command is refused (review fix).
- [x] AC-2: the POSIX and WSL branches are untouched; test "carry no verbatim flag".
- [x] AC-3: `tests/bash.test.mjs` asserts `windowsVerbatimArguments: true` and `"<command>"` as one argument on win32, neither elsewhere.
- [x] AC-4: the run is recorded (same record). Deviation: run by the agent on the owner's Windows machine with Node, not by the owner in Obsidian; both spawn through `child_process`. The 1.0.0 known issue stays in that release's notes; the Unreleased notes state the fix.

Accepted.
