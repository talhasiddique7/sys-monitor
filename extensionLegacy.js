// Legacy version for GNOME 40-44 (CommonJS imports)
const GLib = imports.gi.GLib;
const Gio = imports.gi.Gio;
const St = imports.gi.St;
const Clutter = imports.gi.Clutter;
const GObject = imports.gi.GObject;
const PanelMenu = imports.ui.panelMenu;
const PopupMenu = imports.ui.popupMenu;
const Main = imports.ui.main;
const ExtensionUtils = imports.misc.extensionUtils;
const _ = ExtensionUtils.gettext;

function _f(template, ...args) {
    let index = 0;
    return template.replace(/%s/g, () => String(args[index++] ?? ''));
}

Gio._promisify(Gio.File.prototype, 'load_contents_async', 'load_contents_finish');
Gio._promisify(Gio.File.prototype, 'query_filesystem_info_async', 'query_filesystem_info_finish');
Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async', 'communicate_utf8_finish');

// ── Helpers: read /proc files (async) ─────────────────────────────────────

async function readFileAsync(path) {
    const file = Gio.File.new_for_path(path);
    try {
        const [data] = await file.load_contents_async(null);
        return new TextDecoder().decode(data);
    } catch { return null; }
}

// CPU: returns { user, nice, system, idle, total }
let _prevCpu = null;
async function getCpuPercent() {
    const raw = await readFileAsync('/proc/stat');
    if (!raw) return 0;
    const line = raw.split('\n')[0];
    const vals = line.trim().split(/\s+/).slice(1).map(Number);
    const idle = vals[3] + vals[4];
    const total = vals.reduce((a, b) => a + b, 0);
    if (_prevCpu === null) { _prevCpu = { idle, total }; return 0; }
    const dIdle = idle - _prevCpu.idle;
    const dTotal = total - _prevCpu.total;
    _prevCpu = { idle, total };
    return dTotal === 0 ? 0 : Math.round((1 - dIdle / dTotal) * 100);
}

async function getMemInfo() {
    const raw = await readFileAsync('/proc/meminfo');
    if (!raw) return { ramPct: 0, swapPct: 0, ramUsedMB: 0, ramTotalMB: 0, swapUsedMB: 0, swapTotalMB: 0 };
    const get = key => {
        const m = raw.match(new RegExp(key + ':\\s+(\\d+)'));
        return m ? parseInt(m[1]) : 0;
    };
    const total = get('MemTotal'), available = get('MemAvailable'), free = get('MemFree'),
          buffers = get('Buffers'), cached = get('Cached'),
          swapTotal = get('SwapTotal'), swapFree = get('SwapFree');
    const fallbackUsed = total - free - buffers - cached;
    const used = Math.max(0, available ? total - available : fallbackUsed);
    const swapUsed = Math.max(0, swapTotal - swapFree);
    return {
        ramPct:    total ? Math.round(used / total * 100) : 0,
        swapPct:   swapTotal ? Math.round(swapUsed / swapTotal * 100) : 0,
        ramUsedMB: Math.round(used / 1024),
        ramTotalMB:Math.round(total / 1024),
        swapUsedMB: Math.round(swapUsed / 1024),
        swapTotalMB: Math.round(swapTotal / 1024),
    };
}

let _diskError = null;
async function getDiskInfo() {
    try {
        const info = await Gio.File.new_for_path('/').query_filesystem_info_async(
            'filesystem::size,filesystem::free',
            GLib.PRIORITY_DEFAULT,
            null
        );
        const totalBytes = Number(info.get_attribute_uint64('filesystem::size'));
        const freeBytes = Number(info.get_attribute_uint64('filesystem::free'));
        if (!Number.isFinite(totalBytes) || totalBytes <= 0 || !Number.isFinite(freeBytes))
            throw new Error('filesystem capacity is unavailable');

        _diskError = null;
        const usedBytes = Math.max(0, totalBytes - freeBytes);
        const bytesPerGiB = 1024 ** 3;
        return {
            diskPct: Math.round(usedBytes / totalBytes * 100),
            diskUsedGiB: usedBytes / bytesPerGiB,
            diskTotalGiB: totalBytes / bytesPerGiB,
        };
    } catch (error) {
        const message = String(error);
        if (_diskError !== message) {
            global.logError(error, 'SysMon disk monitoring failed');
            _diskError = message;
        }
        return null;
    }
}

let _prevNet = null;
async function getNetSpeed(iface = null) {
    const raw = await readFileAsync('/proc/net/dev');
    if (!raw) return { upKB: 0, downKB: 0 };
    let rxBytes = 0, txBytes = 0;
    raw.split('\n').slice(2).forEach(line => {
        const parts = line.trim().split(/\s+/);
        if (parts.length < 10) return;
        const name = parts[0].replace(':', '');
        if (name === 'lo') return;
        if (iface && name !== iface) return;
        rxBytes += parseInt(parts[1]);
        txBytes += parseInt(parts[9]);
    });
    const now = Date.now();
    if (_prevNet === null) { _prevNet = { rxBytes, txBytes, ts: now }; return { upKB: 0, downKB: 0 }; }
    const dt = (now - _prevNet.ts) / 1000;
    const upKB   = dt > 0 ? Math.round((txBytes - _prevNet.txBytes) / dt / 1024) : 0;
    const downKB  = dt > 0 ? Math.round((rxBytes - _prevNet.rxBytes) / dt / 1024) : 0;
    _prevNet = { rxBytes, txBytes, ts: now };
    return { upKB: Math.max(0, upKB), downKB: Math.max(0, downKB) };
}

