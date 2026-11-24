// Toggle Hub preferences: applications are edited as data, not code.

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {
    HIDE_MODES,
    MAX_PROFILES,
    createProfile,
    parseProfiles,
    serializeProfiles,
    slotKey,
    slugify,
} from './core/profileData.js';

const MODIFIER_KEYVALS = new Set([
    Gdk.KEY_Shift_L, Gdk.KEY_Shift_R,
    Gdk.KEY_Control_L, Gdk.KEY_Control_R,
    Gdk.KEY_Alt_L, Gdk.KEY_Alt_R,
    Gdk.KEY_Super_L, Gdk.KEY_Super_R,
    Gdk.KEY_Hyper_L, Gdk.KEY_Hyper_R,
    Gdk.KEY_Meta_L, Gdk.KEY_Meta_R,
    Gdk.KEY_Caps_Lock, Gdk.KEY_Shift_Lock, Gdk.KEY_Num_Lock,
    Gdk.KEY_ISO_Level3_Shift, Gdk.KEY_ISO_Level5_Shift,
    Gdk.KEY_Mode_switch,
]);

export default class ToggleHubPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        this._window = window;
        this._settings = this.getSettings();
        this._profiles = parseProfiles(
            this._settings.get_string('app-profiles'));

        window.set_default_size(720, 820);

        const page = new Adw.PreferencesPage();
        page.add(this._buildGeneralGroup());

        this._appsGroup = new Adw.PreferencesGroup({
            title: '应用',
            description: '每个应用一条配置。修改后立即生效；应用 ID 同时用于钩子脚本名和 D-Bus 调用。',
        });

        this._addButton = new Gtk.Button({
            icon_name: 'list-add-symbolic',
            valign: Gtk.Align.CENTER,
            tooltip_text: '添加应用',
        });
        this._addButton.add_css_class('flat');
        this._addButton.connect('clicked', () => this._addProfile());
        this._appsGroup.set_header_suffix(this._addButton);
        page.add(this._appsGroup);

        page.add(this._buildHooksGroup());
        window.add(page);

        this._appRows = [];
        this._renderApps();
    }

    _buildGeneralGroup() {
        const group = new Adw.PreferencesGroup({title: '通用'});
        group.add(this._bindSwitch('show-indicator',
            '显示顶栏图标', '关闭后仍可使用快捷键和 D-Bus'));
        group.add(this._bindSwitch('restore-on-disable',
            '禁用扩展时恢复隐藏的窗口', ''));
        group.add(this._bindSwitch('debug-dbus',
            '启用控制 D-Bus', '导出 org.gnome.Shell.ToggleHub，仅供调试和外部脚本'));
        group.add(this._bindSwitch('hooks-enabled',
            '启用脚本钩子', '允许执行各应用的 &lt;ID&gt;.sh'));
        return group;
    }

    _bindSwitch(key, title, subtitle) {
        const row = new Adw.SwitchRow({title, subtitle: subtitle ?? ''});
        this._settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        return row;
    }

    _buildHooksGroup() {
        const dir = GLib.build_filenamev([
            GLib.get_user_config_dir(), 'toggle-hub', 'hooks',
        ]);

        const group = new Adw.PreferencesGroup({
            title: '脚本钩子',
            description: '每个应用可放一个可执行脚本 &lt;应用 ID&gt;.sh 来处理特殊逻辑；普通应用无需脚本。',
        });

        const dirRow = new Adw.ActionRow({title: '钩子目录', subtitle: dir});
        const openButton = new Gtk.Button({
            icon_name: 'folder-open-symbolic',
            valign: Gtk.Align.CENTER,
            tooltip_text: '打开目录',
        });
        openButton.add_css_class('flat');
        openButton.connect('clicked', () => {
            try {
                GLib.mkdir_with_parents(dir, 0o755);
                Gio.AppInfo.launch_default_for_uri(
                    Gio.File.new_for_path(dir).get_uri(), null);
            } catch (error) {
                console.error(`[toggle-hub] open hooks dir: ${error}`);
            }
        });
        dirRow.add_suffix(openButton);
        group.add(dirRow);

        group.add(new Adw.ActionRow({
            title: '调用方式',
            subtitle: '&lt;脚本&gt; &lt;事件&gt; &lt;应用 ID&gt;',
        }));
        group.add(new Adw.ActionRow({
            title: '事件',
            subtitle: 'before-hide / after-show / show-fallback',
        }));
        group.add(new Adw.ActionRow({
            title: 'stdin / stdout',
            subtitle: 'stdin 收到 JSON 上下文；stdout 可返回 {"handled": true}',
        }));

        return group;
    }

    _save() {
        this._settings.set_string('app-profiles',
            serializeProfiles(this._profiles));
    }

    _renderApps(expandIndex = -1) {
        for (const row of this._appRows ?? [])
            this._appsGroup.remove(row);
        this._appRows = [];

        this._profiles.forEach((profile, index) => {
            const row = this._buildAppRow(profile, index);
            if (index === expandIndex)
                row.expanded = true;
            this._appsGroup.add(row);
            this._appRows.push(row);
        });

        if (this._profiles.length === 0) {
            const row = new Adw.ActionRow({
                title: '还没有应用',
                subtitle: '点击右上角“+”添加第一个应用',
            });
            this._appsGroup.add(row);
            this._appRows.push(row);
        }

        if (this._addButton)
            this._addButton.sensitive = this._profiles.length < MAX_PROFILES;
    }

    _addProfile() {
        const profile = createProfile(this._profiles);
        if (!profile) {
            this._window.add_toast(new Adw.Toast({
                title: `最多支持 ${MAX_PROFILES} 个应用`,
            }));
            return;
        }

        this._profiles.push(profile);
        this._save();
        this._renderApps(this._profiles.length - 1);
    }

    _confirmRemove(index) {
        const profile = this._profiles[index];
        if (!profile)
            return;

        const dialog = new Adw.AlertDialog({
            heading: '删除应用？',
            body: `“${GLib.markup_escape_text(profile.label, -1)}”将从 Toggle Hub 移除，其快捷键也会被清空。`,
        });
        dialog.add_response('cancel', '取消');
        dialog.add_response('delete', '删除');
        dialog.set_response_appearance(
            'delete', Adw.ResponseAppearance.DESTRUCTIVE);
        dialog.connect('response', (_dialog, response) => {
            if (response !== 'delete')
                return;
            this._settings.set_strv(slotKey(profile.slot), []);
            this._profiles.splice(index, 1);
            this._save();
            this._renderApps();
        });
        dialog.present(this._window);
    }

    _buildAppRow(profile, index) {
        const expander = new Adw.ExpanderRow({
            title: GLib.markup_escape_text(profile.label, -1),
        });

        const enabledSwitch = new Gtk.Switch({
            active: profile.enabled !== false,
            valign: Gtk.Align.CENTER,
            tooltip_text: '启用/停用此应用（配置保留）',
        });
        enabledSwitch.connect('notify::active', () => {
            profile.enabled = enabledSwitch.active;
            this._save();
        });
        expander.add_suffix(enabledSwitch);

        const deleteButton = new Gtk.Button({
            icon_name: 'user-trash-symbolic',
            valign: Gtk.Align.CENTER,
            tooltip_text: '删除应用',
        });
        deleteButton.add_css_class('flat');
        deleteButton.connect('clicked', () => this._confirmRemove(index));
        expander.add_suffix(deleteButton);

        const nameRow = new Adw.EntryRow({title: '名称'});
        nameRow.text = profile.label;
        nameRow.show_apply_button = true;
        nameRow.connect('apply', () => {
            const text = nameRow.text.trim();
            if (!text) {
                nameRow.add_css_class('error');
                return;
            }
            nameRow.remove_css_class('error');
            profile.label = text;
            expander.title = GLib.markup_escape_text(text, -1);
            this._save();
        });
        expander.add_row(nameRow);

        const idRow = new Adw.EntryRow({
            title: 'ID（用于钩子脚本与 D-Bus）',
        });
        idRow.text = profile.id;
        idRow.show_apply_button = true;
        idRow.connect('apply', () => {
            const id = slugify(idRow.text);
            const duplicate = this._profiles.some(
                (other, otherIndex) => otherIndex !== index && other.id === id);
            if (!id || duplicate) {
                idRow.add_css_class('error');
                return;
            }
            idRow.remove_css_class('error');
            profile.id = id;
            idRow.text = id;
            this._save();
        });
        expander.add_row(idRow);

        this._addListRow(expander,
            '桌面应用 ID（逗号分隔）', profile.appIds,
            values => { profile.appIds = values; });
        this._addListRow(expander,
            'WM_CLASS（逗号分隔）', profile.wmClasses,
            values => { profile.wmClasses = values; });
        this._addListRow(expander,
            'WM_CLASS 实例（逗号分隔）', profile.wmClassInstances,
            values => { profile.wmClassInstances = values; });
        this._addListRow(expander,
            '窗口标题（逗号分隔）', profile.titles,
            values => { profile.titles = values; });
        this._addListRow(expander,
            'GTK 应用 ID（逗号分隔）', profile.gtkAppIds,
            values => { profile.gtkAppIds = values; });
        this._addListRow(expander,
            '沙箱应用 ID（Flatpak 等）', profile.sandboxedAppIds,
            values => { profile.sandboxedAppIds = values; });

        this._addModeRow(expander, 'WM_CLASS 匹配', profile.wmClassMode,
            value => { profile.wmClassMode = value; });
        this._addModeRow(expander, '标题匹配', profile.titleMode,
            value => { profile.titleMode = value; });

        const hideRow = new Adw.ComboRow({title: '隐藏方式'});
        hideRow.model = Gtk.StringList.new([
            '隐藏（最小化并移出任务栏）',
            '仅最小化',
            '关闭窗口',
        ]);
        hideRow.selected = Math.max(0, HIDE_MODES.indexOf(profile.hideMode));
        hideRow.connect('notify::selected', () => {
            profile.hideMode = HIDE_MODES[hideRow.selected] ?? 'hide';
            this._save();
        });
        expander.add_row(hideRow);

        const launchRow = new Adw.EntryRow({
            title: '启动命令（留空则用 gtk-launch 应用 ID）',
        });
        launchRow.text = profile.launchCommand;
        launchRow.show_apply_button = true;
        launchRow.connect('apply', () => {
            profile.launchCommand = launchRow.text.trim();
            this._save();
        });
        expander.add_row(launchRow);

        this._addSwitchRow(expander, '无窗口时启动',
            '没有窗口时启动应用',
            profile.launchIfMissing, value => { profile.launchIfMissing = value; });
        this._addSwitchRow(expander, '无窗口但进程存在时重启',
            '适用于托盘应用：先退出再启动',
            profile.restartIfNoWindow,
            value => { profile.restartIfNoWindow = value; });
        this._addSwitchRow(expander, '显示时移到当前工作区',
            '',
            profile.bringToWorkspace,
            value => { profile.bringToWorkspace = value; });
        this._addSwitchRow(expander, '排除临时窗口',
            '不把对话框等临时窗口当作主窗口',
            profile.excludeTransient,
            value => { profile.excludeTransient = value; });
        this._addSwitchRow(expander, '启用脚本钩子',
            '允许执行 &lt;ID&gt;.sh',
            profile.hooks, value => { profile.hooks = value; });

        const shortcutRow = new Adw.EntryRow({
            title: '快捷键（可直接输入或点右侧录制）',
        });
        shortcutRow.text = this._settings.get_strv(
            slotKey(profile.slot))[0] ?? '';
        shortcutRow.show_apply_button = true;
        shortcutRow.connect('apply', () => {
            const text = shortcutRow.text.trim();
            if (!text) {
                shortcutRow.remove_css_class('error');
                this._settings.set_strv(slotKey(profile.slot), []);
                return;
            }

            const [valid] = Gtk.accelerator_parse(text);
            if (!valid) {
                shortcutRow.add_css_class('error');
                return;
            }

            shortcutRow.remove_css_class('error');
            this._settings.set_strv(slotKey(profile.slot), [text]);
        });

        const captureButton = new Gtk.Button({
            icon_name: 'input-keyboard-symbolic',
            valign: Gtk.Align.CENTER,
            tooltip_text: '录制快捷键',
        });
        captureButton.add_css_class('flat');
        captureButton.connect('clicked', () =>
            this._captureShortcut(profile, shortcutRow));
        shortcutRow.add_suffix(captureButton);

        const clearButton = new Gtk.Button({
            icon_name: 'edit-clear-symbolic',
            valign: Gtk.Align.CENTER,
            tooltip_text: '清除快捷键',
        });
        clearButton.add_css_class('flat');
        clearButton.connect('clicked', () => {
            this._settings.set_strv(slotKey(profile.slot), []);
            shortcutRow.text = '';
            shortcutRow.remove_css_class('error');
        });
        shortcutRow.add_suffix(clearButton);

        expander.add_row(shortcutRow);

        return expander;
    }

    _captureShortcut(profile, row) {
        const dialog = new Adw.Window({
            modal: true,
            transient_for: this._window,
            title: '录制快捷键',
            default_width: 460,
            default_height: 190,
            resizable: false,
        });

        const box = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 12,
            margin_top: 24,
            margin_bottom: 24,
            margin_start: 24,
            margin_end: 24,
            valign: Gtk.Align.CENTER,
            focusable: true,
        });

        const heading = new Gtk.Label({
            label: '请按下新的快捷键',
            css_classes: ['title-2'],
        });
        const preview = new Gtk.Label({
            label: '等待输入…',
            css_classes: ['dim-label'],
            wrap: true,
        });
        const hint = new Gtk.Label({
            label: 'Esc 取消 · Backspace 清除',
            css_classes: ['dim-label'],
        });

        box.append(heading);
        box.append(preview);
        box.append(hint);
        dialog.set_content(box);

        const controller = new Gtk.EventControllerKey();
        controller.set_propagation_phase(Gtk.PropagationPhase.CAPTURE);
        controller.connect('key-pressed',
            (_controller, keyval, _keycode, state) => {
                const mods = state & Gtk.accelerator_get_default_mod_mask();

                if (MODIFIER_KEYVALS.has(keyval))
                    return true;

                if (keyval === Gdk.KEY_Escape && mods === 0) {
                    dialog.close();
                    return true;
                }

                if ((keyval === Gdk.KEY_BackSpace ||
                     keyval === Gdk.KEY_Delete) && mods === 0) {
                    this._settings.set_strv(slotKey(profile.slot), []);
                    row.text = '';
                    row.remove_css_class('error');
                    dialog.close();
                    return true;
                }

                if (!mods && Gdk.keyval_to_unicode(keyval) !== 0) {
                    preview.label = '普通字符需要搭配 Ctrl / Alt / Super';
                    return true;
                }

                if (!Gtk.accelerator_valid(keyval, mods)) {
                    preview.label = '这个组合不可用，请再按一次';
                    return true;
                }

                const accelerator = Gtk.accelerator_name(keyval, mods);
                if (!accelerator) {
                    preview.label = '无法识别这个按键，请再按一次';
                    return true;
                }

                preview.label = accelerator;
                this._settings.set_strv(slotKey(profile.slot), [accelerator]);
                row.text = accelerator;
                row.remove_css_class('error');
                dialog.close();
                return true;
            });
        dialog.add_controller(controller);

        dialog.present();
        dialog.set_focus(box);
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            if (dialog.visible)
                box.grab_focus();
            return GLib.SOURCE_REMOVE;
        });
    }

    _addListRow(expander, title, values, onChange) {
        const row = new Adw.EntryRow({title});
        row.text = values.join(', ');
        row.show_apply_button = true;
        row.connect('apply', () => {
            const list = row.text
                .split(/[,，]/)
                .map(item => item.trim())
                .filter(Boolean);
            row.text = list.join(', ');
            onChange(list);
            this._save();
        });
        expander.add_row(row);
    }

    _addModeRow(expander, title, value, onChange) {
        const row = new Adw.ComboRow({title});
        row.model = Gtk.StringList.new(['精确匹配', '包含']);
        row.selected = value === 'contains' ? 1 : 0;
        row.connect('notify::selected', () => {
            onChange(row.selected === 1 ? 'contains' : 'exact');
            this._save();
        });
        expander.add_row(row);
    }

    _addSwitchRow(expander, title, subtitle, value, onChange) {
        const row = new Adw.SwitchRow({title, subtitle: subtitle ?? ''});
        row.active = value;
        row.connect('notify::active', () => {
            onChange(row.active);
            this._save();
        });
        expander.add_row(row);
    }
}
