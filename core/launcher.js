// Application launch helpers.  Commands are trusted local configuration.

import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import {safe} from './safe.js';

function spawn(commandLine) {
    if (!commandLine)
        return false;
    return safe('spawn', () => {
        GLib.spawn_command_line_async(commandLine);
        return true;
    }, false);
}

export function launchProfile(profile, {restart = false} = {}) {
    return safe('launchProfile', () => {
        const desktopId = profile.launchDesktopId ||
            profile.appIds?.[0] || '';
        const app = desktopId
            ? Shell.AppSystem.get_default().lookup_app(desktopId)
            : null;
        const command = profile.launchCommand ||
            (desktopId ? `gtk-launch ${desktopId}` : '');

        if (app && restart) {
            // Tray apps often keep running with no window.  Ask the app to
            // quit and start it again shortly, preserving the old behaviour.
            app.request_quit();
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
                spawn(command);
                return GLib.SOURCE_REMOVE;
            });
            return 'restarting';
        }

        if (app && !command) {
            app.activate();
            return 'activated';
        }

        return spawn(command) ? 'launched' : 'launch-failed';
    }, 'launch-failed');
}
