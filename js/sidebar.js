// === SOL MENÜ (SIDEBAR), FLYOUT VE KATEGORİ YÖNETİMİ ===
import { auth, db, doc, setDoc, writeBatch, isSafeUrl, safeUrl, uploadImageToCloud } from './firebase.js?v=2';
import { state, MOBILE_BREAKPOINT, escapeHtml, showToast } from './state.js?v=2';
import { renderGallery } from './gallery.js?v=2';

let sidebarSortables = [];

export const destroySidebarSortables = () => {
    sidebarSortables.forEach(inst => { try { inst.destroy(); } catch {} });
    sidebarSortables = [];
};

const saveTree = async () => {
    await setDoc(doc(db, "settings", "categories"), { tree: state.categoryTree });
};

export const attachSidebarSortable = () => {
    destroySidebarSortables();
    if (!auth.currentUser || !window.Sortable) return;
    const cont = document.getElementById('dynamicCategories');
    if (!cont) return;

    sidebarSortables.push(
        window.Sortable.create(cont, {
            handle: '.drag-handle',
            animation: 150,
            onEnd: async (evt) => {
                if (evt.oldIndex === evt.newIndex) return;
                const item = state.categoryTree.splice(evt.oldIndex, 1)[0];
                state.categoryTree.splice(evt.newIndex, 0, item);
                await saveTree();
            }
        })
    );

    cont.querySelectorAll('.sub-category-list').forEach(list => {
        sidebarSortables.push(
            window.Sortable.create(list, {
                handle: '.sub-drag-handle',
                animation: 150,
                draggable: '.sub-item-container',
                onEnd: async () => {
                    const parentId = list.getAttribute('data-parent-id');
                    const p = state.categoryTree.find(c => c.id === parentId);
                    if (!p || !Array.isArray(p.sub)) return;
                    const orderedIds = Array.from(list.querySelectorAll(':scope > .sub-item-container'))
                        .map(el => el.getAttribute('data-id'));
                    const subMap = new Map(p.sub.map(s => [s.id, s]));
                    p.sub = orderedIds.map(id => subMap.get(id)).filter(Boolean);
                    await saveTree();
                }
            })
        );
    });
};

export const hideAllFlyouts = () => {
    document.querySelectorAll('.sub-category-list.flyout-visible').forEach(el => el.classList.remove('flyout-visible'));
};

export const wireFlyout = (wrapEl, catId) => {
    const btn = wrapEl.querySelector(`#cbtn-${CSS.escape(catId)}`);
    const list = wrapEl.querySelector(`#slist-${CSS.escape(catId)}`);
    if (!btn || !list) return;
    let hideTimer;
    const place = () => {
        const r = btn.getBoundingClientRect();
        list.style.top = `${Math.max(12, Math.min(r.top, window.innerHeight - list.offsetHeight - 12))}px`;
        list.style.left = `${r.right + 10}px`;
    };
    const show = () => {
        if (!document.getElementById('sidebar').classList.contains('collapsed')) return;
        clearTimeout(hideTimer);
        hideAllFlyouts();
        list.classList.add('flyout-visible');
        place();
    };
    const scheduleHide = () => { hideTimer = setTimeout(() => list.classList.remove('flyout-visible'), 180); };
    wrapEl.addEventListener('mouseenter', show);
    wrapEl.addEventListener('mouseleave', scheduleHide);
    list.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    list.addEventListener('mouseleave', scheduleHide);
};

const saveOpenSidebarLists = () => {
    try {
        const cont = document.getElementById('dynamicCategories');
        if (!cont) return;
        const openIds = Array.from(cont.querySelectorAll('.sub-category-list.open, .sub-sub-category-list.open'))
            .map(el => el.id)
            .filter(Boolean);
        sessionStorage.setItem('kbd_open_lists', JSON.stringify(openIds));
    } catch {}
};

const openListWithChevron = (listId, iconId) => {
    const listEl = document.getElementById(listId);
    if (!listEl) return;
    listEl.classList.add('open');
    document.getElementById(iconId)?.classList.add('rotated');
};

