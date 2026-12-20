// === 5 SEKMELİ ADMIN PANELI (SADECE GİRİŞ YAPAN YÖNETİCİ) ===
import { auth, db, doc, setDoc, updateDoc, isSafeUrl, cldLogo } from './firebase.js?v=2';
import { DEFAULT_SETTINGS, SORT_MODE_LABELS, state, escapeHtml, getItemCreatedTime, showToast, trShortDateFormatter } from './state.js?v=2';
import { openCatManager } from './sidebar.js?v=2';
import { editItemById, delTemplate } from './item-modal.js?v=2';
import { collectArchiveImages } from './home.js?v=2';

export const updateAdminLogoPreview = () => {
    const img = document.getElementById('adminLogoPreviewImg');
    const empty = document.getElementById('adminLogoEmptyText');
    const removeBtn = document.getElementById('adminRemoveLogoBtn');
    if (state.appSettings.logoUrl && isSafeUrl(state.appSettings.logoUrl)) {
        if (img) {
            img.onload = () => {
                const ratio = img.naturalHeight ? (img.naturalWidth / img.naturalHeight) : 1;
                img.classList.toggle('logo-emblem', ratio >= 0.8 && ratio <= 1.25);
            };
            img.onerror = () => {
                if (img.src !== state.appSettings.logoUrl) img.src = state.appSettings.logoUrl;
            };
            img.src = cldLogo(state.appSettings.logoUrl);
            img.style.display = 'block';
        }
        if (empty) empty.style.display = 'none';
        if (removeBtn) removeBtn.style.display = 'inline-flex';
    } else {
        if (img) { img.style.display = 'none'; img.src = ''; img.classList.remove('logo-emblem'); }
        if (empty) empty.style.display = 'block';
        if (removeBtn) removeBtn.style.display = 'none';
    }
};

const updateAdminSortSummary = () => {
    const el = document.getElementById('adminSortSummary');
    if (!el) return;
    const mode = document.querySelector('input[name="adminSortMode"]:checked')?.value || 'newest';
    let summary = SORT_MODE_LABELS[mode] || 'Son Eklenenler Önce';

    if (mode === 'hybrid_recent_az') {
        const type = document.getElementById('adminHybridType')?.value || 'count';
        if (type === 'days') {
            const days = Math.max(1, Number(document.getElementById('adminHybridDays')?.value) || 7);
            summary = `Son ${days} günde eklenenler en üstte, kalan tüm arşiv A → Z sıralanacak`;
        } else {
            const count = Math.max(1, Number(document.getElementById('adminHybridCount')?.value) || 10);
            summary = `En yeni ${count} eser en üstte, kalan tüm arşiv A → Z sıralanacak`;
        }
    } else if (mode === 'hybrid_grouped_az') {
        const groupBy = document.getElementById('adminGroupBy')?.value === 'year' ? 'Yıl' : 'Ay / Yıl';
        summary = `${groupBy} dönemlerine göre yeniden eskiye gruplanıp her grup içi A → Z sıralanacak`;
    }

    const overrideCount = Array.from(document.querySelectorAll('#adminCategoryOverridesList select'))
        .filter(sel => sel.value && sel.value !== 'default').length;
    if (overrideCount > 0) summary += ` · ${overrideCount} kategori özel sıralamalı`;

    el.innerHTML = `<i class="fa-solid fa-eye"></i><span><b>Aktif Düzen Özeti:</b> ${escapeHtml(summary)}</span>`;
};

const updateSortOptionVisuals = () => {
    const selectedMode = document.querySelector('input[name="adminSortMode"]:checked')?.value || 'newest';
    document.querySelectorAll('#adminSortModeGroup .sort-option-card').forEach(card => {
        card.classList.toggle('selected', card.dataset.mode === selectedMode);
    });

    const hybridRecentBox = document.getElementById('hybridRecentOptions');
    const hybridGroupedBox = document.getElementById('hybridGroupedOptions');
    if (hybridRecentBox) hybridRecentBox.style.display = selectedMode === 'hybrid_recent_az' ? 'block' : 'none';
    if (hybridGroupedBox) hybridGroupedBox.style.display = selectedMode === 'hybrid_grouped_az' ? 'block' : 'none';

    const hybridType = document.getElementById('adminHybridType')?.value || 'count';
    const countWrap = document.getElementById('adminHybridCountWrap');
    const daysWrap = document.getElementById('adminHybridDaysWrap');
    if (countWrap) countWrap.style.display = hybridType === 'count' ? 'flex' : 'none';
    if (daysWrap) daysWrap.style.display = hybridType === 'days' ? 'flex' : 'none';

    updateAdminSortSummary();
};

