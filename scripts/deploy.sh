#!/usr/bin/env bash
# Deploys from this computer, no git on the server: sends the code of the last commit to the server
# with rsync, then builds and starts it there with docker compose.
#
#   scripts/deploy.sh mainnet root@<server>     # or set DEPLOY_TARGET=root@<server>
#   scripts/deploy.sh testnet root@<server>
#
# Each goes to its own folder on the server, /opt/ai-theatre-<mainnet|testnet>, whose .env names the
# instance (INSTANCE), its address, its Pi keys and its database. Only committed code goes; the
# folder's .env and config/ are never touched, and files deleted from the repo are deleted there too.
# The server needs rsync and Docker.
set -euo pipefail

case "${1:-}" in
  mainnet | testnet) ENVIRONMENT="$1" ;;
  *) echo "Usage: scripts/deploy.sh <mainnet|testnet> [root@server]" >&2; exit 1 ;;
esac
TARGET="${2:-${DEPLOY_TARGET:?Give the server as root@<server>, or set DEPLOY_TARGET}}"
DIR="/opt/ai-theatre-$ENVIRONMENT"

cd "$(git rev-parse --show-toplevel)"
[ -z "$(git status --porcelain --untracked-files=no)" ] || echo "Note: uncommitted changes are not deployed."

ssh "$TARGET" "test -f '$DIR/.env'" || { echo "$DIR/.env is missing on the server: set up $ENVIRONMENT first." >&2; exit 1; }

src="$(mktemp -d)"
trap 'rm -rf "$src"' EXIT
git archive HEAD | tar -x -C "$src"
echo "Sending $(git log --oneline -1) to $ENVIRONMENT"

rsync -az --delete --exclude /.env --exclude /config/ "$src/" "$TARGET:$DIR/"
ssh "$TARGET" "cd '$DIR' && docker compose up -d --build --remove-orphans --wait && docker image prune -f >/dev/null"
echo "Deployed $ENVIRONMENT."

# scripts/deploy.sh mainnet root@135.126.197.111
# scripts/deploy.sh testnet root@135.126.197.111