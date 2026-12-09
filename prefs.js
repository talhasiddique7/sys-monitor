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
            subtitle: _('Remove panel separators and reduce popup spacing.'),
        });
        settings.bind('compact-mode', compactRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearanceGroup.add(compactRow);
        globalPage.add(appearanceGroup);
        window.add(globalPage);
    }
}
