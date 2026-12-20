# TASK-144: `!` commands on native Windows cmd.exe

Date: 2026-12-20. Host: f15, Windows build 10.0.26300 (Windows 11), Node
from `C:\Program Files\nodejs`. Run by the agent on the owner's machine, not
in Obsidian: the plugin's `runShellCommand` (bundle `tests/.build/bash.mjs`
from branch `r11`) spawned by Windows Node, the same `child_process.spawn`
Obsidian's Electron uses.

| Command | Output | Same as typed in cmd.exe |
| --- | --- | --- |
| `echo "a b"` | `"a b"` | yes |
| `echo a & echo b` | `a` (with a trailing space) and `b` on two lines | yes (echo keeps the space before `&`) |
| `echo x\| findstr x` | `x` | yes |
| `echo %OS%` | `Windows_NT` | yes |
| `echo "quoted & safe"` | `"quoted & safe"` | yes |
| `echo 100%% done` | `100%% done` | yes (`%%` stays outside a batch file) |
| `echo a` + line break + `echo b` | refused: runs only the first line | refusal, by design |

Exit code 0 for each run. Not covered: a vault run in Obsidian on Windows.
