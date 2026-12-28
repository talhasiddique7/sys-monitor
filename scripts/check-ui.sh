#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pass_count=0
fail_count=0

pass() {
    echo "PASS: $1"
    pass_count=$((pass_count + 1))
}

fail() {
    echo "ERROR: $1" >&2
    fail_count=$((fail_count + 1))
}

require_pattern() {
    local file="$1"
    local pattern="$2"
    local label="$3"
    if grep -Eq "$pattern" "$file"; then
        pass "$label"
    else
        fail "$label"
    fi
}

require_file() {
    local file="$1"
    local label="$2"
    if [[ -f "$file" ]]; then
        pass "$label"
    else
        fail "$label"
    fi
}

echo "==> UI static checks"

for icon in cpu disk download gpu ram swap upload monitor-activity uptime; do
    require_file "$ROOT_DIR/icons/${icon}-symbolic.svg" "Bundled icon icons/${icon}-symbolic.svg"
done

require_pattern "$ROOT_DIR/metadata.json" '"49"' "Metadata supports GNOME 49"
require_pattern "$ROOT_DIR/metadata.json" '"50"' "Metadata supports GNOME 50"
require_pattern "$ROOT_DIR/extension.js" 'Math\.min\(520, availableWidth\)' "Popup width is capped at 520px"
require_pattern "$ROOT_DIR/extension.js" 'set_width\(width\)' "Popup uses the supported St width API"
if grep -Eq 'set_(min|max)_width\(' "$ROOT_DIR/extension.js"; then
    fail "Popup avoids unsupported St min/max width methods"
else
    pass "Popup avoids unsupported St min/max width methods"
fi

require_pattern "$ROOT_DIR/extension.js" 'style_class: .sysmon-dashboard-root.' "A single dashboard root owns the popup content"
require_pattern "$ROOT_DIR/extension.js" 'this\.menu\.box\.add_child\(this\._dashboard\)' "Dashboard is attached directly to popup content"
require_pattern "$ROOT_DIR/extension.js" 'this\.menu\.box\.add_style_class_name\(.sysmon-popup-surface.\)' "Glass surface is applied to popup content"
require_pattern "$ROOT_DIR/extension.js" 'row\.layout_manager\.homogeneous = !stacked' "Dashboard columns share equal widths"
if ! grep -q 'PopupMenu.PopupBaseMenuItem' "$ROOT_DIR/extension.js"; then
    pass "Dashboard and sections do not add PopupBaseMenuItem wrappers"
else
    fail "Dashboard and sections do not add PopupBaseMenuItem wrappers"
fi
require_pattern "$ROOT_DIR/extension.js" 'this\._dashboardRows, this\._middleRow, this\._bottomRow' "Rows reflow for narrow monitors"
require_pattern "$ROOT_DIR/extension.js" 'get_transformed_position\(\)' "Popup height is measured relative to the panel"
require_pattern "$ROOT_DIR/extension.js" 'this\._popupScroll\.set_height\(availableHeight\)' "Popup is capped to available monitor height"
require_pattern "$ROOT_DIR/extension.js" 'new St\.ScrollView' "Overflow has a native scroll fallback"
require_pattern "$ROOT_DIR/extension.js" 'this\._dashboard\.add_child\(header\)' "Header is directly inside the dashboard root"
require_pattern "$ROOT_DIR/extension.js" 'metricRow\.add_child\(this\._cpuItem\.item\)' "CPU and RAM share the first grid row"
require_pattern "$ROOT_DIR/extension.js" 'trafficRow\.add_child\(this\._diskItem\.item\)' "Disk and Network share the second grid row"
require_pattern "$ROOT_DIR/extension.js" 'middleRow\.add_child\(chartPanel\)' "History and system panels share the third grid row"
require_pattern "$ROOT_DIR/extension.js" 'bottomRow\.add_child\(memoryPanel\)' "Memory and storage use the bottom grid row"

