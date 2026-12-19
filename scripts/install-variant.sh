#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UUID="$(jq -r '.uuid' "$ROOT_DIR/metadata.json")"
VARIANT="${1:-}"

if [[ -z "$VARIANT" ]]; then
    if ! SHELL_VERSION_OUTPUT="$(gnome-shell --version 2>&1)"; then
        echo "ERROR: could not detect the GNOME Shell version." >&2
        echo "Ensure gnome-shell is installed or pass gnome40-44/gnome45-51 explicitly." >&2
        exit 1
    fi

    if [[ "$SHELL_VERSION_OUTPUT" =~ GNOME[[:space:]]Shell[[:space:]]([0-9]+)([.]|$) ]]; then
        SHELL_MAJOR="${BASH_REMATCH[1]}"
    else
        echo "ERROR: could not parse GNOME Shell version: ${SHELL_VERSION_OUTPUT}" >&2
        exit 1
    fi

    case "$SHELL_MAJOR" in
        40|41|42|43|44) VARIANT="gnome40-44" ;;
        45|46|47|48|49|50|51) VARIANT="gnome45-51" ;;
        *)
            echo "ERROR: GNOME Shell ${SHELL_MAJOR} is not supported (supported versions: 40-51)." >&2
            exit 1
            ;;
    esac
fi

case "$VARIANT" in
    gnome40-44|gnome45-51) ;;
    *)
        echo "ERROR: unknown variant: ${VARIANT} (expected gnome40-44 or gnome45-51)." >&2
        exit 1
        ;;
esac

ZIP="$ROOT_DIR/dist/${UUID}-${VARIANT}.shell-extension.zip"
EXT_DIR="$HOME/.local/share/gnome-shell/extensions/$UUID"

for command in glib-compile-schemas gnome-extensions gsettings; do
    if ! command -v "$command" >/dev/null 2>&1; then
        echo "ERROR: required command not found: $command" >&2
        exit 1
    fi
done

if [[ ! -f "$ZIP" ]]; then
    echo "ERROR: zip not found: $ZIP" >&2
    echo "Run: make pack-dual" >&2
    exit 1
fi

echo "==> Install variant: $VARIANT"
gnome-extensions disable "$UUID" 2>/dev/null || true
rm -rf "$HOME/.local/share/gnome-shell/extension-updates/$UUID" 2>/dev/null || true
if ! gnome-extensions install --force "$ZIP"; then
    echo "ERROR: GNOME Shell could not install the ${VARIANT} extension bundle." >&2
    exit 1
fi

if [[ ! -f "$EXT_DIR/metadata.json" ]]; then
    echo "ERROR: extension bundle was installed, but metadata was not found at: $EXT_DIR" >&2
    exit 1
fi

glib-compile-schemas "$EXT_DIR/schemas/"
mkdir -p "$HOME/.local/share/glib-2.0/schemas"
cp "$EXT_DIR/schemas/org.gnome.shell.extensions.sysmon.gschema.xml" "$HOME/.local/share/glib-2.0/schemas/"
glib-compile-schemas "$HOME/.local/share/glib-2.0/schemas/"

if gnome-extensions enable "$UUID" >/dev/null 2>&1; then
    sleep 2
    if ! EXTENSION_INFO="$(gnome-extensions info "$UUID" 2>&1)"; then
        echo "ERROR: could not read the GNOME Shell extension state after enabling ${UUID}." >&2
        printf '%s\n' "$EXTENSION_INFO" >&2
        exit 1
    fi
    STATE="$(awk -F': ' '/^[[:space:]]*State:/ {print $2; exit}' <<< "$EXTENSION_INFO")"
    if [[ -z "$STATE" ]]; then
        echo "ERROR: GNOME Shell did not report a state for ${UUID}." >&2
        printf '%s\n' "$EXTENSION_INFO" >&2
        exit 1
    fi
    if [[ "$STATE" == "ERROR" ]]; then
        echo "ERROR: GNOME Shell reports ${UUID} in ERROR state; the current session may still have a cached failed load." >&2
        echo "Restart GNOME Shell (log out and back in on Wayland), then check: gnome-extensions info ${UUID}" >&2
        exit 1
    fi
    if [[ "$STATE" != "ACTIVE" ]]; then
        echo "ERROR: ${VARIANT} was installed, but GNOME Shell reports state '${STATE:-unknown}'." >&2
        echo "The current Shell session may still have the previously loaded extension code." >&2
        echo "Start a fresh GNOME session, then check: gnome-extensions info ${UUID}" >&2
        exit 1
    fi
else
    if gnome-extensions info "$UUID" >/dev/null 2>&1; then
        echo "ERROR: ${VARIANT} was installed, but the extension could not be enabled." >&2
        echo "Run 'gnome-extensions enable ${UUID}' from an active GNOME session." >&2
        exit 1
    fi

    ENABLED_EXTENSIONS="$(gsettings get org.gnome.shell enabled-extensions)"
    ENABLED_EXTENSIONS="${ENABLED_EXTENSIONS#@as }"
    if [[ "$ENABLED_EXTENSIONS" != *"'$UUID'"* ]]; then
        if [[ "$ENABLED_EXTENSIONS" == "[]" ]]; then
            ENABLED_EXTENSIONS="['$UUID']"
        elif [[ "$ENABLED_EXTENSIONS" == \[*\] ]]; then
            ENABLED_EXTENSIONS="${ENABLED_EXTENSIONS%]}"
            ENABLED_EXTENSIONS+=", '$UUID']"
        else
            echo "ERROR: could not read org.gnome.shell enabled-extensions." >&2
            exit 1
        fi
        gsettings set org.gnome.shell enabled-extensions "$ENABLED_EXTENSIONS"
    fi

    STATE="pending GNOME Shell restart"
    echo "GNOME Shell has not discovered the newly installed extension in this session."
    echo "It is queued to enable; log out and back in to load it."
fi

VERSION="$(jq -r '.version' "$EXT_DIR/metadata.json")"
SHELL="$(jq -r '."shell-version" | join(", ")' "$EXT_DIR/metadata.json")"
echo "==> Installed: v${VERSION} | GNOME ${SHELL} | state ${STATE}"
