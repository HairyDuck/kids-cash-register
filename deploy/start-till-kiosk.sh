#!/usr/bin/env bash
# Open the till full screen once the local server answers.
# Started from the desktop autostart entry written by linux-mint-kiosk.sh.
set -euo pipefail

URL="http://127.0.0.1:8080"
HEALTH="$URL/api/health"

# Keep the screen on. A kids till should not blank or lock.
if command -v xset >/dev/null 2>&1; then
    xset s off || true
    xset s noblank || true
    xset -dpms || true
fi

for _ in $(seq 1 60); do
    if curl -fsS "$HEALTH" >/dev/null 2>&1; then
        break
    fi
    sleep 1
done

if ! curl -fsS "$HEALTH" >/dev/null 2>&1; then
    echo "Kids Cash Register did not start on $URL" >&2
    exit 1
fi

browser=""
for candidate in chromium chromium-browser google-chrome; do
    if command -v "$candidate" >/dev/null 2>&1; then
        browser="$candidate"
        break
    fi
done

if [ -z "$browser" ]; then
    echo "Install Chromium to open the till full screen." >&2
    exit 1
fi

# Record the kiosk browser PID (exec keeps this PID) so Shopkeeper can close it.
PID_FILE="${KIDS_TILL_KIOSK_PID_FILE:-$HOME/.cache/kids-cash-register-kiosk.pid}"
mkdir -p "$(dirname "$PID_FILE")"
printf '%s\n' "$$" > "$PID_FILE"

# --disable-gpu suits older Intel graphics, such as the Acer Aspire Z3731.
# Drop that flag if the screen stays black or drawing is slow.
exec "$browser" \
    --kiosk \
    --disable-gpu \
    --no-first-run \
    --disable-session-crashed-bubble \
    --disable-infobars \
    --noerrdialogs \
    --autoplay-policy=no-user-gesture-required \
    --check-for-update-interval=31536000 \
    --app="$URL"
