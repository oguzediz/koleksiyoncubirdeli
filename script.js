import { firebaseConfig, CLOUDINARY_URL, CLOUDINARY_PRESET } from './config.js';
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-app.js";
import {
    getFirestore, collection, addDoc, onSnapshot, query, orderBy,
    doc, setDoc, updateDoc, deleteDoc, writeBatch
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);

// --- VARSAYILAN GENEL AYARLAR ---
const DEFAULT_SETTINGS = {
    logoUrl: '',
    defaultView: 'grid', // 'grid' | 'list' | 'masonry'
    siteTitle: 'Koleksiyoncubirdeli - Oğuz Ediz',
    footerText: 'koleksiyoncubirdeli',
    announcementEnabled: false,
    announcementText: '',
    showNewBadge: false,
    newBadgeDays: 7,
    showCategoryTag: false,
    showItemCount: true,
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

const SORT_MODE_LABELS = {
    newest: 'Son Eklenenler Önce',
    oldest: 'İlk Eklenenler Önce',
    az: 'Alfabetik (A → Z)',
    za: 'Ters Alfabetik (Z → A)',
    hybrid_recent_az: 'Karma (Yeni Üstte + A → Z)',
    hybrid_grouped_az: 'Karma (Tarih Grubu + A → Z)'
};

let allItems = [];
let categoryTree = [];
let appSettings = structuredClone(DEFAULT_SETTINGS);
let savedTemplates = [];

let currentMain = 'Tümü';
let currentSub = null;
let currentSubSub = null;
let viewMode = 'grid';
let userChoseView = false;
let activeId = null;
let currentHealthFilter = 'orphaned';

let currentCastArray = [];
let currentImagesArray = [];
let pendingImageFiles = [];
let activePreviewObjectUrls = [];

let sidebarSortables = [];
let sortablePromise = null;
let emojiModulePromise = null;

// --- YARDIMCI ARAÇLAR (GÜVENLİK, TÜRKÇE SIRALAMA, TOAST) ---
const trCollator = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' });
const trMonthFormatter = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric' });
const trShortDateFormatter = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' });

const escapeHtml = (str) => String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const isSafeUrl = (url) => {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    return /^(https?:\/\/|blob:|\/|\.)/i.test(trimmed);
};

const safeUrl = (url) => (isSafeUrl(url) ? url.trim() : '');

const getItemCreatedTime = (item) => Number(item?.createdAt || item?.timestamp || 0);

const debounce = (fn, delay = 160) => {
    let timer;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), delay);
    };
};

const showToast = (message, isError = false) => {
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

const mergeSettings = (raw = {}) => {
    const rawSort = raw.sortConfig || {};
    return {
        ...DEFAULT_SETTINGS,
        ...raw,
        newBadgeDays: Math.max(1, Number(raw.newBadgeDays ?? DEFAULT_SETTINGS.newBadgeDays) || 7),
        sortConfig: {
            ...DEFAULT_SETTINGS.sortConfig,
            ...rawSort,
            hybridCount: Math.max(1, Number(rawSort.hybridCount ?? DEFAULT_SETTINGS.sortConfig.hybridCount) || 10),
            hybridDays: Math.max(1, Number(rawSort.hybridDays ?? DEFAULT_SETTINGS.sortConfig.hybridDays) || 7),
            categoryOverrides: { ...(rawSort.categoryOverrides || {}) }
        }
    };
};

// --- GÖRSEL OPTİMİZASYONU (Cloudinary) ---
const isCloudinaryUrl = (url) => typeof url === 'string' && url.includes('/upload/');
const cld = (url, transform) => {
    if (!isCloudinaryUrl(url)) return safeUrl(url);
    return safeUrl(url).replace('/upload/', `/upload/${transform}/`);
};
const cldThumb = (url) => cld(url, 'w_500,h_500,c_limit,q_auto,f_auto');
const cldBlur  = (url) => cld(url, 'w_40,q_auto,f_auto,e_blur:400');
const cldFull  = (url) => cld(url, 'w_1200,q_auto,f_auto');
const cldMini  = (url) => cld(url, 'w_100,h_100,c_fill,q_auto,f_auto');

// --- LAZY YÜKLEMELER (SADECE ADMİN İÇİN) ---
const ensureSortable = () => {
    if (window.Sortable) return Promise.resolve(window.Sortable);
    if (!sortablePromise) {
        sortablePromise = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'https://cdn.jsdelivr.net/npm/sortablejs@1.15.6/Sortable.min.js';
            s.async = true;
            s.onload = () => resolve(window.Sortable);
            s.onerror = () => { sortablePromise = null; reject(new Error('SortableJS yüklenemedi')); };
            document.head.appendChild(s);
        });
    }
    return sortablePromise;
};

const ensureEmojiPicker = async () => {
    if (!emojiModulePromise) {
        emojiModulePromise = import('./emoji-picker.js').then((mod) => {
            mod.initEmojiPicker();
            return mod;
        });
    }
    return emojiModulePromise;
};

const destroySidebarSortables = () => {
    sidebarSortables.forEach(inst => { try { inst.destroy(); } catch {} });
    sidebarSortables = [];
};

const destroyNetflixSortable = () => {
    if (window.netflixSortable) {
        try { window.netflixSortable.destroy(); } catch {}
        window.netflixSortable = null;
    }
};

// --- AUTHENTICATION ---
onAuthStateChanged(auth, async (user) => {
    const isAdmin = Boolean(user);
    document.body.classList.toggle('is-admin', isAdmin);

    const loginBtn = document.getElementById('loginBtn');
    const logoutBtn = document.getElementById('logoutBtn');
    const userInfo = document.getElementById('userInfo');
    const logoContainer = document.getElementById('brandLogoContainer');
    const sessionEmail = document.getElementById('adminSessionEmail');

    if (isAdmin) {
        if (loginBtn) loginBtn.style.display = 'none';
        if (logoutBtn) logoutBtn.style.display = 'inline-flex';
        if (userInfo) userInfo.innerText = user.email || '';
        if (sessionEmail) sessionEmail.innerText = user.email || '';
        if (logoContainer) logoContainer.title = 'Admin Paneli: Logo Ayarları';

        try {
            await ensureSortable();
            attachSidebarSortable();
            if (viewMode === 'list') attachNetflixSortable();
        } catch (err) {
            console.warn('SortableJS yüklenirken hata:', err);
        }
    } else {
        if (loginBtn) loginBtn.style.display = 'inline-flex';
        if (logoutBtn) logoutBtn.style.display = 'none';
        if (userInfo) userInfo.innerText = '';
        if (sessionEmail) sessionEmail.innerText = '-';
        if (logoContainer) logoContainer.removeAttribute('title');

        destroySidebarSortables();
        destroyNetflixSortable();

        // Çıkış yapıldığında açık admin modallarını kapat
        ['adminModal', 'addModal', 'catModal', 'editCatModal'].forEach(mid => {
            document.getElementById(mid)?.classList.remove('show');
        });
        if (!document.getElementById('detailPanel')?.classList.contains('open')) {
            document.getElementById('globalOverlay')?.classList.remove('show');
        }
    }
});

window.openLoginModal = () => {
    document.getElementById('loginModal').classList.add('show');
    document.getElementById('globalOverlay').classList.add('show');
};

window.loginUser = async () => {
    const email = document.getElementById('loginEmail').value.trim();
    const pass = document.getElementById('loginPassword').value;
    const errorDiv = document.getElementById('loginError');
    errorDiv.style.display = 'none';
    try {
        await signInWithEmailAndPassword(auth, email, pass);
        window.closeAll();
        showToast('Yönetici oturumu açıldı.');
    } catch {
        errorDiv.innerText = "Hatalı e-posta veya şifre.";
        errorDiv.style.display = 'block';
    }
};

window.logoutUser = async () => {
    await signOut(auth);
    window.closeAll();
    showToast('Oturum kapatıldı.');
};

// --- CLOUDINARY YÜKLEME ---
const uploadImageToCloud = async (file) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("upload_preset", CLOUDINARY_PRESET);
    const res = await fetch(CLOUDINARY_URL, { method: "POST", body: fd });
    if (!res.ok) {
        throw new Error(`Görsel yüklenemedi (HTTP ${res.status})`);
    }
    const json = await res.json();
    if (!json.secure_url) {
        throw new Error(json.error?.message || 'Cloudinary geçerli bir görsel bağlantısı döndürmedi.');
    }
    return json.secure_url;
};

// --- GENEL AYARLAR & LOGO UYGULAMA ---
const applyGeneralSettings = () => {
    // 1. Logo
    const placeholder = document.getElementById('logoPlaceholder');
    const logoImg = document.getElementById('brandLogoImg');
    if (appSettings.logoUrl && isSafeUrl(appSettings.logoUrl)) {
        if (placeholder) placeholder.style.display = 'none';
        if (logoImg) {
            logoImg.src = appSettings.logoUrl;
            logoImg.style.display = 'block';
        }
    } else {
        if (placeholder) {
            placeholder.innerHTML = `<i class="fa-solid fa-image"></i> <span class="cat-text-name">${escapeHtml(appSettings.footerText || 'Koleksiyon')}</span>`;
            placeholder.style.display = 'block';
        }
        if (logoImg) {
            logoImg.style.display = 'none';
            logoImg.src = '';
        }
    }

    // 2. Site başlığı & sol alt imza
    document.title = appSettings.siteTitle || DEFAULT_SETTINGS.siteTitle;
    const footerEl = document.getElementById('sidebarFooterText');
    if (footerEl) footerEl.innerText = appSettings.footerText || DEFAULT_SETTINGS.footerText;

    // 3. Duyuru bandı
    const banner = document.getElementById('announcementBanner');
    const bannerText = document.getElementById('announcementTextDisplay');
    if (banner && bannerText) {
        if (appSettings.announcementEnabled && appSettings.announcementText?.trim()) {
            bannerText.innerText = appSettings.announcementText.trim();
            banner.style.display = 'flex';
        } else {
            banner.style.display = 'none';
        }
    }

    // 4. Varsayılan açılış görünümü (ziyaretçi bu oturumda manuel değiştirmediyse uygula)
    if (!userChoseView && ['grid', 'list', 'masonry'].includes(appSettings.defaultView)) {
        viewMode = appSettings.defaultView;
        document.querySelectorAll('.view-switch-btn').forEach(b => b.classList.remove('active'));
        document.getElementById(`v-${viewMode}`)?.classList.add('active');
    }

    // 5. Kart rozetlerini / sıralamayı canlı güncelle
    syncGalleryNodes();
    window.renderGallery();

    // 6. Admin Paneli açıksa logo önizlemesini güncelle
    if (document.getElementById('adminModal')?.classList.contains('show')) {
        updateAdminLogoPreview();
    }
};

window.handleLogoClick = () => {
    if (!auth.currentUser) return;
    window.openAdminPanel('appearance');
};

