# 169: The safety check in pi misses some commands

**Status:** complete (EVRTWR-169-FIX, 2 January 2027)

An automated security review of 167 found ways in which a command did something that the check didn't see:

- **Branches:** `git checkout develop && git merge x` was judged by the branch before the command. The check now follows the branch, takes `git pull <remote> <other branch>` as a merge, and asks when it can't tell the branch.
- **Behind other commands:** `timeout`, `nice`, `xargs`, `sudo -u`, `env -S`, `find -exec` and `find -delete`.
- **Text for a shell:** `bash <<EOF`, `bash <<< …`, `cat … | sh`, and `$(…)` in a text. What comes from elsewhere, such as `curl … | sh`, asks.
- **Git:** `--git-dir`, `--work-tree`, `GIT_DIR`, the target of `clone`, `init` and `worktree add`. Aliases and unknown subcommands ask, because they can be anything.
- **Folder:** `cd x && echo $(touch a)` was judged in the folder before `cd`.
- **Nested too deeply to read:** asks, instead of letting it through.
- **"Yes, for this session"** isn't offered for a place that can't be told, because it would count for every place.
- **Deleting** in another project (`rm`, `unlink`) and `dd of=` ask too, also without `safe-guard`.

It still prevents mistakes, not every trick: what a script or a program changes by itself can't be seen.

Tried on 6,942 real commands of a worker: in 57 of them the place couldn't be told. Reading a command takes about a millisecond at most.