const renderAdminCategoryOverrides = () => {
    const cont = document.getElementById('adminCategoryOverridesList');
    if (!cont) return;
    if (state.categoryTree.length === 0) {
        cont.innerHTML = `<div class="admin-hint">Henüz kategori eklenmemiş.</div>`;
        return;
    }
    const overrides = state.appSettings.sortConfig?.categoryOverrides || {};
    cont.innerHTML = '';
    const frag = document.createDocumentFragment();

    state.categoryTree.forEach(cat => {
        const row = document.createElement('div');
        row.className = 'cat-override-row';

        const nameDiv = document.createElement('div');
        nameDiv.className = 'cat-override-name';
        nameDiv.innerHTML = `<i class="fa-solid fa-folder" style="color:var(--accent-color); font-size:12px;"></i> <span>${escapeHtml(cat.name)}</span>`;

        const select = document.createElement('select');
        select.className = 'cat-override-select';
        select.dataset.catName = cat.name;
        const currentVal = overrides[cat.name] || 'default';
        select.innerHTML = `
            <option value="default">Genel Ayarı Kullan</option>
            <option value="newest">Son Eklenenler Önce</option>
            <option value="oldest">İlk Eklenenler Önce</option>
            <option value="az">Alfabetik (A → Z)</option>
            <option value="za">Ters Alfabetik (Z → A)</option>
            <option value="hybrid_recent_az">Karma (Yeni Üstte + A → Z)</option>
            <option value="hybrid_grouped_az">Karma (Tarih Grubu + A → Z)</option>
        `;
        select.value = currentVal;
        select.classList.toggle('has-override', currentVal !== 'default');
        select.addEventListener('change', () => {
            select.classList.toggle('has-override', select.value !== 'default');
            updateAdminSortSummary();
        });

        row.appendChild(nameDiv);
        row.appendChild(select);
        frag.appendChild(row);
    });
    cont.appendChild(frag);
    updateAdminSortSummary();
};

const populateAdminSortTab = () => {
    const cfg = state.appSettings.sortConfig || DEFAULT_SETTINGS.sortConfig;
    const radio = document.querySelector(`input[name="adminSortMode"][value="${cfg.mode}"]`)
        || document.querySelector('input[name="adminSortMode"][value="newest"]');
    if (radio) radio.checked = true;

    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    setVal('adminHybridType', cfg.hybridType || 'count');
    setVal('adminHybridCount', cfg.hybridCount || 10);
    setVal('adminHybridDays', cfg.hybridDays || 7);
    setVal('adminGroupBy', cfg.groupBy || 'month');
    const showHeadersEl = document.getElementById('adminShowGroupHeaders');
    if (showHeadersEl) showHeadersEl.checked = cfg.showGroupHeaders !== false;

    renderAdminCategoryOverrides();
    updateSortOptionVisuals();
};

export const resetCategorySortOverrides = () => {
    document.querySelectorAll('#adminCategoryOverridesList select').forEach(sel => {
        sel.value = 'default';
        sel.classList.remove('has-override');
    });
    updateAdminSortSummary();
};

export const saveAdminSortSettings = async () => {
    if (!auth.currentUser) return;
    const btn = document.getElementById('saveSortSettingsBtn');
    const mode = document.querySelector('input[name="adminSortMode"]:checked')?.value || 'newest';
    const hybridType = document.getElementById('adminHybridType')?.value || 'count';
    const hybridCount = Math.max(1, Math.min(200, Number(document.getElementById('adminHybridCount')?.value) || 10));
    const hybridDays = Math.max(1, Math.min(365, Number(document.getElementById('adminHybridDays')?.value) || 7));
    const groupBy = document.getElementById('adminGroupBy')?.value === 'year' ? 'year' : 'month';
    const showGroupHeaders = Boolean(document.getElementById('adminShowGroupHeaders')?.checked);

    const categoryOverrides = {};
    document.querySelectorAll('#adminCategoryOverridesList select').forEach(sel => {
        if (sel.value && sel.value !== 'default') categoryOverrides[sel.dataset.catName] = sel.value;
    });

    const sortConfig = { mode, hybridType, hybridCount, hybridDays, groupBy, showGroupHeaders, categoryOverrides };

    btn.disabled = true;
    try {
        await setDoc(doc(db, "settings", "general"), { sortConfig }, { merge: true });
        showToast('Genel sıralama düzeni tüm ziyaretçiler için kaydedildi!');
    } catch (err) {
        console.error(err);
        showToast('Sıralama ayarları kaydedilemedi. Yetkinizi kontrol edin.', true);
    } finally {
        btn.disabled = false;
    }
};