async function getSystemInfo() {
    const osRaw = await readFileAsync('/etc/os-release');
    const uptimeRaw = await readFileAsync('/proc/uptime');
    const kernelRaw = await readFileAsync('/proc/sys/kernel/osrelease');

    let osName = 'Linux';
    if (osRaw) {
        const pretty = osRaw.match(/^PRETTY_NAME=(.*)$/m);
        if (pretty)
            osName = pretty[1].replace(/^["']|["']$/g, '');
    }

    let uptime = '—';
    if (uptimeRaw) {
        const seconds = Math.floor(parseFloat(uptimeRaw.split(/\s+/)[0]) || 0);
        const days = Math.floor(seconds / 86400);
        const hours = Math.floor((seconds % 86400) / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        uptime = days > 0
            ? `${days} d ${hours} h`
            : hours > 0
                ? `${hours} h ${minutes} m`
                : `${minutes} m`;
    }

    return {
        osName,
        kernel: kernelRaw ? kernelRaw.trim() : '—',
        uptime,
    };
}

// GPU: tries NVIDIA, AMD sysfs, then Intel's intel_gpu_top
let _gpuType = null;
let _gpuPath = null;
let _gpuError = null;
let _gpuTimeoutId = 0;
let _gpuProcess = null;

function stopIntelGpuSampling() {
    if (_gpuTimeoutId) {
        GLib.source_remove(_gpuTimeoutId);
        _gpuTimeoutId = 0;
    }

    if (_gpuProcess) {
        _gpuProcess.force_exit();
        _gpuProcess = null;
    }
}

async function detectGpu() {
    _gpuPath = null;
    _gpuError = null;
    const hasNvidiaSmi = Boolean(GLib.find_program_in_path('nvidia-smi'));

    const drmBase = Gio.File.new_for_path('/sys/class/drm');
    if (!drmBase.query_exists(null)) { _gpuType = hasNvidiaSmi ? 'nvidia' : 'none'; return; }

    let amdPath = null;
    let hasNvidiaGpu = false;
    let hasIntelGpu = false;
    try {
        const enumerator = drmBase.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        let info;
        while ((info = enumerator.next_file(null)) !== null) {
            const card = info.get_name();
            if (!/^card\d+$/.test(card))
                continue;

            const path = `/sys/class/drm/${card}/device/gpu_busy_percent`;
            if (!amdPath && Gio.File.new_for_path(path).query_exists(null))
                amdPath = path;

            const vendor = (await readFileAsync(`/sys/class/drm/${card}/device/vendor`))?.trim();
            if (vendor === '0x10de')
                hasNvidiaGpu = true;
            else if (vendor === '0x8086')
                hasIntelGpu = true;
        }
        enumerator.close(null);
    } catch (error) {
        global.logError(error, 'SysMon GPU detection failed');
    }

    if (hasNvidiaGpu && hasNvidiaSmi) { _gpuType = 'nvidia'; return;     }

    if (amdPath) { _gpuType = 'amd'; _gpuPath = amdPath; return; }

    if (hasIntelGpu && GLib.find_program_in_path('intel_gpu_top')) { _gpuType = 'intel'; return; }

    _gpuType = 'none';
}

function parseIntelGpuSample(output) {
    let sampleStart = -1;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let utilization = null;

    for (let i = 0; i < output.length; i++) {
        const char = output[i];
        if (sampleStart < 0) {
            if (char === '{') {
                sampleStart = i;
                depth = 1;
            }
            continue;
        }

        if (inString) {
            if (escaped) escaped = false;
            else if (char === '\\') escaped = true;
            else if (char === '"') inString = false;
            continue;
        }
        if (char === '"') {
            inString = true;
        } else if (char === '{') {
            depth++;
        } else if (char === '}' && --depth === 0) {
            try {
                const sample = JSON.parse(output.slice(sampleStart, i + 1));
                const engineValues = Object.values(sample.engines || {})
                    .map(engine => Number.parseFloat(engine && (engine.busy ?? engine)))
                    .filter(Number.isFinite);
                if (engineValues.length > 0)
                    utilization = Math.max(...engineValues);
            } catch (error) {
                // Ignore incomplete or non-sample JSON objects in the output.
            }
            sampleStart = -1;
        }
    }

    return utilization === null ? null : Math.max(0, Math.min(100, Math.round(utilization)));
}

async function getIntelGpuPercent() {
    try {
        stopIntelGpuSampling();
        const proc = Gio.Subprocess.new(
            ['intel_gpu_top', '-J', '-s', '200', '-n', '2', '-o', '-'],
            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE
        );
        _gpuProcess = proc;
        let timeoutId;
        timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2000, () => {
            if (_gpuTimeoutId === timeoutId)
                _gpuTimeoutId = 0;
            if (_gpuProcess === proc)
                _gpuProcess = null;
            proc.force_exit();
            return GLib.SOURCE_REMOVE;
        });
        _gpuTimeoutId = timeoutId;

        try {
            const [stdout, stderr] = await proc.communicate_utf8_async(null, null);
            const utilization = parseIntelGpuSample(stdout);
            if (utilization === null)
                throw new Error(stderr.trim() || 'intel_gpu_top returned no GPU utilization sample');
            _gpuError = null;
            return utilization;
        } finally {
            if (_gpuTimeoutId === timeoutId) {
                GLib.source_remove(timeoutId);
                _gpuTimeoutId = 0;
            }
            if (_gpuProcess === proc)
                _gpuProcess = null;
        }
    } catch (error) {
        const message = error.message || String(error);
        if (_gpuError !== message)
            global.logError(error, 'SysMon Intel GPU sampling failed');
        _gpuError = message;
        return null;
    }
}

async function getGpuPercent() {
    if (_gpuType === 'amd') {
        const v = await readFileAsync(_gpuPath);
        return v ? parseInt(v.trim()) : 0;
    }
    if (_gpuType === 'intel') return getIntelGpuPercent();
    if (_gpuType === 'nvidia') {
        try {
            const proc = Gio.Subprocess.new(
                ['nvidia-smi', '--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'],
                Gio.SubprocessFlags.STDOUT_PIPE
            );
            const [stdout] = await proc.communicate_utf8_async(null, null);
            return parseInt(stdout.trim()) || 0;
        } catch { return 0; }
    }
    return 0;
}

// CPU temperature via sysfs (hwmon or thermal zones)
let _cpuTempPath = null;

const CPU_HWMON_NAMES = ['coretemp', 'k10temp', 'zenpower', 'cpu_thermal'];
const CPU_THERMAL_TYPES = ['x86_pkg_temp', 'TCPU', 'acpitz'];

async function discoverCpuTempSensor() {
    _cpuTempPath = null;

    try {
        const hwmonBase = Gio.File.new_for_path('/sys/class/hwmon');
        const enumerator = hwmonBase.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        let info;
        while ((info = enumerator.next_file(null)) !== null) {
            const hwmon = info.get_name();
            const name = (await readFileAsync(`/sys/class/hwmon/${hwmon}/name`))?.trim();
            if (!name || !CPU_HWMON_NAMES.includes(name))
                continue;

            const hwmonPath = `/sys/class/hwmon/${hwmon}`;
            const pkgTemp = await _findHwmonPackageTemp(hwmonPath);
            if (pkgTemp) {
                _cpuTempPath = pkgTemp;
                enumerator.close(null);
                return;
            }
        }
        enumerator.close(null);
    } catch {
        // hwmon unavailable
    }

    try {
        const thermalBase = Gio.File.new_for_path('/sys/class/thermal');
        const enumerator = thermalBase.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        let info;
        while ((info = enumerator.next_file(null)) !== null) {
            const zone = info.get_name();
            const type = (await readFileAsync(`/sys/class/thermal/${zone}/type`))?.trim();
            if (!type || !CPU_THERMAL_TYPES.includes(type))
                continue;

            const tempFile = `/sys/class/thermal/${zone}/temp`;
            if (Gio.File.new_for_path(tempFile).query_exists(null)) {
                _cpuTempPath = tempFile;
                enumerator.close(null);
                return;
            }
        }
        enumerator.close(null);
    } catch {
        // thermal zones unavailable
    }
}

async function _findHwmonPackageTemp(hwmonPath) {
    for (let i = 1; i <= 32; i++) {
        const labelPath = `${hwmonPath}/temp${i}_label`;
        const inputPath = `${hwmonPath}/temp${i}_input`;
        const label = (await readFileAsync(labelPath))?.trim() ?? '';
        if (!Gio.File.new_for_path(inputPath).query_exists(null))
            continue;
        if (/package/i.test(label))
            return inputPath;
    }

    const fallback = `${hwmonPath}/temp1_input`;
    return Gio.File.new_for_path(fallback).query_exists(null) ? fallback : null;
}

async function getCpuTemperature() {
    if (!_cpuTempPath)
        return null;

    const raw = await readFileAsync(_cpuTempPath);
    if (!raw)
        return null;

    const milliC = parseInt(raw.trim(), 10);
    if (!Number.isFinite(milliC) || milliC <= 0)
        return null;

    return Math.round(milliC / 1000);
}

function getTempThresholdState(celsius) {
    if (celsius < 55)
        return { className: 'color-temp-cool', color: '#67c2ba' };
    if (celsius < 75)
        return { className: 'color-temp-warm', color: '#f4b24d' };
    return { className: 'color-temp-hot', color: '#ff6b6b' };
}

// ── Mini bar widget ────────────────────────────────────────────────────────

const THRESHOLD_STATES = [
    { max: 59, className: 'color-normal', color: '#8bd889' },
    { max: 79, className: 'color-warning', color: '#f4b24d' },
    { max: 100, className: 'color-critical', color: '#ff6b6b' },
];
const MONOCHROME_STATE = { className: 'color-monochrome', color: '#deddda' };
const PANEL_GAUGE_COLORS = {
    cpu: '#34aaf5',
    gpu: '#a78bfa',
    ram: '#34d399',
    swap: '#5eb6f5',
    disk: '#a78bfa',
};

function getThresholdState(pct) {
    const currentPct = Math.max(0, Math.min(100, pct ?? 0));
    return THRESHOLD_STATES.find(state => currentPct <= state.max) ?? THRESHOLD_STATES[2];
}

function makePanelIcon(ext, iconName, colorClass) {
    const basePath = ext.path;
    const icon = new St.Icon({
        style_class: `sysmon-panel-icon ${colorClass}`,
        icon_size: 14,
        y_align: Clutter.ActorAlign.CENTER,
    });

    if (basePath) {
        const file = Gio.File.new_for_path(
            GLib.build_filenamev([basePath, 'icons', `${iconName}-symbolic.svg`])
        );
        icon.gicon = new Gio.FileIcon({ file });
    } else {
        icon.icon_name = 'utilities-system-monitor-symbolic';
    }

    return icon;
}

function makePanelGauge(ext, iconName, colorClass) {
    const gauge = new St.Widget({
        layout_manager: new Clutter.BinLayout(),
        width: 14,
        height: 14,
        style_class: 'sysmon-panel-gauge',
    });
    const ring = new St.DrawingArea({
        width: 20,
        height: 20,
        x_align: Clutter.ActorAlign.CENTER,
        y_align: Clutter.ActorAlign.CENTER,
        visible: false,
        style_class: 'sysmon-panel-gauge-ring',
    });
    ring._value = 0;
    ring._color = PANEL_GAUGE_COLORS[iconName] ?? '#8bd889';
    ring.connect('repaint', area => {
        const cr = area.get_context();
        const width = area.get_width() || 20;
        const height = area.get_height() || 20;
        const lineWidth = 2;
        const radius = Math.max(2, Math.min(width, height) / 2 - lineWidth);
        const start = -Math.PI / 2;

        cr.setLineWidth(lineWidth);
        cr.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
        cr.setSourceRGBA(0.75, 0.85, 1, 0.22);
        cr.stroke();

        const pct = Math.max(0, Math.min(100, ring._value));
        if (pct > 0) {
            const [r, g, b] = rgbaFromHex(ring._color);
            cr.arc(width / 2, height / 2, radius, start, start + Math.PI * 2 * pct / 100);
            cr.setSourceRGBA(r, g, b, 1);
            cr.setLineCap(1);
            cr.stroke();
        }
        cr.$dispose();
    });
    gauge.add_child(ring);

    const icon = makePanelIcon(ext, iconName, colorClass);
    icon.set_icon_size(14);
    icon.x_align = Clutter.ActorAlign.CENTER;
    icon.y_align = Clutter.ActorAlign.CENTER;
    gauge.add_child(icon);
    gauge._ring = ring;
    gauge._icon = icon;
    gauge._accentColor = PANEL_GAUGE_COLORS[iconName];
    return gauge;
}

function makePanelProgressBar() {
    const bar = new St.DrawingArea({
        height: 4,
        x_expand: true,
        style_class: 'sysmon-panel-progress',
    });
    bar._value = 0;
    bar._color = '#34d399';
    bar.connect('repaint', area => {
        const cr = area.get_context();
        const width = area.get_width();
        const height = area.get_height() || 4;
        if (width > 0) {
            roundRect(cr, 0, 0, width, height, height / 2);
            cr.setSourceRGBA(0.18, 0.25, 0.38, 0.18);
            cr.fill();

            const fillWidth = width * Math.max(0, Math.min(100, area._value)) / 100;
            if (fillWidth > 0) {
                const [r, g, b] = rgbaFromHex(area._color);
                roundRect(cr, 0, 0, fillWidth, height, Math.min(height / 2, fillWidth / 2));
                cr.setSourceRGBA(r, g, b, 0.96);
                cr.fill();
            }
        }
        cr.$dispose();
    });
    return bar;
}

function makeDropdownIcon(ext) {
    const icon = new St.Icon({
        style_class: 'sysmon-panel-chevron',
        icon_size: 16,
        y_align: Clutter.ActorAlign.CENTER,
    });

    const file = ext.path
        ? Gio.File.new_for_path(
            GLib.build_filenamev([ext.path, 'icons', 'monitor-activity-symbolic.svg'])
        )
        : null;

    if (file && file.query_exists(null))
        icon.gicon = new Gio.FileIcon({file});
    else
        icon.icon_name = 'pan-down-symbolic';

    return icon;
}

const CHART_POINTS = 28;

const METRIC_THEMES = {
    cpu: { color: '#34d399', icon: 'cpu', tone: 'cpu' },
    ram: { color: '#a78bfa', icon: 'ram', tone: 'ram' },
    swap: { color: '#facc15', icon: 'swap', tone: 'swap' },
    gpu: { color: '#c084fc', icon: 'gpu', tone: 'gpu' },
    disk: { color: '#facc15', icon: 'disk', tone: 'disk' },
};

const THEME_ICON_FALLBACK = {
    cpu: 'processor-symbolic',
    ram: 'memory-symbolic',
    swap: 'media-swap-symbolic',
    gpu: 'video-display-symbolic',
    disk: 'drive-harddisk-symbolic',
    upload: 'go-up-symbolic',
    download: 'go-down-symbolic',
};

function makeIconBadge(ext, iconName, tone, size = 'metric') {
    const wrapClass = size === 'metric' ? 'sysmon-metric-icon-wrap' : 'sysmon-net-icon-wrap';
    const iconClass = size === 'metric' ? 'sysmon-metric-icon' : 'sysmon-net-icon';

    const wrap = new St.Widget({
        style_class: `${wrapClass} tone-${tone}`,
        y_align: Clutter.ActorAlign.CENTER,
    });
    wrap.set_layout_manager(new Clutter.BinLayout());

    const icon = new St.Icon({
        style_class: `${iconClass} tone-${tone}`,
        x_align: Clutter.ActorAlign.CENTER,
        y_align: Clutter.ActorAlign.CENTER,
    });

    let loaded = false;
    if (iconName && ext.path) {
        const file = Gio.File.new_for_path(
            GLib.build_filenamev([ext.path, 'icons', `${iconName}-symbolic.svg`])
        );
        if (file.query_exists(null)) {
            icon.gicon = new Gio.FileIcon({ file });
            loaded = true;
        }
    }
    if (!loaded && iconName && THEME_ICON_FALLBACK[iconName])
        icon.icon_name = THEME_ICON_FALLBACK[iconName];

    wrap.add_child(icon);
    return wrap;
}

function rgbaFromHex(hex, alpha = 1) {
    const clean = hex.replace('#', '');
    return [
        parseInt(clean.slice(0, 2), 16) / 255,
        parseInt(clean.slice(2, 4), 16) / 255,
        parseInt(clean.slice(4, 6), 16) / 255,
        alpha,
    ];
}

function pushChartHistory(canvas, value) {
    canvas._history.push(Math.max(0, value ?? 0));
    while (canvas._history.length > canvas._maxPoints)
        canvas._history.shift();
    canvas.queue_repaint && canvas.queue_repaint();
}

function makeSparkline(color, width = 108, height = 30) {
    const canvas = new St.DrawingArea({ width, height, x_align: Clutter.ActorAlign.END });
    canvas._history = [];
    canvas._color = color;
    canvas._chartWidth = width;
    canvas._chartHeight = height;
    canvas._maxPoints = CHART_POINTS;
    canvas.connect('repaint', area => {
        const cr = area.get_context();
        const history = canvas._history;
        const chartWidth = area.get_width() || canvas._chartWidth;
        const chartHeight = canvas._chartHeight;
        if (history.length < 2) { cr.$dispose(); return; }
        const max = Math.max(...history, 1);
        const offset = canvas._maxPoints - history.length;
        const step = chartWidth / (canvas._maxPoints - 1);
        const [r, g, b] = rgbaFromHex(canvas._color);
        cr.moveTo(offset * step, chartHeight - (history[0] / max) * (chartHeight - 6) - 3);
        for (let i = 1; i < history.length; i++) {
            const x = (offset + i) * step;
            const y = chartHeight - (history[i] / max) * (chartHeight - 6) - 3;
            cr.lineTo(x, y);
        }
        cr.setSourceRGBA(r, g, b, 0.92);
        cr.setLineWidth(1.6);
        cr.stroke();
        cr.$dispose();
    });
    return canvas;
}

function makeWaveChart(color, height = 52) {
    const canvas = new St.DrawingArea({ height, x_expand: true });
    canvas._history = [];
    canvas._color = color;
    canvas._chartHeight = height;
    canvas._maxPoints = CHART_POINTS;
    canvas.connect('repaint', area => {
        const cr = area.get_context();
        const history = canvas._history;
        const width = area.get_width() || 148;
        const chartHeight = canvas._chartHeight;
        if (history.length < 2) { cr.$dispose(); return; }
        const max = Math.max(...history, 1);
        const offset = canvas._maxPoints - history.length;
        const step = width / (canvas._maxPoints - 1);
        const [r, g, b] = rgbaFromHex(canvas._color);
        const yAt = index => chartHeight - (history[index] / max) * (chartHeight - 10) - 5;
        const xAt = index => (offset + index) * step;
        cr.moveTo(xAt(0), chartHeight);
        cr.lineTo(xAt(0), yAt(0));
        for (let i = 1; i < history.length; i++)
            cr.lineTo(xAt(i), yAt(i));
        cr.lineTo(xAt(history.length - 1), chartHeight);
        cr.closePath();
        cr.setSourceRGBA(r, g, b, 0.28);
        cr.fill();
        cr.moveTo(xAt(0), yAt(0));
        for (let i = 1; i < history.length; i++)
            cr.lineTo(xAt(i), yAt(i));
        cr.setSourceRGBA(r, g, b, 0.88);
        cr.setLineWidth(1.5);
        cr.stroke();
        cr.$dispose();
    });
    return canvas;
}

function makeCpuTimeline(color, height = 170) {
    const canvas = new St.DrawingArea({ height, x_expand: true });
    canvas._history = [];
    canvas._color = color;
    canvas._chartHeight = height;
    canvas._maxPoints = CHART_POINTS;
    canvas.connect('repaint', area => {
        const cr = area.get_context();
        const width = area.get_width();
        const chartHeight = canvas._chartHeight;
        const left = 8;
        const right = 8;
        const top = 8;
        const bottom = 8;
        const plotWidth = width - left - right;
        const plotHeight = chartHeight - top - bottom;

        cr.setLineWidth(1);
        for (const fraction of [0, 0.5, 1]) {
            const y = top + plotHeight * fraction;
            cr.setSourceRGBA(1, 1, 1, 0.1);
            cr.moveTo(left, y);
            cr.lineTo(width - right, y);
            cr.stroke();
        }

        const history = canvas._history;
        if (history.length > 1 && plotWidth > 0 && plotHeight > 0) {
            const step = plotWidth / (history.length - 1);
            const [r, g, b] = rgbaFromHex(canvas._color);
            const xAt = index => left + index * step;
            const yAt = index => top + plotHeight * (1 - history[index] / 100);

            cr.moveTo(xAt(0), chartHeight - bottom);
            cr.lineTo(xAt(0), yAt(0));
            for (let i = 1; i < history.length; i++)
                cr.lineTo(xAt(i), yAt(i));
            cr.lineTo(xAt(history.length - 1), chartHeight - bottom);
            cr.closePath();
            cr.setSourceRGBA(r, g, b, 0.16);
            cr.fill();

            cr.moveTo(xAt(0), yAt(0));
            for (let i = 1; i < history.length; i++)
                cr.lineTo(xAt(i), yAt(i));
            cr.setSourceRGBA(r, g, b, 0.95);
            cr.setLineWidth(2.4);
            cr.stroke();
            cr.arc(xAt(history.length - 1), yAt(history.length - 1), 3, 0, Math.PI * 2);
            cr.setSourceRGBA(r, g, b, 1);
            cr.fill();
        }
        cr.$dispose();
    });
    return canvas;
}

 function roundRect(cr, x, y, w, h, r) {
     cr.moveTo(x+r, y);
     cr.lineTo(x+w-r, y);
     cr.arc(x+w-r, y+r, r, -Math.PI/2, 0);
     cr.lineTo(x+w, y+h-r);
     cr.arc(x+w-r, y+h-r, r, 0, Math.PI/2);
     cr.lineTo(x+r, y+h);
     cr.arc(x+r, y+h-r, r, Math.PI/2, Math.PI);
     cr.lineTo(x, y+r);
     cr.arc(x+r, y+r, r, Math.PI, 3*Math.PI/2);
     cr.closePath();
 }

 // ── Panel Indicator ────────────────────────────────────────────────────────

 const Indicator = GObject.registerClass(
 class Indicator extends PanelMenu.Button {
     _init(ext) {
         super._init(0.0, _('System Monitor'));
         this._ext = ext;
         this._settings = ext.getSettings();
         this._lastData = null;
         this._settingsChangedIds = [
             'monochrome-mode',
             'compact-mode',
             'pill-style',
             'panel-show-values',
             'panel-text-labels',
             'show-cpu',
             'show-gpu',
             'show-ram',
             'show-swap',
             'show-disk',
             'show-network',
             'popup-show-cpu',
             'popup-show-thermal',
             'popup-show-ram',
             'popup-show-gpu',
             'popup-show-swap',
             'popup-show-disk',
             'popup-show-network',
         ].map(key => this._settings.connect(`changed::${key}`, () => {
             if (key === 'compact-mode') {
                 this._syncCompactMode();
                 this._syncPillStyle();
             }
             if (key === 'pill-style')
                 this._syncPillStyle();
             if (this._lastData)
                 this.update(this._lastData);
             else
                 this._syncVisibility();
         }));
        this.connect('button-press-event', (_actor, event) => {
            if (event.get_button() === 3 &&
                this._settings.get_boolean('open-preferences-on-right-click')) {
                this._ext.openPreferences();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        this._panelBox = new St.BoxLayout({
            style_class: 'sysmon-panel-box',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.add_style_class_name('sysmon-panel-indicator');

        this._cpuGroup = this._makePanelMetric('cpu', '0%', 'color-normal', 34);
        this._gpuGroup = this._makePanelMetric('gpu', '0%', 'color-normal', 34);
        this._ramGroup = this._makePanelMetric('ram', '0%', 'color-normal', 34);
        this._swapGroup = this._makePanelMetric('swap', '0%', 'color-normal', 34);
        this._diskGroup = this._makePanelMetric('disk', '0%', 'color-normal', 34);
        this._upGroup = this._makePanelMetric('upload', '0KB/s', 'color-up');
        this._downGroup = this._makePanelMetric('download', '0KB/s', 'color-down');

         const sep = () => {
             const label = new St.Label({
                 text: '|',
                 style_class: 'sysmon-panel-sep',
                 y_align: Clutter.ActorAlign.CENTER,
             });
             label.set_width(8);
             return label;
         };
         this._swapSep = sep();
         this._gpuSep = sep();
         this._diskSep = sep();
         this._netSep = sep();
         this._cpuRamSep = sep();
         this._upDownSep = sep();

         this._panelBox.add_child(this._cpuGroup.box);
         this._panelBox.add_child(this._cpuRamSep);
         this._panelBox.add_child(this._ramGroup.box);
         this._panelBox.add_child(this._swapSep);
         this._panelBox.add_child(this._swapGroup.box);
         this._panelBox.add_child(this._gpuSep);
         this._panelBox.add_child(this._gpuGroup.box);
         this._panelBox.add_child(this._diskSep);
         this._panelBox.add_child(this._diskGroup.box);
         this._panelBox.add_child(this._netSep);
         this._panelBox.add_child(this._upGroup.box);
         this._panelBox.add_child(this._upDownSep);
         this._panelBox.add_child(this._downGroup.box);

         this._chevron = makeDropdownIcon(this._ext);
         this._panelBox.add_child(this._chevron);

         this.add_child(this._panelBox);

         this._buildPopup();
        this.menu.actor.add_style_class_name('sysmon-popup-menu');
         this._syncPopupLayout();
        this._syncCompactMode();
        this._syncPillStyle();
        this._syncVisibility();
    }

    _syncPillStyle() {
        const pillStyle = this._settings.get_boolean('pill-style');
        const compact = this._settings.get_boolean('compact-mode');
        if (pillStyle)
            this._panelBox.add_style_class_name('sysmon-pill');
        else
            this._panelBox.remove_style_class_name('sysmon-pill');
        for (const group of [
            this._cpuGroup, this._gpuGroup, this._ramGroup, this._swapGroup, this._diskGroup,
        ]) {
            group.box.layout_manager.set_orientation(pillStyle && !compact
                ? Clutter.Orientation.VERTICAL
                : Clutter.Orientation.HORIZONTAL);
            group.progress.visible = pillStyle && !compact;
            group.gauge.set_size(14, 14);
            group.gauge._ring.visible = false;
            group.icon.set_icon_size(14);
            group.gauge._ring.queue_repaint();
        }
        this._chevron.visible = !pillStyle && !this._settings.get_boolean('compact-mode');
        this._syncVisibility();
    }

    _syncPopupLayout() {
        this.menu.actor.set_width(480);
    }

    _syncCompactMode() {
        const compact = this._settings.get_boolean('compact-mode');
        const pillStyle = this._settings.get_boolean('pill-style');
        for (const actor of [this._panelBox, this.menu.actor]) {
            if (compact)
                actor.add_style_class_name('sysmon-compact');
            else
                actor.remove_style_class_name('sysmon-compact');
        }
        this._syncPopupLayout();
        this._chevron.visible = !compact && !pillStyle;

        for (const card of [this._upCard, this._downCard]) {
            const height = compact ? 24 : 36;
            card.wave._chartHeight = height;
            card.wave.set_height(height);
            card.wave.queue_repaint();
        }

        for (const card of [this._cpuItem, this._gpuItem, this._ramItem, this._swapItem, this._diskItem]) {
            const width = compact ? 120 : 180;
            const height = compact ? 22 : 32;
            card.sparkline._chartWidth = width;
            card.sparkline._chartHeight = height;
            card.sparkline.set_size(width, height);
            card.sparkline.queue_repaint();
        }
        this._cpuChart._chartHeight = compact ? 110 : 150;
        this._cpuChart.set_height(this._cpuChart._chartHeight);
        this._cpuChart.queue_repaint();
    }

    _buildPopup() {
         const titleItem = new PopupMenu.PopupBaseMenuItem({ reactive: false, style_class: 'sysmon-popup-item' });
         const header = new St.BoxLayout({ style_class: 'sysmon-popup-header', x_expand: true });
         const headerIcon = makeDropdownIcon(this._ext);
         headerIcon.set_style_class_name('sysmon-header-logo');
         header.add_child(headerIcon);
        const heading = new St.BoxLayout({ vertical: true, style_class: 'sysmon-popup-heading', x_expand: true });
        heading.add_child(new St.Label({ text: _('System Monitor'), style_class: 'sysmon-popup-title' }));
        heading.add_child(new St.Label({ text: _('Live resource usage'), style_class: 'sysmon-popup-subtitle' }));
        header.add_child(heading);
         const liveStatus = new St.Label({
             text: _('Live'),
             style_class: 'sysmon-live-status',
             y_align: Clutter.ActorAlign.CENTER,
         });
         header.add_child(liveStatus);
         const refreshBtn = new St.Button({
             style_class: 'sysmon-header-btn',
             accessible_name: _('Refresh now'),
             child: new St.Icon({ icon_name: 'view-refresh-symbolic', style_class: 'sysmon-header-icon' }),
             y_align: Clutter.ActorAlign.CENTER,
         });
         refreshBtn.connect('clicked', () => this._ext._tick());
         header.add_child(refreshBtn);
         const prefsBtn = new St.Button({
             style_class: 'sysmon-header-btn',
            accessible_name: _('Open Preferences'),
            child: new St.Icon({ icon_name: 'preferences-system-symbolic', style_class: 'sysmon-header-icon' }),
             y_align: Clutter.ActorAlign.CENTER,
         });
         prefsBtn.connect('clicked', () => this._ext.openPreferences());
         header.add_child(prefsBtn);
         titleItem.add_child(header);
         this.menu.addMenuItem(titleItem);

         this._cpuItem = this._makeMetricCard('cpu', 'CPU', _('Processor load'), true);
         this._gpuItem = this._makeMetricCard('gpu', 'GPU', _('Graphics load'));
         this._ramItem = this._makeMetricCard('ram', 'RAM', _('Memory in use'));
         this._swapItem = this._makeMetricCard('swap', 'Swap', _('Swap in use'));
         this._diskItem = this._makeMetricCard('disk', _('Disk'), _('Filesystem usage'));

         const netItem = new PopupMenu.PopupBaseMenuItem({ reactive: false, style_class: 'sysmon-popup-item' });
         netItem.actor.x_expand = true;
         const netGrid = new St.BoxLayout({ style_class: 'sysmon-net-grid', x_expand: true });

         this._upCard = this._makeNetCard(_('Upload'), 'upload', '#34d399', 'up');
         this._downCard = this._makeNetCard(_('Download'), 'download', '#60a5fa', 'down');

         netGrid.add_child(this._upCard.box);
         netGrid.add_child(this._downCard.box);
         netItem.add_child(netGrid);
         this._netItem = netItem;

         const addDashboardRow = children => {
             const item = new PopupMenu.PopupBaseMenuItem({
                 reactive: false,
                 style_class: 'sysmon-dashboard-row-item',
             });
             const row = new St.BoxLayout({
                 vertical: false,
                 x_expand: true,
                 style_class: 'sysmon-dashboard-row',
             });
             for (const child of children) {
                 child.x_expand = true;
                 row.add_child(child);
             }
             item.add_child(row);
             this.menu.addMenuItem(item);
             this._dashboardRows.push({ item, children });
         };
         this._dashboardRows = [];
         addDashboardRow([this._cpuItem.item, this._ramItem.item, this._diskItem.item, this._netItem]);

         const middleItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            style_class: 'sysmon-popup-item',
         });
         const middleRow = new St.BoxLayout({
            vertical: false,
            x_expand: true,
            style_class: 'sysmon-middle-row',
         });
         const chartPanel = new St.BoxLayout({
            vertical: true,
            x_expand: true,
            style_class: 'sysmon-dashboard-chart-panel',
         });
         const chartHeading = new St.BoxLayout({
            vertical: false,
            style_class: 'sysmon-dashboard-chart-heading',
         });
         const chartIcon = makeDropdownIcon(this._ext);
         chartIcon.set_style_class_name('sysmon-dashboard-chart-icon');
         chartHeading.add_child(chartIcon);
         chartHeading.add_child(new St.Label({ text: _('CPU Usage'), style_class: 'sysmon-dashboard-chart-title' }));
         this._cpuChartValue = new St.Label({
            text: '0%',
            style_class: 'sysmon-chart-current-value',
         });
         chartHeading.add_child(this._cpuChartValue);
         const timeRange = new St.BoxLayout({
            vertical: false,
            x_expand: true,
            x_align: Clutter.ActorAlign.END,
            style_class: 'sysmon-chart-ranges',
         });
         for (const range of ['1m', '5m', '15m', '1h'])
            timeRange.add_child(new St.Label({
                text: range,
                style_class: `sysmon-chart-range${range === '1m' ? ' active' : ''}`,
            }));
         chartHeading.add_child(timeRange);
         chartPanel.add_child(chartHeading);
         this._cpuChart = makeCpuTimeline('#34d399');
         const chartContent = new St.BoxLayout({
            vertical: false,
            x_expand: true,
            y_expand: true,
            style_class: 'sysmon-chart-content',
         });
         const axis = new St.BoxLayout({
            vertical: true,
            y_expand: true,
            style_class: 'sysmon-chart-axis',
         });
         for (const [index, label] of ['100%', '50%', '0%'].entries())
            axis.add_child(new St.Label({
                text: label,
                x_align: Clutter.ActorAlign.END,
                y_align: index === 0
                    ? Clutter.ActorAlign.START
                    : index === 1
                        ? Clutter.ActorAlign.CENTER
                        : Clutter.ActorAlign.END,
                y_expand: true,
                style_class: 'sysmon-chart-axis-label',
            }));
         chartContent.add_child(axis);
         chartContent.add_child(this._cpuChart);
         chartPanel.add_child(chartContent);

         const systemPanel = new St.BoxLayout({
            vertical: true,
            x_expand: true,
            style_class: 'sysmon-system-panel',
         });
         systemPanel.add_child(new St.Label({ text: _('System'), style_class: 'sysmon-bottom-title' }));
         this._systemRows = {};
         for (const [key, iconName, label] of [
            ['os', 'computer-symbolic', _('OS')],
            ['kernel', 'preferences-system-symbolic', _('Kernel')],
            ['uptime', 'appointment-soon-symbolic', _('Uptime')],
            ['gpu', 'video-display-symbolic', _('GPU')],
         ]) {
            const row = new St.BoxLayout({ vertical: false, style_class: 'sysmon-system-row' });
            row.add_child(new St.Icon({ icon_name: iconName, style_class: 'sysmon-system-icon' }));
            row.add_child(new St.Label({ text: label, style_class: 'sysmon-system-label' }));
            const value = new St.Label({
                text: '—',
                style_class: 'sysmon-system-value',
                x_expand: true,
                x_align: Clutter.ActorAlign.END,
            });
            row.add_child(value);
            systemPanel.add_child(row);
            this._systemRows[key] = value;
         }
         middleRow.add_child(chartPanel);
         middleRow.add_child(systemPanel);
         middleItem.add_child(middleRow);
         this.menu.addMenuItem(middleItem);
         this._cpuChartItem = middleItem;

         const bottomItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            style_class: 'sysmon-popup-item',
         });
         bottomItem.actor.x_expand = true;
         const bottomRow = new St.BoxLayout({
            vertical: false,
            x_expand: true,
            style_class: 'sysmon-bottom-row',
         });
         const storagePanel = new St.BoxLayout({
            vertical: true,
            x_expand: true,
            style_class: 'sysmon-storage-panel',
         });
         const storageTitle = new St.BoxLayout({ vertical: false, style_class: 'sysmon-panel-title-row' });
         storageTitle.add_child(new St.Icon({ icon_name: 'drive-harddisk-symbolic', style_class: 'sysmon-panel-title-icon' }));
         storageTitle.add_child(new St.Label({ text: _('Memory & Storage'), style_class: 'sysmon-bottom-title' }));
         storagePanel.add_child(storageTitle);
         this._storageRows = {};
         for (const [key, label, tone] of [
            ['ram', _('RAM'), 'ram'],
            ['swap', _('Swap'), 'swap'],
            ['disk', _('Disk'), 'disk'],
         ]) {
            const row = new St.BoxLayout({ vertical: false, style_class: 'sysmon-storage-row' });
            row.add_child(new St.Label({ text: label, style_class: 'sysmon-storage-name' }));
            const track = new St.BoxLayout({ x_expand: true, style_class: 'sysmon-storage-track' });
            const fill = new St.Widget({ style_class: `sysmon-storage-fill sysmon-storage-${tone}` });
            track.add_child(fill);
            const value = new St.Label({ text: '0%', style_class: 'sysmon-storage-value' });
            row.add_child(track);
            row.add_child(value);
            storagePanel.add_child(row);
            this._storageRows[key] = { fill, value, track, pct: 0 };
            track.connect('notify::width', () => {
                fill.set_width(Math.round(track.get_width() * this._storageRows[key].pct / 100));
            });
         }

         bottomRow.add_child(storagePanel);
         bottomItem.add_child(bottomRow);
         this.menu.addMenuItem(bottomItem);
     }

     _addPopupSection(title) {
         const item = new PopupMenu.PopupBaseMenuItem({
             reactive: false,
             style_class: 'sysmon-popup-section-item',
         });
         item.add_child(new St.Label({
             text: title,
             style_class: 'sysmon-popup-section',
         }));
         this.menu.addMenuItem(item);
     }

     _makeMetricCard(metricId, title, detail, withTemp = false) {
         const theme = METRIC_THEMES[metricId];
         const item = new PopupMenu.PopupBaseMenuItem({ reactive: false, style_class: 'sysmon-popup-item' });
         item.actor.x_expand = true;
         const card = new St.BoxLayout({ vertical: false, x_expand: true, style_class: 'sysmon-metric-card' });

         const iconWrap = makeIconBadge(this._ext, theme.icon, theme.tone, 'metric');

         const body = new St.BoxLayout({ vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'sysmon-metric-body' });
         body.add_child(new St.Label({ text: title, style_class: 'sysmon-metric-title' }));
         const detailLbl = new St.Label({ text: detail, style_class: 'sysmon-metric-detail' });
         body.add_child(detailLbl);

         const rightCol = new St.BoxLayout({ vertical: true, x_align: Clutter.ActorAlign.END, y_align: Clutter.ActorAlign.CENTER, style_class: 'sysmon-metric-side' });
         const stats = new St.BoxLayout({ vertical: false, x_align: Clutter.ActorAlign.END, style_class: 'sysmon-metric-stats' });
         let tempLbl = null;
         if (withTemp) {
             tempLbl = new St.Label({ text: '—°C', style_class: `sysmon-metric-temp tone-${theme.tone}`, visible: false });
             stats.add_child(tempLbl);
         }
         const pctLbl = new St.Label({ text: '0%', style_class: `sysmon-metric-pct tone-${theme.tone}` });
         stats.add_child(pctLbl);
         const sparkline = makeSparkline(theme.color);
         rightCol.add_child(stats);
         rightCol.add_child(sparkline);

         card.add_child(iconWrap);
         card.add_child(body);
         card.add_child(rightCol);
         item.add_child(card);
         return { item, iconWrap, detailLbl, pctLbl, tempLbl, sparkline, accentColor: theme.color, tone: theme.tone };
     }

    _makePanelMetric(iconName, valueText, valueClass, valueWidth) {
        const box = new St.BoxLayout({
            style_class: `sysmon-panel-metric${['upload', 'download'].includes(iconName) ? ' sysmon-panel-network-metric' : ''}`,
            y_align: Clutter.ActorAlign.CENTER,
        });
        const gauge = ['cpu', 'gpu', 'ram', 'swap', 'disk'].includes(iconName)
            ? makePanelGauge(this._ext, iconName, valueClass)
            : null;
        const icon = gauge?._icon ?? makePanelIcon(this._ext, iconName, valueClass);

        const labelText = {
            cpu: _('CPU'),
            gpu: _('GPU'),
            ram: _('RAM'),
            swap: _('Swap'),
            disk: _('Disk'),
            upload: _('UP'),
            download: _('DOWN'),
        }[iconName];
        const label = new St.Label({
            text: labelText,
            style_class: `sysmon-panel-label ${valueClass}`,
            y_align: Clutter.ActorAlign.CENTER,
        });

        const value = new St.Label({
            text: valueText,
            style_class: `sysmon-panel-value ${valueClass}`,
            y_align: Clutter.ActorAlign.CENTER,
            x_align: Clutter.ActorAlign.START,
        });
        if (valueWidth)
            value.set_width(valueWidth);

        let progress = null;
        if (gauge) {
            const heading = new St.BoxLayout({
                style_class: 'sysmon-panel-metric-heading',
                y_align: Clutter.ActorAlign.CENTER,
            });
            heading.add_child(gauge);
            heading.add_child(label);
            heading.add_child(value);
            box.add_child(heading);
            progress = makePanelProgressBar();
            progress.visible = false;
            box.add_child(progress);
        } else {
            box.add_child(icon);
            box.add_child(label);
            box.add_child(value);
        }
        return { box, icon, gauge, label, value, progress, metricKey: iconName };
    }

     _makeNetCard(title, iconName, accentColor, tone) {
         const box = new St.BoxLayout({ vertical: false, x_expand: true, style_class: 'sysmon-net-card' });
         const body = new St.BoxLayout({
             vertical: true,
             x_expand: true,
             y_align: Clutter.ActorAlign.CENTER,
             style_class: 'sysmon-net-body',
         });
         const top = new St.BoxLayout({ vertical: false, style_class: 'sysmon-net-top' });
         const iconWrap = makeIconBadge(this._ext, iconName, tone, 'net');
         top.add_child(iconWrap);
         top.add_child(new St.Label({ text: title, style_class: 'sysmon-net-label' }));

         const valRow = new St.BoxLayout({ vertical: false, style_class: 'sysmon-net-value-row' });
         const val = new St.Label({ text: '0', style_class: `sysmon-net-value tone-${tone}` });
         const unit = new St.Label({ text: _('KB/s'), style_class: 'sysmon-net-unit' });
         valRow.add_child(val);
         valRow.add_child(unit);

         const wave = makeWaveChart(accentColor);
         body.add_child(top);
         body.add_child(valRow);
         box.add_child(body);
         box.add_child(wave);
         return { box, iconWrap, val, unit, wave, accentColor };
     }

     update(data) {
         this._lastData = data;
         const { cpu, cpuTemp, gpu, mem, net, disk, system } = data;
         pushChartHistory(this._cpuChart, cpu);
         this._cpuChartValue.set_text(`${Math.round(cpu)}%`);
         this._cpuChart._color = this._settings.get_boolean('monochrome-mode')
             ? getMonochromeColor()
             : '#34d399';

        this._cpuGroup.value.set_text(`${cpu}%`);
        this._gpuGroup.value.set_text(gpu === null ? '—' : `${gpu}%`);
        this._ramGroup.value.set_text(`${mem.ramPct}%`);
        this._swapGroup.value.set_text(`${mem.swapPct}%`);
        this._diskGroup.value.set_text(disk ? `${disk.diskPct}%` : '—');
        this._applyPanelThreshold(this._cpuGroup, cpu);
        if (gpu !== null)
            this._applyPanelThreshold(this._gpuGroup, gpu);
        else
            this._applyPanelStaticColor(this._gpuGroup, 'color-monochrome');
        this._applyPanelThreshold(this._ramGroup, mem.ramPct);
        this._applyPanelThreshold(this._swapGroup, mem.swapPct);
        if (disk)
            this._applyPanelThreshold(this._diskGroup, disk.diskPct);
        else
            this._applyPanelStaticColor(this._diskGroup, 'color-monochrome');

         if (net) {
            this._upGroup.value.set_text(_formatSpeed(net.upKB));
            this._downGroup.value.set_text(_formatSpeed(net.downKB));
         }

         this._refreshMetricCard(this._cpuItem, cpu);
         this._cpuItem.detailLbl.set_text(_('Processor load'));
         this._refreshCpuTemp(cpuTemp);
         this._refreshMetricCard(this._ramItem, mem.ramPct);
         this._ramItem.detailLbl.set_text(`${_formatMemory(mem.ramUsedMB)} / ${_formatMemory(mem.ramTotalMB)}`);
         this._refreshMetricCard(this._swapItem, mem.swapPct);
         this._swapItem.detailLbl.set_text(mem.swapTotalMB > 0
             ? `${_formatMemory(mem.swapUsedMB)} / ${_formatMemory(mem.swapTotalMB)}`
             : _('No swap configured'));
         if (disk) {
             this._refreshMetricCard(this._diskItem, disk.diskPct);
             this._diskItem.detailLbl.set_text(
                 `${_formatDiskSpace(disk.diskUsedGiB)} / ${_formatDiskSpace(disk.diskTotalGiB)}`
             );
         } else {
             this._diskItem.pctLbl.set_text('—');
             this._diskItem.detailLbl.set_text(_('Disk monitoring unavailable'));
         }

         if (gpu !== null) {
             this._refreshMetricCard(this._gpuItem, gpu);
             this._gpuItem.detailLbl.set_text(_f(_('%s load'), _formatGpuType()));
         } else {
             this._gpuItem.pctLbl.set_text('—');
             this._gpuItem.detailLbl.set_text(_gpuType === 'none'
                 ? _('No supported GPU found')
                 : _f(_('%s monitoring unavailable: %s'), _formatGpuType(), _gpuError?.split('\n')[0] || _('no reading')));
         }

         if (net) {
             const up = _splitSpeed(net.upKB);
             const down = _splitSpeed(net.downKB);
             this._upCard.val.set_text(up.val);
             this._upCard.unit.set_text(up.unit);
             this._downCard.val.set_text(down.val);
             this._downCard.unit.set_text(down.unit);
             this._refreshNetCard(this._upCard, net.upKB);
             this._refreshNetCard(this._downCard, net.downKB);
         }

          if (system) {
              this._systemRows.os.set_text(system.osName);
              this._systemRows.kernel.set_text(system.kernel);
              this._systemRows.uptime.set_text(system.uptime);
          }
          this._systemRows.gpu.set_text(gpu === null ? _('Not available') :
              `${gpu}%${_gpuType && _gpuType !== 'none' ? ` · ${_formatGpuType()}` : ''}`);

          const storageValues = {
              ram: mem.ramPct,
              swap: mem.swapPct,
              disk: disk ? disk.diskPct : 0,
          };
          for (const [key, pct] of Object.entries(storageValues)) {
              const row = this._storageRows[key];
              row.value.set_text(`${pct}%`);
              row.pct = Math.max(0, Math.min(100, pct));
              row.fill.set_width(Math.round(row.track.get_width() * row.pct / 100));
          }

         this._syncVisibility();
     }

     _refreshMetricCard(card, pct) {
         const mono = this._settings.get_boolean('monochrome-mode');
         const color = mono ? MONOCHROME_STATE.color : card.accentColor;
         const toneClass = mono ? 'tone-mono' : `tone-${card.tone}`;
         card.pctLbl.set_text(`${pct}%`);
         card.pctLbl.set_style_class_name(`sysmon-metric-pct ${toneClass}`);
         card.sparkline._color = color;
         pushChartHistory(card.sparkline, pct);
     }

     _refreshNetCard(card, kb) {
         const mono = this._settings.get_boolean('monochrome-mode');
         card.wave._color = mono ? MONOCHROME_STATE.color : card.accentColor;
         pushChartHistory(card.wave, kb);
     }

     _refreshCpuTemp(cpuTemp) {
         if (!this._cpuItem.tempLbl)
             return;

         if (!this._settings.get_boolean('popup-show-thermal') ||
             cpuTemp === null || cpuTemp === undefined) {
             this._cpuItem.tempLbl.visible = false;
             return;
         }

         const mono = this._settings.get_boolean('monochrome-mode');
         const state = mono ? null : getTempThresholdState(cpuTemp);
         this._cpuItem.tempLbl.set_text(`${cpuTemp}°C`);
         if (mono)
             this._cpuItem.tempLbl.set_style_class_name('sysmon-metric-temp tone-mono');
         else if (state.className !== 'color-temp-cool')
             this._cpuItem.tempLbl.set_style_class_name(`sysmon-metric-temp ${state.className}`);
         else
             this._cpuItem.tempLbl.set_style_class_name('sysmon-metric-temp tone-cpu');
         this._cpuItem.tempLbl.visible = true;
     }

     _applyPanelThreshold(group, pct) {
         const state = this._settings.get_boolean('monochrome-mode')
             ? MONOCHROME_STATE
             : getThresholdState(pct);
         const gaugeColor = state.className === 'color-normal'
             ? group.gauge?._accentColor ?? state.color
             : state.color;
         this._updatePanelGauge(group, pct, gaugeColor);
         this._updatePanelProgress(group, pct, gaugeColor);
         group.icon.set_style(state.className === 'color-normal' && group.gauge
             ? `color: ${group.gauge._accentColor};`
             : null);
         group.icon.set_style_class_name(`sysmon-panel-icon ${state.className}`);
         group.label.set_style_class_name(`sysmon-panel-label ${state.className}`);
         group.value.set_style_class_name(`sysmon-panel-value ${state.className}`);
     }

     _updatePanelGauge(group, pct, color) {
         if (!group.gauge)
             return;
         group.gauge._ring._value = Math.max(0, Math.min(100, pct ?? 0));
         group.gauge._ring._color = color;
         group.gauge._ring.queue_repaint();
     }

     _updatePanelProgress(group, pct, color) {
         if (!group.progress)
             return;
         group.progress._value = Math.max(0, Math.min(100, pct ?? 0));
         group.progress._color = color;
         group.progress.queue_repaint();
     }

     _applyPanelStaticColor(group, colorClass) {
         const activeClass = this._settings.get_boolean('monochrome-mode')
             ? MONOCHROME_STATE.className
             : colorClass;
         const state = THRESHOLD_STATES.find(candidate => candidate.className === activeClass) ??
             (activeClass === MONOCHROME_STATE.className ? MONOCHROME_STATE : null);
         if (state)
             this._updatePanelGauge(group, group.gauge?._ring._value, state.color);
         if (state)
             this._updatePanelProgress(group, group.progress?._value, state.color);
         group.icon.set_style(null);
         group.icon.set_style_class_name(`sysmon-panel-icon ${activeClass}`);
         group.label.set_style_class_name(`sysmon-panel-label ${activeClass}`);
         group.value.set_style_class_name(`sysmon-panel-value ${activeClass}`);
     }

     _syncVisibility() {
         const compact = this._settings.get_boolean('compact-mode');
         const pillStyle = this._settings.get_boolean('pill-style');
         const showCpu = this._settings.get_boolean('show-cpu');
         const showGpu = this._settings.get_boolean('show-gpu');
         const showRam = this._settings.get_boolean('show-ram');
         const showSwap = this._settings.get_boolean('show-swap');
         const showDisk = this._settings.get_boolean('show-disk');
         const showNetwork = this._settings.get_boolean('show-network');
         const showValues = this._settings.get_boolean('panel-show-values');
         const textLabels = this._settings.get_boolean('panel-text-labels') && !pillStyle;

         const popupCpu = this._settings.get_boolean('popup-show-cpu');
         const popupRam = this._settings.get_boolean('popup-show-ram');
         const popupSwap = this._settings.get_boolean('popup-show-swap');
         const popupDisk = this._settings.get_boolean('popup-show-disk');
         const popupNetwork = this._settings.get_boolean('popup-show-network');
         const popupGpu = this._settings.get_boolean('popup-show-gpu');
         const hasGpu = _gpuType !== 'none';

         this._cpuGroup.box.visible = showCpu;
         this._gpuGroup.box.visible = showGpu;
         this._ramGroup.box.visible = showRam;
         this._swapGroup.box.visible = showSwap;
         this._diskGroup.box.visible = showDisk;
         this._upGroup.box.visible = showNetwork;
         this._downGroup.box.visible = showNetwork;

         for (const group of [this._cpuGroup, this._gpuGroup, this._ramGroup, this._swapGroup, this._diskGroup, this._upGroup, this._downGroup]) {
             if (group.gauge)
                 group.gauge.visible = !textLabels;
             else
                 group.icon.visible = !textLabels;
             group.label.visible = textLabels || (pillStyle && !compact) ||
                 (!compact && ['ram', 'swap'].includes(group.metricKey));
         }

         this._cpuGroup.value.visible = showValues;
         this._gpuGroup.value.visible = showValues;
         this._ramGroup.value.visible = showValues;
         this._swapGroup.value.visible = showValues;
         this._diskGroup.value.visible = showValues;
         this._upGroup.value.visible = showValues;
         this._downGroup.value.visible = showValues;

         const showPanelContent = showValues || textLabels || pillStyle;
         const showSeparators = !compact && showPanelContent;
         for (const separator of [
             this._cpuRamSep, this._swapSep, this._gpuSep,
             this._diskSep, this._netSep, this._upDownSep,
         ])
             separator.set_width(pillStyle ? 1 : 8);
         this._cpuRamSep.visible = showSeparators && showCpu && showRam;
         this._swapSep.visible = showSeparators && showSwap && (showCpu || showRam);
         this._gpuSep.visible = showSeparators && showGpu && (showCpu || showRam || showSwap);
         this._diskSep.visible = showSeparators && showDisk && (showCpu || showRam || showSwap || showGpu);
         this._netSep.visible = showSeparators && showNetwork && (showCpu || showRam || showSwap || showGpu || showDisk);
         this._upDownSep.visible = showSeparators && showNetwork;

         this._cpuItem.item.visible = popupCpu;
         this._ramItem.item.visible = popupRam;
         this._swapItem.item.visible = popupSwap;
         this._diskItem.item.visible = popupDisk;
         this._gpuItem.item.visible = popupGpu && hasGpu;
         this._netItem.visible = popupNetwork;
         this._cpuChartItem.visible = popupCpu;
         for (const row of this._dashboardRows)
             row.item.visible = row.children.some(child => child.visible);

         this._applyPanelStaticColor(this._upGroup, 'color-up');
         this._applyPanelStaticColor(this._downGroup, 'color-down');

         if (!this._lastData && this._settings.get_boolean('monochrome-mode')) {
             this._applyPanelStaticColor(this._cpuGroup, MONOCHROME_STATE.className);
             this._applyPanelStaticColor(this._gpuGroup, MONOCHROME_STATE.className);
             this._applyPanelStaticColor(this._diskGroup, MONOCHROME_STATE.className);
             this._applyPanelStaticColor(this._ramGroup, MONOCHROME_STATE.className);
             this._applyPanelStaticColor(this._swapGroup, MONOCHROME_STATE.className);
         }
     }

     destroy() {
         for (const id of this._settingsChangedIds)
             this._settings.disconnect(id);
         this._settingsChangedIds = [];
         super.destroy();
     }
 });

function _formatSpeed(kb) {
    if (kb >= 1024) return `${(kb/1024).toFixed(1)}${_('MB/s')}`;
    return `${kb}${_('KB/s')}`;
 }

 function _splitSpeed(kb) {
     if (kb >= 1024) return { val: (kb/1024).toFixed(1), unit: _('MB/s') };
     return { val: kb.toString(), unit: _('KB/s') };
 }

 function _formatMemory(mb) {
     if (mb >= 1024) return `${(mb / 1024).toFixed(1)} ${_('GiB')}`;
     return `${mb} ${_('MiB')}`;
 }

 function _formatDiskSpace(gib) {
     return `${gib.toFixed(1)} ${_('GiB')}`;
 }

 function _formatGpuType() {
     if (_gpuType === 'nvidia') return 'NVIDIA';
     if (_gpuType === 'amd') return 'AMD';
     if (_gpuType === 'intel') return 'Intel';
     return _('GPU');
 }

 // ── Main Extension ─────────────────────────────────────────────────────────

class SysMonExtension {
    constructor() {
        this._indicator = null;
        this._timerId = null;
        this._gpuPct = 0;
        this._settings = null;
        this._refreshChangedId = 0;
        this._placementChangedIds = [];
        this._indicators = [];
        this._active = false;
    }

    async enable() {
        this._active = true;
        this._settings = this.getSettings();
        this._refreshChangedId = this._settings.connect('changed::refresh-interval', () => {
            this._restartTimer();
            this._tick();
        });
        this._placementChangedIds = ['panel-position', 'display-mode'].map(key =>
            this._settings.connect(`changed::${key}`, () => this._rebuildIndicators()));
        this._rebuildIndicators();

        await Promise.all([detectGpu(), discoverCpuTempSensor()]);
        if (!this._active)
            return;
        this._gpuPct = 0;
        this._startTimer();
        this._tick();
    }

    _getTargetPanels() {
        const panels = [Main.panel];
        if (this._settings.get_string('display-mode') !== 'all')
            return panels;

        const candidates = global.dashToPanel?.panels ?? [];
        for (const candidate of candidates) {
            const panel = candidate?.panel ?? candidate;
            if (panel?.addToStatusArea && !panels.includes(panel))
                panels.push(panel);
        }
        return panels;
    }

    _rebuildIndicators() {
        for (const indicator of this._indicators)
            indicator.destroy();
        this._indicators = [];

        const position = this._settings.get_string('panel-position');
        const box = ['left', 'center', 'right'].includes(position) ? position : 'right';
        const panels = this._getTargetPanels();
        panels.forEach((panel, index) => {
            const indicator = new Indicator(this);
            panel.addToStatusArea(`sysmonitor@talhasiddique7-${index}`, indicator, 0, box);
            this._indicators.push(indicator);
        });
        this._indicator = this._indicators[0] ?? null;
    }

     _startTimer() {
         const interval = this._settings.get_int('refresh-interval');
         this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, interval, () => {
             this._tick();
             return GLib.SOURCE_CONTINUE;
         });
     }

     _restartTimer() {
         if (this._timerId) {
             GLib.source_remove(this._timerId);
             this._timerId = null;
         }

         this._startTimer();
     }

     _tick() {
         if (!this._active)
             return;
         Promise.all([
             getCpuPercent(),
             getCpuTemperature(),
             getMemInfo(),
             getNetSpeed(),
             getDiskInfo(),
             getSystemInfo()
         ]).then(([cpu, cpuTemp, mem, net, disk, system]) => {
             const payload = { cpu, cpuTemp, mem, net, disk, system };
             if (_gpuType !== 'none') {
                 return getGpuPercent().then(gpu => {
                     this._gpuPct = gpu;
                     this._updateIndicators({ ...payload, gpu: _gpuType !== 'none' ? this._gpuPct : null });
                 });
             }
             this._updateIndicators({ ...payload, gpu: _gpuType !== 'none' ? this._gpuPct : null });
         }).catch(error => global.logError(error, 'SysMon update failed'));
    }

     _updateIndicators(data) {
         for (const indicator of this._indicators)
             indicator.update(data);
     }

     getSettings() {
         return ExtensionUtils.getSettings('org.gnome.shell.extensions.sysmon');
     }

     disable() {
         this._active = false;
         stopIntelGpuSampling();
         if (this._timerId) {
             GLib.source_remove(this._timerId);
             this._timerId = null;
         }
         if (this._settings && this._refreshChangedId) {
             this._settings.disconnect(this._refreshChangedId);
             this._refreshChangedId = 0;
         }
         if (this._settings) {
             for (const id of this._placementChangedIds)
                 this._settings.disconnect(id);
         }
         this._placementChangedIds = [];
         for (const indicator of this._indicators)
             indicator.destroy();
         this._indicators = [];
         this._indicator = null;
         this._settings = null;
         _prevCpu = null;
         _prevNet = null;
         _prevDiskIo = null;
         _diskError = null;
         _cpuTempPath = null;
         _gpuType = null;
         _gpuPath = null;
         _gpuError = null;
         this._gpuPct = 0;
     }

     get path() {
         return ExtensionUtils.getCurrentExtension().path;
     }

     openPreferences() {
         ExtensionUtils.openPrefs();
     }
}

function init() {
    ExtensionUtils.initTranslations();
    return new SysMonExtension();
}