const restoreSidebarOpenAndActiveState = () => {
    // 1. Daha önce açılmış olan tüm kategori ve alt kategori listelerini geri aç
    try {
        const raw = sessionStorage.getItem('kbd_open_lists');
        if (raw) {
            const ids = JSON.parse(raw);
            if (Array.isArray(ids)) {
                ids.forEach(listId => {
                    const suffix = listId.replace(/^ss?list-/, '');
                    openListWithChevron(listId, `toggle-${suffix}`);
                });
            }
        }
    } catch {}

    // 2. Seçili aktif kategori yolunu vurgula ve üst kırılımlarının açık olduğundan emin ol
    clearSidebarActive();
    if (!state.currentMain || state.currentMain === 'Tümü') {
        document.getElementById('btn-all')?.classList.add('active');
        return;
    }

    const mCat = state.categoryTree.find(c => c.name === state.currentMain);
    if (!mCat) {
        document.getElementById('btn-all')?.classList.add('active');
        return;
    }

    document.getElementById(`cbtn-${mCat.id}`)?.classList.add('active');
    if (state.currentSub) {
        openListWithChevron(`slist-${mCat.id}`, `toggle-${mCat.id}`);
        const sCat = (mCat.sub || []).find(s => s.name === state.currentSub);
        if (sCat) {
            document.getElementById(`sbtn-${sCat.id}`)?.classList.add('active');
            if (state.currentSubSub) {
                openListWithChevron(`sslist-${sCat.id}`, `toggle-${sCat.id}`);
                const ssCat = (sCat.sub || []).find(ss => ss.name === state.currentSubSub);
                if (ssCat) {
                    document.getElementById(`ssbtn-${ssCat.id}`)?.classList.add('active');
                }
            }
        }
    }
};

export const renderSidebar = () => {
    const cont = document.getElementById('dynamicCategories');
    if (!cont) return;
    cont.innerHTML = '';

    const frag = document.createDocumentFragment();
    state.categoryTree.forEach(cat => {
        const wrap = document.createElement('div');
        wrap.className = 'cat-wrapper';
        wrap.setAttribute('data-id', cat.id);

        const safeName = escapeHtml(cat.name);
        const safeId = escapeHtml(cat.id);
        const hasSub = Array.isArray(cat.sub) && cat.sub.length > 0;
        const iconHtml = isSafeUrl(cat.iconUrl)
            ? `<img src="${escapeHtml(safeUrl(cat.iconUrl))}" class="cat-icon-img" alt="">`
            : `<i class="fa-solid fa-folder"></i>`;

        const subListHtml = hasSub ? `
            <div class="sub-category-list" id="slist-${safeId}" data-parent-id="${safeId}">
                <div class="flyout-header">${iconHtml} <span>${safeName}</span></div>
                ${cat.sub.map(s => {
                    const safeSName = escapeHtml(s.name);
                    const safeSId = escapeHtml(s.id);
                    const subIconHtml = isSafeUrl(s.iconUrl)
                        ? `<img src="${escapeHtml(safeUrl(s.iconUrl))}" class="cat-icon-img" alt="">`
                        : `<span style="opacity:0.5;">↳</span>`;
                    const hasSS = Array.isArray(s.sub) && s.sub.length > 0;
                    const subSubHtml = hasSS ? `
                        <div class="sub-sub-category-list" id="sslist-${safeSId}">
                            ${s.sub.map(ss => {
                                const safeSSName = escapeHtml(ss.name);
                                const safeSSId = escapeHtml(ss.id);
                                const ssIcon = isSafeUrl(ss.iconUrl)
                                    ? `<img src="${escapeHtml(safeUrl(ss.iconUrl))}" class="cat-icon-img" style="width:14px;height:14px;" alt="">`
                                    : `<span style="opacity:0.3; font-size:10px;">•</span>`;
                                return `<button type="button" class="sub-sub-btn" id="ssbtn-${safeSSId}" data-action="select-subsub" data-mid="${safeId}" data-sid="${safeSId}" data-ssid="${safeSSId}">${ssIcon} <span class="cat-text-name">${safeSSName}</span></button>`;
                            }).join('')}
                        </div>` : '';
                    return `
                    <div class="sub-item-container" data-id="${safeSId}">
                        <div class="sub-btn-wrapper" id="swrap-${safeSId}">
                            <i class="fa-solid fa-grip-vertical sub-drag-handle"></i>
                            <button type="button" class="sub-btn" id="sbtn-${safeSId}" data-action="select-sub" data-mid="${safeId}" data-sid="${safeSId}">${subIconHtml} <span class="cat-text-name">${safeSName}</span></button>
                            ${hasSS ? `<div class="toggle-sub" id="toggle-${safeSId}" data-action="toggle-sub" data-list-id="sslist-${safeSId}" data-icon-id="toggle-${safeSId}"><i class="fa-solid fa-chevron-down" style="font-size:10px;"></i></div>` : ''}
                        </div>
                        ${subSubHtml}
                    </div>`;
                }).join('')}
            </div>` : '';

        wrap.innerHTML = `
            <div class="category-btn" id="cbtn-${safeId}" title="${safeName}">
                <i class="fa-solid fa-ellipsis-vertical drag-handle"></i>
                <span class="cat-name-click" data-action="select-main" data-mid="${safeId}">${iconHtml} <span class="cat-text-name">${safeName}</span></span>
                ${hasSub ? `<div class="toggle-sub" id="toggle-${safeId}" data-action="toggle-sub" data-list-id="slist-${safeId}" data-icon-id="toggle-${safeId}"><i class="fa-solid fa-chevron-down"></i></div>` : ''}
            </div>
            ${subListHtml}`;
        frag.appendChild(wrap);
        if (hasSub) wireFlyout(wrap, cat.id);
    });
    cont.appendChild(frag);
    restoreSidebarOpenAndActiveState();
    attachSidebarSortable();
};

