#!/data/data/com.termux/files/usr/bin/bash
# Start Prutster S21 backend + Cloudflare Worker DO bridge in native Termux.
set -euo pipefail
export PREFIX=/data/data/com.termux/files/usr
export HOME=/data/data/com.termux/files/home
export PATH="$PREFIX/bin:/system/bin"
export TMPDIR="$PREFIX/tmp"
mkdir -p "$HOME/.prutster" "$TMPDIR"
chmod 700 "$HOME/.prutster"
cd "$HOME/tune-rush-solo"
exec "$PREFIX/bin/python3" -u "$HOME/tune-rush-solo/prutster_service.py" >> "$HOME/tune-rush-solo/prutster.out.log" 2>&1
