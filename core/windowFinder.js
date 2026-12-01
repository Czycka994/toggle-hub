// Window discovery and identity matching shared by every application profile.

import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {safe} from './safe.js';

const ALLOWED_TYPES = [
    Meta.WindowType.NORMAL,
    Meta.WindowType.DIALOG,
    Meta.WindowType.MODAL_DIALOG,
    Meta.WindowType.UTILITY,
];

export function getFocusWindow() {
    if (typeof global.display.get_focus_window === 'function')
        return global.display.get_focus_window();
    return global.display.focus_window ?? null;
}

export function getActiveWorkspace() {
    return global.workspace_manager.get_active_workspace();
}

export function isAlive(window) {
    if (!window)
        return false;
    return safe('isAlive', () => {
        if (typeof window.get_display !== 'function')
            return true;
        if (window.get_display() === null)
            return false;
        // An unmanaged window may still expose a MetaWindow for a short time;
        // never ask Mutter to touch its disposed compositor actor.
        if (typeof window.get_compositor_private === 'function' &&
            !window.get_compositor_private())
            return false;
        return true;
    }, false);
}

export function isOnActiveWorkspace(window) {
    if (!window)
        return false;
    return safe('isOnActiveWorkspace', () => {
        if (!window.showing_on_its_workspace())
            return false;
        if (window.minimized)
            return false;
        if (typeof window.is_skip_taskbar === 'function' &&
            window.is_skip_taskbar())
            return false;

        const active = getActiveWorkspace();
        if (window.get_workspace() === active)
            return true;

        return typeof window.is_on_all_workspaces === 'function' &&
            window.is_on_all_workspaces();
    }, false);
}

function valueMatches(actual, expected, mode) {
    const value = String(actual ?? '').toLowerCase().trim();
    const needle = String(expected ?? '').toLowerCase().trim();
    if (!value || !needle)
        return false;
    return mode === 'contains' ? value.includes(needle) : value === needle;
}

export function matchesProfile(window, profile, tracker = null, apps = null) {
    if (!window)
        return false;

    return safe('matchesProfile', () => {
        const appTracker = tracker ?? Shell.WindowTracker.get_default();
        const appList = apps ?? (profile.appIds ?? [])
            .map(id => Shell.AppSystem.get_default().lookup_app(id))
            .filter(Boolean);

        const windowApp = appTracker.get_window_app(window);
        if (windowApp && appList.includes(windowApp))
            return true;

        const match = profile.match ?? {};
        const idMode = match.wmClassMode === 'contains' ? 'contains' : 'exact';
        const titleMode = match.titleMode === 'contains' ? 'contains' : 'exact';

        const wmClass = window.get_wm_class?.() ?? '';
        const wmClassInstance = window.get_wm_class_instance?.() ?? '';
        const title = window.get_title?.() ?? '';
        const gtkAppId = window.get_gtk_application_id?.() ?? '';
        const sandboxedAppId = window.get_sandboxed_app_id?.() ?? '';

        // Once hide_from_window_list() marks a window as skip-taskbar, the
        // Shell tracker may stop returning an app for it.  Match the desktop
        // ID stem (foo.desktop -> foo) against the window's app-id fields as
        // a fallback.
        const appIdStems = new Set((profile.appIds ?? [])
            .map(id => String(id).toLowerCase().trim()
                .replace(/\.desktop$/, ''))
            .filter(Boolean));
        if (appIdStems.size > 0) {
            const windowIds = [wmClass, wmClassInstance, gtkAppId, sandboxedAppId]
                .map(value => String(value).toLowerCase().trim())
                .filter(Boolean);
            if (windowIds.some(value => appIdStems.has(value)))
                return true;
        }

        if ((match.wmClasses ?? []).some(v => valueMatches(wmClass, v, idMode)))
            return true;
        if ((match.wmClassInstances ?? []).some(v => valueMatches(wmClassInstance, v, idMode)))
            return true;
        if ((match.titles ?? []).some(v => valueMatches(title, v, titleMode)))
            return true;
        if ((match.gtkAppIds ?? []).some(v => valueMatches(gtkAppId, v, idMode)))
            return true;
        if ((match.sandboxedAppIds ?? []).some(v => valueMatches(sandboxedAppId, v, idMode)))
            return true;

        return false;
    }, false);
}

export function isUsableWindow(window, profile) {
    if (!isAlive(window))
        return false;

    return safe('isUsableWindow', () => {
        if (typeof window.is_override_redirect === 'function' &&
            window.is_override_redirect())
            return false;

        if (!ALLOWED_TYPES.includes(window.get_window_type()))
            return false;

        if (profile.excludeTransient === true &&
            typeof window.get_transient_for === 'function' &&
            window.get_transient_for())
            return false;

        return true;
    }, false);
}

export function findWindows(profile) {
    return safe('findWindows', () => {
        const appSystem = Shell.AppSystem.get_default();
        const tracker = Shell.WindowTracker.get_default();
        const apps = (profile.appIds ?? [])
            .map(id => appSystem.lookup_app(id))
            .filter(Boolean);

        const seen = new Set();
        const result = [];

        const add = window => {
            if (!window || seen.has(window))
                return;
            seen.add(window);
            if (isUsableWindow(window, profile) &&
                matchesProfile(window, profile, tracker, apps))
                result.push(window);
        };

        for (const app of apps) {
            for (const window of app.get_windows())
                add(window);
        }

        // Also scan all actors: a window hidden with hide_from_window_list()
        // may not be returned by app.get_windows() on every Shell version.
        for (const actor of global.get_window_actors())
            add(actor.get_meta_window());

        return result;
    }, []);
}

export function selectWindow(windows) {
    if (!windows || windows.length === 0)
        return null;

    return safe('selectWindow', () => {
        const active = getActiveWorkspace();
        const sorted = windows.slice().sort((a, b) => {
            const timeA = safe('userTime', () => a.get_user_time(), 0);
            const timeB = safe('userTime', () => b.get_user_time(), 0);
            return timeB - timeA;
        });

        return sorted.find(window => {
            return safe('selectWindow.workspace', () =>
                window.get_workspace() === active &&
                window.showing_on_its_workspace(), false);
        }) ?? sorted[0] ?? null;
    }, null);
}

export function describeWindow(window) {
    return safe('describeWindow', () => ({
        id: window.get_stable_sequence(),
        title: window.get_title() ?? '',
        wmClass: window.get_wm_class() ?? '',
        wmClassInstance: window.get_wm_class_instance() ?? '',
        minimized: window.minimized,
        skipTaskbar: window.is_skip_taskbar(),
        onActiveWorkspace: isOnActiveWorkspace(window),
        focused: getFocusWindow() === window,
    }), {});
}
