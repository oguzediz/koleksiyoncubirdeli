// === AÇILIŞ / HOŞ GELDİNİZ SAYFASI MODÜLÜ ===
import { isSafeUrl, safeUrl, cldLogo } from './firebase.js';
import { state, escapeHtml, showToast } from './state.js';

const CONTACT_EMAIL = 'koleksiyoncu1deli@gmail.com';

export const renderHomePage = ({ onExploreAll, onSelectCategory } = {}) => {
    const homeEl = document.getElementById('homeView');
    if (!homeEl) return;

    const hasLogo = state.appSettings.logoUrl && isSafeUrl(state.appSettings.logoUrl);
    const emblemHtml = hasLogo
        ? `<img src="${escapeHtml(cldLogo(state.appSettings.logoUrl))}" class="home-logo-img" id="homeLogoImg" alt="Site Logosu">`
        : `<div class="home-fallback-seal"><i class="fa-solid fa-box-archive"></i></div>`;

    const catPillsHtml = state.categoryTree.map(cat => {
        const iconHtml = isSafeUrl(cat.iconUrl)
            ? `<img src="${escapeHtml(safeUrl(cat.iconUrl))}" alt="">`
            : `<i class="fa-solid fa-folder"></i>`;
        return `<button type="button" class="home-cat-pill" data-home-cat-id="${escapeHtml(cat.id)}">${iconHtml}<span>${escapeHtml(cat.name)}</span></button>`;
    }).join('');

    homeEl.innerHTML = `
        <article class="home-card">
            <header class="home-header">
                <div class="home-emblem-wrap">${emblemHtml}</div>
                <div class="home-kicker">${escapeHtml(state.appSettings.footerText || 'koleksiyoncubirdeli')}</div>
                <h1 class="home-title">Merhaba, koleksiyonuma hoş geldiniz</h1>
            </header>

            <div class="home-ornament" aria-hidden="true"><span>✦</span></div>

            <div class="home-letter">
                <p>Biriktirdiğim bütün koleksiyonları görsel olarak sizlerle buluşturmak için burayı hazırladım.</p>
                <p>Umarım güzel vakit geçirirsiniz.</p>
                <p>Koleksiyonuma yeni parçalar eklendikçe siteyi güncelleyeceğim.</p>
            </div>

            <div class="home-contact-box">
                <div class="home-contact-label">Koleksiyonumla ilgili geri dönüşleriniz olursa</div>
                <div class="home-contact-row">
                    <a href="mailto:${CONTACT_EMAIL}" class="home-mail-link">
                        <i class="fa-regular fa-envelope"></i>
                        <span>${CONTACT_EMAIL}</span>
                    </a>
                    <button type="button" class="home-copy-mail-btn" id="copyWelcomeEmailBtn" title="E-posta adresini kopyala" aria-label="E-posta adresini kopyala">
                        <i class="fa-regular fa-copy"></i>
                    </button>
                </div>
                <div class="home-contact-label">adresinden ulaşabilirsiniz.</div>
            </div>

            <div class="home-motto">
                <blockquote>Hayatı yaşarken biriktirdiğimiz tek şey anılar olmamalı….</blockquote>
            </div>

            <div class="home-actions">
                <button type="button" class="home-explore-btn" id="homeExploreAllBtn">
                    <span>Koleksiyonu Keşfet</span>
                    <i class="fa-solid fa-arrow-right"></i>
                </button>
                ${catPillsHtml ? `<div class="home-quick-cats" id="homeQuickCats">${catPillsHtml}</div>` : ''}
            </div>
        </article>
    `;

    const homeLogoImg = document.getElementById('homeLogoImg');
    if (homeLogoImg && hasLogo) {
        homeLogoImg.onerror = () => {
            if (homeLogoImg.src !== state.appSettings.logoUrl) {
                homeLogoImg.src = state.appSettings.logoUrl;
            }
        };
    }

    document.getElementById('copyWelcomeEmailBtn')?.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(CONTACT_EMAIL);
            showToast('E-posta adresi kopyalandı.');
        } catch {
            showToast(CONTACT_EMAIL);
        }
    });

    document.getElementById('homeExploreAllBtn')?.addEventListener('click', () => {
        onExploreAll?.();
    });

    document.getElementById('homeQuickCats')?.addEventListener('click', (e) => {
        const pill = e.target.closest('[data-home-cat-id]');
        if (!pill) return;
        const cat = state.categoryTree.find(c => c.id === pill.dataset.homeCatId);
        if (cat) onSelectCategory?.(cat);
    });
};