const getSelectedWelcomeBgCategoriesFromUI = () =>
    Array.from(document.querySelectorAll('#adminWelcomeCatChips .bg-cat-chip.active'))
        .map(btn => btn.dataset.catName)
        .filter(Boolean);

const updateWelcomeBgUIState = () => {
    const mode = document.querySelector('input[name="adminWelcomeBgMode"]:checked')?.value || 'all';
    document.querySelectorAll('#adminWelcomeBgModeGroup .bg-mode-pill').forEach(pill => {
        pill.classList.toggle('selected', pill.dataset.bgMode === mode);
    });
    const wrap = document.getElementById('adminWelcomeCategoriesWrap');
    if (wrap) wrap.style.display = mode === 'categories' ? 'block' : 'none';

    const selectedCats = getSelectedWelcomeBgCategoriesFromUI();
    const strictImgs = collectArchiveImages(mode, selectedCats, false);
    const countEl = document.getElementById('adminWelcomeImgCount');
    if (countEl) {
        if (mode === 'categories' && selectedCats.length > 0 && strictImgs.length === 0) {
            const fallbackImgs = collectArchiveImages('all', [], true);
            countEl.innerText = `Seçimde görsel yok · Tüm arşiv (${fallbackImgs.length}) kullanılır`;
        } else if (mode === 'categories' && selectedCats.length === 0) {
            const fallbackImgs = collectArchiveImages('all', [], true);
            countEl.innerText = `Kategori seçilmedi · Tüm arşiv (${fallbackImgs.length})`;
        } else {
            countEl.innerText = `${strictImgs.length} aktif görsel`;
        }
    }
};

const renderWelcomeBgCategoryChips = () => {
    const cont = document.getElementById('adminWelcomeCatChips');
    if (!cont) return;
    if (state.categoryTree.length === 0) {
        cont.innerHTML = `<span class="admin-hint">Henüz kategori yok.</span>`;
        return;
    }
    const savedSet = new Set(state.appSettings.welcomeBgCategories || []);
    cont.innerHTML = '';
    const frag = document.createDocumentFragment();
    state.categoryTree.forEach(cat => {
        const imgCount = collectArchiveImages('categories', [cat.name], false).length;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `bg-cat-chip${savedSet.has(cat.name) ? ' active' : ''}`;
        btn.dataset.catName = cat.name;
        btn.innerHTML = `<i class="fa-solid ${savedSet.has(cat.name) ? 'fa-circle-check' : 'fa-folder'}"></i><span>${escapeHtml(cat.name)}</span><span class="chip-count">(${imgCount})</span>`;
        btn.addEventListener('click', () => {
            const nowActive = btn.classList.toggle('active');
            const icon = btn.querySelector('i');
            if (icon) icon.className = `fa-solid ${nowActive ? 'fa-circle-check' : 'fa-folder'}`;
            updateWelcomeBgUIState();
        });
        frag.appendChild(btn);
    });
    cont.appendChild(frag);
    updateWelcomeBgUIState();
};

const updateViewChoiceVisuals = () => {
    const chosen = document.querySelector('input[name="adminDefaultView"]:checked')?.value || 'grid';
    document.querySelectorAll('#adminDefaultViewGroup .view-choice-card').forEach(card => {
        const input = card.querySelector('input');
        card.classList.toggle('selected', input?.value === chosen);
    });
    const newBadgeChecked = Boolean(document.getElementById('adminShowNewBadge')?.checked);
    const daysWrap = document.getElementById('adminNewBadgeDaysWrap');
    if (daysWrap) daysWrap.style.display = newBadgeChecked ? 'flex' : 'none';
};

