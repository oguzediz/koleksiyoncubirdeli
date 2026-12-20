// === UYGULAMA GİRİŞ NOKTASI (ORCHESTRATOR & AUTH / FIRESTORE ABONELİKLERİ) ===
import {
    auth, db, collection, onSnapshot, query, orderBy, doc, setDoc,
    signInWithEmailAndPassword, onAuthStateChanged, signOut,
    isSafeUrl, cldLogo, uploadImageToCloud, ensureSortable
} from './firebase.js?v=2';
import { DEFAULT_SETTINGS, state, escapeHtml, debounce, showToast, mergeSettings } from './state.js?v=2';
import {
    syncGalleryNodes, renderGallery, changeView, openDetail, changeMainImg,
    checkDeepLink, attachNetflixSortable, destroyNetflixSortable, initNetflixDragScroll
} from './gallery.js?v=2';
import {
    renderSidebar, attachSidebarSortable, destroySidebarSortables,
    selectMain, selectSub, selectSubSub, selectAll, restoreSessionNav,
    toggleSidebar, closeMobileDrawer,
    hideAllFlyouts, wireFlyout, updateInCatSelect, updateSubSelect, updateSubSubSelect,
    openCatManager, renderCatMan, openEditCatModal, closeEditCatModal, saveEditCat, delCat,
    initSidebarListeners
} from './sidebar.js?v=2';
import {
    initWelcomeScreen, updateWelcomeLogo, updateWelcomeBackground,
    enterSiteFromWelcome, showWelcomeScreen
} from './home.js?v=2';
import {
    renderTemplateTabs, saveCustomTemplate, delTemplate, loadCustomTemplate,
    handleLocalImageSelect, removeExistingImage, removePendingImage, resetFormState,
    addDynamicFieldRow, setFormType, showModule, openModal, toggleEmojiPicker,
    addCastMember, removeTempCastImg, editCast, removeCast, editItemById,
    editCurrentItem, deleteCurrentItem, saveItem
} from './item-modal.js?v=2';
import {
    openAdminPanel, switchAdminTab, refreshAdminDynamicViews, updateAdminLogoPreview,
    resetCategorySortOverrides, saveAdminSortSettings, saveAdminAppearanceSettings, saveWelcomeBgSettings,
    setHealthFilter, quickReassignCategory, renderAdminTemplates,
    openCatManagerFromAdmin, exportArchiveBackup, initAdminPanelListeners
} from './admin-panel.js?v=2';

// --- GENEL AYARLARI UYGULA ---
const applyLogoVisual = (imgEl, rawUrl, brandStackEl = null) => {
    const trimmedUrl = cldLogo(rawUrl);
    imgEl.onload = () => {
        const ratio = imgEl.naturalHeight ? (imgEl.naturalWidth / imgEl.naturalHeight) : 1;
        const isSquareEmblem = ratio >= 0.8 && ratio <= 1.25;
        imgEl.classList.toggle('logo-emblem', isSquareEmblem);
        if (brandStackEl) brandStackEl.classList.toggle('show', isSquareEmblem);
    };
    imgEl.onerror = () => {
        // e_trim desteklemeyen veya dış kaynaklı bir görselse ham URL'ye geri dön
        if (imgEl.src !== rawUrl) imgEl.src = rawUrl;
    };
    imgEl.src = trimmedUrl;
};

