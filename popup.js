document.addEventListener('DOMContentLoaded', () => {
    const historyList = document.getElementById('historyList');
    const confirmBadge = document.getElementById('confirmBadge'); // Изменено с confirmCount
    const clearBtn = document.getElementById('clearBtn');
    const intervalInput = document.getElementById('intervalInput');
    const saveIntervalBtn = document.getElementById('saveIntervalBtn');
    const modifyBodyToggle = document.getElementById('modifyBodyToggle');
    const bodyParams = document.getElementById('bodyParams');
    const isFocused = document.getElementById('isFocused');
    const isSoundEnabled = document.getElementById('isSoundEnabled');
    const isVideoEnabled = document.getElementById('isVideoEnabled');
    const tabBtns = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');
    const statusIndicator = document.getElementById('statusIndicator');
    const statusText = document.getElementById('statusText');
    const statusInterval = document.getElementById('statusInterval');
    const eventNameElement = document.getElementById('eventName');
    const themeToggle = document.getElementById('themeToggle');
    const STATUS_REFRESH_MS = 2000;
    const STATUS_RESPONSE_TIMEOUT_MS = 1000;
    let statusesByTab = new Map();
    let invalidatedTabs;

    chrome.storage.local.get({ darkTheme: false }, (data) => {
        if (data.darkTheme) {
            document.body.classList.add('dark-theme');
            themeToggle.checked = true;
        }
    });

    themeToggle.addEventListener('change', () => {
        const isDark = themeToggle.checked;
        document.body.classList.toggle('dark-theme', isDark);
        chrome.storage.local.set({ darkTheme: isDark });
    });

    function renderStatus() {
        const activeStatuses = [...statusesByTab.values()].filter(status => status.isActive);
        const singleStatus = activeStatuses.length === 1 ? activeStatuses[0] : null;
        const interval = singleStatus ? `Интервал: ${singleStatus.interval} сек.` : '';
        const title = singleStatus?.pageTitle || '';
        let label = 'Нет ответа от вкладок МТС Линк';

        if (activeStatuses.length > 1) {
            label = `Автопроверка запущена · вкладок: ${activeStatuses.length}`;
        } else if (singleStatus) {
            label = 'Автопроверка запущена';
        } else if (statusesByTab.size > 0) {
            label = 'Автопроверка не запущена';
        }

        statusIndicator.className = `status-indicator ${activeStatuses.length ? 'active' : 'inactive'}`;
        if (statusText.textContent !== label) {
            statusText.textContent = label;
        }
        statusInterval.textContent = interval;
        eventNameElement.textContent = title;
        eventNameElement.title = title;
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
                    if (typeof status?.isActive === 'boolean') {
                        responses.set(tab.id, status);
                    }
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

        for (const tabId of invalidatedTabs) {
            responses.delete(tabId);
        }
        invalidatedTabs = undefined;
        // Запоздалые ответы не меняют уже отображённый результат.
        statusesByTab = new Map(responses);
        renderStatus();
        setTimeout(refreshStatus, STATUS_REFRESH_MS);
    }

    function invalidateStatus(tabId) {
        invalidatedTabs?.add(tabId);
        if (statusesByTab.delete(tabId)) {
            renderStatus();
        }
    }

    chrome.tabs.onRemoved.addListener(invalidateStatus);
    chrome.tabs.onUpdated.addListener((tabId, changes) => {
        if (changes.status === 'loading' || changes.discarded || changes.frozen) {
            invalidateStatus(tabId);
        }
    });

    // Табы
    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const tab = btn.dataset.tab;

            tabBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');

            tabContents.forEach(content => {
                content.classList.remove('active');
                content.style.display = 'none';
            });

            const targetTab = document.getElementById(tab + 'Tab');
            targetTab.classList.add('active');
            targetTab.style.display = 'block';
        });
    });

    chrome.storage.local.get({
        interval: 30,
        modifyBody: false,
        isFocused: true,
        isSoundEnabled: true,
        isVideoEnabled: true
    }, (data) => {
        intervalInput.value = data.interval;
        modifyBodyToggle.checked = data.modifyBody;
        isFocused.checked = data.isFocused;
        isSoundEnabled.checked = data.isSoundEnabled;
        isVideoEnabled.checked = data.isVideoEnabled;
        bodyParams.style.display = data.modifyBody ? 'block' : 'none';
    });

    // Переключение видимости параметров
    modifyBodyToggle.addEventListener('change', () => {
        bodyParams.style.display = modifyBodyToggle.checked ? 'block' : 'none';
        saveBodySettings();
    });

    // Сохранение настроек body при изменении любой галочки
    [isFocused, isSoundEnabled, isVideoEnabled].forEach(checkbox => {
        checkbox.addEventListener('change', saveBodySettings);
    });

    function saveBodySettings() {
        chrome.storage.local.set({
            modifyBody: modifyBodyToggle.checked,
            isFocused: isFocused.checked,
            isSoundEnabled: isSoundEnabled.checked,
            isVideoEnabled: isVideoEnabled.checked
        }, () => {
            // Отправляем обновление в content script
            chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                if (tabs[0]) {
                    chrome.tabs.sendMessage(tabs[0].id, {
                        action: 'updateBodySettings',
                        modifyBody: modifyBodyToggle.checked,
                        isFocused: isFocused.checked,
                        isSoundEnabled: isSoundEnabled.checked,
                        isVideoEnabled: isVideoEnabled.checked
                    });
                }
            });
        });
    }

    // Сохраняем интервал
    saveIntervalBtn.addEventListener('click', async () => {
        const newInterval = intervalInput.valueAsNumber;
        if (!Number.isInteger(newInterval) || newInterval < 1 || newInterval > 3600) {
            return;
        }

        const message = document.createElement('div');
        message.className = 'saved-message show';
        try {
            await chrome.storage.local.set({ interval: newInterval });
            message.textContent = '✓ Интервал сохранён';
        } catch (error) {
            console.warn('Не удалось сохранить интервал:', error);
            message.textContent = 'Не удалось сохранить интервал';
        }
        saveIntervalBtn.parentElement.appendChild(message);
        setTimeout(() => message.remove(), 2000);
    });

    // Загружаем и отображаем историю
    const loadHistory = () => {
        chrome.storage.local.get({ confirmations: [] }, (data) => {
            const confirmations = data.confirmations;
            const confirms = confirmations.filter(c => c.type === 'confirm').length;

            // Обновляем счетчик в бейдже
            if (confirmBadge) {
                confirmBadge.textContent = confirms;
            }

            if (confirmations.length === 0) {
                historyList.innerHTML = '<p class="empty-message">Нет записей</p>';
                return;
            }

            const filterConfirm = document.getElementById('filterConfirm');
            const filterInvolvement = document.getElementById('filterInvolvement');

            const filtered = confirmations.filter(item => {
                if (item.type === 'confirm' && !filterConfirm.checked) return false;
                if (item.type === 'involvement' && !filterInvolvement.checked) return false;
                return true;
            });

            const reversed = [...filtered].reverse();
            historyList.innerHTML = reversed.map(item => {
                let icon, typeClass, typeText;

                switch(item.type) {
                    case 'confirm':
                        icon = '✅';
                        typeClass = 'type-confirm';
                        typeText = 'Проверка';
                        break;
                    case 'involvement':
                        icon = '📡';
                        typeClass = 'type-involvement';
                        typeText = 'Статус присутствия';
                        break;
                    case 'success':
                        icon = '🔵';
                        typeClass = 'type-success';
                        typeText = 'Закрытие';
                        break;
                    default:
                        icon = '❓';
                        typeClass = 'type-unknown';
                        typeText = 'Unknown';
                }

                return `
                    <div class="history-item">
                        <span class="history-icon">${icon}</span>
                        <span class="history-time">${item.time}</span>
                        <span class="history-type ${typeClass}">${typeText}</span>
                    </div>
                `;
            }).join('');
        });
    };

    clearBtn.addEventListener('click', () => {
        if (confirm('Очистить всю историю?')) {
            chrome.storage.local.set({ confirmations: [] }, () => {
                loadHistory();
            });
        }
    });

    loadHistory();
    document.getElementById('filterConfirm').addEventListener('change', loadHistory);
    document.getElementById('filterInvolvement').addEventListener('change', loadHistory);
    setInterval(loadHistory, 2000);

    refreshStatus();
});
