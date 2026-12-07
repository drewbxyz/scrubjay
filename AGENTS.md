# ScrubJay

- See [CONTEXT.md](CONTEXT.md) for domain terms and code ownership.
- See [Testing](README.md#testing) for verification commands and the services they use.

## Pull request delivery

- Before each commit or amend, run `git status --short` and read the full `git diff --cached`. Compare each staged hunk with the intended change. Unstage unrelated hunks with `git restore --staged -p` so local edits stay in the working tree. Review the staged diff again after adjusting it.
- Check the PR's release impact before committing. If the change affects the shipped bot, including tracing or runtime changes in a workspace dependency, confirm the PR includes a matching `.changeset/*.md` entry for `bot` with the appropriate bump and release note. Stage any missing entry and review it with the code. Documentation-only workflow edits need no bot changeset.
- After the final push, compare `git rev-parse HEAD` with `gh pr view --json headRefOid --jq .headRefOid`. Use `gh run list --workflow status-checks.yml --event pull_request --commit <head-sha> --json databaseId,headSha,url` to find the run for that commit and PR, then run `gh run watch <run-id> --exit-status`. Confirm both **Status Checks** and **Bot Docker Smoke** succeeded and re-read the PR head before reporting the SHA and run link. If the head changes, repeat for the new SHA. A missing or pending run leaves verification open.
