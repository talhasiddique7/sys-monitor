# System Monitor v13

## Highlights

- Redesigned the popup as a wide Aurora-style resource dashboard with live metric cards, history charts, and quick access to preferences.
- Added Pill Style panel indicators with compact usage bars and percentage gauges.
- Expanded preferences for panel placement, CPU/GPU controls, resource visibility, and extension information.
- Added disk usage monitoring and support for installing the matching GNOME Shell variant.
- Refined compact layouts and added a demo animation.
- Fixed production checks when the UI check script is not executable.

## Contributors and thanks

- [@talhasiddique7](https://github.com/talhasiddique7) — release maintainer and author of the dashboard, panel, monitoring, preferences, and packaging work.
- [@mariorobertofortunato](https://github.com/mariorobertofortunato) — compact popup spacing improvements (PR #13).

Thanks to both for their contributions.

## Screenshots

### Panel styles

![Pill Style panel](screenshots/panel_1.jpg)

![Compact panel](screenshots/panel_2.jpg)

### Dashboard

![System Monitor dashboard](screenshots/popup.jpg)

### Demo

![System Monitor demo](screenshots/system_monitor.gif)

## Commits included

- [`95b5742`](https://github.com/talhasiddique7/sys-monitor/commit/95b5742) Fix production checks and refresh README screenshots
- [`d5cdeda`](https://github.com/talhasiddique7/sys-monitor/commit/d5cdeda) Merge branch 'main' of https://github.com/talhasiddique7/sys-monitor
- [`e1ca556`](https://github.com/talhasiddique7/sys-monitor/commit/e1ca556) Merge pull request #13 from mariorobertofortunato/main
- [`199e16b`](https://github.com/talhasiddique7/sys-monitor/commit/199e16b) Adjust padding and spacing for compact popup menu items
- [`6a3f976`](https://github.com/talhasiddique7/sys-monitor/commit/6a3f976) feat: update GNOME system monitor UI
- [`609a153`](https://github.com/talhasiddique7/sys-monitor/commit/609a153) docs: add system monitor demo GIF
- [`79380df`](https://github.com/talhasiddique7/sys-monitor/commit/79380df) feat: add progress gauges to Pill Style
- [`10c6442`](https://github.com/talhasiddique7/sys-monitor/commit/10c6442) feat: add Pill Style panel appearance
- [`f78b8fa`](https://github.com/talhasiddique7/sys-monitor/commit/f78b8fa) feat: add Aurora glass system monitor dashboard
- [`ebeb400`](https://github.com/talhasiddique7/sys-monitor/commit/ebeb400) Refresh GNOME popup as wide dashboard
- [`c032d0a`](https://github.com/talhasiddique7/sys-monitor/commit/c032d0a) feat: add resource preferences and about page
- [`92e02c1`](https://github.com/talhasiddique7/sys-monitor/commit/92e02c1) ui: polish the resource popup
- [`2a9f2aa`](https://github.com/talhasiddique7/sys-monitor/commit/2a9f2aa) feat: add disk usage monitoring
- [`39c76b2`](https://github.com/talhasiddique7/sys-monitor/commit/39c76b2) feat: add dedicated CPU and GPU settings
- [`78d2730`](https://github.com/talhasiddique7/sys-monitor/commit/78d2730) feat: add global preferences and panel placement
- [`841328e`](https://github.com/talhasiddique7/sys-monitor/commit/841328e) feat: support installing GNOME extension variants