window.uploadLogo = async (e) => {
    if (!auth.currentUser) return;
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;

    const p = document.getElementById('logoPlaceholder');
    const i = document.getElementById('brandLogoImg');
    if (p) { p.style.display = 'block'; p.innerText = 'Yükleniyor...'; }
    if (i) i.style.display = 'none';

    try {
        const uploadedUrl = await uploadImageToCloud(file);
        appSettings.logoUrl = uploadedUrl;
        await setDoc(doc(db, "settings", "general"), { logoUrl: uploadedUrl }, { merge: true });
        applyGeneralSettings();
        showToast('Site logosu güncellendi.');
    } catch (err) {
        console.error(err);
        applyGeneralSettings();
        showToast('Logo yüklenirken hata oluştu. Yetkinizi kontrol edin.', true);
    }
};

window.removeSiteLogo = async () => {
    if (!auth.currentUser) return;
    if (!appSettings.logoUrl) return;
    if (!confirm('Site logosunu kaldırmak istediğinize emin misiniz?')) return;
    try {
        appSettings.logoUrl = '';
        await setDoc(doc(db, "settings", "general"), { logoUrl: '' }, { merge: true });
        applyGeneralSettings();
        showToast('Logo kaldırıldı.');
    } catch (err) {
        console.error(err);
        showToast('Logo kaldırılırken hata oluştu.', true);
    }
};

// --- SİSTEM VERİLERİNİ CANLI DİNLEME ---
const subscribeSystemData = () => {
    onSnapshot(doc(db, "settings", "general"), (snap) => {
        appSettings = mergeSettings(snap.exists() ? snap.data() : {});
        applyGeneralSettings();
    }, (err) => {
        console.error('Genel ayarlar okunamadı:', err);
    });

    onSnapshot(doc(db, "settings", "categories"), (snap) => {
        categoryTree = snap.exists() ? (snap.data().tree || []) : [];
        renderSidebar();
        updateInCatSelect();
        if (document.getElementById('catModal')?.classList.contains('show')) renderCatMan();
        if (document.getElementById('adminModal')?.classList.contains('show')) refreshAdminDynamicViews();
        if (viewMode === 'list') window.renderGallery();
    }, (err) => {
        console.error('Kategoriler okunamadı:', err);
    });

    onSnapshot(doc(db, "settings", "templates"), (snap) => {
        savedTemplates = snap.exists() ? (snap.data().list || []) : [];
        renderTemplateTabs();
        if (document.getElementById('adminModal')?.classList.contains('show')) renderAdminTemplates();
    }, (err) => {
        console.error('Şablonlar okunamadı:', err);
    });
};

// --- SİDEBAR RENDER (XSS GÜVENLİ & DELEGATED EVENTS) ---
const findCategoryPathByIds = (mId, sId = null, ssId = null) => {
    const main = categoryTree.find(c => c.id === mId);
    if (!main) return null;
    const sub = sId ? (main.sub || []).find(s => s.id === sId) : null;
    const subSub = (sub && ssId) ? (sub.sub || []).find(ss => ss.id === ssId) : null;
    return { main, sub, subSub };
};

const attachSidebarSortable = () => {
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
                const item = categoryTree.splice(evt.oldIndex, 1)[0];
                categoryTree.splice(evt.newIndex, 0, item);
                await saveTreeSilent();
            }
        })
    );

    cont.querySelectorAll('.sub-category-list').forEach(list => {
        sidebarSortables.push(
            window.Sortable.create(list, {
                handle: '.sub-drag-handle',
                animation: 150,
                draggable: '.sub-item-container',
                onEnd: async (evt) => {
                    const parentId = list.getAttribute('data-parent-id');
                    const p = categoryTree.find(c => c.id === parentId);
                    if (!p || !Array.isArray(p.sub)) return;
                    // flyout-header ilk çocuk olduğundan DOM sırasından gerçek data-id sırasını oku
                    const orderedIds = Array.from(list.querySelectorAll(':scope > .sub-item-container'))
                        .map(el => el.getAttribute('data-id'));
                    const subMap = new Map(p.sub.map(s => [s.id, s]));
                    p.sub = orderedIds.map(id => subMap.get(id)).filter(Boolean);
                    await saveTreeSilent();
                }
            })
        );
    });
};

const renderSidebar = () => {
    const cont = document.getElementById('dynamicCategories');
    if (!cont) return;
    cont.innerHTML = '';

    const frag = document.createDocumentFragment();
    categoryTree.forEach(cat => {
        const wrap = document.createElement('div');
        wrap.className = 'cat-wrapper';
        wrap.setAttribute('data-id', cat.id);

        const safeName = escapeHtml(cat.name);
        const safeId = escapeHtml(cat.id);
        const iconHtml = isSafeUrl(cat.iconUrl)
            ? `<img src="${escapeHtml(safeUrl(cat.iconUrl))}" class="cat-icon-img" alt="">`
            : `<i class="fa-solid fa-folder"></i>`;

        wrap.innerHTML = `
            <div class="category-btn" id="cbtn-${safeId}">
                <i class="fa-solid fa-ellipsis-vertical drag-handle"></i>
                <span class="cat-name-click" data-action="select-main" data-mid="${safeId}">${iconHtml} <span class="cat-text-name">${safeName}</span></span>
                ${cat.sub && cat.sub.length > 0 ? `<div class="toggle-sub" id="toggle-${safeId}" data-action="toggle-sub" data-list-id="slist-${safeId}" data-icon-id="toggle-${safeId}"><i class="fa-solid fa-chevron-down"></i></div>` : ''}
            </div>
            <div class="sub-category-list" id="slist-${safeId}" data-parent-id="${safeId}">
                <div class="flyout-header">${iconHtml} <span>${safeName}</span></div>
                ${(cat.sub || []).map(s => {
                    const safeSName = escapeHtml(s.name);
                    const safeSId = escapeHtml(s.id);
                    const subIconHtml = isSafeUrl(s.iconUrl)
                        ? `<img src="${escapeHtml(safeUrl(s.iconUrl))}" class="cat-icon-img" alt="">`
                        : `<span style="opacity:0.5;">↳</span>`;
                    const hasSS = s.sub && s.sub.length > 0;
                    return `
                    <div class="sub-item-container" data-id="${safeSId}">
                        <div class="sub-btn-wrapper" id="swrap-${safeSId}">
                            <i class="fa-solid fa-grip-vertical sub-drag-handle"></i>
                            <button type="button" class="sub-btn" id="sbtn-${safeSId}" data-action="select-sub" data-mid="${safeId}" data-sid="${safeSId}">${subIconHtml} <span class="cat-text-name">${safeSName}</span></button>
                            ${hasSS ? `<div class="toggle-sub" id="toggle-${safeSId}" data-action="toggle-sub" data-list-id="sslist-${safeSId}" data-icon-id="toggle-${safeSId}"><i class="fa-solid fa-chevron-down" style="font-size:10px;"></i></div>` : ''}
                        </div>
                        <div class="sub-sub-category-list" id="sslist-${safeSId}">
                            ${(s.sub || []).map(ss => {
                                const safeSSName = escapeHtml(ss.name);
                                const safeSSId = escapeHtml(ss.id);
                                const ssIcon = isSafeUrl(ss.iconUrl)
                                    ? `<img src="${escapeHtml(safeUrl(ss.iconUrl))}" class="cat-icon-img" style="width:14px;height:14px;" alt="">`
                                    : `<span style="opacity:0.3; font-size:10px;">•</span>`;
                                return `<button type="button" class="sub-sub-btn" id="ssbtn-${safeSSId}" data-action="select-subsub" data-mid="${safeId}" data-sid="${safeSId}" data-ssid="${safeSSId}">${ssIcon} <span class="cat-text-name">${safeSSName}</span></button>`;
                            }).join('')}
                        </div>
                    </div>`;
                }).join('')}
            </div>`;
        frag.appendChild(wrap);
        window.wireFlyout(wrap, cat.id);
    });
    cont.appendChild(frag);
    attachSidebarSortable();
};

// Delegated sidebar clicks (tek tırnaklı / özel karakterli kategori adlarında asla bozulmaz)
document.getElementById('dynamicCategories')?.addEventListener('click', (e) => {
    const toggleTarget = e.target.closest('[data-action="toggle-sub"]');
    if (toggleTarget) {
        e.stopPropagation();
        document.getElementById(toggleTarget.dataset.listId)?.classList.toggle('open');
        document.getElementById(toggleTarget.dataset.iconId)?.classList.toggle('rotated');
        return;
    }

    const ssTarget = e.target.closest('[data-action="select-subsub"]');
    if (ssTarget) {
        const path = findCategoryPathByIds(ssTarget.dataset.mid, ssTarget.dataset.sid, ssTarget.dataset.ssid);
        if (path?.main && path?.sub && path?.subSub) {
            window.selectSubSub(path.main.name, path.sub.name, path.subSub.name, path.main.id, path.sub.id, path.subSub.id);
        }
        return;
    }

    const sTarget = e.target.closest('[data-action="select-sub"]');
    if (sTarget) {
        const path = findCategoryPathByIds(sTarget.dataset.mid, sTarget.dataset.sid);
        if (path?.main && path?.sub) {
            window.selectSub(path.main.name, path.sub.name, path.main.id, path.sub.id);
        }
        return;
    }

    const mTarget = e.target.closest('[data-action="select-main"]');
    if (mTarget) {
        const path = findCategoryPathByIds(mTarget.dataset.mid);
        if (path?.main) {
            window.selectMain(path.main.name, path.main.id);
        }
    }
});

window.selectMain = (name, id) => {
    currentMain = name; currentSub = null; currentSubSub = null;
    document.getElementById('viewTitle').innerText = name;
    clearSidebarActive();
    document.getElementById(`cbtn-${id}`)?.classList.add('active');
    const slist = document.getElementById(`slist-${id}`);
    if (slist && !slist.classList.contains('open')) {
        slist.classList.add('open');
        document.getElementById(`toggle-${id}`)?.classList.add('rotated');
    }
    window.renderGallery();
    window.closeMobileDrawer();
};

window.selectSub = (mName, sName, mId, sId) => {
    currentMain = mName; currentSub = sName; currentSubSub = null;
    document.getElementById('viewTitle').innerText = `${mName} / ${sName}`;
    clearSidebarActive();
    document.getElementById(`cbtn-${mId}`)?.classList.add('active');
    document.getElementById(`sbtn-${sId}`)?.classList.add('active');
    const sslist = document.getElementById(`sslist-${sId}`);
    if (sslist && !sslist.classList.contains('open')) {
        sslist.classList.add('open');
        document.getElementById(`toggle-${sId}`)?.classList.add('rotated');
    }
    window.renderGallery();
    window.closeMobileDrawer();
};

