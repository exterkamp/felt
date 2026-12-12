#!/bin/sh
# The studio's dev server, on the port devrun hands it, open to the LAN and
# tailnet (raw IPs need no allowed-hosts entry) so it can be tried on a phone:
#   devrun up --name felt-studio --port-env PORT -- studio/scripts/serve.sh   (from the felt repo root)
[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null && nvm use 24 >/dev/null
cd "$(dirname "$0")/.." || exit 1
# The player every export carries, rebuilt as its sources change - so an
# export always has the runtime the studio is running. Stopped with the server.
node scripts/build-player.mjs --watch &
watcher=$!
trap 'kill $watcher 2>/dev/null' EXIT INT TERM
npx ng serve --host 0.0.0.0 --port "${PORT:-4392}"
