// Small helpers that keep one failing app adapter from taking down the whole
// extension.  Never swallow errors silently: log them with a context label.

export function safe(label, fn, fallback = null) {
    try {
        return fn();
    } catch (error) {
        logError(error, `[toggle-hub] ${label}`);
        return fallback;
    }
}