window.selectSubSub = (mName, sName, ssName, mId, sId, ssId) => {
    currentMain = mName; currentSub = sName; currentSubSub = ssName;
    document.getElementById('viewTitle').innerText = `${mName} / ${sName} / ${ssName}`;
    clearSidebarActive();
    document.getElementById(`cbtn-${mId}`)?.classList.add('active');
    document.getElementById(`sbtn-${sId}`)?.classList.add('active');
    document.getElementById(`ssbtn-${ssId}`)?.classList.add('active');
    window.renderGallery();
    window.closeMobileDrawer();
};

window.selectAll = () => {
    currentMain = 'Tümü'; currentSub = null; currentSubSub = null;
    document.getElementById('viewTitle').innerText = 'Tüm Arşiv';
    clearSidebarActive();
    document.getElementById('btn-all')?.classList.add('active');
    window.renderGallery();
    window.closeMobileDrawer();
};

const clearSidebarActive = () => {
    document.querySelectorAll('.category-btn, .sub-btn, .sub-sub-btn').forEach(b => b.classList.remove('active'));
};

const MOBILE_BREAKPOINT = 860;
window.closeMobileDrawer = () => {
    if (window.innerWidth <= MOBILE_BREAKPOINT) {
        document.getElementById('sidebar')?.classList.remove('mobile-open');
        document.getElementById('globalOverlay')?.classList.remove('show');
    }
};

// --- SOL PANEL: DARALT/GENİŞLET (masaüstü) + AÇ/KAPA (mobil) ---
window.toggleSidebar = () => {
    const sb = document.getElementById('sidebar');
    const overlay = document.getElementById('globalOverlay');
    if (window.innerWidth <= MOBILE_BREAKPOINT) {
        const opening = !sb.classList.contains('mobile-open');
        sb.classList.toggle('mobile-open', opening);
        overlay.classList.toggle('show', opening);
    } else {
        const collapsed = sb.classList.toggle('collapsed');
        localStorage.setItem('sidebarCollapsed', collapsed ? '1' : '0');
        window.hideAllFlyouts();
    }
};

window.hideAllFlyouts = () => document.querySelectorAll('.sub-category-list.flyout-visible').forEach(el => el.classList.remove('flyout-visible'));

(() => {
    if (window.innerWidth > MOBILE_BREAKPOINT && localStorage.getItem('sidebarCollapsed') === '1') {
        document.getElementById('sidebar')?.classList.add('collapsed');
    }
})();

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
        window.hideAllFlyouts();
    }
});

window.wireFlyout = (wrapEl, catId) => {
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
        window.hideAllFlyouts();
        list.classList.add('flyout-visible');
        place();
    };
    const scheduleHide = () => { hideTimer = setTimeout(() => list.classList.remove('flyout-visible'), 180); };
    wrapEl.addEventListener('mouseenter', show);
    wrapEl.addEventListener('mouseleave', scheduleHide);
    list.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    list.addEventListener('mouseleave', scheduleHide);
};

window.changeView = (mode, manual = false) => {
    if (!['grid', 'list', 'masonry'].includes(mode)) return;
    if (manual) userChoseView = true;
    viewMode = mode;
    document.querySelectorAll('.view-switch-btn').forEach(b => b.classList.remove('active'));
    document.getElementById(`v-${mode}`)?.classList.add('active');
    window.renderGallery();
};

// --- SIRALAMA MOTORU (TÜRKÇE ALFABE + ZAMAN + 3 KARMA MOD) ---
const getEffectiveSortMode = (categoryName = null) => {
    const cfg = appSettings.sortConfig || DEFAULT_SETTINGS.sortConfig;
    if (categoryName && cfg.categoryOverrides && cfg.categoryOverrides[categoryName]) {
        const override = cfg.categoryOverrides[categoryName];
        if (override && override !== 'default') return override;
    }
    return cfg.mode || 'newest';
};

const formatGroupLabel = (ts, groupBy) => {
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

const sortItems = (items, categoryName = null) => {
    const cfg = appSettings.sortConfig || DEFAULT_SETTINGS.sortConfig;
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
        const flat = groups.flatMap(g => g.items);
        return { items: flat, groups, mode };
    }

    list.sort(compareNewest);
    return { items: list, groups: null, mode: 'newest' };
};

// --- ARTIRIMSAL (INCREMENTAL) KART ÖNBELLEĞİ ---
let galleryDOMNodes = {};
let galleryCardSignatures = {};

const isItemNew = (item) => {
    if (!appSettings.showNewBadge) return false;
    const created = getItemCreatedTime(item);
    if (!created) return false;
    const days = Math.max(1, Number(appSettings.newBadgeDays) || 7);
    return (Date.now() - created) <= days * 86400000;
};

const buildCardElement = (item) => {
    const card = document.createElement('div');
    card.className = 'card';
    card.dataset.id = item.id;
    card.addEventListener('click', () => {
        if (!window.isDraggingCard) window.openDetail(item.id);
    });
    populateCardElement(card, item);
    return card;
};

const populateCardElement = (card, item) => {
    const coverUrl = (item.images && item.images.length > 0) ? item.images[0] : item.imageUrl;
    const safeTitle = escapeHtml(item.title || 'İsimsiz Eser');
    const tagHtml = (appSettings.showCategoryTag && item.category)
        ? `<div class="card-tag">${escapeHtml(item.category)}</div>`
        : '';
    const newHtml = isItemNew(item) ? `<div class="card-new-badge">YENİ</div>` : '';

    let visual;
    if (coverUrl && isSafeUrl(coverUrl)) {
        const blurClass = isCloudinaryUrl(coverUrl) ? 'img-blur' : 'img-blur img-blur-local';
        visual = `<div class="img-container">${tagHtml}${newHtml}<img src="${escapeHtml(cldBlur(coverUrl))}" class="${blurClass}" loading="lazy" decoding="async" alt="" aria-hidden="true"><img src="${escapeHtml(cldThumb(coverUrl))}" class="img-front" loading="lazy" decoding="async" alt="${safeTitle}"></div>`;
    } else {
        const initials = escapeHtml((item.title || '??').substring(0, 2).toUpperCase());
        visual = `<div class="text-cover">${tagHtml}${newHtml}${initials}</div>`;
    }
    card.innerHTML = `${visual}<div class="card-info"><div class="card-title">${safeTitle}</div></div>`;
};

const getCardSignature = (item) => {
    const coverUrl = (item.images && item.images.length > 0) ? item.images[0] : (item.imageUrl || '');
    return [
        item.title || '',
        coverUrl,
        item.category || '',
        appSettings.showCategoryTag ? '1' : '0',
        isItemNew(item) ? '1' : '0'
    ].join('|');
};

const syncGalleryNodes = () => {
    const activeIds = new Set();
    allItems.forEach(item => {
        activeIds.add(item.id);
        const sig = getCardSignature(item);
        if (!galleryDOMNodes[item.id]) {
            galleryDOMNodes[item.id] = buildCardElement(item);
            galleryCardSignatures[item.id] = sig;
        } else if (galleryCardSignatures[item.id] !== sig) {
            populateCardElement(galleryDOMNodes[item.id], item);
            galleryCardSignatures[item.id] = sig;
        }
    });

    Object.keys(galleryDOMNodes).forEach(id => {
        if (!activeIds.has(id)) {
            galleryDOMNodes[id].remove();
            delete galleryDOMNodes[id];
            delete galleryCardSignatures[id];
        }
    });
};

const loadData = () => {
    onSnapshot(query(collection(db, "arsiv"), orderBy("timestamp", "desc")), (s) => {
        allItems = s.docs.map(d => ({ id: d.id, ...d.data() }));
        syncGalleryNodes();
        window.renderGallery();
        if (document.getElementById('adminModal')?.classList.contains('show')) {
            refreshAdminDynamicViews();
        }
        if (!deepLinkChecked) {
            deepLinkChecked = true;
            checkDeepLink();
        }
    }, (err) => {
        console.error('Arşiv verisi yüklenemedi:', err);
        showToast('Arşiv verileri alınırken bağlantı hatası oluştu.', true);
    });
};

const attachNetflixSortable = () => {
    destroyNetflixSortable();
    const grid = document.getElementById('galleryGrid');
    const search = document.getElementById('searchInput')?.value.trim() || '';
    if (!grid || !auth.currentUser || !window.Sortable || viewMode !== 'list') return;
    if (currentMain !== 'Tümü' || search || currentSub) return;

    window.netflixSortable = window.Sortable.create(grid, {
        handle: '.netflix-drag-handle',
        animation: 150,
        onEnd: async (evt) => {
            const draggedId = evt.item.getAttribute('data-id');
            const nextNode = evt.item.nextElementSibling;
            const nextId = nextNode ? nextNode.getAttribute('data-id') : null;
            const oldIdx = categoryTree.findIndex(c => c.id === draggedId);
            if (oldIdx > -1) {
                const item = categoryTree.splice(oldIdx, 1)[0];
                if (nextId) {
                    const newIdx = Math.max(0, categoryTree.findIndex(c => c.id === nextId));
                    categoryTree.splice(newIdx, 0, item);
                } else {
                    categoryTree.push(item);
                }
                await saveTreeSilent();
            }
        }
    });
};

