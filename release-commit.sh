#!/bin/sh
# For an app that links this folder instead of pinning a commit: its production build takes whatever files are here, so
# its release check calls this before anything else.
#   parts=$(sh ../web-parts/release-commit.sh) || exit 1   # then name the release <app's commit>+parts-$parts
# Prints this copy's short commit. Refuses (exit 1) a copy with a file that is in no commit, or a commit not pushed to
# main: nobody could tell afterwards what shipped.
set -eu
cd "$(dirname "$0")"
unset $(git rev-parse --local-env-vars) # a git hook that runs a release passes its own repository on
# Every file: git can be set to leave out the ones in no commit (status.showUntrackedFiles).
changed=$(git status --porcelain --untracked-files=all)
if [ -n "$changed" ]; then
  printf 'WEB_PARTS_NOT_CLEAN: a production release ships only a commit; commit these in web-parts, or set them aside:\n%s\n' "$changed" >&2
  exit 1
fi
if ! git merge-base --is-ancestor HEAD origin/main; then
  printf 'WEB_PARTS_NOT_PUSHED: %s is not on origin/main; push web-parts first.\n' "$(git rev-parse --short HEAD)" >&2
  exit 1
fi
git rev-parse --short HEAD
