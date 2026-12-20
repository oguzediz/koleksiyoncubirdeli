// === MERKEZİ UYGULAMA DURUMU, AYARLAR VE YARDIMCILAR ===
export const MOBILE_BREAKPOINT = 860;

export const DEFAULT_SETTINGS = {
    logoUrl: '',
    defaultView: 'grid', // 'grid' | 'list' | 'masonry'
    siteTitle: 'Koleksiyoncubirdeli - Oğuz Ediz',
    footerText: 'koleksiyoncubirdeli',
    announcementEnabled: false,
    announcementText: '',
    showNewBadge: false,
    newBadgeDays: 7,
    showCategoryTag: false,
    welcomeBgMode: 'all', // 'all' | 'categories'
    welcomeBgCategories: [],
    welcomeBgSeed: 0,
    sortConfig: {
        mode: 'newest', // 'newest' | 'oldest' | 'az' | 'za' | 'hybrid_recent_az' | 'hybrid_grouped_az'
        hybridType: 'count', // 'count' | 'days'
        hybridCount: 10,
        hybridDays: 7,
        groupBy: 'month', // 'month' | 'year'
        showGroupHeaders: true,
        categoryOverrides: {}
    }
};

export const SORT_MODE_LABELS = {
    newest: 'Son Eklenenler Önce',
    oldest: 'İlk Eklenenler Önce',
    az: 'Alfabetik (A → Z)',
    za: 'Ters Alfabetik (Z → A)',
    hybrid_recent_az: 'Karma (Yeni Üstte + A → Z)',
    hybrid_grouped_az: 'Karma (Tarih Grubu + A → Z)'
};

const hasEnteredInSession = () => {
    try {
        if (new URLSearchParams(window.location.search).has('item')) {
            sessionStorage.setItem('kbd_entered', '1');
            return true;
        }
        return sessionStorage.getItem('kbd_entered') === '1';
    } catch {
        return new URLSearchParams(window.location.search).has('item');
    }
};

export const state = {
    allItems: [],
    categoryTree: [],
    appSettings: structuredClone(DEFAULT_SETTINGS),
    savedTemplates: [],
    currentMain: 'Tümü',
    currentSub: null,
    currentSubSub: null,
    viewMode: 'grid',
    userChoseView: false,
    activeId: null,
    currentHealthFilter: 'orphaned',
    deepLinkChecked: false,
    navRestored: false,
    // İlk açılışta karşılama ekranı, siteye girildikten sonraki yenilemelerde (F5) doğrudan arşiv
    currentPage: hasEnteredInSession() ? 'archive' : 'home'
};

export const trCollator = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' });
export const trMonthFormatter = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric' });
export const trShortDateFormatter = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' });

export const escapeHtml = (str) => String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const getItemCreatedTime = (item) => Number(item?.createdAt || item?.timestamp || 0);

export const debounce = (fn, delay = 160) => {
    let timer;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), delay);
    };
};

export const showToast = (message, isError = false) => {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast-item${isError ? ' toast-error' : ''}`;
    const icon = document.createElement('i');
    icon.className = isError ? 'fa-solid fa-circle-exclamation' : 'fa-solid fa-circle-check';
    const text = document.createElement('span');
    text.innerText = message;
    toast.appendChild(icon);
    toast.appendChild(text);
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(8px)';
        toast.style.transition = '0.2s ease';
        setTimeout(() => toast.remove(), 220);
    }, 3200);
};

export const mergeSettings = (raw = {}) => {
    const rawSort = raw.sortConfig || {};
    return {
        ...DEFAULT_SETTINGS,
        ...raw,
        newBadgeDays: Math.max(1, Number(raw.newBadgeDays ?? DEFAULT_SETTINGS.newBadgeDays) || 7),
        welcomeBgMode: raw.welcomeBgMode === 'categories' ? 'categories' : 'all',
        welcomeBgCategories: Array.isArray(raw.welcomeBgCategories) ? raw.welcomeBgCategories : [],
        welcomeBgSeed: Number(raw.welcomeBgSeed || 0),
        sortConfig: {
            ...DEFAULT_SETTINGS.sortConfig,
            ...rawSort,
            hybridCount: Math.max(1, Number(rawSort.hybridCount ?? DEFAULT_SETTINGS.sortConfig.hybridCount) || 10),
            hybridDays: Math.max(1, Number(rawSort.hybridDays ?? DEFAULT_SETTINGS.sortConfig.hybridDays) || 7),
            categoryOverrides: { ...(rawSort.categoryOverrides || {}) }
        }
    };
};
