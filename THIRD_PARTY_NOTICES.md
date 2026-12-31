# Third-party notices

pi-kit is distributed under GPL-3.0-only; see [LICENSE](LICENSE).

---

`skills/rdd/` is a port of the `rdd` skill from https://github.com/veschin/skilliosis by veschin.
Only the `~/.omp/agent/managed-skills/` paths in `SKILL.md` were adapted to `~/.pi/agent/skills/`;
all other 39 files are byte-for-byte identical to the upstream skill. The directory moved from
`rdd/` to `skills/rdd/`; this move changed no file contents.

The upstream repository does not declare a license.

---

`skills/write-a-skill/SKILL.md` is a condensed adaptation of the `write-a-skill` skill from
https://github.com/veschin/skilliosis by veschin (upstream declares no license).
The 120-line port was reduced to 22 lines preserving the hard gates, tool/recipe
class split (>=90% scripts for tool skills), scout/action script rules and live
Pi verification. The directory moved from `write-a-skill/` to `skills/write-a-skill/`;
this move changed no file contents.