window.renderGallery = () => {
    const grid = document.getElementById('galleryGrid');
    if (!grid) return;
    grid.className = `${viewMode}-view`;

    const search = (document.getElementById('searchInput')?.value || '').toLocaleLowerCase('tr-TR').trim();
    const visibleItems = [];

    for (let i = 0; i < allItems.length; i++) {
        const item = allItems[i];
        const matchMain = currentMain === 'Tümü' || item.category === currentMain;
        if (!matchMain) continue;
        const matchSub = !currentSub || item.subCategory === currentSub;
        if (!matchSub) continue;
        const matchSubSub = !currentSubSub || item.subSubCategory === currentSubSub;
        if (!matchSubSub) continue;

        if (search) {
            const titleHit = (item.title || '').toLocaleLowerCase('tr-TR').includes(search);
            const descHit = !titleHit && (item.description || '').toLocaleLowerCase('tr-TR').includes(search);
            const castHit = !titleHit && !descHit && Array.isArray(item.cast) && item.cast.some(c =>
                (c.name || '').toLocaleLowerCase('tr-TR').includes(search) ||
                (c.role || '').toLocaleLowerCase('tr-TR').includes(search)
            );
            if (!titleHit && !descHit && !castHit) continue;
        }
        visibleItems.push(item);
    }

    // Üst bar eser sayacı
    const countBadge = document.getElementById('itemCountBadge');
    if (countBadge) {
        if (appSettings.showItemCount) {
            countBadge.innerText = `${visibleItems.length} eser`;
            countBadge.style.display = 'inline-flex';
        } else {
            countBadge.style.display = 'none';
        }
    }

    destroyNetflixSortable();

    if (visibleItems.length === 0) {
        grid.innerHTML = `<div id="emptyMsg" style="grid-column:1/-1; column-span:all; padding:50px; text-align:center; color:#888; width:100%;">Eser bulunamadı.</div>`;
        return;
    }

    const frag = document.createDocumentFragment();

    if (viewMode === 'list') {
        const byCat = new Map();
        visibleItems.forEach(item => {
            const key = item.category || '';
            if (!byCat.has(key)) byCat.set(key, []);
            byCat.get(key).push(item);
        });

        categoryTree.forEach(cat => {
            const rawCatItems = byCat.get(cat.name);
            if (!rawCatItems || rawCatItems.length === 0) return;

            const sortedCat = sortItems(rawCatItems, cat.name).items;

            const row = document.createElement('div');
            row.className = 'netflix-row';
            row.setAttribute('data-id', cat.id);

            const header = document.createElement('div');
            header.className = 'netflix-row-header';
            header.innerHTML = `
                <h3 class="netflix-row-title">${escapeHtml(cat.name)}</h3>
                <i class="fa-solid fa-grip-vertical netflix-drag-handle admin-only" title="Sıralamayı Değiştir"></i>
            `;

            const scrollWrap = document.createElement('div');
            scrollWrap.className = 'netflix-scroll-wrap';

            const scroll = document.createElement('div');
            scroll.className = 'netflix-scroll';
            sortedCat.forEach(item => {
                const node = galleryDOMNodes[item.id];
                if (node) {
                    node.style.display = '';
                    scroll.appendChild(node);
                }
            });

            const leftBtn = document.createElement('button');
            leftBtn.type = 'button';
            leftBtn.className = 'netflix-arrow left-arrow';
            leftBtn.innerHTML = '<i class="fa-solid fa-chevron-left"></i>';
            leftBtn.onclick = () => {
                if (scroll.scrollLeft <= 10) scroll.scrollTo({ left: scroll.scrollWidth, behavior: 'smooth' });
                else scroll.scrollBy({ left: -scroll.clientWidth * 0.8, behavior: 'smooth' });
            };

            const rightBtn = document.createElement('button');
            rightBtn.type = 'button';
            rightBtn.className = 'netflix-arrow right-arrow';
            rightBtn.innerHTML = '<i class="fa-solid fa-chevron-right"></i>';
            rightBtn.onclick = () => {
                const max = scroll.scrollWidth - scroll.clientWidth;
                if (scroll.scrollLeft >= max - 10) scroll.scrollTo({ left: 0, behavior: 'smooth' });
                else scroll.scrollBy({ left: scroll.clientWidth * 0.8, behavior: 'smooth' });
            };

            scrollWrap.appendChild(leftBtn);
            scrollWrap.appendChild(scroll);
            scrollWrap.appendChild(rightBtn);
            row.appendChild(header);
            row.appendChild(scrollWrap);
            frag.appendChild(row);
        });

        grid.innerHTML = '';
        grid.appendChild(frag);
        attachNetflixSortable();
    } else {
        const activeCatForSort = currentMain !== 'Tümü' ? currentMain : null;
        const sorted = sortItems(visibleItems, activeCatForSort);
        const showHeaders = sorted.mode === 'hybrid_grouped_az'
            && appSettings.sortConfig?.showGroupHeaders !== false
            && Array.isArray(sorted.groups)
            && sorted.groups.length > 0;

        if (showHeaders) {
            sorted.groups.forEach(group => {
                const divider = document.createElement('div');
                divider.className = 'gallery-group-header';
                divider.innerHTML = `<span class="gallery-group-title">${escapeHtml(group.label)}</span><span class="gallery-group-count">${group.items.length}</span>`;
                frag.appendChild(divider);
                group.items.forEach(item => {
                    const node = galleryDOMNodes[item.id];
                    if (node) {
                        node.style.display = '';
                        frag.appendChild(node);
                    }
                });
            });
        } else {
            sorted.items.forEach(item => {
                const node = galleryDOMNodes[item.id];
                if (node) {
                    node.style.display = '';
                    frag.appendChild(node);
                }
            });
        }

        grid.innerHTML = '';
        grid.appendChild(frag);
    }
};

// Arama kutusu debounced dinleyici (her harfte kasmayı tamamen ortadan kaldırır)
document.getElementById('searchInput')?.addEventListener('input', debounce(() => {
    window.renderGallery();
}, 160));

// --- ŞABLON KAYIT SİSTEMİ ---
const renderTemplateTabs = () => {
    const el = document.getElementById('savedTemplatesList');
    if (!el) return;
    el.innerHTML = savedTemplates.map(t => `
        <div class="tab-btn" id="tab-${escapeHtml(t.id)}" onclick="window.loadCustomTemplate('${escapeHtml(t.id)}')">
            <i class="fa-solid fa-star" style="color:var(--accent-color)"></i>
            <span>${escapeHtml(t.name)}</span>
            <i class="fa-solid fa-trash admin-only" style="margin-left:auto; font-size:12px; color:var(--text-muted);" onclick="window.delTemplate('${escapeHtml(t.id)}', event)"></i>
        </div>`).join('');
};

window.saveCustomTemplate = async () => {
    if (!auth.currentUser) return;
    const name = prompt("Şablon Adı:");
    if (!name || !name.trim()) return;
    const activeMods = [];
    if (document.getElementById('wrap-images').style.display === 'block') activeMods.push('images');
    if (document.getElementById('wrap-cast').style.display === 'block') activeMods.push('cast');
    if (document.getElementById('wrap-desc').style.display === 'block') activeMods.push('desc');
    if (document.getElementById('wrap-custom').style.display === 'block') activeMods.push('custom');
    const fields = [];
    document.querySelectorAll('.field-row').forEach(row => fields.push({ key: row.querySelector('.f-key').value, type: row.dataset.type || 'text' }));

    savedTemplates.push({ id: Date.now().toString(), name: name.trim(), activeMods, fields, type: 'ozel' });
    await setDoc(doc(db, "settings", "templates"), { list: savedTemplates });
    showToast('Şablon kaydedildi!');
};

window.delTemplate = async (id, e) => {
    if (e) e.stopPropagation();
    if (!auth.currentUser) return;
    if (confirm('Şablon silinsin mi?')) {
        savedTemplates = savedTemplates.filter(t => t.id !== id);
        await setDoc(doc(db, "settings", "templates"), { list: savedTemplates });
        showToast('Şablon silindi.');
    }
};

window.loadCustomTemplate = (id) => {
    const t = savedTemplates.find(x => x.id === id);
    if (!t) return;
    document.getElementById('currentItemType').value = t.id;
    document.querySelectorAll('.tab-btn').forEach(tb => tb.classList.remove('active'));
    document.getElementById(`tab-${id}`)?.classList.add('active');

    document.getElementById('moduleToolbar').style.display = 'flex';
    document.querySelectorAll('.mod-btn').forEach(b => b.classList.remove('added'));
    ['images', 'cast', 'desc', 'custom'].forEach(m => { document.getElementById(`wrap-${m}`).style.display = 'none'; });

    (t.activeMods || []).forEach(m => {
        document.getElementById(`wrap-${m}`).style.display = 'block';
        document.getElementById(`btn-mod-${m}`)?.classList.add('added');
    });

    document.getElementById('dynamicFieldsContainer').innerHTML = '';
    (t.fields || []).forEach(f => window.addDynamicFieldRow(f.key, '', f.type));
};

// --- YEREL ÖNİZLEME (BELLEK SIZINTISIZ) ---
const revokePreviewUrls = () => {
    activePreviewObjectUrls.forEach(u => { try { URL.revokeObjectURL(u); } catch {} });
    activePreviewObjectUrls = [];
};

window.handleLocalImageSelect = (e) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    for (let i = 0; i < files.length; i++) pendingImageFiles.push(files[i]);
    e.target.value = '';
    renderExistingImagesPreview();
};

const renderExistingImagesPreview = () => {
    revokePreviewUrls();
    const cont = document.getElementById('existingImagesPreview');
    if (!cont) return;
    cont.innerHTML = '';
    const frag = document.createDocumentFragment();

    currentImagesArray.forEach((url, idx) => {
        const box = document.createElement('div');
        box.className = 'img-box';
        box.innerHTML = `<img src="${escapeHtml(cldMini(url))}" alt=""><i class="fa-solid fa-circle-xmark del-icon" onclick="window.removeExistingImage(${idx})"></i>`;
        frag.appendChild(box);
    });

    pendingImageFiles.forEach((file, idx) => {
        const localUrl = URL.createObjectURL(file);
        activePreviewObjectUrls.push(localUrl);
        const box = document.createElement('div');
        box.className = 'img-box pending';
        box.innerHTML = `<img src="${escapeHtml(localUrl)}" alt=""><i class="fa-solid fa-circle-xmark del-icon" style="color:#ffa500;" onclick="window.removePendingImage(${idx})" title="İptal Et"></i>`;
        frag.appendChild(box);
    });
    cont.appendChild(frag);
};

window.removeExistingImage = (idx) => { currentImagesArray.splice(idx, 1); renderExistingImagesPreview(); };
window.removePendingImage = (idx) => { pendingImageFiles.splice(idx, 1); renderExistingImagesPreview(); };

// --- MODAL STATE SIFIRLAMA ---
const resetFormState = () => {
    revokePreviewUrls();
    document.getElementById('editId').value = '';
    document.getElementById('modalHeaderTitle').innerText = "Yeni Eser Ekle";
    document.getElementById('in-title').value = '';
    document.getElementById('in-desc').value = '';
    document.getElementById('in-file').value = '';

    const castBtn = document.getElementById('castAddBtn');
    if (castBtn) {
        castBtn.innerText = "Ekle";
        castBtn.removeAttribute('data-editing-id');
    }
    document.getElementById('tempCastName').value = '';
    document.getElementById('tempCastFile').value = '';
    document.getElementById('tempCastImageUrl').value = '';
    document.getElementById('castExistingImgPreview').style.display = 'none';

    currentCastArray = [];
    currentImagesArray = [];
    pendingImageFiles = [];
    renderCastChips();
    renderExistingImagesPreview();
    document.getElementById('dynamicFieldsContainer').innerHTML = '';

    const emojiContainer = document.getElementById('emojiPickerContainer');
    if (emojiContainer) emojiContainer.style.display = 'none';
};

window.openModal = () => {
    if (!auth.currentUser) return;
    resetFormState();
    document.getElementById('adminModal')?.classList.remove('show');
    document.getElementById('addModal').classList.add('show');
    document.getElementById('globalOverlay').classList.add('show');
    window.setFormType('film');
    ensureEmojiPicker().catch(console.warn);
};

