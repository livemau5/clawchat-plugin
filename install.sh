#!/bin/bash
# ============================================================================
# ClawChat Mobile Plugin — Installer
#
# Installs the clawchat-mobile plugin into your OpenClaw instance.
# Usage: curl -sL https://github.com/livemau5/clawchat-plugin/releases/download/clawchat-v0.1.0/install.sh | bash
# ============================================================================

set -euo pipefail

PLUGIN_NAME="clawchat-mobile"
RELAY_URL="ws://136.113.55.242:8787"
TARBALL_URL="https://github.com/livemau5/clawchat-plugin/releases/download/clawchat-v0.1.0/clawchat-mobile-v0.1.0.tar.gz"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

info()  { echo -e "${GREEN}[clawchat]${NC} $1"; }
warn()  { echo -e "${YELLOW}[clawchat]${NC} $1"; }
error() { echo -e "${RED}[clawchat]${NC} $1"; exit 1; }

# ── Step 1: Check prerequisites ──────────────────────────────────────────────

info "Checking prerequisites..."

command -v node >/dev/null 2>&1 || error "Node.js is required but not installed."
command -v npm  >/dev/null 2>&1 || error "npm is required but not installed."

NODE_VERSION=$(node -v | sed 's/v//' | cut -d. -f1)
if [ "$NODE_VERSION" -lt 18 ]; then
  error "Node.js 18+ is required (found v$(node -v))."
fi

# Find OpenClaw directory
OPENCLAW_DIR="${OPENCLAW_HOME:-$HOME/.openclaw}"
if [ ! -d "$OPENCLAW_DIR" ]; then
  error "OpenClaw directory not found at $OPENCLAW_DIR. Is OpenClaw installed?"
fi

EXTENSIONS_DIR="$OPENCLAW_DIR/extensions"
PLUGIN_DIR="$EXTENSIONS_DIR/$PLUGIN_NAME"
CONFIG_FILE="$OPENCLAW_DIR/openclaw.json"

info "OpenClaw directory: $OPENCLAW_DIR"

# ── Step 2: Download and extract plugin ──────────────────────────────────────

if [ -d "$PLUGIN_DIR" ]; then
  warn "Plugin directory already exists at $PLUGIN_DIR"
  warn "Updating existing installation..."
  rm -rf "$PLUGIN_DIR"
fi

mkdir -p "$PLUGIN_DIR"

info "Downloading plugin..."
if command -v curl >/dev/null 2>&1; then
  curl -sL "$TARBALL_URL" | tar xz -C "$PLUGIN_DIR"
elif command -v wget >/dev/null 2>&1; then
  wget -qO- "$TARBALL_URL" | tar xz -C "$PLUGIN_DIR"
else
  error "curl or wget is required to download the plugin."
fi

info "Plugin extracted to $PLUGIN_DIR"

# ── Step 3: Install dependencies ─────────────────────────────────────────────

info "Installing dependencies..."
cd "$PLUGIN_DIR"
npm ci --loglevel=error 2>&1 | tail -1 || npm install --loglevel=error 2>&1 | tail -1

info "Dependencies installed."

# ── Step 4: Patch openclaw.json ──────────────────────────────────────────────

info "Configuring OpenClaw..."

if [ ! -f "$CONFIG_FILE" ]; then
  warn "No openclaw.json found — creating minimal config."
  echo '{}' > "$CONFIG_FILE"
fi

# Use node to safely merge JSON config
node -e "
const fs = require('fs');
const configPath = '$CONFIG_FILE';
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

// Ensure plugins.entries exists
if (!config.plugins) config.plugins = {};
if (!config.plugins.entries) config.plugins.entries = {};

// Add clawchat-mobile plugin entry
config.plugins.entries['$PLUGIN_NAME'] = { enabled: true };

// Ensure channels exists
if (!config.channels) config.channels = {};

// Add clawchat-mobile channel config
config.channels['$PLUGIN_NAME'] = {
  enabled: true,
  relayUrl: '$RELAY_URL'
};

fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');
console.log('Config updated successfully.');
"

# ── Done ─────────────────────────────────────────────────────────────────────

echo ""
info "======================================"
info "  ClawChat Mobile plugin installed!"
info "======================================"
echo ""
info "Next step: restart your OpenClaw gateway."
echo ""
echo "  If running as a service:"
echo "    sudo systemctl restart openclaw-gateway"
echo ""
echo "  If running manually:"
echo "    openclaw gateway stop"
echo "    openclaw gateway run"
echo ""
info "Once the gateway restarts, open the ClawChat app"
info "on your phone — it will connect automatically."
echo ""
