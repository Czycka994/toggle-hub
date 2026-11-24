// Unified panel indicator: one menu listing every enabled application.
// Composition (not subclassing) keeps PanelMenu.Button's GType construction
// simple and matches the proven t3code indicator pattern.

import St from 'gi://St';

import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

export class ToggleHubIndicator {
    constructor(controller, profiles, onOpenPrefs) {
        this._controller = controller;
        this._profiles = profiles;
        this._onOpenPrefs = onOpenPrefs;
        this._menuSignal = 0;

        this.button = new PanelMenu.Button(0.0, 'Toggle Hub', false);
        this.button.add_child(new St.Icon({
            icon_name: 'focus-windows-symbolic',
            style_class: 'system-status-icon',
        }));

        this._menuSignal = this.button.menu.connect('open-state-changed',
            (menu, isOpen) => {
                if (isOpen)
                    this._rebuild();
            });

        this._rebuild();
    }

    _rebuild() {
        const menu = this.button?.menu;
        if (!menu)
            return;

        menu.removeAll();

        for (const profile of this._profiles) {
            const state = this._controller.state(profile);
            const status = state.visible
                ? '显示中'
                : (state.count > 0 ? '已隐藏' : '未运行');
            menu.addAction(`${profile.label} — ${status}`,
                () => this._controller.toggle(profile));
        }

        if (this._profiles.length === 0)
            menu.addAction('没有启用的应用', () => {});

        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        menu.addAction('设置', () => this._onOpenPrefs());
    }

    destroy() {
        if (this._menuSignal && this.button) {
            this.button.menu.disconnect(this._menuSignal);
            this._menuSignal = 0;
        }
        this.button?.destroy();
        this.button = null;
        this._controller = null;
        this._profiles = [];
        this._onOpenPrefs = null;
    }
}
