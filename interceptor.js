(function() {
    'use strict';

    const MODIFY_BODY = false;
    const IS_FOCUSED = true;
    const IS_SOUND_ENABLED = true;
    const IS_VIDEO_ENABLED = false;

    let modifyBody = MODIFY_BODY;
    let settings = {
        isFocused: IS_FOCUSED,
        isSoundEnabled: IS_SOUND_ENABLED,
        isVideoEnabled: IS_VIDEO_ENABLED
    };

    window.addEventListener('message', (event) => {
        const data = event.data;
        if (event.source === window && event.origin === location.origin && data?.type === 'MTS_LINK_SETTINGS') {
            modifyBody = data.modifyBody === true;
            settings.isFocused = data.isFocused === true;
            settings.isSoundEnabled = data.isSoundEnabled === true;
            settings.isVideoEnabled = data.isVideoEnabled === true;
        }
    });

    const origFetch = window.fetch;
    window.fetch = function(input, init = {}) {
        const url = typeof input === 'string' ? input : input.url;

        if (url && url.includes('setUserInvolvementStatus') && modifyBody) {
            const newBody = `isFocused=${settings.isFocused}&isSoundEnabled=${settings.isSoundEnabled}&isVideoEnabled=${settings.isVideoEnabled}`;
            const newInit = { ...init, body: newBody };

            window.postMessage({
                type: 'MTS_LINK_INVOLVEMENT_CHANGED'
            }, location.origin);
            return origFetch.call(this, input, newInit);
        }

        return origFetch.call(this, input, init);
    };

    console.log('[Interceptor] Fetch-перехватчик установлен');
})();
