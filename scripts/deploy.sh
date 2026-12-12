#!/usr/bin/env bash
# Deploys from this computer, no git on the server: sends the code of the last commit to the server
# with rsync, then builds and starts it there with docker compose.
#
#   scripts/deploy.sh root@<server>            # or set DEPLOY_TARGET
#
# Only committed code goes (uncommitted changes don't). On the server, DIR's .env and config/ are
# never touched; files deleted from the repo are deleted there too. The server needs rsync and Docker.
set -euo pipefail

TARGET="${1:-${DEPLOY_TARGET:?Usage: scripts/deploy.sh root@<server>}}"
DIR="${DIR:-/opt/ai-theatre}"

cd "$(git rev-parse --show-toplevel)"
[ -z "$(git status --porcelain --untracked-files=no)" ] || echo "Note: uncommitted changes are not deployed."

src="$(mktemp -d)"
trap 'rm -rf "$src"' EXIT
git archive HEAD | tar -x -C "$src"
echo "Sending $(git log --oneline -1)"

ssh "$TARGET" "mkdir -p '$DIR'"
rsync -az --delete --exclude /.env --exclude /config/ "$src/" "$TARGET:$DIR/"
ssh "$TARGET" "cd '$DIR' && docker compose up -d --build --remove-orphans --wait && docker image prune -f >/dev/null"
echo "Deployed."
