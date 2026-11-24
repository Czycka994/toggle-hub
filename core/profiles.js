// Shell-side profile loading: read the JSON store and expose enabled profiles
// with their keybinding key resolved from the slot.

import {parseProfiles, matchFromProfile, slotKey} from './profileData.js';
import {safe} from './safe.js';

export function buildProfiles(settings) {
    const json = safe('app-profiles',
        () => settings.get_string('app-profiles'), '[]');

    return parseProfiles(json)
        .filter(profile => profile.enabled)
        .map(profile => ({
            ...profile,
            match: matchFromProfile(profile),
            shortcutKey: slotKey(profile.slot),
        }));
}
