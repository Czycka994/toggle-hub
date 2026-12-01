// Generic toggle controller: all application differences live in the profile
// data and optional hook scripts.

import GLib from 'gi://GLib';

import {
    findWindows,
    selectWindow,
    getFocusWindow,
    isOnActiveWorkspace,
    describeWindow,
} from './windowFinder.js';
import {
    hideWindow,
    showWindow,
    markHiddenFromAltTab,
    restoreAllHidden,
    restoreAllAltTabHidden,
} from './hider.js';
import {launchProfile} from './launcher.js';
import {safe} from './safe.js';

export class ToggleController {
    constructor(profiles, hookRunner) {
        this._profiles = profiles;
        this._hooks = hookRunner;
        this._pendingMarks = new Set();
        this._destroyed = false;
    }

    setProfiles(profiles) {
        this._profiles = profiles;
    }

    destroy() {
        this._destroyed = true;
        for (const id of this._pendingMarks)
            GLib.source_remove(id);
        this._pendingMarks.clear();
        this._profiles = [];
        this._hooks = null;
    }

    state(profile) {
        const windows = findWindows(profile);
        const visible = windows.filter(window => isOnActiveWorkspace(window));
        return {
            id: profile.id,
            label: profile.label,
            count: windows.length,
            visible: visible.length > 0,
            focused: windows.includes(getFocusWindow()),
        };
    }

    toggle(profile) {
        return safe(`toggle ${profile.id}`, () => {
            const windows = findWindows(profile);
            if (windows.length === 0)
                return this._launchOrHook(profile);

            const focus = getFocusWindow();
            const focusVisible = windows.includes(focus) &&
                isOnActiveWorkspace(focus);
            const visible = windows.filter(window => isOnActiveWorkspace(window));

            if (focusVisible && visible.length > 0) {
                const mode = profile.hideMode ?? 'hide';
                this._runHook(profile, 'before-hide', {
                    windows: visible.map(describeWindow),
                });
                for (const window of visible)
                    hideWindow(window, mode, profile.id);
                return `hidden:${mode}`;
            }

            return this.show(profile, windows);
        }, 'error');
    }

    show(profile, windows = null) {
        return safe(`show ${profile.id}`, () => {
            const list = windows ?? findWindows(profile);
            if (list.length === 0)
                return this._launchOrHook(profile);

            const target = selectWindow(list);
            if (!target)
                return this._launchOrHook(profile);

            showWindow(target, {
                bringToWorkspace: profile.bringToWorkspace !== false,
            });
            markHiddenFromAltTab(target, profile.id);
            this._runHook(profile, 'after-show', {
                windows: [describeWindow(target)],
            });
            return 'shown';
        }, 'error');
    }

    hide(profile) {
        return safe(`hide ${profile.id}`, () => {
            const visible = findWindows(profile)
                .filter(window => isOnActiveWorkspace(window));
            if (visible.length === 0)
                return 'already-hidden';

            const mode = profile.hideMode ?? 'hide';
            this._runHook(profile, 'before-hide', {
                windows: visible.map(describeWindow),
            });
            for (const window of visible)
                hideWindow(window, mode, profile.id);
            return `hidden:${mode}`;
        }, 'error');
    }

    restoreAll() {
        restoreAllHidden();
    }

    restoreAltTab() {
        restoreAllAltTabHidden();
    }

    status() {
        return this._profiles.map(profile => this.state(profile));
    }

    _launchOrHook(profile) {
        if (this._hooks?.has(profile, 'show-fallback')) {
            this._scheduleMarkAfterLaunch(profile);
            this._hooks.run(profile, 'show-fallback', {windows: []})
                .then(result => {
                    if (result?.handled)
                        return;
                    if (profile.launchIfMissing !== false)
                        launchProfile(profile, {
                            restart: profile.restartIfNoWindow === true,
                        });
                })
                .catch(error => logError(error, '[toggle-hub] show-fallback'));
            return 'hook-show-fallback';
        }

        if (profile.launchIfMissing === false)
            return 'no-window';

        this._scheduleMarkAfterLaunch(profile);
        return launchProfile(profile, {
            restart: profile.restartIfNoWindow === true,
        });
    }

    // A launched app may create its window asynchronously.  Wait briefly for
    // it, then remove that window from Alt+Tab/Dash while keeping it visible.
    _scheduleMarkAfterLaunch(profile) {
        if (this._destroyed)
            return;

        const deadline = GLib.get_monotonic_time() + 5_000_000;
        let sourceId = 0;
        sourceId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
            if (this._destroyed || !this._profiles?.includes(profile)) {
                this._pendingMarks.delete(sourceId);
                return GLib.SOURCE_REMOVE;
            }

            const target = selectWindow(findWindows(profile));
            if (target) {
                markHiddenFromAltTab(target, profile.id);
                this._pendingMarks.delete(sourceId);
                return GLib.SOURCE_REMOVE;
            }

            if (GLib.get_monotonic_time() >= deadline) {
                this._pendingMarks.delete(sourceId);
                return GLib.SOURCE_REMOVE;
            }

            return GLib.SOURCE_CONTINUE;
        });
        this._pendingMarks.add(sourceId);
    }

    _runHook(profile, event, context) {
        if (!this._hooks?.has(profile, event))
            return;
        this._hooks.run(profile, event, context)
            .catch(error => logError(error, `[toggle-hub] ${event}`));
    }
}