const saveSessionNav = () => {
    try {
        sessionStorage.setItem('kbd_nav', JSON.stringify({
            main: state.currentMain,
            sub: state.currentSub,
            subSub: state.currentSubSub
        }));
    } catch {}
};

export const restoreSessionNav = () => {
    if (state.navRestored) return;
    state.navRestored = true;
    try {
        const raw = sessionStorage.getItem('kbd_nav');
        if (!raw) return;
        const saved = JSON.parse(raw);
        if (!saved || !saved.main || saved.main === 'Tümü') return;
        const mCat = state.categoryTree.find(c => c.name === saved.main);
        if (!mCat) return;
        if (saved.sub) {
            const sCat = (mCat.sub || []).find(s => s.name === saved.sub);
            if (!sCat) {
                selectMain(mCat.name, mCat.id);
                return;
            }
            if (saved.subSub) {
                const ssCat = (sCat.sub || []).find(ss => ss.name === saved.subSub);
                if (ssCat) {
                    selectSubSub(mCat.name, sCat.name, ssCat.name, mCat.id, sCat.id, ssCat.id);
                    return;
                }
            }
            selectSub(mCat.name, sCat.name, mCat.id, sCat.id);
            return;
        }
        selectMain(mCat.name, mCat.id);
    } catch {}
};

export const closeMobileDrawer = () => {
    if (window.innerWidth <= MOBILE_BREAKPOINT) {
        document.getElementById('sidebar')?.classList.remove('mobile-open');
        document.getElementById('globalOverlay')?.classList.remove('show');
    }
};

const clearSidebarActive = () => {
    document.querySelectorAll('.category-btn, .sub-btn, .sub-sub-btn').forEach(b => b.classList.remove('active'));
};

export const selectMain = (name, id) => {
    state.currentMain = name;
    state.currentSub = null;
    state.currentSubSub = null;
    saveSessionNav();
    document.getElementById('viewTitle').innerText = name;
    clearSidebarActive();
    document.getElementById(`cbtn-${id}`)?.classList.add('active');
    openListWithChevron(`slist-${id}`, `toggle-${id}`);
    saveOpenSidebarLists();
    renderGallery();
    document.querySelector('.content-area')?.scrollTo({ top: 0 });
    closeMobileDrawer();
};

export const selectSub = (mName, sName, mId, sId) => {
    state.currentMain = mName;
    state.currentSub = sName;
    state.currentSubSub = null;
    saveSessionNav();
    document.getElementById('viewTitle').innerText = `${mName} / ${sName}`;
    clearSidebarActive();
    document.getElementById(`cbtn-${mId}`)?.classList.add('active');
    document.getElementById(`sbtn-${sId}`)?.classList.add('active');
    openListWithChevron(`slist-${mId}`, `toggle-${mId}`);
    openListWithChevron(`sslist-${sId}`, `toggle-${sId}`);
    saveOpenSidebarLists();
    renderGallery();
    document.querySelector('.content-area')?.scrollTo({ top: 0 });
    closeMobileDrawer();
};