const populateAdminAppearanceTab = () => {
    const viewRadio = document.querySelector(`input[name="adminDefaultView"][value="${state.appSettings.defaultView}"]`)
        || document.querySelector('input[name="adminDefaultView"][value="grid"]');
    if (viewRadio) viewRadio.checked = true;

    document.getElementById('adminShowCategoryTag').checked = Boolean(state.appSettings.showCategoryTag);
    document.getElementById('adminShowNewBadge').checked = Boolean(state.appSettings.showNewBadge);
    document.getElementById('adminNewBadgeDays').value = state.appSettings.newBadgeDays || 7;
    document.getElementById('adminSiteTitle').value = state.appSettings.siteTitle || DEFAULT_SETTINGS.siteTitle;
    document.getElementById('adminFooterText').value = state.appSettings.footerText || DEFAULT_SETTINGS.footerText;
    document.getElementById('adminAnnouncementEnabled').checked = Boolean(state.appSettings.announcementEnabled);
    document.getElementById('adminAnnouncementText').value = state.appSettings.announcementText || '';

    const bgMode = state.appSettings.welcomeBgMode === 'categories' ? 'categories' : 'all';
    const bgRadio = document.querySelector(`input[name="adminWelcomeBgMode"][value="${bgMode}"]`);
    if (bgRadio) bgRadio.checked = true;
    renderWelcomeBgCategoryChips();

    updateViewChoiceVisuals();
    updateAdminLogoPreview();
};

export const saveWelcomeBgSettings = async () => {
    if (!auth.currentUser) return;
    const btn = document.getElementById('updateWelcomeBgBtn');
    const welcomeBgMode = document.querySelector('input[name="adminWelcomeBgMode"]:checked')?.value === 'categories' ? 'categories' : 'all';
    const welcomeBgCategories = getSelectedWelcomeBgCategoriesFromUI();
    if (welcomeBgMode === 'categories' && welcomeBgCategories.length === 0) {
        showToast('Lütfen en az bir kategori seçin veya "Tüm Arşiv" seçeneğini kullanın.', true);
        return;
    }
    const welcomeBgSeed = Date.now();
    if (btn) btn.disabled = true;
    try {
        await setDoc(doc(db, "settings", "general"), {
            welcomeBgMode,
            welcomeBgCategories,
            welcomeBgSeed
        }, { merge: true });
        const count = collectArchiveImages(welcomeBgMode, welcomeBgCategories, true).length;
        showToast(`Karşılama arka planı güncellendi (${count} görsel).`);
    } catch (err) {
        console.error(err);
        showToast('Arka plan ayarları güncellenemedi.', true);
    } finally {
        if (btn) btn.disabled = false;
    }
};

export const saveAdminAppearanceSettings = async () => {
    if (!auth.currentUser) return;
    const btn = document.getElementById('saveAppearanceBtn');
    const welcomeBgMode = document.querySelector('input[name="adminWelcomeBgMode"]:checked')?.value === 'categories' ? 'categories' : 'all';
    const welcomeBgCategories = getSelectedWelcomeBgCategoriesFromUI();
    const payload = {
        defaultView: document.querySelector('input[name="adminDefaultView"]:checked')?.value || 'grid',
        showCategoryTag: Boolean(document.getElementById('adminShowCategoryTag').checked),
        showNewBadge: Boolean(document.getElementById('adminShowNewBadge').checked),
        newBadgeDays: Math.max(1, Math.min(365, Number(document.getElementById('adminNewBadgeDays').value) || 7)),
        siteTitle: document.getElementById('adminSiteTitle').value.trim() || DEFAULT_SETTINGS.siteTitle,
        footerText: document.getElementById('adminFooterText').value.trim() || DEFAULT_SETTINGS.footerText,
        announcementEnabled: Boolean(document.getElementById('adminAnnouncementEnabled').checked),
        announcementText: document.getElementById('adminAnnouncementText').value.trim(),
        welcomeBgMode: (welcomeBgMode === 'categories' && welcomeBgCategories.length === 0) ? 'all' : welcomeBgMode,
        welcomeBgCategories
    };

    btn.disabled = true;
    try {
        state.userChoseView = false;
        try { sessionStorage.removeItem('kbd_view'); } catch {}
        await setDoc(doc(db, "settings", "general"), payload, { merge: true });
        showToast('Görünüm ve marka ayarları kaydedildi!');
    } catch (err) {
        console.error(err);
        showToast('Ayarlar kaydedilirken hata oluştu.', true);
    } finally {
        btn.disabled = false;
    }
};