window.toggleEmojiPicker = async (e) => {
    if (e) e.preventDefault();
    const container = document.getElementById('emojiPickerContainer');
    if (!container) return;
    const isHidden = container.style.display === 'none' || container.style.display === '';
    if (isHidden) {
        const mod = await ensureEmojiPicker();
        container.style.display = 'flex';
        mod.renderEmojisGrid();
    } else {
        container.style.display = 'none';
    }
};

window.setFormType = (type) => {
    document.getElementById('currentItemType').value = type;
    document.querySelectorAll('#addModal .tab-btn').forEach(t => t.classList.remove('active'));
    document.getElementById(`tab-${type}`)?.classList.add('active');

    const tBar = document.getElementById('moduleToolbar');
    const wImg = document.getElementById('wrap-images');
    const wCast = document.getElementById('wrap-cast');
    const wDesc = document.getElementById('wrap-desc');
    const wCus = document.getElementById('wrap-custom');
    document.querySelectorAll('.mod-btn').forEach(b => b.classList.remove('added'));

    if (type === 'ozel') {
        tBar.style.display = 'flex';
        wImg.style.display = 'none';
        wCast.style.display = 'none';
        wDesc.style.display = 'none';
        wCus.style.display = 'none';
    } else {
        tBar.style.display = 'none';
        wImg.style.display = 'block';
        wDesc.style.display = 'block';
        wCus.style.display = 'block';
        wCast.style.display = type === 'ayrac' ? 'none' : 'block';
    }

    if (!document.getElementById('editId').value && type !== 'ozel' && !savedTemplates.some(t => t.id === type)) {
        document.getElementById('dynamicFieldsContainer').innerHTML = '';
        if (type === 'film') window.addDynamicFieldRow('IMDB Puanı', '', 'text');
        if (type === 'kitap') window.addDynamicFieldRow('Sayfa Sayısı', '', 'text');
    }
};

window.showModule = (wrapId, btnEl) => {
    document.getElementById(wrapId).style.display = 'block';
    btnEl?.classList.add('added');
};

// --- KİŞİ (CAST) SİSTEMİ ---
window.addCastMember = async () => {
    const name = document.getElementById('tempCastName').value.trim();
    const role = document.getElementById('tempCastRole').value;
    const fileInput = document.getElementById('tempCastFile');
    const btn = document.getElementById('castAddBtn');
    const editingId = btn.getAttribute('data-editing-id');
    const hiddenImg = document.getElementById('tempCastImageUrl').value;

    if (!name) return;

    let imageUrl = hiddenImg;
    let localFile = null;
    if (fileInput.files[0]) {
        localFile = fileInput.files[0];
        imageUrl = URL.createObjectURL(localFile);
        activePreviewObjectUrls.push(imageUrl);
    }

    if (editingId) {
        const idx = currentCastArray.findIndex(x => x.id === editingId);
        if (idx > -1) {
            currentCastArray[idx].name = name;
            currentCastArray[idx].role = role;
            currentCastArray[idx].imageUrl = imageUrl;
            if (localFile) currentCastArray[idx].localFile = localFile;
        }
        btn.removeAttribute('data-editing-id');
    } else {
        currentCastArray.push({ id: Date.now().toString(), name, role, imageUrl, localFile });
    }

    document.getElementById('tempCastName').value = '';
    fileInput.value = '';
    document.getElementById('tempCastImageUrl').value = '';
    document.getElementById('castExistingImgPreview').style.display = 'none';
    btn.innerText = "Ekle";
    renderCastChips();
};

window.removeTempCastImg = () => {
    document.getElementById('tempCastImageUrl').value = '';
    document.getElementById('castExistingImgPreview').style.display = 'none';
};

const renderCastChips = () => {
    document.getElementById('castChipsContainer').innerHTML = currentCastArray.map(c => `
        <div class="cast-chip">
            ${isSafeUrl(c.imageUrl) ? `<img src="${escapeHtml(safeUrl(c.imageUrl))}" alt="">` : `<div style="width:30px;height:30px;border-radius:50%;background:#444;display:flex;align-items:center;justify-content:center;font-size:10px;">${escapeHtml((c.name || '?').substring(0, 1))}</div>`}
            <div class="cast-chip-info"><span class="cast-chip-name">${escapeHtml(c.name)}</span><span class="cast-chip-role">${escapeHtml(c.role)}</span></div>
            <div class="cast-chip-actions"><i class="fa-solid fa-pen cast-chip-edit" onclick="window.editCast('${escapeHtml(c.id)}')"></i><i class="fa-solid fa-xmark cast-chip-del" onclick="window.removeCast('${escapeHtml(c.id)}')"></i></div>
        </div>`).join('');
};

window.editCast = (id) => {
    const c = currentCastArray.find(x => x.id === id);
    if (!c) return;
    document.getElementById('tempCastName').value = c.name;
    document.getElementById('tempCastRole').value = c.role;
    document.getElementById('tempCastImageUrl').value = c.imageUrl || '';
    if (c.imageUrl) {
        document.getElementById('castExistingImg').src = c.imageUrl;
        document.getElementById('castExistingImgPreview').style.display = 'block';
    } else {
        document.getElementById('castExistingImgPreview').style.display = 'none';
    }
    const btn = document.getElementById('castAddBtn');
    btn.innerText = "Güncelle";
    btn.setAttribute('data-editing-id', id);
};

window.removeCast = (id) => {
    currentCastArray = currentCastArray.filter(c => c.id !== id);
    renderCastChips();
};

// --- ÖZEL ALANLAR ---
window.addDynamicFieldRow = (key = '', val = '', type = 'text') => {
    const cont = document.getElementById('dynamicFieldsContainer');
    const row = document.createElement('div');
    row.className = 'field-row';
    row.dataset.type = type;

    if (type === 'text') {
        row.innerHTML = `<input type="text" placeholder="Özellik Adı" class="f-key"><input type="text" placeholder="Değer" class="f-val"><i class="fa-solid fa-trash-can remove-field-btn" onclick="this.parentElement.remove()"></i>`;
        row.querySelector('.f-key').value = key;
        row.querySelector('.f-val').value = val;
    } else if (type === 'image') {
        const safeImgVal = isSafeUrl(val) ? safeUrl(val) : '';
        const imgHtml = safeImgVal
            ? `<div style="position:relative; width:35px; height:35px; margin-left:10px;"><img src="${escapeHtml(safeImgVal)}" style="width:100%;height:100%;object-fit:cover;border-radius:4px;" alt=""><i class="fa-solid fa-circle-xmark" style="position:absolute;top:-5px;right:-5px;color:var(--danger-color);cursor:pointer;background:var(--bg-color);border-radius:50%;" onclick="this.closest('.field-row').querySelector('.f-val-hidden').value=''; this.parentElement.remove();"></i></div>`
            : '';
        row.innerHTML = `<input type="text" placeholder="Görselin Adı" class="f-key"><input type="file" accept="image/*" class="f-file" style="flex:1; padding:5px; font-size:11px;"><input type="hidden" class="f-val-hidden"><div class="f-img-preview">${imgHtml}</div><i class="fa-solid fa-trash-can remove-field-btn" onclick="this.parentElement.remove()"></i>`;
        row.querySelector('.f-key').value = key;
        row.querySelector('.f-val-hidden').value = safeImgVal;
    }
    cont.appendChild(row);
};

// --- SİNEMATİK KAYIT MOTORU (CREATEDAT KORUMALI) ---
window.saveItem = async () => {
    if (!auth.currentUser) {
        showToast('Bu işlem için yönetici girişi gereklidir.', true);
        return;
    }
    const id = document.getElementById('editId').value;
    const title = document.getElementById('in-title').value.trim();
    if (!title) {
        showToast("Eser adı zorunlu!", true);
        return;
    }

    const loader = document.getElementById('globalLoader');
    const loaderText = document.getElementById('loaderText');
    loader.classList.add('show');
    loaderText.innerText = "Güvenli bağlantı kuruluyor...";

    try {
        if (pendingImageFiles.length > 0) {
            let doneCount = 0;
            const total = pendingImageFiles.length;
            loaderText.innerText = `Ana görseller buluta aktarılıyor (0/${total})...`;
            const uploadedUrls = await Promise.all(pendingImageFiles.map(async (f) => {
                const url = await uploadImageToCloud(f);
                doneCount++;
                loaderText.innerText = `Ana görseller buluta aktarılıyor (${doneCount}/${total})...`;
                return url;
            }));
            currentImagesArray.push(...uploadedUrls);
        }

        const castToSave = currentCastArray.map(c => ({ ...c }));
        if (castToSave.some(c => c.localFile)) {
            loaderText.innerText = "Kişi/Kadro görselleri senkronize ediliyor...";
            for (const c of castToSave) {
                if (c.localFile) {
                    c.imageUrl = await uploadImageToCloud(c.localFile);
                    delete c.localFile;
                }
            }
        } else {
            castToSave.forEach(c => { delete c.localFile; });
        }

        loaderText.innerText = "Özel veri alanları işleniyor...";
        const fields = [];
        const rows = document.querySelectorAll('.field-row');
        const customFieldPromises = Array.from(rows).map(async (row) => {
            const type = row.dataset.type || 'text';
            const key = row.querySelector('.f-key').value;
            if (type === 'text') {
                return { key, val: row.querySelector('.f-val').value, type: 'text' };
            } else if (type === 'image') {
                const fileInput = row.querySelector('.f-file');
                const hiddenVal = row.querySelector('.f-val-hidden').value;
                let finalUrl = hiddenVal;
                if (fileInput && fileInput.files.length > 0) {
                    finalUrl = await uploadImageToCloud(fileInput.files[0]);
                }
                if (finalUrl || key) return { key, val: finalUrl, type: 'image' };
            }
            return null;
        });

        const resolvedFields = await Promise.all(customFieldPromises);
        resolvedFields.forEach(f => { if (f) fields.push(f); });

        loaderText.innerText = "Veritabanı güncelleniyor...";
        const now = Date.now();
        const existing = id ? allItems.find(i => i.id === id) : null;
        const originalCreatedAt = existing ? (existing.createdAt || existing.timestamp || now) : now;

        const data = {
            title,
            category: document.getElementById('in-cat').value,
            subCategory: document.getElementById('in-sub').value,
            subSubCategory: document.getElementById('in-sub-sub').value,
            description: document.getElementById('in-desc').value,
            itemType: document.getElementById('currentItemType').value,
            customFields: fields,
            cast: castToSave,
            createdAt: originalCreatedAt,
            updatedAt: now,
            // Geriye dönük uyumluluk için timestamp ilk eklenme zamanını korur
            timestamp: existing ? (existing.timestamp || originalCreatedAt) : now,
            images: currentImagesArray
        };

        if (id) {
            await updateDoc(doc(db, "arsiv", id), data);
        } else {
            await addDoc(collection(db, "arsiv"), data);
        }

        loaderText.innerText = id ? "Güncellendi!" : "Mühürlendi! Arşive eklendi.";
        setTimeout(() => {
            loader.classList.remove('show');
            window.closeAll();
        }, 700);
    } catch (e) {
        console.error(e);
        loaderText.innerText = "HATA: İşlem başarısız oldu!";
        showToast(e.message || 'Kayıt sırasında hata oluştu.', true);
        setTimeout(() => { loader.classList.remove('show'); }, 1800);
    }
};

