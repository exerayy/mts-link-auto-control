document.addEventListener('DOMContentLoaded', () => {
    const STATUS_REFRESH_MS = 2000;
    const STATUS_RESPONSE_TIMEOUT_MS = 1000;
    const byId = id => document.getElementById(id);
    const statusIndicator = byId('statusIndicator');
    const statusText = byId('statusText');
    const statusInterval = byId('statusInterval');
    const eventName = byId('eventName');
    const statusTabs = byId('statusTabs');
    const statusTabCount = byId('statusTabCount');
    const statusTabList = byId('statusTabList');
    const statusMessage = byId('statusMessage');
    const pauseBtn = byId('pauseBtn');
    const intervalInput = byId('intervalInput');
    const intervalMessage = byId('intervalMessage');
    const bodyMessage = byId('bodyMessage');
    const bodyParams = byId('bodyParams');
    const themeToggle = byId('themeToggle');
    const bodyInputs = ['modifyBody', 'isFocused', 'isSoundEnabled', 'isVideoEnabled'].map(key => [
        key, byId(key === 'modifyBody' ? 'modifyBodyToggle' : key)
    ]);

    let settings;
    let statusesByTab = new Map();
    let invalidatedTabs;
    let statusLoaded = false;
    let renderedTabList = '';

    function renderTabList(paused) {
        statusTabs.hidden = statusesByTab.size < 2;
        if (statusTabs.hidden) statusTabs.open = false;

        const tabs = statusTabs.hidden ? [] : [...statusesByTab];
        const signature = JSON.stringify([paused, tabs]);
        if (renderedTabList === signature) return;
        renderedTabList = signature;
        statusTabCount.textContent = `Вкладки МТС Линк · ${tabs.length}`;

        statusTabList.replaceChildren(...tabs.map(([tabId, tab]) => {
            const item = document.createElement('li');
            const button = document.createElement('button');
            const title = document.createElement('strong');
            const detail = document.createElement('span');
            title.textContent = tab.pageTitle || 'МТС Линк';
            title.title = title.textContent;
            detail.textContent = paused || tab.paused ? 'На паузе' :
                tab.isActive ? `Запущена · ${tab.interval} сек.` : 'Не запущена';
            button.type = 'button';
            button.append(title, detail);
            button.addEventListener('click', async () => {
                statusMessage.textContent = '';
                try {
                    const target = await chrome.tabs.update(tabId, { active: true });
                    await chrome.windows.update(target.windowId, { focused: true });
                } catch {
                    statusMessage.textContent = 'Не удалось открыть вкладку МТС Линк.';
                }
            });
            item.append(button);
            return item;
        }));
    }

    function renderStatus() {
        const paused = settings?.paused === true;
        const statuses = [...statusesByTab.values()];
        const active = statuses.filter(status => status.isActive);
        const singleActive = active.length === 1 ? active[0] : null;
        const singleTab = statuses.length === 1 ? statuses[0] : null;
        let label = 'Проверяем вкладки…';
        let indicator = 'loading';

        if (paused) {
            label = 'На паузе';
            indicator = 'paused';
        } else if (active.length > 0) {
            label = 'Запущена';
            indicator = 'active';
        } else if (statusLoaded) {
            label = statuses.length ? 'Не запущена' : 'Нет ответа от вкладок';
            indicator = 'inactive';
        }

        statusIndicator.className = `status-indicator ${indicator}`;
        if (statusText.textContent !== label) statusText.textContent = label;
        let detail = '';
        if (!paused && singleActive && singleTab) {
            detail = `Интервал: ${singleActive.interval} сек.`;
        } else if (!paused && active.length > 0 && active.length < statuses.length) {
            detail = `Активно: ${active.length} из ${statuses.length}`;
        }
        statusInterval.textContent = detail;
        const title = singleTab?.pageTitle || '';
        eventName.textContent = title;
        eventName.title = title;
        renderTabList(paused);
    }

    async function refreshStatus() {
        const responses = new Map();
        invalidatedTabs = new Set();
        let timeoutId;
        try {
            const tabs = await chrome.tabs.query({});
            const readyTabs = tabs.filter(tab =>
                Number.isInteger(tab.id) && tab.id >= 0 &&
                tab.status !== 'loading' && !tab.discarded && !tab.frozen
            );
            const requests = readyTabs.map(async tab => {
                try {
                    const status = await chrome.tabs.sendMessage(tab.id, { action: 'getStatus' });
                    if (typeof status?.isActive === 'boolean') responses.set(tab.id, status);
                } catch {
                    // В обычных вкладках нет скрипта расширения.
                }
            });
            await Promise.race([
                Promise.all(requests),
                new Promise(resolve => {
                    timeoutId = setTimeout(resolve, STATUS_RESPONSE_TIMEOUT_MS);
                })
            ]);
        } catch (error) {
            console.warn('Не удалось получить список вкладок:', error);
        } finally {
            clearTimeout(timeoutId);
        }

        for (const tabId of invalidatedTabs) responses.delete(tabId);
        invalidatedTabs = undefined;
        // Запоздалые ответы не меняют уже отображённый результат.
        statusesByTab = new Map(responses);
        statusLoaded = true;
        renderStatus();
        setTimeout(refreshStatus, STATUS_REFRESH_MS);
    }

    function invalidateStatus(tabId) {
        invalidatedTabs?.add(tabId);
        if (statusesByTab.delete(tabId)) renderStatus();
    }

    chrome.tabs.onRemoved.addListener(invalidateStatus);
    chrome.tabs.onUpdated.addListener((tabId, changes) => {
        if (changes.status === 'loading' || changes.discarded || changes.frozen) invalidateStatus(tabId);
    });

    watchSettings(updated => {
        const previous = settings;
        settings = updated;
        if (!previous || previous.interval !== updated.interval) {
            intervalInput.value = isValidInterval(updated.interval) ? updated.interval : DEFAULT_SETTINGS.interval;
        }
        pauseBtn.textContent = updated.paused ? 'Возобновить' : 'Приостановить';
        themeToggle.checked = updated.darkTheme;
        document.body.classList.toggle('dark-theme', updated.darkTheme);
        bodyParams.hidden = !updated.modifyBody;
        for (const [key, input] of bodyInputs) input.checked = updated[key];

        if (!previous) {
            for (const control of [pauseBtn, themeToggle, intervalInput, byId('saveIntervalBtn'), byId('modifyBodyToggle')]) {
                control.disabled = false;
            }
        }
        renderStatus();
    }).catch(error => {
        statusMessage.textContent = 'Не удалось загрузить общие настройки.';
        console.warn(error);
    });

    pauseBtn.addEventListener('click', async () => {
        statusMessage.textContent = '';
        pauseBtn.disabled = true;
        try {
            await chrome.storage.local.set({ paused: !settings.paused });
        } catch {
            statusMessage.textContent = 'Не удалось изменить состояние автопроверки.';
        } finally {
            pauseBtn.disabled = false;
        }
    });

    themeToggle.addEventListener('change', async () => {
        statusMessage.textContent = '';
        try {
            await chrome.storage.local.set({ darkTheme: themeToggle.checked });
        } catch {
            themeToggle.checked = settings.darkTheme;
            statusMessage.textContent = 'Не удалось сохранить тему.';
        }
    });

    for (const [key, input] of bodyInputs) {
        input.addEventListener('change', async () => {
            bodyMessage.textContent = '';
            try {
                await chrome.storage.local.set({ [key]: input.checked });
            } catch {
                input.checked = settings[key];
                bodyMessage.textContent = 'Не удалось сохранить настройку.';
            }
        });
    }

    function showIntervalMessage(text, error = false) {
        intervalMessage.textContent = text;
        intervalMessage.classList.toggle('is-error', error);
    }

    intervalInput.addEventListener('input', () => {
        intervalInput.removeAttribute('aria-invalid');
        showIntervalMessage('');
    });
    byId('intervalForm').addEventListener('submit', async event => {
        event.preventDefault();
        const seconds = intervalInput.valueAsNumber;
        if (!isValidInterval(seconds)) {
            intervalInput.setAttribute('aria-invalid', 'true');
            showIntervalMessage('Введите целое число от 1 до 3600.', true);
            intervalInput.focus();
            return;
        }
        try {
            await chrome.storage.local.set({ interval: seconds });
            showIntervalMessage('Интервал сохранён для всех вкладок.');
        } catch {
            showIntervalMessage('Не удалось сохранить интервал.', true);
        }
    });

    const tabButtons = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');
    for (const button of tabButtons) {
        button.addEventListener('click', () => {
            for (const other of tabButtons) {
                other.classList.toggle('active', other === button);
                other.setAttribute('aria-pressed', String(other === button));
            }
            for (const content of tabContents) content.hidden = content.id !== button.dataset.tab + 'Tab';
        });
    }

    const historyList = byId('historyList');
    const historyCount = byId('historyCount');
    const historyMessage = byId('historyMessage');
    const clearBtn = byId('clearBtn');
    const filterConfirm = byId('filterConfirm');
    const filterInvolvement = byId('filterInvolvement');
    const historyTypes = new Map([
        ['confirm', ['↳', 'Кнопка нажата']],
        ['confirmed', ['✓', 'Сайт показал подтверждение']],
        ['success', ['×', 'Нажата кнопка закрытия']],
        ['involvement', ['↔', 'Изменён запрос присутствия']]
    ]);
    let history;
    let clearingHistory = false;

    function renderHistory() {
        if (!history) return;
        clearBtn.disabled = clearingHistory || !history.length;
        historyCount.textContent = `Нажатий в истории: ${history.filter(item => item?.type === 'confirm').length}`;
        const visible = history.filter(item =>
            item?.type === 'involvement' ? filterInvolvement.checked : filterConfirm.checked
        ).reverse();

        if (!visible.length) {
            const empty = document.createElement('p');
            empty.className = 'empty-message';
            empty.textContent = history.length ? 'Нет записей по выбранным фильтрам' : 'Записей пока нет';
            historyList.replaceChildren(empty);
            return;
        }

        historyList.replaceChildren(...visible.map(item => {
            const row = document.createElement('div');
            const icon = document.createElement('span');
            const time = document.createElement('span');
            const type = document.createElement('span');
            const [symbol, text] = historyTypes.get(item?.type) ?? ['?', 'Неизвестная запись'];
            row.className = 'history-item';
            icon.className = item?.type === 'confirmed' ? 'history-icon confirmed' : 'history-icon';
            icon.setAttribute('aria-hidden', 'true');
            icon.textContent = symbol;
            time.className = 'history-time';
            time.textContent = typeof item?.time === 'string' ? item.time : '—';
            time.title = time.textContent;
            type.textContent = text;
            row.append(icon, type, time);
            return row;
        }));
    }

    function updateHistory(entries) {
        history = Array.isArray(entries) ? entries : [];
        renderHistory();
    }

    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes.confirmations) updateHistory(changes.confirmations.newValue);
    });
    chrome.storage.local.get({ confirmations: [] }).then(data => {
        if (!history) updateHistory(data.confirmations);
    }).catch(() => {
        historyList.textContent = 'Не удалось загрузить историю.';
    });
    filterConfirm.addEventListener('change', renderHistory);
    filterInvolvement.addEventListener('change', renderHistory);
    clearBtn.addEventListener('click', async () => {
        if (!confirm('Очистить всю историю?')) return;
        clearingHistory = true;
        clearBtn.disabled = true;
        historyMessage.textContent = '';
        try {
            const result = await chrome.runtime.sendMessage({ action: 'clearHistory' });
            if (!result?.ok) throw new Error('History was not cleared');
        } catch {
            historyMessage.textContent = 'Не удалось очистить историю.';
        } finally {
            clearingHistory = false;
            renderHistory();
        }
    });

    refreshStatus();
});
