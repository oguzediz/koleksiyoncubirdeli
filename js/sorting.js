// === SAF SIRALAMA MOTORU (TÜRKÇE ALFABE, ZAMAN VE 3 KARMA MOD) ===
import { DEFAULT_SETTINGS, state, trCollator, trMonthFormatter, getItemCreatedTime } from './state.js?v=2';

export const getEffectiveSortMode = (categoryName = null) => {
    const cfg = state.appSettings.sortConfig || DEFAULT_SETTINGS.sortConfig;
    if (categoryName && cfg.categoryOverrides && cfg.categoryOverrides[categoryName]) {
        const override = cfg.categoryOverrides[categoryName];
        if (override && override !== 'default') return override;
    }
    return cfg.mode || 'newest';
};

export const formatGroupLabel = (ts, groupBy) => {
    if (!ts) return { key: '0000-00', label: 'Tarihsiz' };
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return { key: '0000-00', label: 'Tarihsiz' };
    const year = d.getFullYear();
    if (groupBy === 'year') {
        return { key: String(year), label: String(year) };
    }
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const rawLabel = trMonthFormatter.format(d);
    const label = rawLabel.charAt(0).toLocaleUpperCase('tr-TR') + rawLabel.slice(1);
    return { key: `${year}-${month}`, label };
};

export const sortItems = (items, categoryName = null) => {
    const cfg = state.appSettings.sortConfig || DEFAULT_SETTINGS.sortConfig;
    const mode = getEffectiveSortMode(categoryName);
    const list = items.slice();

    const compareAZ = (a, b) => trCollator.compare(a.title || '', b.title || '');
    const compareNewest = (a, b) => (getItemCreatedTime(b) - getItemCreatedTime(a)) || compareAZ(a, b);
    const compareOldest = (a, b) => (getItemCreatedTime(a) - getItemCreatedTime(b)) || compareAZ(a, b);

    if (mode === 'newest') {
        list.sort(compareNewest);
        return { items: list, groups: null, mode };
    }
    if (mode === 'oldest') {
        list.sort(compareOldest);
        return { items: list, groups: null, mode };
    }
    if (mode === 'az') {
        list.sort(compareAZ);
        return { items: list, groups: null, mode };
    }
    if (mode === 'za') {
        list.sort((a, b) => compareAZ(b, a));
        return { items: list, groups: null, mode };
    }
    if (mode === 'hybrid_recent_az') {
        const newestFirst = list.slice().sort(compareNewest);
        let recent = [];
        let rest = [];
        if (cfg.hybridType === 'days') {
            const cutoff = Date.now() - (Math.max(1, cfg.hybridDays || 7) * 86400000);
            newestFirst.forEach(item => {
                if (getItemCreatedTime(item) >= cutoff) recent.push(item);
                else rest.push(item);
            });
        } else {
            const limit = Math.max(1, cfg.hybridCount || 10);
            recent = newestFirst.slice(0, limit);
            rest = newestFirst.slice(limit);
        }
        rest.sort(compareAZ);
        return { items: [...recent, ...rest], groups: null, mode };
    }
    if (mode === 'hybrid_grouped_az') {
        const groupMap = new Map();
        const groupBy = cfg.groupBy === 'year' ? 'year' : 'month';
        list.forEach(item => {
            const { key, label } = formatGroupLabel(getItemCreatedTime(item), groupBy);
            if (!groupMap.has(key)) groupMap.set(key, { key, label, items: [] });
            groupMap.get(key).items.push(item);
        });
        const groups = Array.from(groupMap.values()).sort((a, b) => b.key.localeCompare(a.key));
        groups.forEach(g => g.items.sort(compareAZ));
        return { items: groups.flatMap(g => g.items), groups, mode };
    }

    list.sort(compareNewest);
    return { items: list, groups: null, mode: 'newest' };
};