require_pattern "$ROOT_DIR/stylesheet.css" 'spacing: 4px' "Dashboard spacing is compact and consistent"
require_pattern "$ROOT_DIR/stylesheet.css" 'sysmon-height-compact' "Short monitors use denser cards"
require_pattern "$ROOT_DIR/stylesheet.css" 'border-radius: 12px' "Cards share one corner radius"
require_pattern "$ROOT_DIR/stylesheet.css" 'background-color: transparent !important' "GNOME's internal menu surfaces are transparent"
require_pattern "$ROOT_DIR/stylesheet.css" 'rgba\(24,26,48,0\.72\)' "Unified dark popup surface token exists"
require_pattern "$ROOT_DIR/stylesheet.css" 'rgba\(255,255,255,0\.055\)' "Subtle card surface token exists"
require_pattern "$ROOT_DIR/stylesheet.css" 'font-variant-numeric: tabular-nums' "Live values use tabular numbers"
require_pattern "$ROOT_DIR/stylesheet.css" 'sysmon-pill' "Pill Style panel appearance is defined"
require_pattern "$ROOT_DIR/stylesheet.css" 'background-color: transparent' "Compact panel surface stays transparent"
require_pattern "$ROOT_DIR/stylesheet.css" 'height: 10px;' "Compact panel separators stay short"
require_pattern "$ROOT_DIR/stylesheet.css" 'sysmon-panel-box\.sysmon-pill \.sysmon-panel-progress' "Compact panel styles live usage bars"
require_pattern "$ROOT_DIR/stylesheet.css" 'sysmon-panel-box\.sysmon-pill\.sysmon-compact \.sysmon-panel-metric' "Compact mode reduces Pill Style metric width"
require_pattern "$ROOT_DIR/stylesheet.css" 'color: rgba\(246,245,244,0\.88\)' "Pill labels remain readable on dark panels"
require_pattern "$ROOT_DIR/extension.js" 'separator\.set_width\(pillStyle \? 1 : 8\)' "Modern separators stay narrow in Pill Style"
require_pattern "$ROOT_DIR/extensionLegacy.js" 'separator\.set_width\(pillStyle \? 1 : 8\)' "Legacy separators stay narrow in Pill Style"
if sed -n '/\.sysmon-panel-box\.sysmon-pill \.sysmon-panel-value {/,/^}/p' "$ROOT_DIR/stylesheet.css" | grep -Eq 'color[[:space:]]*:'; then
    fail "Compact panel preserves metric-specific value colors"
else
    pass "Compact panel preserves metric-specific value colors"
