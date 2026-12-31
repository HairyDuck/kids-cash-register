#!/usr/bin/env bash
# Prepare a Linux Mint Cinnamon computer that only runs Kids Cash Register.
#
# Run as the desktop user, from the repository root:
#   bash deploy/linux-mint-kiosk.sh
#
# Undo with:
#   bash deploy/linux-mint-kiosk.sh --undo
#
# The script keeps Wi-Fi, sound, USB, the display manager and SSH.
# It does not change the disk layout or turn off security updates.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STATE_DIR="/var/lib/kids-cash-register-kiosk"
SERVICE_NAME="kids-cash-register"
UNIT_PATH="/etc/systemd/system/${SERVICE_NAME}.service"
LIGHTDM_PATH="/etc/lightdm/lightdm.conf.d/50-kids-cash-register.conf"
SYSCTL_PATH="/etc/sysctl.d/50-kids-cash-register.conf"
CPU_UNIT_PATH="/etc/systemd/system/kids-cash-register-performance.service"

if [ "${1:-}" = "--undo" ]; then
    UNDO=1
else
    UNDO=0
fi

if [ "$(id -u)" -eq 0 ]; then
    echo "Run this as the desktop user, not with sudo. It will ask for a password when needed." >&2
    exit 1
fi

if [ ! -f /etc/linuxmint/info ] && ! grep -qi 'linux mint' /etc/os-release 2>/dev/null; then
    echo "This script is for Linux Mint." >&2
    exit 1
fi

USER_NAME="$(id -un)"
USER_HOME="$(getent passwd "$USER_NAME" | cut -d: -f6)"
AUTOSTART_DIR="$USER_HOME/.config/autostart"
AUTOSTART_FILE="$AUTOSTART_DIR/kids-cash-register.desktop"

need() {
    command -v "$1" >/dev/null 2>&1 || {
        echo "Missing command: $1" >&2
        exit 1
    }
}

need sudo
need systemctl

save_gsetting() {
    local schema="$1" key="$2"
    local current
    if grep -q "^$schema $key " "$STATE_DIR/gsettings.bak" 2>/dev/null; then
        return
    fi
    current="$(gsettings get "$schema" "$key" 2>/dev/null || true)"
    if [ -n "$current" ]; then
        printf '%s %s %s\n' "$schema" "$key" "$current" >> "$STATE_DIR/gsettings.bak"
    fi
}

set_gsetting() {
    local schema="$1" key="$2" value="$3"
    if gsettings writable "$schema" "$key" >/dev/null 2>&1; then
        save_gsetting "$schema" "$key"
        gsettings set "$schema" "$key" "$value" || true
    fi
}

undo() {
    echo "Removing the till kiosk setup."
    sudo systemctl disable --now "$SERVICE_NAME.service" 2>/dev/null || true
    sudo systemctl disable --now kids-cash-register-performance.service 2>/dev/null || true
    sudo rm -f "$UNIT_PATH" "$CPU_UNIT_PATH" "$LIGHTDM_PATH" "$SYSCTL_PATH"
    sudo systemctl daemon-reload
    sudo systemctl unmask sleep.target suspend.target hibernate.target hybrid-sleep.target 2>/dev/null || true
    sudo systemctl enable --now bluetooth.service 2>/dev/null || true
    rm -f "$AUTOSTART_FILE" "$AUTOSTART_DIR/mintwelcome.desktop"
    if [ -f "$STATE_DIR/gsettings.bak" ]; then
        while read -r schema key value; do
            [ -n "${schema:-}" ] || continue
            gsettings set "$schema" "$key" "$value" || true
        done < "$STATE_DIR/gsettings.bak"
    fi
    sudo rm -rf "$STATE_DIR"
    echo "Done. Reboot to return to the normal desktop."
}

if [ "$UNDO" -eq 1 ]; then
    undo
    exit 0
fi

echo "Setting up Kids Cash Register for $USER_NAME."

sudo apt-get update
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y \
    python3 python3-venv python3-pip curl espeak-ng chromium

if [ ! -x "$ROOT/.venv/bin/python" ]; then
    python3 -m venv "$ROOT/.venv"
fi
"$ROOT/.venv/bin/pip" install -r "$ROOT/requirements.txt"

sudo mkdir -p "$STATE_DIR"
sudo chown "$USER_NAME:$USER_NAME" "$STATE_DIR"
# Keep the first snapshot so a second run can still be undone.
if [ ! -f "$STATE_DIR/gsettings.bak" ]; then
    : > "$STATE_DIR/gsettings.bak"