// --- DETAY PANELİ VE DÜZENLEME ---
window.openDetail = (id, updateUrl = true) => {
    const item = allItems.find(i => i.id === id);
    if (!item) return;
    activeId = id;
    const visual = document.getElementById('panelVisual');
    const thumbsCont = document.getElementById('galleryThumbnails');
    const coverUrl = (item.images && item.images.length > 0) ? item.images[0] : item.imageUrl;

    if (coverUrl && isSafeUrl(coverUrl)) {
        const blurClass = isCloudinaryUrl(coverUrl) ? 'img-blur' : 'img-blur img-blur-local';
        visual.innerHTML = `<div class="img-container" style="height:450px;"><img src="${escapeHtml(cldBlur(coverUrl))}" id="mainBlur" class="${blurClass}" alt="" aria-hidden="true"><img src="${escapeHtml(cldFull(coverUrl))}" id="mainImg" class="img-front" alt="${escapeHtml(item.title)}"></div>`;
        if (item.images && item.images.length > 1) {
            thumbsCont.style.display = 'flex';
            thumbsCont.innerHTML = '';
            item.images.forEach((img, idx) => {
                if (!isSafeUrl(img)) return;
                const tImg = document.createElement('img');
                tImg.src = cldMini(img);
                tImg.className = `thumb-img${idx === 0 ? ' active' : ''}`;
                tImg.alt = '';
                tImg.addEventListener('click', () => window.changeMainImg(img, tImg));
                thumbsCont.appendChild(tImg);
            });
        } else {
            thumbsCont.style.display = 'none';
        }
    } else {
        visual.innerHTML = `<div class="text-cover" style="height:400px; font-size:80px;">${escapeHtml((item.title || '??').substring(0, 2).toUpperCase())}</div>`;
        thumbsCont.style.display = 'none';
    }

    document.getElementById('p-title').innerText = item.title || '';
    document.getElementById('p-desc').innerText = item.description || '';

    const badges = document.getElementById('p-badges');
    let catStr = item.category || 'Kategorisiz';
    if (item.subCategory) catStr += ' / ' + item.subCategory;
    if (item.subSubCategory) catStr += ' / ' + item.subSubCategory;

    const badgeParts = [`<span class="badge"><b>KATEGORİ:</b> ${escapeHtml(catStr)}</span>`];
    if (item.customFields) {
        item.customFields.forEach(f => {
            if (!f.val) return;
            const safeKey = escapeHtml((f.key || '').toUpperCase());
            if (f.type === 'image' && isSafeUrl(f.val)) {
                const u = escapeHtml(safeUrl(f.val));
                badgeParts.push(`<span class="badge" style="display:inline-flex; align-items:center; gap:5px; padding:4px 10px;"><b>${safeKey}:</b> <a href="${u}" target="_blank" rel="noopener noreferrer"><img src="${u}" style="width:20px;height:20px;object-fit:cover;border-radius:4px;cursor:pointer;" alt=""></a></span>`);
            } else {
                badgeParts.push(`<span class="badge"><b>${safeKey}:</b> ${escapeHtml(f.val)}</span>`);
            }
        });
    }
    badges.innerHTML = badgeParts.join('');

    const castCont = document.getElementById('p-cast');
    if (item.cast && item.cast.length > 0) {
        castCont.style.display = 'flex';
        castCont.innerHTML = item.cast.map(c => `
            <div class="p-cast-card">
                ${isSafeUrl(c.imageUrl) ? `<img src="${escapeHtml(safeUrl(c.imageUrl))}" alt="">` : `<div style="width:45px;height:45px;border-radius:50%;background:#333;display:flex;align-items:center;justify-content:center;color:white;">${escapeHtml((c.name || '?').substring(0, 1))}</div>`}
                <div>
                    <div style="font-size:13px; font-weight:bold;">${escapeHtml(c.name)}</div>
                    <div style="font-size:11px; color:var(--accent-color);">${escapeHtml(c.role)}</div>
                </div>
            </div>`).join('');
    } else {
        castCont.style.display = 'none';
    }

    document.getElementById('detailPanel').classList.add('open');
    document.getElementById('globalOverlay').classList.add('show');

    if (updateUrl) {
        const url = new URL(window.location);
        url.searchParams.set('item', id);
        history.pushState({ itemId: id }, '', url);
    }
};

window.changeMainImg = (url, el) => {
    const mainImg = document.getElementById('mainImg');
    const mainBlur = document.getElementById('mainBlur');
    if (mainImg) mainImg.src = cldFull(url);
    if (mainBlur) {
        mainBlur.src = cldBlur(url);
        mainBlur.className = isCloudinaryUrl(url) ? 'img-blur' : 'img-blur img-blur-local';
    }
    document.querySelectorAll('.thumb-img').forEach(i => i.classList.remove('active'));
    el?.classList.add('active');
};

window.editItemById = (id) => {
    if (!auth.currentUser) return;
    const item = allItems.find(i => i.id === id);
    if (!item) return;
    activeId = id;
    resetFormState();
    document.getElementById('editId').value = item.id;
    document.getElementById('modalHeaderTitle').innerText = "Eseri Düzenle";
    document.getElementById('in-title').value = item.title || '';
    document.getElementById('in-cat').value = item.category || '';
    window.updateSubSelect();
    document.getElementById('in-sub').value = item.subCategory || '';
    window.updateSubSubSelect();
    document.getElementById('in-sub-sub').value = item.subSubCategory || '';
    document.getElementById('in-desc').value = item.description || '';

    currentCastArray = (item.cast || []).map(c => {
        const copy = { ...c };
        delete copy.localFile;
        return copy;
    });
    renderCastChips();

    currentImagesArray = Array.isArray(item.images) ? [...item.images] : (item.imageUrl ? [item.imageUrl] : []);
    renderExistingImagesPreview();

    document.getElementById('dynamicFieldsContainer').innerHTML = '';
    if (item.customFields) item.customFields.forEach(f => window.addDynamicFieldRow(f.key, f.val, f.type));

    const type = item.itemType || 'ozel';
    if (['film', 'kitap', 'ayrac', 'ozel'].includes(type) || savedTemplates.some(t => t.id === type)) {
        window.setFormType(type);
    } else {
        window.setFormType('ozel');
    }

    if (type === 'ozel' || savedTemplates.some(t => t.id === type)) {
        if (currentImagesArray.length > 0) window.showModule('wrap-images', document.getElementById('btn-mod-images'));
        if (currentCastArray.length > 0) window.showModule('wrap-cast', document.getElementById('btn-mod-cast'));
        if (item.description) window.showModule('wrap-desc', document.getElementById('btn-mod-desc'));
        if (item.customFields && item.customFields.length > 0) window.showModule('wrap-custom', document.getElementById('btn-mod-custom'));
    }

    document.getElementById('detailPanel').classList.remove('open');
    document.getElementById('adminModal')?.classList.remove('show');
    document.getElementById('addModal').classList.add('show');
    document.getElementById('globalOverlay').classList.add('show');
    ensureEmojiPicker().catch(console.warn);
};

window.editCurrentItem = () => {
    if (activeId) window.editItemById(activeId);
};

window.deleteCurrentItem = async () => {
    if (!auth.currentUser || !activeId) return;
    if (confirm("Bu eseri silmek istediğine emin misin?")) {
        try {
            await deleteDoc(doc(db, "arsiv", activeId));
            window.closeAll();
            showToast('Eser silindi.');
        } catch (err) {
            console.error(err);
            showToast('Eser silinemedi.', true);
        }
    }
};

window.closeAll = (updateUrl = true) => {
    resetFormState();
    document.querySelectorAll('.modal').forEach(m => m.classList.remove('show'));
    document.getElementById('detailPanel')?.classList.remove('open');
    document.getElementById('globalOverlay')?.classList.remove('show');
    document.getElementById('sidebar')?.classList.remove('mobile-open');
    activeId = null;

    if (updateUrl && new URLSearchParams(location.search).has('item')) {
        const url = new URL(window.location);
        url.searchParams.delete('item');
        history.pushState({}, '', url);
    }
};

// ESC tuşu ile açık modalları/panelleri kapatma
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        if (document.getElementById('editCatModal')?.classList.contains('show')) {
            window.closeEditCatModal();
        } else if (document.querySelector('.modal.show') || document.getElementById('detailPanel')?.classList.contains('open')) {
            window.closeAll();
        }
    }
});

// --- DEEP LINK ---
let deepLinkChecked = false;
const checkDeepLink = () => {
    const id = new URLSearchParams(location.search).get('item');
    if (id) window.openDetail(id, false);
};

window.addEventListener('popstate', () => {
    const id = new URLSearchParams(location.search).get('item');
    if (id) window.openDetail(id, false);
    else window.closeAll(false);
});

const updateInCatSelect = () => {
    const s = document.getElementById('in-cat');
    if (!s) return;
    const prev = s.value;
    s.innerHTML = categoryTree.map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join('');
    if (prev && categoryTree.some(c => c.name === prev)) s.value = prev;
    window.updateSubSelect();
};

window.updateSubSelect = () => {
    const val = document.getElementById('in-cat').value;
    const sub = document.getElementById('in-sub');
    const cat = categoryTree.find(c => c.name === val);
    sub.innerHTML = '<option value="">-- Yok --</option>' + (cat ? (cat.sub || []).map(s => `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}</option>`).join('') : '');
    window.updateSubSubSelect();
};

window.updateSubSubSelect = () => {
    const mVal = document.getElementById('in-cat').value;
    const sVal = document.getElementById('in-sub').value;
    const ss = document.getElementById('in-sub-sub');
    const mCat = categoryTree.find(c => c.name === mVal);
    const sCat = mCat ? (mCat.sub || []).find(s => s.name === sVal) : null;
    ss.innerHTML = '<option value="">-- Yok --</option>' + (sCat ? (sCat.sub || []).map(x => `<option value="${escapeHtml(x.name)}">${escapeHtml(x.name)}</option>`).join('') : '');
};

// --- KATEGORİ YÖNETİMİ (AD DEĞİŞTİRMEDE ESERLERİ OTOMATİK SENKRONİZE EDER) ---
window.openCatManager = () => {
    if (!auth.currentUser) return;
    renderCatMan();
    document.getElementById('catModal').classList.add('show');
    document.getElementById('globalOverlay').classList.add('show');
};

window.openCatManagerFromAdmin = () => {
    if (!auth.currentUser) return;
    document.getElementById('adminModal')?.classList.remove('show');
    window.openCatManager();
};