export const selectSubSub = (mName, sName, ssName, mId, sId, ssId) => {
    state.currentMain = mName;
    state.currentSub = sName;
    state.currentSubSub = ssName;
    saveSessionNav();
    document.getElementById('viewTitle').innerText = `${mName} / ${sName} / ${ssName}`;
    clearSidebarActive();
    document.getElementById(`cbtn-${mId}`)?.classList.add('active');
    document.getElementById(`sbtn-${sId}`)?.classList.add('active');
    document.getElementById(`ssbtn-${ssId}`)?.classList.add('active');
    openListWithChevron(`slist-${mId}`, `toggle-${mId}`);
    openListWithChevron(`sslist-${sId}`, `toggle-${sId}`);
    saveOpenSidebarLists();
    renderGallery();
    document.querySelector('.content-area')?.scrollTo({ top: 0 });
    closeMobileDrawer();
};

export const selectAll = () => {
    state.currentMain = 'Tümü';
    state.currentSub = null;
    state.currentSubSub = null;
    saveSessionNav();
    document.getElementById('viewTitle').innerText = 'Tüm Arşiv';
    clearSidebarActive();
    document.getElementById('btn-all')?.classList.add('active');
    renderGallery();
    document.querySelector('.content-area')?.scrollTo({ top: 0 });
    closeMobileDrawer();
};

export const toggleSidebar = () => {
    const sb = document.getElementById('sidebar');
    const overlay = document.getElementById('globalOverlay');
    if (window.innerWidth <= MOBILE_BREAKPOINT) {
        const opening = !sb.classList.contains('mobile-open');
        sb.classList.toggle('mobile-open', opening);
        overlay.classList.toggle('show', opening);
    } else {
        const collapsed = sb.classList.toggle('collapsed');
        localStorage.setItem('sidebarCollapsed', collapsed ? '1' : '0');
        hideAllFlyouts();
    }
};

export const updateInCatSelect = () => {
    const s = document.getElementById('in-cat');
    if (!s) return;
    const prev = s.value;
    s.innerHTML = state.categoryTree.map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join('');
    if (prev && state.categoryTree.some(c => c.name === prev)) s.value = prev;
    updateSubSelect();
};

export const updateSubSelect = () => {
    const val = document.getElementById('in-cat')?.value;
    const sub = document.getElementById('in-sub');
    if (!sub) return;
    const cat = state.categoryTree.find(c => c.name === val);
    sub.innerHTML = '<option value="">-- Yok --</option>' + (cat ? (cat.sub || []).map(s => `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}</option>`).join('') : '');
    updateSubSubSelect();
};

export const updateSubSubSelect = () => {
    const mVal = document.getElementById('in-cat')?.value;
    const sVal = document.getElementById('in-sub')?.value;
    const ss = document.getElementById('in-sub-sub');
    if (!ss) return;
    const mCat = state.categoryTree.find(c => c.name === mVal);
    const sCat = mCat ? (mCat.sub || []).find(s => s.name === sVal) : null;
    ss.innerHTML = '<option value="">-- Yok --</option>' + (sCat ? (sCat.sub || []).map(x => `<option value="${escapeHtml(x.name)}">${escapeHtml(x.name)}</option>`).join('') : '');
};

