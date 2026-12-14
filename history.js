const MAX_HISTORY_ENTRIES = 100;
const HISTORY_TYPES = new Set(['confirm', 'confirmed', 'success', 'involvement']);
let historyQueue = Promise.resolve();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const append = message?.action === 'appendHistory' &&
        sender.tab && sender.frameId === 0 && HISTORY_TYPES.has(message.type);
    const clear = message?.action === 'clearHistory' &&
        sender.url === chrome.runtime.getURL('popup.html');
    if (!append && !clear) return;

    const entry = append ? {
        type: message.type,
        time: new Date().toLocaleString('ru-RU', {
            dateStyle: 'short',
            timeStyle: 'medium'
        })
    } : null;

    const write = historyQueue.then(async () => {
        if (!entry) {
            await chrome.storage.local.set({ confirmations: [] });
            return;
        }

        const { confirmations } = await chrome.storage.local.get({ confirmations: [] });
        const entries = Array.isArray(confirmations) ? confirmations : [];
        await chrome.storage.local.set({
            confirmations: [...entries, entry].slice(-MAX_HISTORY_ENTRIES)
        });
    });

    historyQueue = write.catch(error => console.warn('Не удалось записать историю:', error));
    write.then(
        () => sendResponse({ ok: true }),
        () => sendResponse({ ok: false })
    );
    return true;
});