const applyGeneralSettings = () => {
    const placeholder = document.getElementById('logoPlaceholder');
    const logoImg = document.getElementById('brandLogoImg');
    const brandStack = document.getElementById('brandTextStack');
    const brandNameMain = document.getElementById('brandNameMain');
    if (brandNameMain) {
        brandNameMain.innerText = (state.appSettings.footerText || DEFAULT_SETTINGS.footerText);
    }

    if (state.appSettings.logoUrl && isSafeUrl(state.appSettings.logoUrl)) {
        if (placeholder) placeholder.style.display = 'none';
        if (logoImg) {
            applyLogoVisual(logoImg, state.appSettings.logoUrl, brandStack);
            logoImg.style.display = 'block';
        }
    } else {
        if (placeholder) {
            placeholder.innerHTML = `<i class="fa-solid fa-image"></i> <span class="cat-text-name">${escapeHtml(state.appSettings.footerText || 'Koleksiyon')}</span>`;
            placeholder.style.display = 'block';
        }
        if (logoImg) {
            logoImg.style.display = 'none';
            logoImg.src = '';
            logoImg.classList.remove('logo-emblem');
        }
        if (brandStack) brandStack.classList.remove('show');
    }

    document.title = state.appSettings.siteTitle || DEFAULT_SETTINGS.siteTitle;
    const footerEl = document.getElementById('sidebarFooterText');
    if (footerEl) footerEl.innerText = state.appSettings.footerText || DEFAULT_SETTINGS.footerText;

    const banner = document.getElementById('announcementBanner');
    const bannerText = document.getElementById('announcementTextDisplay');
    if (banner && bannerText) {
        if (state.appSettings.announcementEnabled && state.appSettings.announcementText?.trim()) {
            bannerText.innerText = state.appSettings.announcementText.trim();
            banner.style.display = 'flex';
        } else {
            banner.style.display = 'none';
        }
    }

    let savedView = null;
    try { savedView = sessionStorage.getItem('kbd_view'); } catch {}
    if (savedView && ['grid', 'list', 'masonry'].includes(savedView)) {
        state.userChoseView = true;
        state.viewMode = savedView;
        document.querySelectorAll('.view-switch-btn').forEach(b => b.classList.remove('active'));
        document.getElementById(`v-${state.viewMode}`)?.classList.add('active');
    } else if (!state.userChoseView && ['grid', 'list', 'masonry'].includes(state.appSettings.defaultView)) {
        state.viewMode = state.appSettings.defaultView;
        document.querySelectorAll('.view-switch-btn').forEach(b => b.classList.remove('active'));
        document.getElementById(`v-${state.viewMode}`)?.classList.add('active');
    }

    syncGalleryNodes();
    renderGallery();
    updateWelcomeLogo();
    updateWelcomeBackground();

    if (document.getElementById('adminModal')?.classList.contains('show')) {
        updateAdminLogoPreview();
    }
};

// --- GENEL KAPATMA & AUTH ---
const closeAll = (updateUrl = true) => {
    resetFormState();
    document.querySelectorAll('.modal').forEach(m => m.classList.remove('show'));
    document.getElementById('detailPanel')?.classList.remove('open');
    document.getElementById('globalOverlay')?.classList.remove('show');
    document.getElementById('sidebar')?.classList.remove('mobile-open');
    state.activeId = null;

    if (updateUrl && new URLSearchParams(location.search).has('item')) {
        const url = new URL(window.location);
        url.searchParams.delete('item');
        history.pushState({ kbdPage: 'archive' }, '', url);
    }
};

const openLoginModal = () => {
    document.getElementById('sidebar')?.classList.remove('mobile-open');
    document.getElementById('loginModal').classList.add('show');
    document.getElementById('globalOverlay').classList.add('show');
};

const loginUser = async () => {
    const email = document.getElementById('loginEmail').value.trim();
    const pass = document.getElementById('loginPassword').value;
    const errorDiv = document.getElementById('loginError');
    errorDiv.style.display = 'none';
    try {
        await signInWithEmailAndPassword(auth, email, pass);
        closeAll();
        showToast('Yönetici oturumu açıldı.');
    } catch {
        errorDiv.innerText = "Hatalı e-posta veya şifre.";
        errorDiv.style.display = 'block';
    }
};

const logoutUser = async () => {
    await signOut(auth);
    closeAll();
    showToast('Oturum kapatıldı.');
};

const handleLogoClick = () => {
    if (!auth.currentUser) {
        showWelcomeScreen();
        return;
    }
    openAdminPanel('appearance');
};

const uploadLogo = async (e) => {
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
        state.appSettings.logoUrl = uploadedUrl;
        await setDoc(doc(db, "settings", "general"), { logoUrl: uploadedUrl }, { merge: true });
        applyGeneralSettings();
        showToast('Site logosu güncellendi.');
    } catch (err) {
        console.error(err);
        applyGeneralSettings();
        showToast('Logo yüklenirken hata oluştu. Yetkinizi kontrol edin.', true);
    }
};

const removeSiteLogo = async () => {
    if (!auth.currentUser || !state.appSettings.logoUrl) return;
    if (!confirm('Site logosunu kaldırmak istediğinize emin misiniz?')) return;
    try {
        state.appSettings.logoUrl = '';
        await setDoc(doc(db, "settings", "general"), { logoUrl: '' }, { merge: true });
        applyGeneralSettings();
        showToast('Logo kaldırıldı.');
    } catch (err) {
        console.error(err);
        showToast('Logo kaldırılırken hata oluştu.', true);
    }
};

// --- AUTH DURUM TAKİBİ ---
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
            if (state.viewMode === 'list') attachNetflixSortable();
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

        ['adminModal', 'addModal', 'catModal', 'editCatModal'].forEach(mid => {
            document.getElementById(mid)?.classList.remove('show');
        });
        if (!document.getElementById('detailPanel')?.classList.contains('open')) {
            document.getElementById('globalOverlay')?.classList.remove('show');
        }
    }
});

