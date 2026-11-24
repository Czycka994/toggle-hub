// Hide/show primitives.  Wayland has no X11-style unmap; the supported
// sequence is minimize() then hide_from_window_list(), and the reverse when
// restoring.  See the Mutter behaviour note in t3code/app-hide.

import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {safe} from './safe.js';
import {isAlive} from './windowFinder.js';

const records = new Map();
const tracked = new WeakSet();

function remember(window, record) {
    records.set(window, record);
    if (tracked.has(window))
        return;
    tracked.add(window);
    safe('track unmanaged', () => {
        window.connect('unmanaged', () => records.delete(window));
    });
}

export function hideWindow(window, mode = 'hide', profileId = null) {
    if (!window)
        return false;

    return safe('hideWindow', () => {
        if (mode === 'close') {
            window.delete(global.get_current_time());
            return true;
        }

        const record = records.get(window) ?? {
            wasMinimized: window.minimized,
            wasSkipTaskbar: window.is_skip_taskbar(),
            hiddenFromList: false,
            profileId: null,
        };
        if (profileId)
            record.profileId = profileId;
        remember(window, record);

        if (mode === 'hide') {
            // Order matters: Mutter disables minimize() for skip-taskbar
            // windows, so minimize before hide_from_window_list().
            if (!window.minimized)
                window.minimize();
            if (typeof window.hide_from_window_list === 'function') {
                window.hide_from_window_list();
                record.hiddenFromList = true;
            }
        } else if (!window.minimized) {
            window.minimize();
        }

        return true;
    }, false);
}

export function showWindow(window, {bringToWorkspace = true} = {}) {
    if (!isAlive(window))
        return false;

    return safe('showWindow', () => {
        const record = records.get(window);
        const skipTaskbar = window.is_skip_taskbar();

        if (typeof window.show_in_window_list === 'function' &&
            (record?.hiddenFromList || (!record && skipTaskbar)))
            window.show_in_window_list();

        // Follow the order used by app-hide/t3code: restore the workspace
        // before unminimizing, then activate.
        if (bringToWorkspace) {
            const active = global.workspace_manager.get_active_workspace();
            const onAll = typeof window.is_on_all_workspaces === 'function' &&
                window.is_on_all_workspaces();
            if (!onAll && window.get_workspace() !== active)
                window.change_workspace(active);
        }

        if (window.minimized)
            window.unminimize();

        Main.activateWindow(window, global.get_current_time());

        // Wayland focus can settle asynchronously; retry once, as the old
        // per-app toggles did.  Skip if the window was hidden again meanwhile.
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
            if (isAlive(window) && !window.minimized)
                Main.activateWindow(window, global.get_current_time());
            return GLib.SOURCE_REMOVE;
        });

        records.delete(window);
        return true;
    }, false);
}

export function isHiddenByExtension(window) {
    const record = records.get(window);
    return Boolean(record?.hiddenFromList);
}

function restoreRecord(window, record) {
    safe('restore hidden window', () => {
        if (record.hiddenFromList &&
            typeof window.show_in_window_list === 'function')
            window.show_in_window_list();
        if (window.minimized && !record.wasMinimized)
            window.unminimize();
    });
}

// Called when the extension is disabled: put windows back without focusing.
export function restoreAllHidden() {
    for (const [window, record] of [...records]) {
        if (!isAlive(window)) {
            records.delete(window);
            continue;
        }
        restoreRecord(window, record);
        records.delete(window);
    }
}

// A profile was removed or disabled: do not leave its windows trapped.
export function restoreHiddenForProfile(profileId) {
    for (const [window, record] of [...records]) {
        if (record.profileId !== profileId)
            continue;
        if (!isAlive(window)) {
            records.delete(window);
            continue;
        }
        restoreRecord(window, record);
        records.delete(window);
    }
}