// --- ARŞİV SAĞLIĞI ---
const computeHealthIssues = () => {
    const validCatNames = new Set(state.categoryTree.map(c => c.name));
    const orphaned = [];
    const noImage = [];
    const noDesc = [];
    const titleCounts = new Map();

    state.allItems.forEach(item => {
        if (!item.category || !validCatNames.has(item.category)) orphaned.push(item);
        const hasImg = (Array.isArray(item.images) && item.images.length > 0) || Boolean(item.imageUrl);
        if (!hasImg) noImage.push(item);
        if (!item.description || !item.description.trim()) noDesc.push(item);
        const normTitle = (item.title || '').toLocaleLowerCase('tr-TR').trim();
        if (normTitle) titleCounts.set(normTitle, (titleCounts.get(normTitle) || 0) + 1);
    });

    const duplicates = state.allItems.filter(item => {
        const normTitle = (item.title || '').toLocaleLowerCase('tr-TR').trim();
        return normTitle && (titleCounts.get(normTitle) || 0) > 1;
    });

    return { orphaned, noImage, noDesc, duplicates };
};

export const quickReassignCategory = async (itemId, selectEl) => {
    if (!auth.currentUser) return;
    const newCat = selectEl.value;
    if (!newCat) return;
    try {
        await updateDoc(doc(db, "arsiv", itemId), { category: newCat, subCategory: '', subSubCategory: '' });
        showToast(`Eser "${newCat}" kategorisine taşındı.`);
    } catch (err) {
        console.error(err);
        showToast('Kategori atanamadı.', true);
    }
};

const renderAdminHealthList = () => {
    const listEl = document.getElementById('adminHealthResults');
    if (!listEl) return;
    const issues = computeHealthIssues();

    document.getElementById('hCountOrphaned').innerText = issues.orphaned.length;
    document.getElementById('hCountNoImage').innerText = issues.noImage.length;
    document.getElementById('hCountNoDesc').innerText = issues.noDesc.length;
    document.getElementById('hCountDuplicates').innerText = issues.duplicates.length;

    const map = {
        orphaned: issues.orphaned,
        'no-image': issues.noImage,
        'no-desc': issues.noDesc,
        duplicates: issues.duplicates
    };
    const items = map[state.currentHealthFilter] || [];

    if (items.length === 0) {
        listEl.innerHTML = `<div class="health-empty"><i class="fa-solid fa-circle-check"></i> Bu kategoride sorunlu kayıt bulunmuyor!</div>`;
        return;
    }

    listEl.innerHTML = '';
    const frag = document.createDocumentFragment();
    items.forEach(item => {
        const row = document.createElement('div');
        row.className = 'health-item-row';

        const info = document.createElement('div');
        info.className = 'health-item-info';
        const ts = getItemCreatedTime(item);
        const dateStr = ts ? trShortDateFormatter.format(new Date(ts)) : 'Tarihsiz';
        info.innerHTML = `
            <div class="health-item-title">${escapeHtml(item.title || 'İsimsiz Eser')}</div>
            <div class="health-item-meta">${escapeHtml(item.category || 'Kategorisiz')} · ${escapeHtml(dateStr)}</div>
        `;

        const actions = document.createElement('div');
        actions.className = 'health-item-actions';

        if (state.currentHealthFilter === 'orphaned' && state.categoryTree.length > 0) {
            const sel = document.createElement('select');
            sel.className = 'cat-override-select';
            sel.style.width = '155px';
            sel.innerHTML = `<option value="">Kategori seç...</option>` + state.categoryTree.map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join('');
            const assignBtn = document.createElement('button');
            assignBtn.type = 'button';
            assignBtn.className = 'admin-secondary-btn';
            assignBtn.style.padding = '6px 10px';
            assignBtn.innerText = 'Ata';
            assignBtn.addEventListener('click', () => quickReassignCategory(item.id, sel));
            actions.appendChild(sel);
            actions.appendChild(assignBtn);
        }

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'admin-secondary-btn';
        editBtn.style.padding = '6px 11px';
        editBtn.innerHTML = '<i class="fa-solid fa-pen"></i> Düzenle';
        editBtn.addEventListener('click', () => editItemById(item.id));
        actions.appendChild(editBtn);

        row.appendChild(info);
        row.appendChild(actions);
        frag.appendChild(row);
    });
    listEl.appendChild(frag);
};

export const setHealthFilter = (filter) => {
    state.currentHealthFilter = filter;
    document.querySelectorAll('#adminHealthFilters .health-pill').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.filter === filter);
    });
    renderAdminHealthList();
};

