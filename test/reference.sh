#!/bin/bash
# Makes the version to compare with: this repository at an earlier commit, beside it in ../ref/3d (a git worktree, no second history).      reference.sh [commit, default: the last release tag, else HEAD]
cd "$(dirname "$0")/.." || exit 2
at=${1:-$(git describe --tags --abbrev=0 --match 'v*' 2>/dev/null || echo HEAD)}
if [ -d ../ref/3d ]; then git -C ../ref/3d checkout -q --detach "$at"; else git worktree add -q --detach ../ref/3d "$at"; fi && echo "../ref/3d is now $(git -C ../ref/3d log -1 --format='%h %s')"