fi
require_pattern "$ROOT_DIR/extension.js" 'pill-style' "Modern extension reads the Pill Style setting"
require_pattern "$ROOT_DIR/extensionLegacy.js" 'pill-style' "Legacy extension reads the Pill Style setting"
require_pattern "$ROOT_DIR/extension.js" 'makePanelGauge' "Modern panel shows percentage progress rings"
require_pattern "$ROOT_DIR/extension.js" 'start \+ Math\.PI \* 2 \* pct / 100' "Modern progress ring follows the live percentage"
require_pattern "$ROOT_DIR/extensionLegacy.js" 'makePanelGauge' "Legacy panel shows percentage progress rings"
require_pattern "$ROOT_DIR/extensionLegacy.js" 'start \+ Math\.PI \* 2 \* pct / 100' "Legacy progress ring follows the live percentage"
require_pattern "$ROOT_DIR/prefs.js" 'Compact Panel Style' "Modern preferences expose Compact Panel Style"
require_pattern "$ROOT_DIR/prefsLegacy.js" 'Compact Panel Style' "Legacy preferences expose Compact Panel Style"
require_pattern "$ROOT_DIR/extension.js" 'makePanelProgressBar' "Modern panel creates compact usage bars"
require_pattern "$ROOT_DIR/extensionLegacy.js" 'makePanelProgressBar' "Legacy panel creates compact usage bars"
require_pattern "$ROOT_DIR/extension.js" "'intel_gpu_top', '-J'.*'-n', '2'" "Modern Intel GPU sampling requests finite samples"
require_pattern "$ROOT_DIR/extensionLegacy.js" "'intel_gpu_top', '-J'.*'-n', '2'" "Legacy Intel GPU sampling requests finite samples"
require_pattern "$ROOT_DIR/extension.js" 'Number\.parseFloat\(engine\?\.busy \?\? engine\)' "Modern Intel GPU parser accepts numeric and string values"
require_pattern "$ROOT_DIR/extensionLegacy.js" 'Number\.parseFloat\(engine && \(engine\.busy \?\? engine\)\)' "Legacy Intel GPU parser accepts numeric and string values"
require_pattern "$ROOT_DIR/stylesheet.css" '\.sysmon-panel-metric-heading \{ spacing: 4px; \}' "Panel metric headings have consistent spacing"
require_pattern "$ROOT_DIR/extension.js" 'metricKey: iconName' "Modern panel metrics retain their metric key"
require_pattern "$ROOT_DIR/extensionLegacy.js" 'metricKey: iconName' "Legacy panel metrics retain their metric key"
require_pattern "$ROOT_DIR/extension.js" "\['ram', 'swap'\]\.includes\(group\.metricKey\)" "Modern panel keeps RAM and Swap labels visible"
require_pattern "$ROOT_DIR/extensionLegacy.js" "\['ram', 'swap'\]\.includes\(group\.metricKey\)" "Legacy panel keeps RAM and Swap labels visible"
require_pattern "$ROOT_DIR/extension.js" 'group\.label\.visible = textLabels \|\| \(pillStyle && !compact\)' "Modern compact pill hides metric labels"
require_pattern "$ROOT_DIR/extensionLegacy.js" 'group\.label\.visible = textLabels \|\| \(pillStyle && !compact\)' "Legacy compact pill hides metric labels"
require_pattern "$ROOT_DIR/extension.js" 'const showSeparators = !compact && showPanelContent' "Modern compact mode hides panel separators"
require_pattern "$ROOT_DIR/extensionLegacy.js" 'const showSeparators = !compact && showPanelContent' "Legacy compact mode hides panel separators"
require_pattern "$ROOT_DIR/extension.js" "accessible_name: _\\('Open Settings'\\)" "Popup settings button has an accessible name"
require_pattern "$ROOT_DIR/extension.js" "this\._ext\.openPreferences\(\)" "Popup settings button opens preferences"
require_pattern "$ROOT_DIR/stylesheet.css" 'sysmon-header-action:hover' "Popup settings button has hover styling"
require_pattern "$ROOT_DIR/stylesheet.css" ':focus' "Time range controls have visible focus styling"
require_pattern "$ROOT_DIR/stylesheet.css" ':hover' "Cards and controls have hover styling"
require_pattern "$ROOT_DIR/stylesheet.css" 'sysmon-theme-light' "A light popup theme is defined"
if grep -Riq 'backdrop-filter' "$ROOT_DIR/stylesheet.css" "$ROOT_DIR/stylesheet-light.css"; then
    fail "GNOME stylesheets must not use backdrop-filter"
else
    pass "No unsupported backdrop-filter is used"
fi

require_pattern "$ROOT_DIR/extension.js" 'chartWidth / Math\.max\(1, history\.length - 1\)' "Metric sparklines use available width"
require_pattern "$ROOT_DIR/extension.js" 'width / Math\.max\(1, history\.length\)' "Network bars use available width"
require_pattern "$ROOT_DIR/extension.js" 'makeRingGauge|_ringSize' "Disk uses a ring gauge"
require_pattern "$ROOT_DIR/extension.js" 'pct > 90|pct >= 70' "Disk ring thresholds change color"
require_pattern "$ROOT_DIR/extension.js" 'Pango\.EllipsizeMode\.END' "System values ellipsize safely"
require_pattern "$ROOT_DIR/extension.js" 'set_tooltip_text' "Full system values remain available by tooltip"
require_pattern "$ROOT_DIR/extension.js" 'network-units' "Network unit preference remains connected"
require_pattern "$ROOT_DIR/extension.js" 'GLib\.timeout_add_seconds' "Refresh timer is registered"
require_pattern "$ROOT_DIR/extension.js" 'GLib\.source_remove\(this\._timerId\)' "Refresh timer is removed on disable"
require_pattern "$ROOT_DIR/extension.js" 'for \(const indicator of this\._indicators\)' "Indicators are destroyed on disable"
require_pattern "$ROOT_DIR/extension.js" 'disable\(\)' "Extension disable lifecycle exists"

for key in theme blur accent-color network-units temperature-unit; do
    require_pattern "$ROOT_DIR/schemas/org.gnome.shell.extensions.sysmon.gschema.xml" "name=\"${key}\"" "Setting ${key} remains available"
done

echo ""
echo "UI static checks: ${pass_count} passed, ${fail_count} failed"
if ((fail_count > 0)); then
    exit 1
fi
