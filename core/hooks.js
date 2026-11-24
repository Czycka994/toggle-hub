// External hook scripts.
//
//   $XDG_CONFIG_HOME/toggle-hub/hooks/<app>.sh <event> <appId>
//
// The script receives a JSON payload on stdin and may print a JSON object on
// stdout, e.g. {"handled": true}.  Scripts run asynchronously with a timeout
// so a broken hook can never block the Shell main loop.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {safe} from './safe.js';

export class HookRunner {
    constructor(settings) {
        this._settings = settings;
        this._active = new Set();
    }

    _hooksEnabled() {
        return safe('hooks-enabled',
            () => this._settings.get_boolean('hooks-enabled'), false);
    }

    _timeoutMs() {
        const value = safe('hook-timeout',
            () => this._settings.get_int('hook-timeout-ms'), 3000);
        return Math.max(500, value);
    }

    pathFor(profile) {
        const dir = GLib.build_filenamev([
            GLib.get_user_config_dir(), 'toggle-hub', 'hooks',
        ]);
        return GLib.build_filenamev([dir, `${profile.id}.sh`]);
    }

    has(profile, _event) {
        if (profile.hooks === false || !this._hooksEnabled())
            return false;
        return GLib.file_test(this.pathFor(profile),
            GLib.FileTest.IS_EXECUTABLE);
    }

    run(profile, event, context = {}) {
        if (!this.has(profile, event))
            return Promise.resolve({handled: false, skipped: 'missing'});

        const path = this.pathFor(profile);
        const payload = JSON.stringify({
            event,
            app: {id: profile.id, label: profile.label},
            windows: context.windows ?? [],
            timestamp: Date.now(),
        });

        return safe('hook spawn', () => {
            const subprocess = Gio.Subprocess.new(
                [path, event, profile.id],
                Gio.SubprocessFlags.STDIN_PIPE |
                Gio.SubprocessFlags.STDOUT_PIPE |
                Gio.SubprocessFlags.STDERR_PIPE);

            this._active.add(subprocess);

            return new Promise(resolve => {
                let finished = false;
                let timeoutId = 0;

                const finish = result => {
                    if (finished)
                        return;
                    finished = true;
                    this._active.delete(subprocess);
                    resolve(result);
                };

                timeoutId = GLib.timeout_add(
                    GLib.PRIORITY_DEFAULT, this._timeoutMs(), () => {
                        timeoutId = 0;
                        safe('hook timeout', () => subprocess.force_exit());
                        finish({handled: false, timedOut: true});
                        return GLib.SOURCE_REMOVE;
                    });

                subprocess.communicate_utf8_async(payload, null,
                    (proc, result) => {
                        if (timeoutId) {
                            GLib.source_remove(timeoutId);
                            timeoutId = 0;
                        }

                        const response = safe('hook finish', () => {
                            const [, stdout, stderr] =
                                proc.communicate_utf8_finish(result);
                            if (stderr && stderr.trim())
                                log(`[toggle-hub] hook ${profile.id}/${event}: ` +
                                    stderr.trim());
                            if (!stdout || !stdout.trim())
                                return {};
                            return JSON.parse(stdout);
                        }, {});

                        finish({
                            handled: Boolean(response?.handled),
                            response,
                        });
                    });
            });
        }, Promise.resolve({handled: false, skipped: 'spawn-failed'}));
    }

    destroy() {
        for (const subprocess of this._active) {
            safe('hook destroy', () => subprocess.force_exit());
        }
        this._active.clear();
        this._settings = null;
    }
}