const renderCatMan = () => {
    document.getElementById('catManList').innerHTML = categoryTree.map(c => `
        <div style="background:var(--bg-color); border:1px solid var(--border-color); border-radius:12px; padding:15px; margin-bottom:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <b style="font-size:14px; color:white; display:flex; align-items:center; gap:8px;">${isSafeUrl(c.iconUrl) ? `<img src="${escapeHtml(safeUrl(c.iconUrl))}" style="width:20px;height:20px;object-fit:contain;" alt="">` : ''} ${escapeHtml(c.name)}</b>
                <div class="admin-only">
                    <button class="action-icon-btn" onclick="window.openEditCatModal('${escapeHtml(c.id)}', null, null)" title="Düzenle"><i class="fa-solid fa-pen"></i></button>
                    <button class="action-icon-btn" onclick="window.openEditCatModal('${escapeHtml(c.id)}', 'NEW_SUB', null)"><i class="fa-solid fa-plus"></i> Alt Ekle</button>
                    <button class="action-icon-btn" style="color:var(--danger-color);" onclick="window.delCat('${escapeHtml(c.id)}', null, null)"><i class="fa-solid fa-trash"></i></button>
                </div>
            </div>
            ${(c.sub || []).map(s => `
                <div style="margin-left:15px; border-left:2px solid var(--border-color); padding-left:10px; margin-bottom:5px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; background:var(--sidebar-bg); padding:6px 10px; border-radius:8px; margin-bottom:2px;">
                        <span style="font-size:12px; color:var(--text-muted); display:flex; align-items:center; gap:8px;">↳ ${isSafeUrl(s.iconUrl) ? `<img src="${escapeHtml(safeUrl(s.iconUrl))}" style="width:16px;height:16px;object-fit:contain;" alt="">` : ''} ${escapeHtml(s.name)}</span>
                        <div class="admin-only">
                            <button class="action-icon-btn" onclick="window.openEditCatModal('${escapeHtml(c.id)}', '${escapeHtml(s.id)}', null)" title="Düzenle"><i class="fa-solid fa-pen"></i></button>
                            <button class="action-icon-btn" onclick="window.openEditCatModal('${escapeHtml(c.id)}', '${escapeHtml(s.id)}', 'NEW_SUB_SUB')"><i class="fa-solid fa-plus"></i> Alt Ekle</button>
                            <button class="action-icon-btn" style="color:var(--danger-color);" onclick="window.delCat('${escapeHtml(c.id)}', '${escapeHtml(s.id)}', null)"><i class="fa-solid fa-xmark"></i></button>
                        </div>
                    </div>
                    ${(s.sub || []).map(ss => `
                        <div style="margin-left:20px; display:flex; justify-content:space-between; align-items:center; background:#111; padding:4px 10px; border-radius:6px; margin-bottom:2px;">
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

window.openEditCatModal = (mId, sId, ssId) => {
    if (!auth.currentUser) return;
    document.getElementById('ec-mId').value = mId || '';
    document.getElementById('ec-sId').value = sId || '';
    document.getElementById('ec-ssId').value = ssId || '';
    document.getElementById('ec-name').value = '';
    document.getElementById('ec-icon').value = '';

    let title = "Yeni Kategori Ekle";
    if (mId && !sId && !ssId) {
        const c = categoryTree.find(x => x.id === mId);
        title = "Ana Kategori Düzenle";
        document.getElementById('ec-name').value = c?.name || '';
    } else if (mId && sId && sId !== 'NEW_SUB' && !ssId) {
        const c = categoryTree.find(x => x.id === mId)?.sub?.find(x => x.id === sId);
        title = "Alt Kategori Düzenle";
        document.getElementById('ec-name').value = c?.name || '';
    } else if (mId && sId && ssId && ssId !== 'NEW_SUB_SUB') {
        const c = categoryTree.find(x => x.id === mId)?.sub?.find(x => x.id === sId)?.sub?.find(x => x.id === ssId);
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

window.closeEditCatModal = () => document.getElementById('editCatModal').classList.remove('show');

const cascadeCategoryRename = async (matcher, updatePayload) => {
    const affected = allItems.filter(matcher);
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

window.saveEditCat = async () => {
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
            categoryTree.push({ id: Date.now().toString(), name, sub: [], iconUrl });
        } else if (mId && !sId) {
            const c = categoryTree.find(x => x.id === mId);
            if (c) {
                const oldName = c.name;
                c.name = name;
                if (iconUrl) c.iconUrl = iconUrl;
                if (oldName !== name) {
                    renameTask = async () => {
                        await cascadeCategoryRename(i => i.category === oldName, { category: name });
                        if (appSettings.sortConfig?.categoryOverrides?.[oldName]) {
                            const overrides = { ...appSettings.sortConfig.categoryOverrides };
                            overrides[name] = overrides[oldName];
                            delete overrides[oldName];
                            await setDoc(doc(db, "settings", "general"), { sortConfig: { ...appSettings.sortConfig, categoryOverrides: overrides } }, { merge: true });
                        }
                        if (currentMain === oldName) currentMain = name;
                    };
                }
            }
        } else if (mId && sId === 'NEW_SUB') {
            categoryTree.find(x => x.id === mId)?.sub.push({ id: Date.now().toString(), name, sub: [], iconUrl });
        } else if (mId && sId && !ssId) {
            const m = categoryTree.find(x => x.id === mId);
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
            const s = categoryTree.find(x => x.id === mId)?.sub?.find(x => x.id === sId);
            if (s) {
                s.sub = s.sub || [];
                s.sub.push({ id: Date.now().toString(), name, iconUrl });
            }
        } else if (mId && sId && ssId) {
            const m = categoryTree.find(x => x.id === mId);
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
        window.closeEditCatModal();
        showToast('Kategori kaydedildi.');
    } catch (err) {
        console.error(err);
        showToast('Kategori kaydedilirken hata oluştu.', true);
    } finally {
        btn.innerText = "Kaydet";
        btn.disabled = false;
    }
};

window.delCat = async (mId, sId, ssId) => {
    if (!auth.currentUser) return;
    if (confirm('Silinecek. Emin misin?')) {
        if (!sId) {
            categoryTree = categoryTree.filter(c => c.id !== mId);
        } else if (sId && !ssId) {
            const m = categoryTree.find(c => c.id === mId);
            if (m) m.sub = (m.sub || []).filter(s => s.id !== sId);
        } else if (sId && ssId) {
            const s = categoryTree.find(c => c.id === mId)?.sub?.find(x => x.id === sId);
            if (s) s.sub = (s.sub || []).filter(x => x.id !== ssId);
        }
        await saveTree();
        showToast('Kategori silindi.');
    }
};

const saveTree = async () => {
    await setDoc(doc(db, "settings", "categories"), { tree: categoryTree });
};
const saveTreeSilent = async () => {
    await setDoc(doc(db, "settings", "categories"), { tree: categoryTree });
};

// ============================================================
// === ADMIN PANELI YÖNETİMİ (SADECE GİRİŞ YAPAN ADMİN) ===
// ============================================================

window.openAdminPanel = (initialTab = 'sort') => {
    if (!auth.currentUser) return;
    document.querySelectorAll('.modal').forEach(m => m.classList.remove('show'));
    document.getElementById('detailPanel')?.classList.remove('open');

    populateAdminSortTab();
    populateAdminAppearanceTab();
    refreshAdminDynamicViews();

    window.switchAdminTab(initialTab);
    document.getElementById('adminModal').classList.add('show');
    document.getElementById('globalOverlay').classList.add('show');
};

window.switchAdminTab = (tabName) => {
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

const refreshAdminDynamicViews = () => {
    renderAdminCategoryOverrides();
    renderAdminHealthTab();
    renderAdminStructureTab();
};

// --- SEKME 1: SIRALAMA DÜZENİ ---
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
    if (overrideCount > 0) {
        summary += ` · ${overrideCount} kategori özel sıralamalı`;
    }

    el.innerHTML = `<i class="fa-solid fa-eye"></i><span><b>Aktif Düzen Özeti:</b> ${escapeHtml(summary)}</span>`;
};

const renderAdminCategoryOverrides = () => {
    const cont = document.getElementById('adminCategoryOverridesList');
    if (!cont) return;
    if (categoryTree.length === 0) {
        cont.innerHTML = `<div class="admin-hint">Henüz kategori eklenmemiş.</div>`;
        return;
    }
    const overrides = appSettings.sortConfig?.categoryOverrides || {};
    cont.innerHTML = '';
    const frag = document.createDocumentFragment();

    categoryTree.forEach(cat => {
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
    const cfg = appSettings.sortConfig || DEFAULT_SETTINGS.sortConfig;
    const radio = document.querySelector(`input[name="adminSortMode"][value="${cfg.mode}"]`)
        || document.querySelector('input[name="adminSortMode"][value="newest"]');
    if (radio) radio.checked = true;

    const hybridTypeEl = document.getElementById('adminHybridType');
    if (hybridTypeEl) hybridTypeEl.value = cfg.hybridType || 'count';
    const hybridCountEl = document.getElementById('adminHybridCount');
    if (hybridCountEl) hybridCountEl.value = cfg.hybridCount || 10;
    const hybridDaysEl = document.getElementById('adminHybridDays');
    if (hybridDaysEl) hybridDaysEl.value = cfg.hybridDays || 7;
    const groupByEl = document.getElementById('adminGroupBy');
    if (groupByEl) groupByEl.value = cfg.groupBy || 'month';
    const showHeadersEl = document.getElementById('adminShowGroupHeaders');
    if (showHeadersEl) showHeadersEl.checked = cfg.showGroupHeaders !== false;

    renderAdminCategoryOverrides();
    updateSortOptionVisuals();
};

window.resetCategorySortOverrides = () => {
    document.querySelectorAll('#adminCategoryOverridesList select').forEach(sel => {
        sel.value = 'default';
        sel.classList.remove('has-override');
    });
    updateAdminSortSummary();
};

window.saveAdminSortSettings = async () => {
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
        if (sel.value && sel.value !== 'default') {
            categoryOverrides[sel.dataset.catName] = sel.value;
        }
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

// --- SEKME 2: GÖRÜNÜM & MARKA ---
const updateAdminLogoPreview = () => {
    const img = document.getElementById('adminLogoPreviewImg');
    const empty = document.getElementById('adminLogoEmptyText');
    const removeBtn = document.getElementById('adminRemoveLogoBtn');
    if (appSettings.logoUrl && isSafeUrl(appSettings.logoUrl)) {
        if (img) { img.src = appSettings.logoUrl; img.style.display = 'block'; }
        if (empty) empty.style.display = 'none';
        if (removeBtn) removeBtn.style.display = 'inline-flex';
    } else {
        if (img) { img.style.display = 'none'; img.src = ''; }
        if (empty) empty.style.display = 'block';
        if (removeBtn) removeBtn.style.display = 'none';
    }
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
    const viewRadio = document.querySelector(`input[name="adminDefaultView"][value="${appSettings.defaultView}"]`)
        || document.querySelector('input[name="adminDefaultView"][value="grid"]');
    if (viewRadio) viewRadio.checked = true;

    document.getElementById('adminShowItemCount').checked = appSettings.showItemCount !== false;
    document.getElementById('adminShowCategoryTag').checked = Boolean(appSettings.showCategoryTag);
    document.getElementById('adminShowNewBadge').checked = Boolean(appSettings.showNewBadge);
    document.getElementById('adminNewBadgeDays').value = appSettings.newBadgeDays || 7;
    document.getElementById('adminSiteTitle').value = appSettings.siteTitle || DEFAULT_SETTINGS.siteTitle;
    document.getElementById('adminFooterText').value = appSettings.footerText || DEFAULT_SETTINGS.footerText;
    document.getElementById('adminAnnouncementEnabled').checked = Boolean(appSettings.announcementEnabled);
    document.getElementById('adminAnnouncementText').value = appSettings.announcementText || '';

    updateViewChoiceVisuals();
    updateAdminLogoPreview();
};

window.saveAdminAppearanceSettings = async () => {
    if (!auth.currentUser) return;
    const btn = document.getElementById('saveAppearanceBtn');
    const payload = {
        defaultView: document.querySelector('input[name="adminDefaultView"]:checked')?.value || 'grid',
        showItemCount: Boolean(document.getElementById('adminShowItemCount').checked),
        showCategoryTag: Boolean(document.getElementById('adminShowCategoryTag').checked),
        showNewBadge: Boolean(document.getElementById('adminShowNewBadge').checked),
        newBadgeDays: Math.max(1, Math.min(365, Number(document.getElementById('adminNewBadgeDays').value) || 7)),
        siteTitle: document.getElementById('adminSiteTitle').value.trim() || DEFAULT_SETTINGS.siteTitle,
        footerText: document.getElementById('adminFooterText').value.trim() || DEFAULT_SETTINGS.footerText,
        announcementEnabled: Boolean(document.getElementById('adminAnnouncementEnabled').checked),
        announcementText: document.getElementById('adminAnnouncementText').value.trim()
    };

    btn.disabled = true;
    try {
        userChoseView = false; // Admin yeni varsayılan görünümü hemen görebilsin
        await setDoc(doc(db, "settings", "general"), payload, { merge: true });
        showToast('Görünüm ve marka ayarları kaydedildi!');
    } catch (err) {
        console.error(err);
        showToast('Ayarlar kaydedilirken hata oluştu.', true);
    } finally {
        btn.disabled = false;
    }
};

// --- SEKME 3: ARŞİV SAĞLIĞI & İSTATİSTİKLER ---
const computeHealthIssues = () => {
    const validCatNames = new Set(categoryTree.map(c => c.name));
    const orphaned = [];
    const noImage = [];
    const noDesc = [];
    const titleCounts = new Map();

    allItems.forEach(item => {
        if (!item.category || !validCatNames.has(item.category)) orphaned.push(item);
        const hasImg = (Array.isArray(item.images) && item.images.length > 0) || Boolean(item.imageUrl);
        if (!hasImg) noImage.push(item);
        if (!item.description || !item.description.trim()) noDesc.push(item);
        const normTitle = (item.title || '').toLocaleLowerCase('tr-TR').trim();
        if (normTitle) titleCounts.set(normTitle, (titleCounts.get(normTitle) || 0) + 1);
    });

    const duplicates = allItems.filter(item => {
        const normTitle = (item.title || '').toLocaleLowerCase('tr-TR').trim();
        return normTitle && (titleCounts.get(normTitle) || 0) > 1;
    });

    return { orphaned, noImage, noDesc, duplicates };
};

window.setHealthFilter = (filter) => {
    currentHealthFilter = filter;
    document.querySelectorAll('#adminHealthFilters .health-pill').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.filter === filter);
    });
    renderAdminHealthList();
};

window.quickReassignCategory = async (itemId, selectEl) => {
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
    const items = map[currentHealthFilter] || [];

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

        if (currentHealthFilter === 'orphaned' && categoryTree.length > 0) {
            const sel = document.createElement('select');
            sel.className = 'cat-override-select';
            sel.style.width = '155px';
            sel.innerHTML = `<option value="">Kategori seç...</option>` + categoryTree.map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join('');
            const assignBtn = document.createElement('button');
            assignBtn.type = 'button';
            assignBtn.className = 'admin-secondary-btn';
            assignBtn.style.padding = '6px 10px';
            assignBtn.innerText = 'Ata';
            assignBtn.addEventListener('click', () => window.quickReassignCategory(item.id, sel));
            actions.appendChild(sel);
            actions.appendChild(assignBtn);
        }

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'admin-secondary-btn';
        editBtn.style.padding = '6px 11px';
        editBtn.innerHTML = '<i class="fa-solid fa-pen"></i> Düzenle';
        editBtn.addEventListener('click', () => window.editItemById(item.id));
        actions.appendChild(editBtn);

        row.appendChild(info);
        row.appendChild(actions);
        frag.appendChild(row);
    });
    listEl.appendChild(frag);
};

const renderAdminHealthTab = () => {
    const kpiGrid = document.getElementById('adminKpiGrid');
    const barsEl = document.getElementById('adminCategoryStatsBars');
    if (!kpiGrid || !barsEl) return;

    const totalImages = allItems.reduce((sum, item) => {
        if (Array.isArray(item.images) && item.images.length > 0) return sum + item.images.length;
        return sum + (item.imageUrl ? 1 : 0);
    }, 0);

    const newestItem = allItems.slice().sort((a, b) => getItemCreatedTime(b) - getItemCreatedTime(a))[0];
    const newestTitle = newestItem ? newestItem.title : '-';
    const newestDate = newestItem && getItemCreatedTime(newestItem)
        ? trShortDateFormatter.format(new Date(getItemCreatedTime(newestItem)))
        : '';

    const subCount = categoryTree.reduce((sum, c) => sum + (c.sub?.length || 0), 0);

    kpiGrid.innerHTML = `
        <div class="admin-kpi-card">
            <div class="admin-kpi-label">Toplam Eser</div>
            <div class="admin-kpi-val">${allItems.length}</div>
            <div class="admin-kpi-sub">Arşivdeki tüm kayıtlar</div>
        </div>
        <div class="admin-kpi-card">
            <div class="admin-kpi-label">Kategoriler</div>
            <div class="admin-kpi-val">${categoryTree.length}</div>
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

    // Kategori dağılım çubukları
    const counts = new Map();
    allItems.forEach(i => {
        const key = i.category || 'Kategorisiz';
        counts.set(key, (counts.get(key) || 0) + 1);
    });
    const rows = categoryTree.map(c => ({ name: c.name, count: counts.get(c.name) || 0 }));
    const known = new Set(categoryTree.map(c => c.name));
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

// --- SEKME 4: KATEGORİLER & ŞABLONLAR ---
const renderAdminTemplates = () => {
    const el = document.getElementById('adminTemplatesList');
    if (!el) return;
    if (savedTemplates.length === 0) {
        el.innerHTML = `<div class="admin-hint">Henüz kayıtlı özel şablonunuz yok. "+ EKLE" penceresindeki Özel Kanva sekmesinden oluşturabilirsiniz.</div>`;
        return;
    }
    const modNames = { images: 'Görseller', cast: 'Kişi/Kadro', desc: 'Açıklama', custom: 'Özel Veri' };
    el.innerHTML = '';
    savedTemplates.forEach(t => {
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
        delBtn.addEventListener('click', () => window.delTemplate(t.id));
        row.appendChild(delBtn);
        el.appendChild(row);
    });
};

const renderAdminStructureTab = () => {
    const el = document.getElementById('adminCatTreeSummary');
    if (el) {
        if (categoryTree.length === 0) {
            el.innerHTML = `<div class="admin-hint">Henüz kategori eklenmemiş.</div>`;
        } else {
            el.innerHTML = categoryTree.map(c => {
                const count = allItems.filter(i => i.category === c.name).length;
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

// --- SEKME 5: TAM ARŞİV JSON YEDEKLEME ---
window.exportArchiveBackup = () => {
    if (!auth.currentUser) return;
    const backup = {
        exportedAt: new Date().toISOString(),
        exportedBy: auth.currentUser.email || '',
        project: 'koleksiyoncubirdeli',
        version: 2,
        stats: {
            totalItems: allItems.length,
            totalCategories: categoryTree.length,
            totalTemplates: savedTemplates.length
        },
        settings: appSettings,
        categories: categoryTree,
        templates: savedTemplates,
        items: allItems
    };
    const jsonStr = JSON.stringify(backup, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `koleksiyoncubirdeli-yedek-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Tam arşiv yedeği indirildi (${allItems.length} eser).`);
};

// Admin panel canlı form dinleyicileri
document.querySelectorAll('input[name="adminSortMode"]').forEach(r => r.addEventListener('change', updateSortOptionVisuals));
document.getElementById('adminHybridType')?.addEventListener('change', updateSortOptionVisuals);
document.getElementById('adminHybridCount')?.addEventListener('input', updateAdminSortSummary);
document.getElementById('adminHybridDays')?.addEventListener('input', updateAdminSortSummary);
document.getElementById('adminGroupBy')?.addEventListener('change', updateAdminSortSummary);
document.querySelectorAll('input[name="adminDefaultView"]').forEach(r => r.addEventListener('change', updateViewChoiceVisuals));
document.getElementById('adminShowNewBadge')?.addEventListener('change', updateViewChoiceVisuals);

// --- NETFLIX DRAG TO SCROLL ---
window.isDraggingCard = false;
let isDown = false, startX, scrollLeft, slider = null;
document.addEventListener('mousedown', (e) => {
    slider = e.target.closest('.netflix-scroll');
    if (!slider) return;
    isDown = true;
    slider.classList.add('active');
    startX = e.pageX - slider.offsetLeft;
    scrollLeft = slider.scrollLeft;
    window.isDraggingCard = false;
});
document.addEventListener('mouseleave', () => {
    isDown = false;
    if (slider) slider.classList.remove('active');
});
document.addEventListener('mouseup', () => {
    isDown = false;
    if (slider) slider.classList.remove('active');
    setTimeout(() => { window.isDraggingCard = false; }, 0);
});
document.addEventListener('mousemove', (e) => {
    if (!isDown || !slider) return;
    e.preventDefault();
    const x = e.pageX - slider.offsetLeft;
    const walk = (x - startX) * 2;
    if (Math.abs(walk) > 5) window.isDraggingCard = true;
    slider.scrollLeft = scrollLeft - walk;
});

// --- BAŞLAT ---
subscribeSystemData();
loadData();
