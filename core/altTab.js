// Patch only the Alt+Tab window switcher.  We must not use skip_taskbar or
// hide_from_window_list(): those also remove the window from Dash and the
// overview.  Instead, mark windows in hider.js and filter them out of the
// switcher's window list while it is being built.

import * as AltTab from 'resource:///org/gnome/shell/ui/altTab.js';

import {isHiddenFromAltTab} from './hider.js';

let originalGetWindowList = null;

export function enableAltTabFilter() {
    if (originalGetWindowList)
        return true;

    const proto = AltTab.WindowSwitcherPopup?.prototype;
    if (!proto || typeof proto._getWindowList !== 'function')
        return false;

    originalGetWindowList = proto._getWindowList;
    proto._getWindowList = function () {
        const windows = originalGetWindowList.call(this);
        return windows.filter(window => !isHiddenFromAltTab(window));
    };
    return true;
}

export function disableAltTabFilter() {
    if (!originalGetWindowList)
        return;

    const proto = AltTab.WindowSwitcherPopup?.prototype;
    if (proto)
        proto._getWindowList = originalGetWindowList;
    originalGetWindowList = null;
}