// --- KATEGORİ YÖNETİCİSİ MODALI ---
export const renderCatMan = () => {
    const listEl = document.getElementById('catManList');
    if (!listEl) return;
    listEl.innerHTML = state.categoryTree.map(c => `
        <div style="background:var(--bg-color); border:1px solid var(--border-color); border-radius:12px; padding:15px; margin-bottom:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; gap:8px; flex-wrap:wrap;">
                <b style="font-size:14px; color:white; display:flex; align-items:center; gap:8px;">${isSafeUrl(c.iconUrl) ? `<img src="${escapeHtml(safeUrl(c.iconUrl))}" style="width:20px;height:20px;object-fit:contain;" alt="">` : ''} ${escapeHtml(c.name)}</b>
                <div class="admin-only">
                    <button class="action-icon-btn" onclick="window.openEditCatModal('${escapeHtml(c.id)}', null, null)" title="Düzenle"><i class="fa-solid fa-pen"></i></button>
                    <button class="action-icon-btn" onclick="window.openEditCatModal('${escapeHtml(c.id)}', 'NEW_SUB', null)"><i class="fa-solid fa-plus"></i> Alt Ekle</button>
                    <button class="action-icon-btn" style="color:var(--danger-color);" onclick="window.delCat('${escapeHtml(c.id)}', null, null)"><i class="fa-solid fa-trash"></i></button>
                </div>
            </div>
            ${(c.sub || []).map(s => `
                <div style="margin-left:15px; border-left:2px solid var(--border-color); padding-left:10px; margin-bottom:5px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; background:var(--sidebar-bg); padding:6px 10px; border-radius:8px; margin-bottom:2px; gap:8px; flex-wrap:wrap;">
                        <span style="font-size:12px; color:var(--text-muted); display:flex; align-items:center; gap:8px;">↳ ${isSafeUrl(s.iconUrl) ? `<img src="${escapeHtml(safeUrl(s.iconUrl))}" style="width:16px;height:16px;object-fit:contain;" alt="">` : ''} ${escapeHtml(s.name)}</span>
                        <div class="admin-only">
                            <button class="action-icon-btn" onclick="window.openEditCatModal('${escapeHtml(c.id)}', '${escapeHtml(s.id)}', null)" title="Düzenle"><i class="fa-solid fa-pen"></i></button>
                            <button class="action-icon-btn" onclick="window.openEditCatModal('${escapeHtml(c.id)}', '${escapeHtml(s.id)}', 'NEW_SUB_SUB')"><i class="fa-solid fa-plus"></i> Alt Ekle</button>
                            <button class="action-icon-btn" style="color:var(--danger-color);" onclick="window.delCat('${escapeHtml(c.id)}', '${escapeHtml(s.id)}', null)"><i class="fa-solid fa-xmark"></i></button>
                        </div>
                    </div>
                    ${(s.sub || []).map(ss => `
                        <div style="margin-left:20px; display:flex; justify-content:space-between; align-items:center; background:#111; padding:4px 10px; border-radius:6px; margin-bottom:2px; gap:8px;">
                            <span style="font-size:11px; color:#777; display:flex; align-items:center; gap:8px;">- ${isSafeUrl(ss.iconUrl) ? `<img src="${escapeHtml(safeUrl(ss.iconUrl))}" style="width:12px;height:12px;object-fit:contain;" alt="">` : ''} ${escapeHtml(ss.name)}</span>
                            <div class="admin-only">
                                <button class="action-icon-btn" onclick="window.openEditCatModal('${escapeHtml(c.id)}', '${escapeHtml(s.id)}', '${escapeHtml(ss.id)}')" title="Düzenle"><i class="fa-solid fa-pen"></i></button>
                                <button class="action-icon-btn" style="color:var(--danger-color);" onclick="window.delCat('${escapeHtml(c.id)}', '${escapeHtml(s.id)}', '${escapeHtml(ss.id)}')"><i class="fa-solid fa-xmark"></i></button>
                            </div>
                        </div>
                    `).join('')}
                </div>`).join('')}
        </div>`).join('');
};

export const openCatManager = () => {
    if (!auth.currentUser) return;
    document.getElementById('sidebar')?.classList.remove('mobile-open');
    renderCatMan();
    document.getElementById('catModal').classList.add('show');
    document.getElementById('globalOverlay').classList.add('show');
};

export const openEditCatModal = (mId, sId, ssId) => {
    if (!auth.currentUser) return;
    document.getElementById('ec-mId').value = mId || '';
    document.getElementById('ec-sId').value = sId || '';
    document.getElementById('ec-ssId').value = ssId || '';
    document.getElementById('ec-name').value = '';
    document.getElementById('ec-icon').value = '';

    let title = "Yeni Kategori Ekle";
    if (mId && !sId && !ssId) {
        const c = state.categoryTree.find(x => x.id === mId);
        title = "Ana Kategori Düzenle";
        document.getElementById('ec-name').value = c?.name || '';
    } else if (mId && sId && sId !== 'NEW_SUB' && !ssId) {
        const c = state.categoryTree.find(x => x.id === mId)?.sub?.find(x => x.id === sId);
        title = "Alt Kategori Düzenle";
        document.getElementById('ec-name').value = c?.name || '';
    } else if (mId && sId && ssId && ssId !== 'NEW_SUB_SUB') {
        const c = state.categoryTree.find(x => x.id === mId)?.sub?.find(x => x.id === sId)?.sub?.find(x => x.id === ssId);
        title = "3. Seviye Kategori Düzenle";
        document.getElementById('ec-name').value = c?.name || '';
    } else if (sId === 'NEW_SUB') {
        title = "Alt Kategori Ekle";
    } else if (ssId === 'NEW_SUB_SUB') {
        title = "3. Seviye Alt Kategori Ekle";
    }

    document.getElementById('editCatTitle').innerText = title;
    document.getElementById('editCatModal').classList.add('show');
};

