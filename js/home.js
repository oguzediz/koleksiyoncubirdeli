// === TAM EKRAN KARŞILAMA SAYFASI (ARKA PLANDA AKAN KOLEKSİYON GÖRSELLERİ) ===
import { isSafeUrl, cldLogo, cldWall } from './firebase.js?v=2';
import { state, escapeHtml, showToast } from './state.js?v=2';

const CONTACT_EMAIL = 'koleksiyoncu1deli@gmail.com';
let lastWallSignature = '';

// Seçili kaynağa (Tüm Arşiv veya Seçili Kategoriler) göre farklı eserlerin görsellerini harmanlar
export const collectArchiveImages = (
    mode = state.appSettings.welcomeBgMode,
    selectedCategories = state.appSettings.welcomeBgCategories,
    allowFallback = true
) => {
    let sourceItems = state.allItems;
    if (mode === 'categories' && Array.isArray(selectedCategories) && selectedCategories.length > 0) {
        const catSet = new Set(selectedCategories);
        const filtered = state.allItems.filter(item => catSet.has(item.category));
        const hasAnyImage = filtered.some(item =>
            (Array.isArray(item.images) && item.images.some(isSafeUrl)) || isSafeUrl(item.imageUrl)
        );
        if (hasAnyImage || !allowFallback) {
            sourceItems = filtered;
        }
    }

    const perItemLists = sourceItems
        .map(item => {
            const raw = Array.isArray(item.images) && item.images.length > 0
                ? item.images
                : (item.imageUrl ? [item.imageUrl] : []);
            return raw.filter(isSafeUrl);
        })
        .filter(arr => arr.length > 0);

    const urls = [];
    const seen = new Set();
    const maxLen = Math.max(0, ...perItemLists.map(a => a.length));
    for (let depth = 0; depth < maxLen; depth++) {
        for (let i = 0; i < perItemLists.length; i++) {
            const u = perItemLists[i][depth];
            if (u && !seen.has(u)) {
                seen.add(u);
                urls.push(u);
            }
        }
    }

    // "Arka Planı Güncelle" tetiklendiğinde görsel dizilimini tazelemek için seed kaydırması uygula
    const seed = Number(state.appSettings.welcomeBgSeed || 0);
    if (seed > 0 && urls.length > 1) {
        const shift = seed % urls.length;
        return [...urls.slice(shift), ...urls.slice(0, shift)];
    }
    return urls;
};

// Her şeritte hafif ve kesintisiz sonsuz akış için dengeli sayıda görsel üretir
const buildRowTrackHtml = (sourceUrls, offset) => {
    if (sourceUrls.length === 0) return '';
    const rotated = sourceUrls.map((_, i) => sourceUrls[(i + offset) % sourceUrls.length]);
    const targetTiles = 12;
    const half = [];
    while (half.length < targetTiles) {
        half.push(...rotated);
    }
    const trimmedHalf = half.slice(0, targetTiles);
    const doubled = [...trimmedHalf, ...trimmedHalf];
    return doubled
        .map(u => `<div class="welcome-bg-tile"><img src="${escapeHtml(cldWall(u))}" alt="" loading="eager" decoding="async"></div>`)
        .join('');
};

export const updateWelcomeBackground = (force = false) => {
    const stage = document.getElementById('welcomeBgStage');
    if (!stage) return;
    const urls = collectArchiveImages();
    if (urls.length === 0) return;

    const modeKey = state.appSettings.welcomeBgMode || 'all';
    const catsKey = (state.appSettings.welcomeBgCategories || []).join(',');
    const seedKey = state.appSettings.welcomeBgSeed || 0;
    const sig = `${modeKey}:${catsKey}:${seedKey}:${urls.length}:${urls[0]}:${urls[urls.length - 1]}`;
    if (!force && sig === lastWallSignature) return;
    lastWallSignature = sig;

    const step = Math.max(1, Math.floor(urls.length / 3));
    stage.innerHTML = `
        <div class="welcome-marquee-row row-left-slow">${buildRowTrackHtml(urls, 0)}</div>
        <div class="welcome-marquee-row row-right">${buildRowTrackHtml(urls, step)}</div>
        <div class="welcome-marquee-row row-left-fast">${buildRowTrackHtml(urls, step * 2)}</div>
    `;
    requestAnimationFrame(() => stage.classList.add('ready'));
};

export const updateWelcomeLogo = () => {
    const wrap = document.getElementById('welcomeLogoWrap');
    if (!wrap) return;
    const brandName = state.appSettings.footerText || 'koleksiyoncubirdeli';
    const hasLogo = state.appSettings.logoUrl && isSafeUrl(state.appSettings.logoUrl);
    const emblemHtml = hasLogo
        ? `<img src="${escapeHtml(cldLogo(state.appSettings.logoUrl))}" class="welcome-logo-img" id="welcomeLogoImg" alt="Site Logosu">`
        : `<div class="welcome-logo-fallback"><i class="fa-solid fa-box-archive"></i></div>`;

    wrap.innerHTML = `
        ${emblemHtml}
        <div class="welcome-brand-tag">${escapeHtml(brandName)}</div>
    `;

    const imgEl = document.getElementById('welcomeLogoImg');
    if (imgEl && hasLogo) {
        imgEl.onerror = () => {
            if (imgEl.src !== state.appSettings.logoUrl) {
                imgEl.src = state.appSettings.logoUrl;
            }
        };
    }
};

