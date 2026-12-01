// Hide/show primitives.  Wayland has no X11-style unmap; the supported
// sequence is minimize() then hide_from_window_list(), and the reverse when
// restoring.  See the Mutter behaviour note in t3code/app-hide.

import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {safe} from './safe.js';
import {isAlive} from './windowFinder.js';

const records = new Map();
const tracked = new WeakSet();

// Windows that should be filtered out of the Alt+Tab window switcher.
// We deliberately do not touch skip_taskbar / hide_from_window_list(): the
// overview, Dash and taskbar must keep showing these windows normally.
const altTabHideRecords = new Map();
const altTabTracked = new WeakSet();

function remember(window, record) {
    records.set(window, record);
    if (tracked.has(window))
        return;
    tracked.add(window);
    safe('track unmanaged', () => {
        window.connect('unmanaged', () => {
            records.delete(window);
            altTabHideRecords.delete(window);
        });
    });
}

export function isHiddenFromAltTab(window) {
    return Boolean(window && altTabHideRecords.has(window));
}

export function markHiddenFromAltTab(window, profileId = null) {
    if (!window)
        return false;

    return safe('markHiddenFromAltTab', () => {
        if (altTabHideRecords.has(window))
            return true;

        altTabHideRecords.set(window, profileId);
        if (!altTabTracked.has(window)) {
            altTabTracked.add(window);
            safe('track alt-tab unmanaged', () => {
                window.connect('unmanaged', () =>
                    altTabHideRecords.delete(window));
            });
        }
        return true;
    }, false);
}

function restoreAltTabWindow(window) {
    if (!window)
        return;
    altTabHideRecords.delete(window);
}

// Forget the Alt+Tab marker.  This no longer touches skip_taskbar.
function clearAltTabHidden(window) {
    altTabHideRecords.delete(window);
}

export function restoreAltTabHiddenForProfile(profileId) {
    for (const [window, id] of [...altTabHideRecords]) {
        if (id !== profileId)
            continue;
        restoreAltTabWindow(window);
    }
}

export function restoreAllAltTabHidden() {
    for (const window of [...altTabHideRecords.keys()])
        restoreAltTabWindow(window);
}

export function hideWindow(window, mode = 'hide', profileId = null) {
    if (!window)
        return false;

    return safe('hideWindow', () => {
        clearAltTabHidden(window);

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

export function showWindow(window, options = {}) {
    if (!isAlive(window))
        return false;

    // Calling show_in_window_list() while the overview is opening/closing can
    // make Shell build window previews against a half-destroyed layout and
    // crash the whole Shell.  Close/avoid the overview first and retry.
    if (overviewIsBusy()) {
        deferShow(window, options);
        return 'deferred';
    }

    return safe('showWindow', () => {
        const {bringToWorkspace = true} = options;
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

function overviewIsBusy() {
    return Boolean(Main.overview &&
        (Main.overview.visible ||
         Main.overview.animationInProgress ||
         Main.overview.closing));
}

function deferShow(window, options, attempt = 0) {
    if (!isAlive(window))
        return;

    if (attempt === 0)
        safe('hide overview before show', () => Main.overview?.hide());

    if (attempt >= 25)
        return;

    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
        if (!isAlive(window))
            return GLib.SOURCE_REMOVE;
        if (overviewIsBusy()) {
            deferShow(window, options, attempt + 1);
            return GLib.SOURCE_REMOVE;
        }
        showWindow(window, options);
        return GLib.SOURCE_REMOVE;
    });
}

export function isHiddenByExtension(window) {
    const record = records.get(window);
    return Boolean(record?.hiddenFromList);
}

function restoreRecord(window, record) {
    if (overviewIsBusy()) {
        deferRestore(window, record);
        return;
    }

    safe('restore hidden window', () => {
        if (record.hiddenFromList &&
            typeof window.show_in_window_list === 'function')
            window.show_in_window_list();
        if (window.minimized && !record.wasMinimized)
            window.unminimize();
    });
}

function deferRestore(window, record, attempt = 0) {
    if (!isAlive(window) || attempt >= 25)
        return;

    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
        if (!isAlive(window))
            return GLib.SOURCE_REMOVE;
        if (overviewIsBusy()) {
            deferRestore(window, record, attempt + 1);
            return GLib.SOURCE_REMOVE;
        }
        restoreRecord(window, record);
        return GLib.SOURCE_REMOVE;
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
    restoreAllAltTabHidden();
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
    restoreAltTabHiddenForProfile(profileId);
}
