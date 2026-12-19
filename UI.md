ROLE
You are a senior GNOME Shell / GTK4 UI engineer and visual designer. You will audit, fix and restyle my existing "System Monitor" GNOME extension popup (and its top-bar indicator) into a modern glassmorphism design.

FIRST, INSPECT THE PROJECT (do this before changing anything)

1. Read metadata.json, extension.js, stylesheet.css and any other source files. Identify: GNOME Shell version(s) supported, whether the UI is built with St (Shell Toolkit) widgets, GTK4/libadwaita, or something else, and how the graphs are drawn (St.DrawingArea / Cairo / other).
2. Tell me the stack you found, then proceed. Target: Ubuntu 26.10 (GNOME Shell 49/50). Use only APIs valid for that version (ESM imports, `export default class ... extends Extension`). Do not use deprecated APIs.

CURRENT BUGS TO FIX

1. Missing/empty icons: header (left of "System Monitor"), Network card icon, and the Uptime icon (shows a warning triangle). Use valid symbolic icons from the Adwaita/GNOME icon theme (e.g. utilities-system-monitor-symbolic, computer-symbolic, network-wireless-symbolic, drive-harddisk-symbolic, media-memory-symbolic / custom bundled SVGs). Bundle my own SVGs in /icons if a theme icon may not exist, and verify every icon actually resolves. Add a fallback icon so nothing is ever blank.
2. Graphs are tiny and pushed to the bottom-right of cards. Make each graph fill the card width, with consistent padding, auto-scaled Y-axis (0-100% for percent metrics), and smooth line + soft gradient area fill underneath.
3. Disk card shows only a flat line. Replace it with a meaningful visual: a circular ring gauge (used %) with used/total in GB, plus read/write speed in small text. Color changes by threshold (<70% green/teal, 70-90% amber, >90% red).
4. Layout inconsistencies: Disk and Network cards have different widths, gaps between rows differ. Rebuild with a strict grid: 2 columns, equal widths, 16px gap, 20px outer padding, equal card heights per row.
5. Truncated text (Kernel "7.3.0-15-ge..."): use ellipsize with a tooltip showing the full value, or let the value wrap onto a second line. Never clip silently.
6. Network card: align "KB/s" units, show upload/download as two clearly labeled rows with arrow icons, auto-switch units (KB/s, MB/s), and make the bar chart fill the full card width.
8. Top-bar indicator: keep the colored CPU/RAM/Swap/Disk/UP/DOWN readout but make it a single rounded translucent pill, with consistent spacing and fixed-width numbers (tabular figures) so the bar doesn't jitter as values change. Make which items show configurable.
9. Fix any console errors, memory leaks, or unremoved timers: all timeouts, signals and actors must be cleaned up in disable(). Use a single refresh loop (default 1s, configurable) instead of multiple timers.

TARGET DESIGN: "AURORA GLASS" (inspired by the Aladin OS concept: frosted glass cards over a soft lavender-indigo gradient)
Design tokens (put them in one place, as CSS variables or a constants file):

- Dark theme (default):
  - panel background: rgba(24, 26, 48, 0.55) with 1px border rgba(255,255,255,0.14)
  - card background: rgba(255,255,255,0.06) to rgba(255,255,255,0.10) on hover, 1px border rgba(255,255,255,0.12), inner top highlight rgba(255,255,255,0.18)
  - background gradient behind the panel: linear 135deg #2a2d5e -> #5b63b7 -> #8a93d9 (soft indigo/lavender)
- Light theme (optional toggle, matches screenshot 1): panel rgba(255,255,255,0.45), cards rgba(255,255,255,0.55), text #2b2f66, gradient #e8e6f5 -> #8e98d6.
- Accent colors: CPU #34d3a3 (teal-green), RAM #a78bfa (violet), Disk #fbbf24 (amber), Network down #5eb6f5 (sky blue), Network up #34d3a3, Danger #f87171.
- Radius: panel 28px, cards 20px, buttons/pills 999px, progress bars 999px.
- Shadow: 0 10px 30px rgba(10,12,40,0.35) on the panel, 0 4px 14px rgba(10,12,40,0.20) on cards.
- Font: rounded humanist sans (Nunito or system "Cantarell"/Inter fallback). Title 16px/600, card label 12px/600 uppercase-ish with 0.04em spacing, big metric value 28px/700, secondary text 11px at 65% opacity. Use tabular numbers for all live values.
- Spacing scale: 4 / 8 / 12 / 16 / 20 / 24.
- Motion: 150-200ms ease-out transitions for hover/press, smooth value tweening on gauges (no jumpy updates), no animation when `Clutter` reduced-motion/animations are disabled.

