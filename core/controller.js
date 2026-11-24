// Generic toggle controller: all application differences live in the profile
// data and optional hook scripts.

import {
    findWindows,
    selectWindow,
    getFocusWindow,
    isOnActiveWorkspace,
    describeWindow,
} from './windowFinder.js';
import {hideWindow, showWindow, restoreAllHidden} from './hider.js';
import {launchProfile} from './launcher.js';
import {safe} from './safe.js';

export class ToggleController {
    constructor(profiles, hookRunner) {
        this._profiles = profiles;
        this._hooks = hookRunner;
    }

    setProfiles(profiles) {
        this._profiles = profiles;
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

    status() {
        return this._profiles.map(profile => this.state(profile));
    }

    _launchOrHook(profile) {
        if (this._hooks?.has(profile, 'show-fallback')) {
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

        return launchProfile(profile, {
            restart: profile.restartIfNoWindow === true,
        });
    }

    _runHook(profile, event, context) {
        if (!this._hooks?.has(profile, event))
            return;
        this._hooks.run(profile, event, context)
            .catch(error => logError(error, `[toggle-hub] ${event}`));
    }
}
