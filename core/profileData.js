// Pure profile model shared by the Shell extension and the prefs process.
// No GI imports: this file must be safe to import from prefs.js.

export const MAX_PROFILES = 16;
export const HIDE_MODES = ['hide', 'minimize', 'close'];

export function slotKey(slot) {
    return `shortcut-slot-${slot}`;
}

export function slugify(value) {
    return String(value ?? '')
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40);
}

function asList(value) {
    if (Array.isArray(value))
        return value.map(item => String(item).trim()).filter(Boolean);
    if (typeof value === 'string')
        return value.split(/[,，]/).map(item => item.trim()).filter(Boolean);
    return [];
}

function asBoolean(value, fallback) {
    return typeof value === 'boolean' ? value : fallback;
}

function uniqueId(base, used) {
    const root = base || 'app';
    if (!used.has(root))
        return root;
    for (let i = 2; i < 100; i++) {
        const candidate = `${root}-${i}`;
        if (!used.has(candidate))
            return candidate;
    }
    return `${root}-${Date.now()}`;
}

function firstFreeSlot(used) {
    for (let i = 0; i < MAX_PROFILES; i++) {
        if (!used.has(i))
            return i;
    }
    return -1;
}

function sanitize(raw, usedIds, usedSlots, index) {
    if (!raw || typeof raw !== 'object')
        return null;

    const label = String(raw.label ?? raw.name ?? raw.id ?? `App ${index + 1}`).trim();
    let id = slugify(raw.id ?? label) || `app-${index + 1}`;
    id = uniqueId(id, usedIds);

    let slot = Number.isInteger(raw.slot) ? raw.slot : -1;
    if (slot < 0 || slot >= MAX_PROFILES || usedSlots.has(slot))
        slot = firstFreeSlot(usedSlots);
    if (slot < 0)
        return null;

    return {
        id,
        label: label || id,
        enabled: asBoolean(raw.enabled, true),
        slot,
        appIds: asList(raw.appIds ?? raw.appId),
        wmClasses: asList(raw.wmClasses ?? raw.wmClass),
        wmClassInstances: asList(raw.wmClassInstances ?? raw.wmClassInstance),
        titles: asList(raw.titles ?? raw.title),
        gtkAppIds: asList(raw.gtkAppIds ?? raw.gtkAppId),
        sandboxedAppIds: asList(raw.sandboxedAppIds ?? raw.sandboxedAppId),
        wmClassMode: raw.wmClassMode === 'contains' ? 'contains' : 'exact',
        titleMode: raw.titleMode === 'contains' ? 'contains' : 'exact',
        excludeTransient: asBoolean(raw.excludeTransient, false),
        launchDesktopId: String(raw.launchDesktopId ?? raw.desktopId ?? '').trim(),
        launchCommand: String(raw.launchCommand ?? raw.command ?? '').trim(),
        hideMode: HIDE_MODES.includes(raw.hideMode) ? raw.hideMode : 'hide',
        launchIfMissing: asBoolean(raw.launchIfMissing, true),
        restartIfNoWindow: asBoolean(raw.restartIfNoWindow, false),
        bringToWorkspace: asBoolean(raw.bringToWorkspace, true),
        hooks: asBoolean(raw.hooks, true),
    };
}

export function parseProfiles(json) {
    let raw;
    try {
        raw = JSON.parse(json || '[]');
    } catch (_error) {
        return [];
    }
    if (!Array.isArray(raw))
        return [];

    const usedIds = new Set();
    const usedSlots = new Set();
    const profiles = [];

    raw.forEach((entry, index) => {
        const profile = sanitize(entry, usedIds, usedSlots, index);
        if (!profile)
            return;
        usedIds.add(profile.id);
        usedSlots.add(profile.slot);
        profiles.push(profile);
    });

    return profiles;
}

export function serializeProfiles(profiles) {
    return JSON.stringify(profiles);
}

export function createProfile(profiles) {
    const usedSlots = new Set(profiles.map(profile => profile.slot));
    const slot = firstFreeSlot(usedSlots);
    if (slot < 0)
        return null;

    const usedIds = new Set(profiles.map(profile => profile.id));
    const id = uniqueId(`app-${slot + 1}`, usedIds);

    return {
        id,
        label: '新应用',
        enabled: true,
        slot,
        appIds: [],
        wmClasses: [],
        wmClassInstances: [],
        titles: [],
        gtkAppIds: [],
        sandboxedAppIds: [],
        wmClassMode: 'contains',
        titleMode: 'contains',
        excludeTransient: false,
        launchDesktopId: '',
        launchCommand: '',
        hideMode: 'hide',
        launchIfMissing: true,
        restartIfNoWindow: false,
        bringToWorkspace: true,
        hooks: true,
    };
}

export function matchFromProfile(profile) {
    return {
        wmClasses: profile.wmClasses,
        wmClassInstances: profile.wmClassInstances,
        titles: profile.titles,
        gtkAppIds: profile.gtkAppIds,
        sandboxedAppIds: profile.sandboxedAppIds,
        wmClassMode: profile.wmClassMode,
        titleMode: profile.titleMode,
    };
}
