import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

function addStringRow(group, settings, key, title, subtitle, choices) {
    const row = new Adw.ComboRow({
        title,
        subtitle,
        model: Gtk.StringList.new(choices.map(([, label]) => label)),
    });
    const currentValue = settings.get_string(key);
    const selected = choices.findIndex(([value]) => value === currentValue);
    row.selected = selected >= 0 ? selected : 0;
    row.connect('notify::selected', () => {
        const choice = choices[row.selected];
        if (choice)
            settings.set_string(key, choice[0]);
    });
    group.add(row);
}

function addResourcePage(window, settings, title, iconName, rows) {
    const page = new Adw.PreferencesPage({title, icon_name: iconName});
    const group = new Adw.PreferencesGroup({
        title: _('%s Settings').replace('%s', title),
        description: _('Choose where this resource is displayed.'),
    });
    for (const [key, rowTitle, subtitle] of rows) {
        const row = new Adw.SwitchRow({title: rowTitle, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(row);
    }
    page.add(group);
    window.add(page);
}

function addInfoRow(group, title, subtitle) {
    group.add(new Adw.ActionRow({title, subtitle}));
}

function addLinkRow(group, title, url, iconName) {
    const row = new Adw.ActionRow({title, activatable: true});
    row.add_prefix(new Gtk.Image({icon_name: iconName}));
    row.add_suffix(new Gtk.Image({icon_name: 'web-browser-symbolic'}));
    row.connect('activated', () => {
        try {
            if (!Gio.AppInfo.launch_default_for_uri(url, null))
                console.error(`No application could open project link: ${url}`);
        } catch (error) {
            console.error(`Failed to open project link: ${error}`);
        }
    });
    group.add(row);
}

export default class SysMonPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.set_default_size(720, 600);

        const globalPage = new Adw.PreferencesPage({
            title: _('Global'),
            icon_name: 'preferences-system-symbolic',
        });
        const behaviorGroup = new Adw.PreferencesGroup({
            title: _('Behavior'),
            description: _('Control panel placement, interaction behavior, and shared formatting options.'),
        });

        const intervalRow = new Adw.SpinRow({
            title: _('Refresh interval (seconds)'),
            subtitle: _('Lower values update faster and use slightly more CPU.'),
            adjustment: new Gtk.Adjustment({
                lower: 1,
                upper: 10,
                step_increment: 1,
            }),
        });
        settings.bind('refresh-interval', intervalRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        behaviorGroup.add(intervalRow);

        addStringRow(behaviorGroup, settings, 'panel-position', _('Panel Position'),
            _('Choose where the indicator appears in the panel.'),
            [['left', _('Left')], ['center', _('Center')], ['right', _('Right')]]);
        addStringRow(behaviorGroup, settings, 'display-mode', _('Display Mode'),
            _('Show on every panel provided by Dash to Panel when available; otherwise use the primary panel.'),
            [['primary', _('Primary Display Only')], ['all', _('All Displays (Dash to Panel)')]]);

        const rightClickRow = new Adw.SwitchRow({
            title: _('Open Preferences on Right-click'),
            subtitle: _('Show the preferences window when the indicator is right-clicked.'),
        });
        settings.bind('open-preferences-on-right-click', rightClickRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        behaviorGroup.add(rightClickRow);
        globalPage.add(behaviorGroup);

        const appearanceGroup = new Adw.PreferencesGroup({
            title: _('Appearance'),
            description: _('Adjust how values are formatted and displayed in the panel and popup.'),
        });
        const monochromeRow = new Adw.SwitchRow({
            title: _('Monochrome mode'),
            subtitle: _('Use one neutral color instead of status colors.'),
        });
        settings.bind('monochrome-mode', monochromeRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearanceGroup.add(monochromeRow);

        const compactRow = new Adw.SwitchRow({
            title: _('Compact Mode'),
            subtitle: _('Reduce popup spacing and condense the pill panel to icons and values.'),
        });
        settings.bind('compact-mode', compactRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearanceGroup.add(compactRow);
        const pillStyleRow = new Adw.SwitchRow({
            title: _('Compact Panel Style'),
            subtitle: _('Show panel metrics in a glass pill with dividers and usage bars.'),
        });
        settings.bind('pill-style', pillStyleRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearanceGroup.add(pillStyleRow);
        addStringRow(appearanceGroup, settings, 'theme', _('Theme'),
            _('Follow the desktop color scheme or force one appearance.'),
            [['auto', _('Automatic')], ['dark', _('Dark')], ['light', _('Light')]]);
        addStringRow(appearanceGroup, settings, 'network-units', _('Network Units'),
            _('Choose how upload and download speeds are formatted.'),
            [['auto', _('Automatic')], ['kbps', _('KB/s')], ['mbps', _('MB/s')]]);
        addStringRow(appearanceGroup, settings, 'temperature-unit', _('Temperature Unit'),
            _('Choose Celsius or Fahrenheit for CPU temperature.'),
            [['celsius', _('Celsius')], ['fahrenheit', _('Fahrenheit')]]);
        const panelLabelsRow = new Adw.SwitchRow({
            title: _('Use text labels in the panel'),
            subtitle: _('Replace metric icons with CPU, RAM, and network labels.'),
        });
        settings.bind('panel-text-labels', panelLabelsRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearanceGroup.add(panelLabelsRow);
        globalPage.add(appearanceGroup);
        window.add(globalPage);

        addResourcePage(window, settings, _('CPU'), 'utilities-system-monitor-symbolic', [
            ['show-cpu', _('Panel indicator'), _('Show CPU usage in the panel.')],
            ['popup-show-cpu', _('Popup details'), _('Show CPU usage, temperature, and history in the popup.')],
        ]);
        addResourcePage(window, settings, _('GPU'), 'video-display-symbolic', [
            ['show-gpu', _('Panel indicator'), _('Show GPU usage in the panel when supported.')],
            ['popup-show-gpu', _('Popup details'), _('Show GPU load and history in the popup when supported.')],
        ]);
        addResourcePage(window, settings, _('RAM'), 'computer-symbolic', [
            ['show-ram', _('Panel indicator'), _('Show memory usage in the panel.')],
            ['popup-show-ram', _('Popup details'), _('Show memory usage and history in the popup.')],
        ]);
        addResourcePage(window, settings, _('Swap'), 'media-floppy-symbolic', [
            ['show-swap', _('Panel indicator'), _('Show swap usage in the panel.')],
            ['popup-show-swap', _('Popup details'), _('Show swap usage and history in the popup.')],
        ]);
        addResourcePage(window, settings, _('Network'), 'network-wired-symbolic', [
            ['show-network', _('Panel indicator'), _('Show upload and download speeds in the panel.')],
            ['popup-show-network', _('Popup details'), _('Show upload and download history in the popup.')],
        ]);
        addResourcePage(window, settings, _('Thermal'), 'utilities-system-monitor-symbolic', [
            ['popup-show-thermal', _('Popup details'), _('Show CPU temperature in the popup when a sensor is available.')],
        ]);
        addResourcePage(window, settings, _('Disk'), 'drive-harddisk-symbolic', [
            ['show-disk', _('Panel indicator'), _('Show root filesystem usage in the panel.')],
            ['popup-show-disk', _('Popup details'), _('Show disk capacity and usage in the popup.')],
        ]);

        const metadata = this.metadata;
        const aboutPage = new Adw.PreferencesPage({
            title: _('About'),
            icon_name: 'help-about-symbolic',
        });
        const detailsGroup = new Adw.PreferencesGroup({
            title: metadata.name,
            description: metadata.description,
        });
        addInfoRow(detailsGroup, _('Version'), `v${metadata.version}`);
        addInfoRow(detailsGroup, _('Supported GNOME Shell versions'),
            metadata['shell-version'].join(', '));
        addInfoRow(detailsGroup, _('License'), 'MIT');
        aboutPage.add(detailsGroup);

        const linksGroup = new Adw.PreferencesGroup({title: _('Project links')});
        addLinkRow(linksGroup, _('GitHub repository'),
            'https://github.com/talhasiddique7/sys-monitor', 'text-x-generic-symbolic');
        addLinkRow(linksGroup, _('GNOME Extensions page'), metadata.url, 'web-browser-symbolic');
        addLinkRow(linksGroup, _('Maintainer'),
            'https://github.com/talhasiddique7', 'avatar-default-symbolic');
        aboutPage.add(linksGroup);
        window.add(aboutPage);
    }
}
