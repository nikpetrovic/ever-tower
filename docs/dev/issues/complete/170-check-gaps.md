# 170: More gaps in the safety check in pi

**Status:** complete (EVRTWR-170-FIX, 2 January 2027)

A second automated review, of 169, found these:

- **`git checkout a.ts && git merge x`** on `develop` counted as having left `develop`. Now only a new branch, `switch`, or a branch that exists does.
- **Git with two folders** (`--git-dir` and `--work-tree`): both count as changed, and a push or merge belongs to the one with the history.
- **Values of flags** were taken for places: `git worktree add -b x ../y`, `git clone x ../y --depth 1`, `find -L ../x -delete`, `env --chdir=../x`, `env -iC ../x`.
- **Shells that read from a pipe** with more words: `bash -`, `bash -o pipefail`, `bash /dev/stdin`, or in a group.
- **Commands inside others** now know the branch and git folder from outside, and `eval 'cd x'` changes the folder.
- **`xargs`** asks when the list comes from somewhere that can't be told, such as `cat list.txt`.
- **`git difftool`** can start any program, so it asks.

The check reads commands without running them, so there will always be a way around it for someone who looks for one. It is there for mistakes. What must never happen needs a limit outside of the agent, such as a protected branch on GitHub.
