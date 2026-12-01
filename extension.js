// Agent Toggle: unified per-application window toggling for GNOME Shell.
//
// Generic behaviour lives in core/; applications are plain data entries in the
// app-profiles setting, and app-specific extras are optional external hook
// scripts in $XDG_CONFIG_HOME/toggle-hub/hooks/<id>.sh.

import GLib from 'gi://GLib';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {buildProfiles} from './core/profiles.js';
import {ToggleController} from './core/controller.js';
import {KeybindingManager} from './core/keybindings.js';
import {ToggleHubIndicator} from './core/indicator.js';
import {HookRunner} from './core/hooks.js';
import {ControlService} from './core/dbus.js';
import {restoreHiddenForProfile} from './core/hider.js';
import {enableAltTabFilter, disableAltTabFilter} from './core/altTab.js';

const LOG_PREFIX = '[toggle-hub]';

export default class ToggleHubExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._settingsSignals = [];
        this._rebuildId = 0;

        this._setupRuntime();

        this._settingsSignals.push(
            this._settings.connect('changed::app-profiles',
                () => this._scheduleRebuild()),
            this._settings.connect('changed::show-indicator',
                () => this._rebuildRuntime()),
            this._settings.connect('changed::debug-dbus',
                () => this._syncControlService()));

        const conflicts = this._keybindings?.conflicts() ?? [];
        if (conflicts.length > 0)
            log(`${LOG_PREFIX} keybinding conflicts: ${JSON.stringify(conflicts)}`);

        log(`${LOG_PREFIX} enabled (${this._profiles.length} app(s))`);
    }

    _setupRuntime() {
        this._profiles = buildProfiles(this._settings);
        this._hooks = new HookRunner(this._settings);
        this._controller = new ToggleController(this._profiles, this._hooks);
        enableAltTabFilter();

        this._keybindings = new KeybindingManager(
            this._settings,
            profile => this._controller.toggle(profile));
        this._keybindings.enable(this._profiles);

        this._indicator = null;
        if (this._settings.get_boolean('show-indicator')) {
            this._indicator = new ToggleHubIndicator(
                this._controller,
                this._profiles,
                () => this.openPreferences());
            Main.panel.addToStatusArea(this.uuid, this._indicator.button);
        }

        this._controlService = null;
        this._syncControlService();
    }

    _teardownRuntime({restore = false} = {}) {
        disableAltTabFilter();

        if (restore && this._settings?.get_boolean('restore-on-disable'))
            this._controller?.restoreAll();

        // Alt+Tab visibility is not a "hidden window" state; always undo it
        // when the extension is disabled, even with restore-on-disable off.
        if (restore)
            this._controller?.restoreAltTab();

        this._controlService?.destroy();
        this._controlService = null;

        this._indicator?.destroy();
        this._indicator = null;

        this._keybindings?.destroy();
        this._keybindings = null;

        this._hooks?.destroy();
        this._hooks = null;

        this._controller?.destroy();
        this._controller = null;
        this._profiles = [];
    }

    _scheduleRebuild() {
        if (this._rebuildId)
            return;

        this._rebuildId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT, 300, () => {
                this._rebuildId = 0;
                this._rebuildRuntime();
                return GLib.SOURCE_REMOVE;
            });
    }

    _cancelScheduledRebuild() {
        if (!this._rebuildId)
            return;
        GLib.source_remove(this._rebuildId);
        this._rebuildId = 0;
    }

    _rebuildRuntime() {
        this._cancelScheduledRebuild();

        const previous = new Set(
            (this._profiles ?? []).map(profile => profile.id));

        this._teardownRuntime();
        this._setupRuntime();

        const current = new Set(this._profiles.map(profile => profile.id));
        for (const id of previous) {
            if (!current.has(id))
                restoreHiddenForProfile(id);
        }
    }

    _syncControlService() {
        if (!this._settings)
            return;

        const wanted = this._settings.get_boolean('debug-dbus');

        if (wanted && !this._controlService) {
            this._controlService = new ControlService(
                this._controller, this._profiles);
            this._controlService.enable();
            log(`${LOG_PREFIX} control D-Bus enabled`);
        } else if (!wanted && this._controlService) {
            this._controlService.destroy();
            this._controlService = null;
            log(`${LOG_PREFIX} control D-Bus disabled`);
        } else if (wanted && this._controlService) {
            this._controlService.update(this._controller, this._profiles);
        }
    }

    disable() {
        this._cancelScheduledRebuild();

        for (const id of this._settingsSignals ?? []) {
            if (this._settings)
                this._settings.disconnect(id);
        }
        this._settingsSignals = [];

        this._teardownRuntime({restore: true});

        this._settings = null;
        log(`${LOG_PREFIX} disabled`);
    }
}
