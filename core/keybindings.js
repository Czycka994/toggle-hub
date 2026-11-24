// One native Shell keybinding per application profile, with conflict
// detection (addKeybinding returns Meta.KeyBindingAction.NONE when the
// accelerator is already taken).

import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {safe} from './safe.js';

const FLAGS = Meta.KeyBindingFlags.IGNORE_AUTOREPEAT;
const MODES = Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW;

export class KeybindingManager {
    constructor(settings, onToggle) {
        this._settings = settings;
        this._onToggle = onToggle;
        this._bound = new Map();
        this._signals = [];
        this._conflicts = new Map();
    }

    enable(profiles) {
        for (const profile of profiles) {
            if (!profile.shortcutKey)
                continue;
            this._bind(profile);
            this._signals.push(this._settings.connect(
                `changed::${profile.shortcutKey}`,
                () => this._bind(profile)));
        }
    }

    _bind(profile) {
        const key = profile.shortcutKey;
        if (!key)
            return;

        this._unbind(key);

        const accelerators = safe(`read ${key}`,
            () => this._settings.get_strv(key), []);
        const accelerator = accelerators?.[0];
        if (!accelerator) {
            this._conflicts.delete(profile.id);
            return;
        }

        safe(`bind ${key}`, () => {
            const action = Main.wm.addKeybinding(
                key,
                this._settings,
                FLAGS,
                MODES,
                () => this._onToggle(profile));

            if (action === Meta.KeyBindingAction.NONE) {
                this._conflicts.set(profile.id, accelerator);
                log(`[toggle-hub] shortcut conflict: ` +
                    `${profile.id} ${accelerator}`);
                return;
            }

            this._conflicts.delete(profile.id);
            this._bound.set(key, profile);
        });
    }

    _unbind(key) {
        if (!this._bound.has(key))
            return;
        safe(`unbind ${key}`, () => Main.wm.removeKeybinding(key));
        this._bound.delete(key);
    }

    conflicts() {
        return [...this._conflicts.entries()];
    }

    destroy() {
        for (const id of this._signals) {
            if (this._settings)
                this._settings.disconnect(id);
        }
        this._signals = [];

        for (const key of [...this._bound.keys()])
            this._unbind(key);

        this._conflicts.clear();
        this._settings = null;
    }
}