export const closeEditCatModal = () => document.getElementById('editCatModal').classList.remove('show');

const cascadeCategoryRename = async (matcher, updatePayload) => {
    const affected = state.allItems.filter(matcher);
    if (affected.length === 0) return;
    const CHUNK = 450;
    for (let i = 0; i < affected.length; i += CHUNK) {
        const batch = writeBatch(db);
        affected.slice(i, i + CHUNK).forEach(item => {
            batch.update(doc(db, "arsiv", item.id), updatePayload);
        });
        await batch.commit();
    }
};

export const saveEditCat = async () => {
    if (!auth.currentUser) return;
    const mId = document.getElementById('ec-mId').value;
    const sId = document.getElementById('ec-sId').value;
    const ssId = document.getElementById('ec-ssId').value;
    const name = document.getElementById('ec-name').value.trim();
    const file = document.getElementById('ec-icon').files[0];
    if (!name) return;

    const btn = document.getElementById('saveEditCatBtn');
    btn.innerText = "Yükleniyor...";
    btn.disabled = true;

    try {
        let iconUrl = "";
        if (file) iconUrl = await uploadImageToCloud(file);
        let renameTask = null;

        if (!mId) {
            state.categoryTree.push({ id: Date.now().toString(), name, sub: [], iconUrl });
        } else if (mId && !sId) {
            const c = state.categoryTree.find(x => x.id === mId);
            if (c) {
                const oldName = c.name;
                c.name = name;
                if (iconUrl) c.iconUrl = iconUrl;
                if (oldName !== name) {
                    renameTask = async () => {
                        await cascadeCategoryRename(i => i.category === oldName, { category: name });
                        if (state.appSettings.sortConfig?.categoryOverrides?.[oldName]) {
                            const overrides = { ...state.appSettings.sortConfig.categoryOverrides };
                            overrides[name] = overrides[oldName];
                            delete overrides[oldName];
                            await setDoc(doc(db, "settings", "general"), { sortConfig: { ...state.appSettings.sortConfig, categoryOverrides: overrides } }, { merge: true });
                        }
                        if (Array.isArray(state.appSettings.welcomeBgCategories) && state.appSettings.welcomeBgCategories.includes(oldName)) {
                            const updatedBgCats = state.appSettings.welcomeBgCategories.map(cn => cn === oldName ? name : cn);
                            await setDoc(doc(db, "settings", "general"), { welcomeBgCategories: updatedBgCats }, { merge: true });
                        }
                        if (state.currentMain === oldName) state.currentMain = name;
                    };
                }
            }
        } else if (mId && sId === 'NEW_SUB') {
            state.categoryTree.find(x => x.id === mId)?.sub.push({ id: Date.now().toString(), name, sub: [], iconUrl });
        } else if (mId && sId && !ssId) {
            const m = state.categoryTree.find(x => x.id === mId);
            const s = m?.sub?.find(x => x.id === sId);
            if (m && s) {
                const oldName = s.name;
                s.name = name;
                if (iconUrl) s.iconUrl = iconUrl;
                if (oldName !== name) {
                    renameTask = () => cascadeCategoryRename(i => i.category === m.name && i.subCategory === oldName, { subCategory: name });
                }
            }
        } else if (mId && sId && ssId === 'NEW_SUB_SUB') {
            const s = state.categoryTree.find(x => x.id === mId)?.sub?.find(x => x.id === sId);
            if (s) {
                s.sub = s.sub || [];
                s.sub.push({ id: Date.now().toString(), name, iconUrl });
            }
        } else if (mId && sId && ssId) {
            const m = state.categoryTree.find(x => x.id === mId);
            const s = m?.sub?.find(x => x.id === sId);
            const ss = s?.sub?.find(x => x.id === ssId);
            if (m && s && ss) {
                const oldName = ss.name;
                ss.name = name;
                if (iconUrl) ss.iconUrl = iconUrl;
                if (oldName !== name) {
                    renameTask = () => cascadeCategoryRename(
                        i => i.category === m.name && i.subCategory === s.name && i.subSubCategory === oldName,
                        { subSubCategory: name }
                    );
                }
            }
        }

        await saveTree();
        if (renameTask) await renameTask();
        closeEditCatModal();
        showToast('Kategori kaydedildi.');
    } catch (err) {
        console.error(err);
        showToast('Kategori kaydedilirken hata oluştu.', true);
    } finally {
        btn.innerText = "Kaydet";
        btn.disabled = false;
    }
};

