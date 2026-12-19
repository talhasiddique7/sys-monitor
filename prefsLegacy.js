const Gtk = imports.gi.Gtk;
const ExtensionUtils = imports.misc.extensionUtils;
const _ = ExtensionUtils.gettext;

class Preferences {
    constructor() {
        this._settings = null;
    }

    getSettings() {
        if (!this._settings)
            this._settings = ExtensionUtils.getSettings('org.gnome.shell.extensions.sysmon');
        return this._settings;
    }

    _addSection(frame, title, description = null) {
        const label = new Gtk.Label({
            label: `<b>${title}</b>`,
            use_markup: true,
            halign: Gtk.Align.START,
            margin_top: 12,
        });
        frame.pack_start(label, false, false, 0);
        if (description) {
            const subtitle = new Gtk.Label({
                label: description,
                halign: Gtk.Align.START,
                wrap: true,
            });
            frame.pack_start(subtitle, false, false, 0);
        }
    }

    _addSwitch(frame, key, title, subtitle = null) {
        const row = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 10,
        });
        const text = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 2,
            hexpand: true,
        });
        text.pack_start(new Gtk.Label({label: title, halign: Gtk.Align.START}), false, false, 0);
        if (subtitle)
            text.pack_start(new Gtk.Label({label: subtitle, halign: Gtk.Align.START, wrap: true}), false, false, 0);
        const toggle = new Gtk.Switch({active: this.getSettings().get_boolean(key)});
        toggle.connect('notify::active', widget => this.getSettings().set_boolean(key, widget.active));
        row.pack_start(text, true, true, 0);
        row.pack_end(toggle, false, false, 0);
        frame.pack_start(row, false, false, 0);
    }

    _addStringCombo(frame, key, title, subtitle, choices) {
        const row = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 12,
        });
        const text = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 2,
            hexpand: true,
        });
        text.pack_start(new Gtk.Label({label: title, halign: Gtk.Align.START}), false, false, 0);
        text.pack_start(new Gtk.Label({label: subtitle, halign: Gtk.Align.START, wrap: true}), false, false, 0);
        const combo = new Gtk.ComboBoxText();
        choices.forEach(([value, label]) => combo.append(value, label));
        combo.active_id = this.getSettings().get_string(key);
        combo.connect('changed', widget => {
            if (widget.active_id)
                this.getSettings().set_string(key, widget.active_id);
        });
        row.pack_start(text, true, true, 0);
        row.pack_end(combo, false, false, 0);
        frame.pack_start(row, false, false, 0);
    }

    _buildGlobalPage() {
        const frame = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 10,
            margin: 16,
        });
        this._addSection(frame, _('Behavior'),
            _('Control panel placement, interaction behavior, and shared formatting options.'));

        const intervalLabel = new Gtk.Label({
            label: _('Refresh interval (seconds)'),
            halign: Gtk.Align.START,
            hexpand: true,
        });
        const intervalAdjustment = new Gtk.Adjustment({
            lower: 1,
            upper: 10,
            step_increment: 1,
            value: this.getSettings().get_int('refresh-interval'),
        });
        const intervalSpin = new Gtk.SpinButton({adjustment: intervalAdjustment});
        intervalSpin.connect('value-changed', widget =>
            this.getSettings().set_int('refresh-interval', widget.value));
        const intervalRow = new Gtk.Box({orientation: Gtk.Orientation.HORIZONTAL, spacing: 10});
        intervalRow.pack_start(intervalLabel, true, true, 0);
        intervalRow.pack_end(intervalSpin, false, false, 0);
        frame.pack_start(intervalRow, false, false, 0);

        this._addStringCombo(frame, 'panel-position', _('Panel Position'),
            _('Choose where the indicator appears in the panel.'),
            [['left', _('Left')], ['center', _('Center')], ['right', _('Right')]]);
        this._addStringCombo(frame, 'display-mode', _('Display Mode'),
            _('Use every Dash to Panel panel when available; otherwise use the primary panel.'),
            [['primary', _('Primary Display Only')], ['all', _('All Displays (Dash to Panel)')]]);
        this._addSwitch(frame, 'open-preferences-on-right-click',
            _('Open Preferences on Right-click'),
            _('Show the preferences window when the indicator is right-clicked.'));

        this._addSection(frame, _('Appearance'),
            _('Adjust how values are formatted and displayed in the panel and popup.'));
        this._addSwitch(frame, 'monochrome-mode', _('Monochrome mode'),
            _('Use one neutral color instead of status colors.'));
        this._addSwitch(frame, 'compact-mode', _('Compact Mode'),
            _('Reduce popup spacing and condense the pill panel to icons and values.'));
        this._addSwitch(frame, 'pill-style', _('Compact Panel Style'),
            _('Show panel metrics in a glass pill with dividers and usage bars.'));
        this._addSwitch(frame, 'panel-text-labels', _('Use text labels in the panel'),
            _('Replace metric icons with CPU, RAM, and network labels.'));
        return frame;
    }

    _buildResourcePage(title, toggles) {
        const frame = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 10,
            margin: 16,
        });
        this._addSection(frame, _('%s Settings').replace('%s', title),
            _('Choose where this resource is displayed.'));
        for (const [key, label, subtitle] of toggles)
            this._addSwitch(frame, key, label, subtitle);
        return frame;
    }

    _addAboutInfo(frame, title, value) {
        const row = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 2,
        });
        row.pack_start(new Gtk.Label({label: title, halign: Gtk.Align.START}), false, false, 0);
        row.pack_start(new Gtk.Label({
            label: value,
            halign: Gtk.Align.START,
            selectable: true,
            wrap: true,
        }), false, false, 0);
        frame.pack_start(row, false, false, 0);
    }

    _addAboutLink(frame, title, url) {
        const row = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 12,
        });
        row.pack_start(new Gtk.Label({label: title, halign: Gtk.Align.START, hexpand: true}), true, true, 0);
        row.pack_end(new Gtk.LinkButton({uri: url, label: _('Open')}), false, false, 0);
        frame.pack_start(row, false, false, 0);
    }

    _buildAboutPage() {
        const metadata = ExtensionUtils.getCurrentExtension().metadata;
        const frame = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 12,
            margin: 16,
        });
        this._addSection(frame, _('System Monitor'), metadata.description);
        this._addAboutInfo(frame, _('Version'), `v${metadata.version}`);
        this._addAboutInfo(frame, _('Supported GNOME Shell versions'),
            metadata['shell-version'].join(', '));
        this._addAboutInfo(frame, _('License'), 'MIT');

        this._addSection(frame, _('Project links'));
        this._addAboutLink(frame, _('GitHub repository'),
            'https://github.com/talhasiddique7/sys-monitor');
        this._addAboutLink(frame, _('GNOME Extensions page'), metadata.url);
        this._addAboutLink(frame, _('Maintainer'), 'https://github.com/talhasiddique7');
        return frame;
    }

    _buildPrefsWidget() {
        const notebook = new Gtk.Notebook({
            hexpand: true,
            vexpand: true,
            margin: 8,
        });
        notebook.append_page(this._buildGlobalPage(), new Gtk.Label({label: _('Global')}));
        notebook.append_page(this._buildResourcePage(_('CPU'), [
            ['show-cpu', _('Panel indicator'), _('Show CPU usage in the panel.')],
            ['popup-show-cpu', _('Popup details'), _('Show CPU usage, temperature, and history in the popup.')],
        ]), new Gtk.Label({label: _('CPU')}));
        notebook.append_page(this._buildResourcePage(_('GPU'), [
            ['show-gpu', _('Panel indicator'), _('Show GPU usage in the panel when supported.')],
            ['popup-show-gpu', _('Popup details'), _('Show GPU load and history in the popup when supported.')],
        ]), new Gtk.Label({label: _('GPU')}));
        notebook.append_page(this._buildResourcePage(_('RAM'), [
            ['show-ram', _('Panel indicator'), _('Show memory usage in the panel.')],
            ['popup-show-ram', _('Popup details'), _('Show memory usage and history in the popup.')],
        ]), new Gtk.Label({label: _('RAM')}));
        notebook.append_page(this._buildResourcePage(_('Swap'), [
            ['show-swap', _('Panel indicator'), _('Show swap usage in the panel.')],
            ['popup-show-swap', _('Popup details'), _('Show swap usage and history in the popup.')],
        ]), new Gtk.Label({label: _('Swap')}));
        notebook.append_page(this._buildResourcePage(_('Network'), [
            ['show-network', _('Panel indicator'), _('Show upload and download speeds in the panel.')],
            ['popup-show-network', _('Popup details'), _('Show upload and download history in the popup.')],
        ]), new Gtk.Label({label: _('Network')}));
        notebook.append_page(this._buildResourcePage(_('Thermal'), [
            ['popup-show-thermal', _('Popup details'), _('Show CPU temperature in the popup when a sensor is available.')],
        ]), new Gtk.Label({label: _('Thermal')}));
        notebook.append_page(this._buildResourcePage(_('Disk'), [
            ['show-disk', _('Panel indicator'), _('Show root filesystem usage in the panel.')],
            ['popup-show-disk', _('Popup details'), _('Show disk capacity and usage in the popup.')],
        ]), new Gtk.Label({label: _('Disk')}));
        notebook.append_page(this._buildAboutPage(), new Gtk.Label({label: _('About')}));
        notebook.show_all();
        return notebook;
    }
}

let prefs = null;

function init() {
    ExtensionUtils.initTranslations();
    prefs = new Preferences();
}

function buildPrefsWidget() {
    if (!prefs)
        prefs = new Preferences();
    return prefs._buildPrefsWidget();
}