const renderAdminHealthTab = () => {
    const kpiGrid = document.getElementById('adminKpiGrid');
    const barsEl = document.getElementById('adminCategoryStatsBars');
    if (!kpiGrid || !barsEl) return;

    const totalImages = state.allItems.reduce((sum, item) => {
        if (Array.isArray(item.images) && item.images.length > 0) return sum + item.images.length;
        return sum + (item.imageUrl ? 1 : 0);
    }, 0);

    const newestItem = state.allItems.slice().sort((a, b) => getItemCreatedTime(b) - getItemCreatedTime(a))[0];
    const newestTitle = newestItem ? newestItem.title : '-';
    const newestDate = newestItem && getItemCreatedTime(newestItem)
        ? trShortDateFormatter.format(new Date(getItemCreatedTime(newestItem)))
        : '';

    const subCount = state.categoryTree.reduce((sum, c) => sum + (c.sub?.length || 0), 0);

    kpiGrid.innerHTML = `
        <div class="admin-kpi-card">
            <div class="admin-kpi-label">Toplam Eser</div>
            <div class="admin-kpi-val">${state.allItems.length}</div>
            <div class="admin-kpi-sub">Arşivdeki tüm kayıtlar</div>
        </div>
        <div class="admin-kpi-card">
            <div class="admin-kpi-label">Kategoriler</div>
            <div class="admin-kpi-val">${state.categoryTree.length}</div>
            <div class="admin-kpi-sub">${subCount} alt kategori</div>
        </div>
        <div class="admin-kpi-card">
            <div class="admin-kpi-label">Toplam Görsel</div>
            <div class="admin-kpi-val">${totalImages}</div>
            <div class="admin-kpi-sub">Cloudinary &amp; kapaklar</div>
        </div>
        <div class="admin-kpi-card">
            <div class="admin-kpi-label">Son Eklenen</div>
            <div class="admin-kpi-val" style="font-size:17px; padding-top:4px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${escapeHtml(newestTitle)}">${escapeHtml(newestTitle)}</div>
            <div class="admin-kpi-sub">${escapeHtml(newestDate || 'Kayıt yok')}</div>
        </div>
    `;

    const counts = new Map();
    state.allItems.forEach(i => {
        const key = i.category || 'Kategorisiz';
        counts.set(key, (counts.get(key) || 0) + 1);
    });
    const rows = state.categoryTree.map(c => ({ name: c.name, count: counts.get(c.name) || 0 }));
    const known = new Set(state.categoryTree.map(c => c.name));
    let otherCount = 0;
    counts.forEach((cnt, name) => { if (!known.has(name)) otherCount += cnt; });
    if (otherCount > 0) rows.push({ name: 'Diğer / Boşa Düşmüş', count: otherCount });

    const maxCount = Math.max(1, ...rows.map(r => r.count));
    barsEl.innerHTML = rows.length === 0
        ? `<div class="admin-hint">Henüz kategori bulunmuyor.</div>`
        : rows.map(r => `
            <div class="admin-bar-row">
                <div class="admin-bar-meta"><span>${escapeHtml(r.name)}</span><span>${r.count}</span></div>
                <div class="admin-bar-track"><div class="admin-bar-fill" style="width:${Math.round((r.count / maxCount) * 100)}%"></div></div>
            </div>`).join('');

    renderAdminHealthList();
};

export const renderAdminTemplates = () => {
    const el = document.getElementById('adminTemplatesList');
    if (!el) return;
    if (state.savedTemplates.length === 0) {
        el.innerHTML = `<div class="admin-hint">Henüz kayıtlı özel şablonunuz yok. "+ EKLE" penceresindeki Özel Kanva sekmesinden oluşturabilirsiniz.</div>`;
        return;
    }
    const modNames = { images: 'Görseller', cast: 'Kişi/Kadro', desc: 'Açıklama', custom: 'Özel Veri' };
    el.innerHTML = '';
    state.savedTemplates.forEach(t => {
        const row = document.createElement('div');
        row.className = 'admin-template-row';
        const tags = (t.activeMods || []).map(m => `<span class="admin-mini-tag">${escapeHtml(modNames[m] || m)}</span>`).join('');
        const fieldCount = (t.fields || []).length;
        row.innerHTML = `
            <div>
                <div class="switch-title">${escapeHtml(t.name)}</div>
                <div class="admin-template-tags">${tags}<span class="admin-mini-tag">${fieldCount} özel alan</span></div>
            </div>
        `;
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'admin-danger-btn';
        delBtn.style.padding = '6px 11px';
        delBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i> Sil';
        delBtn.addEventListener('click', () => delTemplate(t.id));
        row.appendChild(delBtn);
        el.appendChild(row);
    });
};