COMPONENTS TO BUILD

- Header: icon + "System Monitor" + subtitle + a "Live" pill with a pulsing dot + refresh + settings icon buttons.
- CPU card: circular progress ring (like the 82% ring in the reference) with % in the center, temperature below, and a smooth sparkline underneath.
- RAM card: ring or mini area chart + used/total GB.
- Disk card: ring gauge as described above.
- Network card: up/down rows + full-width bar chart with rounded bars.
- Big "CPU Usage" history chart with 1m / 5m / 15m / 1h segmented control (pill style, active segment gets accent fill + glow). Gridlines at 0/50/100% at 8% opacity, smooth curve (Catmull-Rom or monotone cubic), gradient fill, and a hover tooltip showing value + time.
- System info card: OS, Kernel, Uptime, Hostname with proper icons, value text right-aligned, ellipsized safely.
- Memory & Storage bars: rounded 8px progress bars with percent labels, animated width.
- Optional: top-processes list (top 3 by CPU) in a glass card.

GLASS IMPLEMENTATION RULES (important, GNOME-specific)

- GNOME Shell's St CSS does NOT support `backdrop-filter`. Do not use it. Achieve glass with: semi-transparent rgba backgrounds, a subtle gradient (`background-gradient-direction`, `background-gradient-start/end`), 1px translucent borders, and box-shadow.
- For real background blur, add a real blur using `Shell.BlurEffect` (or Clutter effect) applied to a background actor behind the panel, with sigma ~30-40. Make it optional in preferences and gracefully fall back to the translucent look if the effect fails. Also document that the "Blur my Shell" extension can provide system-wide blur if the user wants it.
- Keep text contrast WCAG AA (4.5:1) against the worst-case background; add a subtle text-shadow if needed.
- Respect the user's dark/light system preference (org.gnome.desktop.interface color-scheme) and update live when it changes.

ARCHITECTURE & QUALITY REQUIREMENTS

- Split code into modules: data providers (cpu.js, memory.js, disk.js, network.js, system.js), UI components (card.js, ring.js, sparkline.js, segmentedControl.js), a theme/tokens file, and a single scheduler. Keep each file small and documented.
- Read data from /proc and /sys (no shell-outs in the hot loop); handle missing sensors (no temperature -> hide the temp text, don't show 0 or NaN).
- Ring buffer for history (don't grow arrays forever).
- Add a prefs window (libadwaita, prefs.js) with: refresh rate, theme (auto/dark/light), blur on/off + strength, accent color, which items appear in the top bar, units (KB/s vs Mbps), temperature unit.
- Use GSettings schema for all options; compile schemas.
- The popup must adapt: min width 420px, max 560px; on small screens/HiDPI it must not overflow.
- Accessibility: every icon-only button has an accessible name and tooltip; full keyboard navigation and visible focus ring.
- No hard-coded pixel sizes outside the tokens file. Support scaling factors 100% / 125% / 150% / 200%.

WORKFLOW

1. Give me a short audit report (bullets) of what you found and the root cause of each bug above.
2. Propose the file structure and show it to me.
3. Implement step by step: (a) fix bugs and layout grid, (b) apply theme and glass styling, (c) new gauges/charts, (d) prefs window, (e) cleanup/leak check.
4. After each step, tell me how to test it: `gnome-extensions disable/enable <uuid>`, `journalctl -f -o cat /usr/bin/gnome-shell`, and for nested testing `dbus-run-session -- gnome-shell --nested --wayland`.
5. At the end, provide: full changed files, install instructions, a before/after list of changes, and a short list of known limitations.

ACCEPTANCE CHECKLIST (you must verify every item)
[ ] No empty icon slots anywhere
[ ] All cards equal width per row, 16px gaps, aligned baselines
[ ] Every graph fills its card and has a sensible scale
[ ] Disk card has a real gauge with thresholds
[ ] No truncated text without tooltip
[ ] Looks like frosted glass over a gradient in both dark and light themes
[ ] No errors in journalctl after 10 minutes of runtime; no growing memory
[ ] disable() fully removes all actors, signals, timers
[ ] Works on GNOME Shell 49/50 on Ubuntu 26.10
