const DEFAULT_SETTINGS = Object.freeze({
    paused: false,
    interval: 30,
    modifyBody: false,
    isFocused: true,
    isSoundEnabled: true,
    isVideoEnabled: false,
    darkTheme: false
});

function isValidInterval(seconds) {
    return Number.isInteger(seconds) && seconds >= 1 && seconds <= 3600;
}

function watchSettings(onSettings) {
    let settings;
    const pending = {};

    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;

        const updated = {};
        for (const key of Object.keys(DEFAULT_SETTINGS)) {
            if (changes[key]) {
                updated[key] = changes[key].newValue ?? DEFAULT_SETTINGS[key];
            }
        }
        if (!Object.keys(updated).length) return;

        if (settings) {
            settings = { ...settings, ...updated };
            onSettings(settings);
        } else {
            Object.assign(pending, updated);
        }
    });

    return chrome.storage.local.get(DEFAULT_SETTINGS).then(stored => {
        settings = { ...DEFAULT_SETTINGS, ...stored, ...pending };
        onSettings(settings);
    });
}
