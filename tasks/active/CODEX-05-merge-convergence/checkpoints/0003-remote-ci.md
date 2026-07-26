# CODEX-05 Remote CI Checkpoint

- Pull request: `4`
- GitHub Actions run: `30194116104`
- Initial failure: Ubuntu governance correctly rejected four XY hashes whose
  objects were absent from the remote repository.
- Resolution: published the retained XY-001, XY-002, and XY-003 branches without
  recreating their worktrees or changing their commits.
- Rerun result: migration, integration/Compose build, Playwright, Ubuntu static,
  and Windows static all succeeded.
- Playwright: 4 passed.
- No check was skipped or bypassed.

The final evidence-only commit must pass the same gates before pull request 4 is
merged.