export const enterSiteFromWelcome = (pushHistory = true) => {
    const screen = document.getElementById('welcomeScreen');
    state.currentPage = 'archive';
    try { sessionStorage.setItem('kbd_entered', '1'); } catch {}

    if (pushHistory && history.state?.kbdPage !== 'archive') {
        history.pushState({ kbdPage: 'archive' }, '', window.location.href);
    }

    if (!screen || screen.classList.contains('is-hidden')) {
        document.documentElement.classList.add('welcome-skip');
        return;
    }

    screen.classList.add('is-leaving');
    setTimeout(() => {
        screen.classList.add('is-hidden');
        document.documentElement.classList.add('welcome-skip');
    }, 560);
};

export const showWelcomeScreen = (pushHistory = true) => {
    const screen = document.getElementById('welcomeScreen');
    if (!screen) return;
    state.currentPage = 'home';
    try { sessionStorage.removeItem('kbd_entered'); } catch {}
    document.documentElement.classList.remove('welcome-skip');

    if (pushHistory && history.state?.kbdPage !== 'welcome') {
        const url = new URL(window.location.href);
        url.searchParams.delete('item');
        history.pushState({ kbdPage: 'welcome' }, '', url);
    }

    updateWelcomeLogo();
    updateWelcomeBackground();
    screen.classList.remove('is-hidden');
    requestAnimationFrame(() => {
        screen.classList.remove('is-leaving');
    });
};

export const initWelcomeScreen = () => {
    const screen = document.getElementById('welcomeScreen');
    if (!screen) return;

    screen.innerHTML = `
        <div class="welcome-bg-stage" id="welcomeBgStage" aria-hidden="true"></div>
        <div class="welcome-bg-vignette" aria-hidden="true"></div>
        <div class="welcome-scroll-shell">
            <article class="welcome-card">
                <div class="welcome-logo-wrap" id="welcomeLogoWrap"></div>
                <h1 class="welcome-title">Merhaba, koleksiyonuma hoş geldiniz</h1>
                <div class="welcome-divider" aria-hidden="true"><span>✦</span></div>

                <div class="welcome-body">
                    <p>Biriktirdiğim bütün koleksiyonları görsel olarak sizlerle buluşturmak için burayı hazırladım.</p>
                    <p>Umarım güzel vakit geçirirsiniz.</p>
                    <p>Koleksiyonuma yeni parçalar eklendikçe siteyi güncelleyeceğim.</p>
                </div>

                <div class="welcome-contact">
                    <div class="welcome-contact-text">Koleksiyonumla ilgili geri dönüşleriniz olursa</div>
                    <div class="welcome-mail-row">
                        <a href="mailto:${CONTACT_EMAIL}" class="welcome-mail-link">
                            <i class="fa-regular fa-envelope"></i>
                            <span>${CONTACT_EMAIL}</span>
                        </a>
                        <button type="button" class="welcome-copy-btn" id="copyWelcomeEmailBtn" title="E-posta adresini kopyala" aria-label="E-posta adresini kopyala">
                            <i class="fa-regular fa-copy"></i>
                        </button>
                    </div>
                    <div class="welcome-contact-text">adresinden ulaşabilirsiniz.</div>
                </div>

                <div class="welcome-quote">
                    <blockquote>Hayatı yaşarken biriktirdiğimiz tek şey anılar olmamalı….</blockquote>
                </div>

                <button type="button" class="welcome-enter-btn" id="welcomeEnterBtn">
                    <span>Koleksiyona Gir</span>
                    <i class="fa-solid fa-arrow-right"></i>
                </button>
            </article>
        </div>
    `;

    updateWelcomeLogo();
    updateWelcomeBackground();

    // Oturumda zaten giriş yapılmışsa veya ?item= paylaşım linki açılmışsa karşılama ekranını tamamen kapalı başlat
    if (state.currentPage === 'archive') {
        document.documentElement.classList.add('welcome-skip');
        screen.classList.add('is-leaving', 'is-hidden');
        if (!history.state?.kbdPage) {
            history.replaceState({ ...history.state, kbdPage: 'archive' }, '', window.location.href);
        }
    } else {
        document.documentElement.classList.remove('welcome-skip');
        if (!history.state?.kbdPage) {
            history.replaceState({ kbdPage: 'welcome' }, '', window.location.href);
        }
    }

    document.getElementById('welcomeEnterBtn')?.addEventListener('click', () => enterSiteFromWelcome(true));

    document.getElementById('copyWelcomeEmailBtn')?.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(CONTACT_EMAIL);
            showToast('E-posta adresi kopyalandı.');
        } catch {
            showToast(CONTACT_EMAIL);
        }
    });
};
