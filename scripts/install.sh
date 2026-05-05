#!/usr/bin/env bash
# install.sh — install or uninstall the dashboard as a launchd login item
# Usage: ./scripts/install.sh [uninstall]

set -euo pipefail

PLIST_LABEL="org.joeybream.dashboard"
PLIST_PATH="$HOME/Library/LaunchAgents/${PLIST_LABEL}.plist"
DASHBOARD_DIR="$(cd "$(dirname "$0")/.." && pwd)"
LOG_DIR="$HOME/Library/Logs/dashboard"
NODE_PATH="$(command -v node)"
NPM_PATH="$(command -v npm)"

if [[ "${1:-}" == "uninstall" ]]; then
  echo "Uninstalling dashboard launch agent..."
  launchctl unload "$PLIST_PATH" 2>/dev/null || true
  rm -f "$PLIST_PATH"
  echo "Done. The dashboard will no longer start on login."
  exit 0
fi

echo "Installing dashboard launch agent..."
mkdir -p "$LOG_DIR"

cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"
  "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${PLIST_LABEL}</string>

  <key>ProgramArguments</key>
  <array>
    <string>${NPM_PATH}</string>
    <string>run</string>
    <string>start</string>
  </array>

  <key>WorkingDirectory</key>
  <string>${DASHBOARD_DIR}</string>

  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
    <key>NODE</key>
    <string>${NODE_PATH}</string>
  </dict>

  <key>RunAtLoad</key>
  <true/>

  <key>KeepAlive</key>
  <true/>

  <key>StandardOutPath</key>
  <string>${LOG_DIR}/stdout.log</string>

  <key>StandardErrorPath</key>
  <string>${LOG_DIR}/stderr.log</string>
</dict>
</plist>
EOF

# Build the app first so `npm run start` works
echo "Building dashboard (this may take a moment)..."
cd "$DASHBOARD_DIR"
npm run build

launchctl load "$PLIST_PATH"
echo "Done. The dashboard will start automatically on login and is now running."
echo "Logs: $LOG_DIR"
echo ""
echo "To uninstall: ./scripts/install.sh uninstall"