export const delCat = async (mId, sId, ssId) => {
    if (!auth.currentUser) return;
    if (confirm('Silinecek. Emin misin?')) {
        if (!sId) {
            state.categoryTree = state.categoryTree.filter(c => c.id !== mId);
        } else if (sId && !ssId) {
            const m = state.categoryTree.find(c => c.id === mId);
            if (m) m.sub = (m.sub || []).filter(s => s.id !== sId);
        } else if (sId && ssId) {
            const s = state.categoryTree.find(c => c.id === mId)?.sub?.find(x => x.id === sId);
            if (s) s.sub = (s.sub || []).filter(x => x.id !== ssId);
        }
        await saveTree();
        showToast('Kategori silindi.');
    }
};

export const initSidebarListeners = () => {
    if (window.innerWidth > MOBILE_BREAKPOINT && localStorage.getItem('sidebarCollapsed') === '1') {
        document.getElementById('sidebar')?.classList.add('collapsed');
    }

    window.addEventListener('resize', () => {
        const sb = document.getElementById('sidebar');
        if (!sb) return;
        if (window.innerWidth > MOBILE_BREAKPOINT) {
            sb.classList.remove('mobile-open');
            if (!document.querySelector('.modal.show') && !document.getElementById('detailPanel')?.classList.contains('open')) {
                document.getElementById('globalOverlay')?.classList.remove('show');
            }
        } else {
            sb.classList.remove('collapsed');
            hideAllFlyouts();
        }
    });

    const findCategoryPathByIds = (mId, sId = null, ssId = null) => {
        const main = state.categoryTree.find(c => c.id === mId);
        if (!main) return null;
        const sub = sId ? (main.sub || []).find(s => s.id === sId) : null;
        const subSub = (sub && ssId) ? (sub.sub || []).find(ss => ss.id === ssId) : null;
        return { main, sub, subSub };
    };

    document.getElementById('dynamicCategories')?.addEventListener('click', (e) => {
        const toggleTarget = e.target.closest('[data-action="toggle-sub"]');
        if (toggleTarget) {
            e.stopPropagation();
            document.getElementById(toggleTarget.dataset.listId)?.classList.toggle('open');
            document.getElementById(toggleTarget.dataset.iconId)?.classList.toggle('rotated');
            saveOpenSidebarLists();
            return;
        }
        const ssTarget = e.target.closest('[data-action="select-subsub"]');
        if (ssTarget) {
            const path = findCategoryPathByIds(ssTarget.dataset.mid, ssTarget.dataset.sid, ssTarget.dataset.ssid);
            if (path?.main && path?.sub && path?.subSub) {
                selectSubSub(path.main.name, path.sub.name, path.subSub.name, path.main.id, path.sub.id, path.subSub.id);
            }
            return;
        }
        const sTarget = e.target.closest('[data-action="select-sub"]');
        if (sTarget) {
            const path = findCategoryPathByIds(sTarget.dataset.mid, sTarget.dataset.sid);
            if (path?.main && path?.sub) {
                selectSub(path.main.name, path.sub.name, path.main.id, path.sub.id);
            }
            return;
        }
        const mTarget = e.target.closest('[data-action="select-main"]');
        if (mTarget) {
            const path = findCategoryPathByIds(mTarget.dataset.mid);
            if (path?.main) selectMain(path.main.name, path.main.id);
        }
    });
};
