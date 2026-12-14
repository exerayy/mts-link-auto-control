(function () {
    'use strict';

    const CONFIRM_BUTTON = '[data-testid="AttentionControlModal.action.submit.Button"]';
    const SUCCESS_MODAL = '[data-testid="AttentionControlSuccessModal"]';
    const SUCCESS_TIMEOUT_MS = 5000;
    let settings;
    let intervalId;
    let currentCheck;

    function recordHistory(type) {
        chrome.runtime.sendMessage({ action: 'appendHistory', type }).catch(error => {
            console.warn('Не удалось передать запись в историю:', error);
        });
    }

    function waitForSuccess(signal) {
        const modal = document.querySelector(SUCCESS_MODAL);
        if (modal || signal.aborted) {
            return Promise.resolve(modal);
        }

        return new Promise(resolve => {
            const finish = result => {
                observer.disconnect();
                clearTimeout(timeout);
                signal.removeEventListener('abort', abort);
                resolve(result);
            };
            const abort = () => finish(null);
            const observer = new MutationObserver(() => {
                const result = document.querySelector(SUCCESS_MODAL);
                if (result) finish(result);
            });
            const timeout = setTimeout(abort, SUCCESS_TIMEOUT_MS);
            signal.addEventListener('abort', abort, { once: true });
            observer.observe(document.documentElement, {
                childList: true,
                subtree: true,
                attributeFilter: ['data-testid']
            });
        });
    }

    async function checkAndHandle() {
        if (settings.paused || currentCheck || document.querySelector(SUCCESS_MODAL)) return;

        const confirmButton = document.querySelector(CONFIRM_BUTTON);
        if (!confirmButton || confirmButton.disabled) return;

        const check = new AbortController();
        currentCheck = check;
        try {
            confirmButton.click();
            recordHistory('confirm');

            const successModal = await waitForSuccess(check.signal);
            if (!successModal || check.signal.aborted) return;

            recordHistory('confirmed');
            const closeButton = successModal.querySelector('button:not(:disabled)');
            if (closeButton) {
                closeButton.click();
                recordHistory('success');
            }
        } finally {
            currentCheck = undefined;
        }
    }

    function applySettings(updated) {
        const previous = settings;
        settings = {
            ...updated,
            interval: isValidInterval(updated.interval) ? updated.interval : DEFAULT_SETTINGS.interval
        };

        if (!previous || previous.paused !== settings.paused || previous.interval !== settings.interval) {
            clearInterval(intervalId);
            intervalId = undefined;
            if (settings.paused) {
                currentCheck?.abort();
            } else {
                intervalId = setInterval(checkAndHandle, settings.interval * 1000);
            }
        }

        const bodyKeys = ['modifyBody', 'isFocused', 'isSoundEnabled', 'isVideoEnabled'];
        if (!previous || bodyKeys.some(key => previous[key] !== settings[key])) {
            window.postMessage({
                type: 'MTS_LINK_SETTINGS',
                modifyBody: settings.modifyBody,
                isFocused: settings.isFocused,
                isSoundEnabled: settings.isSoundEnabled,
                isVideoEnabled: settings.isVideoEnabled
            }, location.origin);
        }
    }

    const settingsReady = watchSettings(applySettings).catch(error => {
        console.warn('Не удалось загрузить настройки автопроверки:', error);
    });

    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request?.action !== 'getStatus') return;

        const reply = () => sendResponse({
            isActive: intervalId !== undefined,
            paused: settings?.paused === true,
            pageTitle: document.title,
            interval: settings?.interval ?? DEFAULT_SETTINGS.interval
        });
        if (!settings) {
            settingsReady.then(reply);
            return true;
        }
        reply();
    });

    window.addEventListener('message', event => {
        if (event.source === window && event.origin === location.origin &&
            settings?.modifyBody && event.data?.type === 'MTS_LINK_INVOLVEMENT_CHANGED') {
            recordHistory('involvement');
        }
    });
})();
