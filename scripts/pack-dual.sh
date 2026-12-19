#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${1:-${ROOT_DIR}/dist}"
VERIFY="$ROOT_DIR/scripts/verify-zip.sh"

need_cmd() {
    if ! command -v "$1" >/dev/null 2>&1; then
        echo "ERROR: required command not found: $1" >&2
        exit 1
    fi
}

need_cmd jq
need_cmd gnome-extensions
need_cmd unzip
need_cmd bash

UUID="$(jq -r '.uuid' "${ROOT_DIR}/metadata.json")"
DOMAIN="$(jq -r '."gettext-domain" // .uuid' "${ROOT_DIR}/metadata.json")"
mkdir -p "${OUT_DIR}"
TMP_ROOT="$(mktemp -d)"
cleanup() {
    rm -rf "${TMP_ROOT}"
}
trap cleanup EXIT

bash "${ROOT_DIR}/scripts/build-locale.sh"

pack_variant() {
    local variant="$1"
    local shell_versions_json="$2"
    local extension_src="$3"
    local prefs_src="$4"

    local tmp_dir="${TMP_ROOT}/${variant}"
    mkdir -p "${tmp_dir}"

    cp "${ROOT_DIR}/stylesheet.css" "${ROOT_DIR}/stylesheet-light.css" "${ROOT_DIR}/stylesheet-dark.css" "${tmp_dir}/"
    cp -R "${ROOT_DIR}/icons" "${tmp_dir}/"
    cp -R "${ROOT_DIR}/schemas" "${tmp_dir}/"
    cp "${ROOT_DIR}/${extension_src}" "${tmp_dir}/extension.js"
    cp "${ROOT_DIR}/${prefs_src}" "${tmp_dir}/prefs.js"

    jq --argjson versions "${shell_versions_json}" '."shell-version" = $versions' \
        "${ROOT_DIR}/metadata.json" > "${tmp_dir}/metadata.json"

    gnome-extensions pack "${tmp_dir}" --force --out-dir "${tmp_dir}" --podir="${ROOT_DIR}/po" --gettext-domain="${DOMAIN}" --extra-source=icons --extra-source=stylesheet-light.css --extra-source=stylesheet-dark.css >/dev/null

    local packed_zip="${tmp_dir}/${UUID}.shell-extension.zip"

    bash "$VERIFY" "$packed_zip" "$variant" "${shell_versions_json}"
}

echo "==> Pack dual variants (shared stylesheet.css + icons)"
pack_variant "gnome40-44" '["40","41","42","43","44"]' "extensionLegacy.js" "prefsLegacy.js"
pack_variant "gnome45-51" '["45","46","47","48","49","50","51"]' "extension.js" "prefs.js"

GNOME40_ZIP="${OUT_DIR}/${UUID}-gnome40-44.shell-extension.zip"
GNOME45_ZIP="${OUT_DIR}/${UUID}-gnome45-51.shell-extension.zip"
mv "${TMP_ROOT}/gnome40-44/${UUID}.shell-extension.zip" "${GNOME40_ZIP}"
mv "${TMP_ROOT}/gnome45-51/${UUID}.shell-extension.zip" "${GNOME45_ZIP}"
echo "    Created ${GNOME40_ZIP}"
echo "    Created ${GNOME45_ZIP}"

# Default local / EGO upload artifact = current GNOME line
cp "${GNOME45_ZIP}" "${ROOT_DIR}/${UUID}.shell-extension.zip"
cp "${GNOME45_ZIP}" "${ROOT_DIR}/sysmon.shell-extension.zip"

echo "==> Dual pack complete:"
ls -lh "${GNOME40_ZIP}" "${GNOME45_ZIP}"
