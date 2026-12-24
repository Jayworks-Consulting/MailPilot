#!/bin/bash
# MailPilot for Mac: double-click this file to start MailPilot and open it in your browser.
# First time only: open Terminal, type  chmod +x  then a space, drag this file into the window, press Enter.
# If macOS says it cannot verify the file, right-click it, choose Open, then Open again.

cd "$(dirname "$0")" || exit 1
PORT="${PORT:-3417}"

if ! command -v node >/dev/null 2>&1; then
  echo
  echo "MailPilot needs Node.js, which is not installed on this Mac."
  echo "Opening the download page. Install the LTS version, then double-click this file again."
  open "https://nodejs.org/en/download"
  read -r -p "Press Enter to close this window."
  exit 1
fi

if ! node -e "const [a, b] = process.versions.node.split('.').map(Number); process.exit(a > 22 || (a === 22 && b >= 13) ? 0 : 1)"; then
  echo
  echo "Your Node.js is too old ($(node -v)). MailPilot needs version 22.13 or newer."
  echo "Opening the download page. Install the LTS version, then double-click this file again."
  open "https://nodejs.org/en/download"
  read -r -p "Press Enter to close this window."
  exit 1
fi

# First start only: fetch the few packages MailPilot needs.
if [ ! -d node_modules ]; then
  echo "Setting up MailPilot for the first time (this takes a minute)..."
  npm install --omit=dev || { read -r -p "Setup failed. Press Enter to close."; exit 1; }
fi

# Already running? Just open it.
if lsof -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "MailPilot is already running. Opening it in your browser."
  open "http://localhost:$PORT"
  exit 0
fi

(sleep 2; open "http://localhost:$PORT") &
echo "MailPilot is starting. Leave this window open while you use it; close it (or press Control+C) to stop."
node server.js
