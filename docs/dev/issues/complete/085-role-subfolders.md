# 085: Subfolders of the folder for own roles

**Status:** done (EVRTWR-085-FIX), found by a security review of 084 on 30 December 2026

Claude Code also reads roles in subfolders and behind links, but EverTower only checked and listed the files directly in the folder. Another account could have been able to change a file there unnoticed, and a second file with the same name stayed hidden.

EverTower now looks at the same files as Claude Code: every folder and file has to be safe from other accounts, roles in subfolders are listed, and two with the same name count for nobody until one is renamed. A folder with more than 300 folders in it is refused.

**Afterwards (EVRTWR-086-FIX, same day):** a second review found that the check skipped what it couldn't open, and looked only at the end of a link. Now nothing is skipped: a link inside the folder, or anything EverTower can't open, is refused, and roles that are already in use then count for nobody until that is solved. The limit is 1000 folders.

**EVRTWR-087-FIX, same day:** something that can't be checked in the own folder could also hide a role with the name of a personal or an included one. Those then count for nobody too. A project's own file always comes first in Claude Code, so it isn't affected.

**EVRTWR-088-FIX, 30 December 2026:** the same names were compared source by source, which kept leaving cases out. Now there is one comparison: EverTower collects every role file Claude Code can find in and below its personal folder, also through links, and in the project. If two have the same name, upper and lower case aside, neither counts. A link that still leads to an earlier own folder is included.