// --- FIRESTORE CANLI ABONELİKLERİ ---
const subscribeAll = () => {
    onSnapshot(doc(db, "settings", "general"), (snap) => {
        state.appSettings = mergeSettings(snap.exists() ? snap.data() : {});
        applyGeneralSettings();
    }, (err) => console.error('Genel ayarlar okunamadı:', err));

    onSnapshot(doc(db, "settings", "categories"), (snap) => {
        state.categoryTree = snap.exists() ? (snap.data().tree || []) : [];
        renderSidebar();
        restoreSessionNav();
        updateInCatSelect();
        if (document.getElementById('catModal')?.classList.contains('show')) renderCatMan();
        if (document.getElementById('adminModal')?.classList.contains('show')) refreshAdminDynamicViews();
        if (state.viewMode === 'list') renderGallery();
    }, (err) => console.error('Kategoriler okunamadı:', err));

    onSnapshot(doc(db, "settings", "templates"), (snap) => {
        state.savedTemplates = snap.exists() ? (snap.data().list || []) : [];
        renderTemplateTabs();
        if (document.getElementById('adminModal')?.classList.contains('show')) renderAdminTemplates();
    }, (err) => console.error('Şablonlar okunamadı:', err));

    onSnapshot(query(collection(db, "arsiv"), orderBy("timestamp", "desc")), (s) => {
        state.allItems = s.docs.map(d => ({ id: d.id, ...d.data() }));
        syncGalleryNodes();
        renderGallery();
        updateWelcomeBackground();
        if (document.getElementById('adminModal')?.classList.contains('show')) refreshAdminDynamicViews();
        if (!state.deepLinkChecked) {
            state.deepLinkChecked = true;
            checkDeepLink();
        }
    }, (err) => {
        console.error('Arşiv verisi yüklenemedi:', err);
        showToast('Arşiv verileri alınırken bağlantı hatası oluştu.', true);
    });
};

// --- HTML OLAY BAĞLANTILARI (WINDOW KÖPRÜSÜ) ---
Object.assign(window, {
    closeAll,
    openLoginModal,
    loginUser,
    logoutUser,
    handleLogoClick,
    uploadLogo,
    removeSiteLogo,
    renderGallery,
    changeView,
    openDetail,
    changeMainImg,
    enterSiteFromWelcome,
    showWelcomeScreen,
    selectMain,
    selectSub,
    selectSubSub,
    selectAll,
    toggleSidebar,
    closeMobileDrawer,
    hideAllFlyouts,
    wireFlyout,
    updateSubSelect,
    updateSubSubSelect,
    openCatManager,
    openEditCatModal,
    closeEditCatModal,
    saveEditCat,
    delCat,
    saveCustomTemplate,
    delTemplate,
    loadCustomTemplate,
    handleLocalImageSelect,
    removeExistingImage,
    removePendingImage,
    addDynamicFieldRow,
    setFormType,
    showModule,
    openModal,
    toggleEmojiPicker,
    addCastMember,
    removeTempCastImg,
    editCast,
    removeCast,
    editItemById,
    editCurrentItem,
    deleteCurrentItem: () => deleteCurrentItem(closeAll),
    saveItem: () => saveItem(closeAll),
    openAdminPanel,
    switchAdminTab,
    resetCategorySortOverrides,
    saveAdminSortSettings,
    saveAdminAppearanceSettings,
    saveWelcomeBgSettings,
    setHealthFilter,
    quickReassignCategory,
    openCatManagerFromAdmin,
    exportArchiveBackup
});

// --- GENEL OLAY DİNLEYİCİLERİ VE BAŞLATMA ---
document.getElementById('searchInput')?.addEventListener('input', debounce(() => renderGallery(), 160));

document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && state.currentPage === 'home' && !document.getElementById('welcomeScreen')?.classList.contains('is-hidden')) {
        enterSiteFromWelcome();
        return;
    }
    if (e.key === 'Escape') {
        if (document.getElementById('editCatModal')?.classList.contains('show')) {
            closeEditCatModal();
        } else if (document.querySelector('.modal.show') || document.getElementById('detailPanel')?.classList.contains('open')) {
            closeAll();
        }
    }
});

window.addEventListener('popstate', (e) => {
    const id = new URLSearchParams(location.search).get('item');
    if (id) {
        enterSiteFromWelcome(false);
        openDetail(id, false);
        return;
    }
    closeAll(false);
    if (e.state?.kbdPage === 'welcome') {
        showWelcomeScreen(false);
    } else if (e.state?.kbdPage === 'archive') {
        enterSiteFromWelcome(false);
    }
});

initWelcomeScreen();
initSidebarListeners();
initAdminPanelListeners();
initNetflixDragScroll();
subscribeAll();
