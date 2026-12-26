# Release and rollback

## Release

GitHub Pages serves what the workflow in `.github/workflows/ci.yml` builds from `main`. A pull request runs lint, types, unit tests, the build, and the browser tests in Chromium, Firefox and WebKit. Only a push to `main` deploys, and only after all of them pass.

1. Work on a branch and open a pull request.
2. Set the version in `package.json` and write the section in `CHANGELOG.md`.
3. Take the pictures of the README again from the final build: `pnpm screenshots`.
4. Merge once every check is green, and wait for the deployment.
5. Compare the files of the live site with those of the build, then run the browser tests against it: `FRAMEPRINT_URL=https://jmjhocquard.github.io/frameprint/ pnpm test:e2e`.
6. Tag the merged commit and publish the GitHub release.

## Rollback

Every release is a tag, and its build depends only on the commit and the lockfile. To go back to v1.1.0 without rewriting history:

    git switch -c rollback main
    git restore --source=v1.1.0 --staged --worktree .
    git commit -m "Go back to v1.1.0"

Open a pull request from that branch and merge it. `git restore` with `--staged` and `--worktree` also removes files that v1.1.0 did not have, so the result is the tree of that tag.

To go back to v2.0.0, use that tag instead. Projects stay in the browser, but version 2.0.0 does not know everything that 2.1 can make: it draws the six artworks that are new in 2.1 as Barcode, arranges some layouts in its older way, and may pick other frames. Once such a project is changed there, it stays that way. Projects made with 2.0.0 and only opened in 2.1 look as before.

Projects are not lost by going back to version 1 either: version 1.1 does not use the browser's storage that version 2 keeps them in, and leaves it alone. They are there again once version 2 is.
