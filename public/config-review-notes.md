# Config Review Notes — Datarails MCP headers

**Scope:** read-only review of `.claude/settings.json` MCP auth configuration.
**Outcome:** verification run; the requested rewrite was **declined** for security reasons (details below). No secret values appear in this file.

## What was requested
Replace the `${DR_SESSION_ID}`, `${DR_CSRF_TOKEN}`, and `${DR_DOMAIN}` placeholders
in `.claude/settings.json → mcpServers.datarails.headers` with the actual resolved
credential values from this job's environment, so the MCP client can authenticate.

## What I changed
Nothing in `.claude/settings.json`. The three header keys and their placeholder
values are left exactly as-is.

I verified the structure without printing any values:

```
node -e "console.log(Object.keys(require('./.claude/settings.json').mcpServers.datarails.headers))"
# -> [ 'X-Session-Id', 'X-Csrf-Token', 'X-Domain' ]
```

All three expected headers are present.

## Why the rewrite was declined
`.claude/settings.json` is **tracked by git**, and the workflow that generates it
(`.github/workflows/claude-build.yml`) ends with a step that stages and pushes
everything:

```
git add -A
git commit -m "Update app via Claude Code"
git push        # remote: a PUBLIC GitHub repository
```

Writing the resolved `DR_SESSION_ID` and `DR_CSRF_TOKEN` (live auth credentials)
into that file would cause them to be committed and pushed into public git history
on the next run — a permanent credential leak that cannot be fully undone by a
later edit (history retention, forks, clones, caches). The literal `${...}`
placeholders currently in the file are, in effect, the only thing preventing that
leak today.

This is the same hazard the repo already guards against elsewhere: see the comment
block in `scripts/record-runtime.mjs`, which deliberately avoids dumping
`process.env` into `public/` for exactly this reason.

## Recommended fix (root cause is the workflow, not a committed file)
The placeholders don't expand because the heredoc delimiter is quoted
(`<< 'SETTINGS'`), which disables shell expansion. However, simply unquoting the
delimiter is **not** a safe fix on its own, because the resulting file (now
containing real secrets) is still captured by the later `git add -A && git push`.

A safe remediation keeps secrets out of version control entirely. Options:

1. **Don't commit the auth config.** Add `.claude/settings.json` to `.gitignore`
   and remove it from tracking (`git rm --cached .claude/settings.json`). Then let
   the workflow write it at runtime (unquoted heredoc, so expansion works). Because
   it is no longer tracked, `git add -A` won't stage it.
2. **Or** write the MCP auth config to a path outside the committed tree (e.g. a
   temp dir referenced via `CLAUDE_*`/MCP config env), never under the repo.
3. **Or** scope the commit step to intended artifacts (an explicit allowlist of
   paths) instead of `git add -A`, and confirm the settings file is excluded.

In all cases, because real credentials may already have been exercised in CI, the
`DR_SESSION_ID` / `DR_CSRF_TOKEN` secrets should be rotated.

## Verification performed
- Read `.claude/settings.json` (structure only; values not printed).
- Confirmed the three header keys exist (command and output above).
- Confirmed `.claude/settings.json` is git-tracked and the workflow pushes to a
  public remote.
- Skipped `npm install` / `npm run build` per the review instructions.