fi

# Start the till server at boot, reachable only on this computer.
sudo tee "$UNIT_PATH" >/dev/null <<EOF
[Unit]
Description=Kids Cash Register kids till
After=network-online.target
Wants=network-online.target

[Service]
User=$USER_NAME
WorkingDirectory=$ROOT
ExecStart=$ROOT/.venv/bin/python app.py
Environment=KIDS_TILL_HOST=127.0.0.1
Environment=KIDS_TILL_PORT=8080
Environment=KIDS_TILL_KIOSK_PID_FILE=$USER_HOME/.cache/kids-cash-register-kiosk.pid
Restart=on-failure

[Install]
WantedBy=multi-user.target
EOF

# Keep the CPU awake. This PC is a desktop, so the extra heat is acceptable.
sudo tee "$CPU_UNIT_PATH" >/dev/null <<'EOF'
[Unit]
Description=Keep the till CPU at full speed
After=multi-user.target

[Service]
Type=oneshot
ExecStart=/bin/sh -c 'for governor in /sys/devices/system/cpu/cpu*/cpufreq/scaling_governor; do [ -f "$governor" ] && echo performance > "$governor"; done'
RemainAfterExit=yes

[Install]
WantedBy=multi-user.target
EOF

# Less swapping on a machine with little memory and a spinning disk.
sudo tee "$SYSCTL_PATH" >/dev/null <<'EOF'
vm.swappiness=10
EOF
sudo sysctl --system >/dev/null

# Do not sleep or suspend while the till is in use.
sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target

# Bluetooth is unused by the USB scanner. Wi-Fi stays on for product lookups.
if systemctl list-unit-files bluetooth.service >/dev/null 2>&1; then
    sudo systemctl disable --now bluetooth.service || true
fi

# Log straight into the desktop, then open the till.
if [ -d /etc/lightdm ]; then
    if getent group nopasswdlogin >/dev/null; then
        sudo usermod -aG nopasswdlogin "$USER_NAME"
    fi
    sudo mkdir -p /etc/lightdm/lightdm.conf.d
    sudo tee "$LIGHTDM_PATH" >/dev/null <<EOF
[Seat:*]
autologin-user=$USER_NAME
autologin-user-timeout=0
EOF
fi

set_gsetting org.cinnamon.desktop.interface enable-animations false
set_gsetting org.cinnamon.desktop.interface enable-hot-corners false
set_gsetting org.cinnamon.muffin attach-modal-dialogs false
set_gsetting org.gnome.desktop.interface enable-animations false
set_gsetting org.gnome.desktop.session idle-delay 0
set_gsetting org.gnome.desktop.screensaver lock-enabled false
set_gsetting org.gnome.desktop.screensaver idle-activation-enabled false
set_gsetting org.cinnamon.desktop.screensaver lock-enabled false
set_gsetting org.cinnamon.desktop.screensaver idle-activation-enabled false
set_gsetting org.cinnamon.settings-daemon.plugins.power sleep-inactive-ac-timeout 0
set_gsetting org.cinnamon.settings-daemon.plugins.power sleep-inactive-ac-type nothing
set_gsetting org.cinnamon.settings-daemon.plugins.power idle-dim-time 0
set_gsetting org.nemo.desktop home-icon-visible false
set_gsetting org.nemo.desktop trash-icon-visible false
set_gsetting org.nemo.desktop computer-icon-visible false

# Skip the Mint welcome screen and the update reminder at login.
set_gsetting org.linuxmint.welcome-screen show-at-startup false
mkdir -p "$AUTOSTART_DIR"
cat > "$AUTOSTART_DIR/mintwelcome.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Name=Welcome Screen
Hidden=true
EOF

chmod +x "$ROOT/deploy/start-till-kiosk.sh"
cat > "$AUTOSTART_FILE" <<EOF
[Desktop Entry]
Type=Application
Name=Kids Cash Register
Comment=Open the till full screen
Exec=$ROOT/deploy/start-till-kiosk.sh
X-GNOME-Autostart-enabled=true
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now "$SERVICE_NAME.service"
sudo systemctl enable --now kids-cash-register-performance.service

echo
echo "Kids Cash Register will start full screen after the next reboot."
echo "To leave the till, press Ctrl+Alt+F3 and log in."
echo "To undo this setup: bash deploy/linux-mint-kiosk.sh --undo"
echo "If the screen stays black, edit deploy/start-till-kiosk.sh and remove --disable-gpu."