const renderAdminStructureTab = () => {
    const el = document.getElementById('adminCatTreeSummary');
    if (el) {
        if (state.categoryTree.length === 0) {
            el.innerHTML = `<div class="admin-hint">Henüz kategori eklenmemiş.</div>`;
        } else {
            el.innerHTML = state.categoryTree.map(c => {
                const count = state.allItems.filter(i => i.category === c.name).length;
                const subs = (c.sub || []).length;
                return `
                    <div class="admin-template-row">
                        <div class="switch-title"><i class="fa-solid fa-folder" style="color:var(--accent-color); margin-right:8px;"></i>${escapeHtml(c.name)}</div>
                        <div class="admin-template-tags" style="margin-top:0;">
                            <span class="admin-mini-tag">${subs} alt kategori</span>
                            <span class="admin-mini-tag">${count} eser</span>
                        </div>
                    </div>`;
            }).join('');
        }
    }
    renderAdminTemplates();
};

export const openCatManagerFromAdmin = () => {
    if (!auth.currentUser) return;
    document.getElementById('adminModal')?.classList.remove('show');
    openCatManager();
};

export const exportArchiveBackup = () => {
    if (!auth.currentUser) return;
    const backup = {
        exportedAt: new Date().toISOString(),
        exportedBy: auth.currentUser.email || '',
        project: 'koleksiyoncubirdeli',
        version: 2,
        stats: {
            totalItems: state.allItems.length,
            totalCategories: state.categoryTree.length,
            totalTemplates: state.savedTemplates.length
        },
        settings: state.appSettings,
        categories: state.categoryTree,
        templates: state.savedTemplates,
        items: state.allItems
    };
    const jsonStr = JSON.stringify(backup, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `koleksiyoncubirdeli-yedek-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Tam arşiv yedeği indirildi (${state.allItems.length} eser).`);
};

export const refreshAdminDynamicViews = () => {
    renderAdminCategoryOverrides();
    renderWelcomeBgCategoryChips();
    renderAdminHealthTab();
    renderAdminStructureTab();
};

export const switchAdminTab = (tabName) => {
    document.querySelectorAll('.admin-tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.adminTab === tabName);
    });
    document.querySelectorAll('.admin-tab-panel').forEach(panel => {
        panel.classList.toggle('active', panel.id === `admin-tab-${tabName}`);
    });
    if (tabName === 'health') renderAdminHealthTab();
    if (tabName === 'structure') renderAdminStructureTab();
    if (tabName === 'appearance') updateAdminLogoPreview();
};

export const openAdminPanel = (initialTab = 'sort') => {
    if (!auth.currentUser) return;
    document.getElementById('sidebar')?.classList.remove('mobile-open');
    document.querySelectorAll('.modal').forEach(m => m.classList.remove('show'));
    document.getElementById('detailPanel')?.classList.remove('open');

    populateAdminSortTab();
    populateAdminAppearanceTab();
    refreshAdminDynamicViews();

    switchAdminTab(initialTab);
    document.getElementById('adminModal').classList.add('show');
    document.getElementById('globalOverlay').classList.add('show');
};

export const initAdminPanelListeners = () => {
    document.querySelectorAll('input[name="adminSortMode"]').forEach(r => r.addEventListener('change', updateSortOptionVisuals));
    document.getElementById('adminHybridType')?.addEventListener('change', updateSortOptionVisuals);
    document.getElementById('adminHybridCount')?.addEventListener('input', updateAdminSortSummary);
    document.getElementById('adminHybridDays')?.addEventListener('input', updateAdminSortSummary);
    document.getElementById('adminGroupBy')?.addEventListener('change', updateAdminSortSummary);
    document.querySelectorAll('input[name="adminDefaultView"]').forEach(r => r.addEventListener('change', updateViewChoiceVisuals));
    document.getElementById('adminShowNewBadge')?.addEventListener('change', updateViewChoiceVisuals);
    document.querySelectorAll('input[name="adminWelcomeBgMode"]').forEach(r => r.addEventListener('change', updateWelcomeBgUIState));
};
