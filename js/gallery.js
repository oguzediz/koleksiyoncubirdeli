// === GALERİ GÖRÜNÜMÜ, ARTIRIMSAL KART ÖNBELLEĞİ, NETFLIX VE DETAY PANELİ ===
import { auth, db, doc, setDoc, isSafeUrl, safeUrl, isCloudinaryUrl, cldThumb, cldBlur, cldFull, cldMini } from './firebase.js';
import { state, escapeHtml, getItemCreatedTime } from './state.js';
import { sortItems } from './sorting.js';

let galleryDOMNodes = {};
let galleryCardSignatures = {};
let detailImagesList = [];
let detailImageIndex = 0;

const isItemNew = (item) => {
    if (!state.appSettings.showNewBadge) return false;
    const created = getItemCreatedTime(item);
    if (!created) return false;
    const days = Math.max(1, Number(state.appSettings.newBadgeDays) || 7);
    return (Date.now() - created) <= days * 86400000;
};

const populateCardElement = (card, item) => {
    const coverUrl = (item.images && item.images.length > 0) ? item.images[0] : item.imageUrl;
    const safeTitle = escapeHtml(item.title || 'İsimsiz Eser');
    const tagHtml = (state.appSettings.showCategoryTag && item.category)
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

const buildCardElement = (item) => {
    const card = document.createElement('div');
    card.className = 'card';
    card.dataset.id = item.id;
    card.addEventListener('click', () => {
        if (!window.isDraggingCard) openDetail(item.id);
    });
    populateCardElement(card, item);
    return card;
};

const getCardSignature = (item) => {
    const coverUrl = (item.images && item.images.length > 0) ? item.images[0] : (item.imageUrl || '');
    return [
        item.title || '',
        coverUrl,
        item.category || '',
        state.appSettings.showCategoryTag ? '1' : '0',
        isItemNew(item) ? '1' : '0'
    ].join('|');
};

export const syncGalleryNodes = () => {
    const activeIds = new Set();
    state.allItems.forEach(item => {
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

export const destroyNetflixSortable = () => {
    if (window.netflixSortable) {
        try { window.netflixSortable.destroy(); } catch {}
        window.netflixSortable = null;
    }
};

export const attachNetflixSortable = () => {
    destroyNetflixSortable();
    const grid = document.getElementById('galleryGrid');
    const search = document.getElementById('searchInput')?.value.trim() || '';
    if (!grid || !auth.currentUser || !window.Sortable || state.viewMode !== 'list') return;
    if (state.currentMain !== 'Tümü' || search || state.currentSub) return;

    window.netflixSortable = window.Sortable.create(grid, {
        handle: '.netflix-drag-handle',
        animation: 150,
        onEnd: async (evt) => {
            const draggedId = evt.item.getAttribute('data-id');
            const nextNode = evt.item.nextElementSibling;
            const nextId = nextNode ? nextNode.getAttribute('data-id') : null;
            const oldIdx = state.categoryTree.findIndex(c => c.id === draggedId);
            if (oldIdx > -1) {
                const item = state.categoryTree.splice(oldIdx, 1)[0];
                if (nextId) {
                    const newIdx = Math.max(0, state.categoryTree.findIndex(c => c.id === nextId));
                    state.categoryTree.splice(newIdx, 0, item);
                } else {
                    state.categoryTree.push(item);
                }
                await setDoc(doc(db, "settings", "categories"), { tree: state.categoryTree });
            }
        }
    });
};

export const renderGallery = () => {
    const grid = document.getElementById('galleryGrid');
    if (!grid) return;
    grid.className = `${state.viewMode}-view`;

    const search = (document.getElementById('searchInput')?.value || '').toLocaleLowerCase('tr-TR').trim();
    const visibleItems = [];

    for (let i = 0; i < state.allItems.length; i++) {
        const item = state.allItems[i];
        const matchMain = state.currentMain === 'Tümü' || item.category === state.currentMain;
        if (!matchMain) continue;
        const matchSub = !state.currentSub || item.subCategory === state.currentSub;
        if (!matchSub) continue;
        const matchSubSub = !state.currentSubSub || item.subSubCategory === state.currentSubSub;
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

    const countBadge = document.getElementById('itemCountBadge');
    if (countBadge) {
        if (state.appSettings.showItemCount) {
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

    if (state.viewMode === 'list') {
        const byCat = new Map();
        visibleItems.forEach(item => {
            const key = item.category || '';
            if (!byCat.has(key)) byCat.set(key, []);
            byCat.get(key).push(item);
        });

        state.categoryTree.forEach(cat => {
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
        const activeCatForSort = state.currentMain !== 'Tümü' ? state.currentMain : null;
        const sorted = sortItems(visibleItems, activeCatForSort);
        const showHeaders = sorted.mode === 'hybrid_grouped_az'
            && state.appSettings.sortConfig?.showGroupHeaders !== false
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

export const changeView = (mode, manual = false) => {
    if (!['grid', 'list', 'masonry'].includes(mode)) return;
    if (manual) state.userChoseView = true;
    state.viewMode = mode;
    document.querySelectorAll('.view-switch-btn').forEach(b => b.classList.remove('active'));
    document.getElementById(`v-${mode}`)?.classList.add('active');
    renderGallery();
};

export const openDetail = (id, updateUrl = true) => {
    const item = state.allItems.find(i => i.id === id);
    if (!item) return;
    state.activeId = id;
    const visual = document.getElementById('panelVisual');
    const thumbsCont = document.getElementById('galleryThumbnails');
    const rawImages = (Array.isArray(item.images) && item.images.length > 0)
        ? item.images.filter(isSafeUrl)
        : (isSafeUrl(item.imageUrl) ? [item.imageUrl] : []);

    detailImagesList = rawImages;
    detailImageIndex = 0;

    if (detailImagesList.length > 0) {
        const coverUrl = detailImagesList[0];
        const blurClass = isCloudinaryUrl(coverUrl) ? 'img-blur' : 'img-blur img-blur-local';
        const multiControls = detailImagesList.length > 1
            ? `<button type="button" class="detail-nav-btn prev-btn" id="detailPrevBtn" title="Önceki Görsel" aria-label="Önceki Görsel"><i class="fa-solid fa-chevron-left"></i></button>
               <button type="button" class="detail-nav-btn next-btn" id="detailNextBtn" title="Sonraki Görsel" aria-label="Sonraki Görsel"><i class="fa-solid fa-chevron-right"></i></button>
               <div class="detail-img-counter" id="detailImgCounter">1 / ${detailImagesList.length}</div>`
            : '';
        visual.innerHTML = `<div class="img-container" style="height:450px;">${multiControls}<img src="${escapeHtml(cldBlur(coverUrl))}" id="mainBlur" class="${blurClass}" alt="" aria-hidden="true"><img src="${escapeHtml(cldFull(coverUrl))}" id="mainImg" class="img-front" alt="${escapeHtml(item.title)}"></div>`;

        if (detailImagesList.length > 1) {
            document.getElementById('detailPrevBtn')?.addEventListener('click', () => stepDetailImage(-1));
            document.getElementById('detailNextBtn')?.addEventListener('click', () => stepDetailImage(1));

            thumbsCont.style.display = 'flex';
            thumbsCont.innerHTML = '';
            detailImagesList.forEach((img, idx) => {
                const tImg = document.createElement('img');
                tImg.src = cldMini(img);
                tImg.className = `thumb-img${idx === 0 ? ' active' : ''}`;
                tImg.alt = `${item.title || 'Görsel'} ${idx + 1}`;
                tImg.addEventListener('click', () => setDetailImageIndex(idx));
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

export const setDetailImageIndex = (index) => {
    if (detailImagesList.length === 0) return;
    const total = detailImagesList.length;
    detailImageIndex = ((index % total) + total) % total;
    const url = detailImagesList[detailImageIndex];

    const mainImg = document.getElementById('mainImg');
    const mainBlur = document.getElementById('mainBlur');
    const counter = document.getElementById('detailImgCounter');
    if (mainImg) mainImg.src = cldFull(url);
    if (mainBlur) {
        mainBlur.src = cldBlur(url);
        mainBlur.className = isCloudinaryUrl(url) ? 'img-blur' : 'img-blur img-blur-local';
    }
    if (counter) counter.innerText = `${detailImageIndex + 1} / ${total}`;

    const thumbs = document.querySelectorAll('#galleryThumbnails .thumb-img');
    thumbs.forEach((img, idx) => {
        const isActive = idx === detailImageIndex;
        img.classList.toggle('active', isActive);
        if (isActive) {
            img.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        }
    });
};

export const stepDetailImage = (delta) => {
    if (detailImagesList.length <= 1) return;
    setDetailImageIndex(detailImageIndex + delta);
};

export const changeMainImg = (url, el) => {
    const idx = detailImagesList.indexOf(url);
    if (idx > -1) {
        setDetailImageIndex(idx);
        return;
    }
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

export const checkDeepLink = () => {
    const id = new URLSearchParams(location.search).get('item');
    if (id) openDetail(id, false);
};

export const initNetflixDragScroll = () => {
    document.addEventListener('keydown', (e) => {
        if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
        if (!document.getElementById('detailPanel')?.classList.contains('open')) return;
        if (e.key === 'ArrowRight') stepDetailImage(1);
        else if (e.key === 'ArrowLeft') stepDetailImage(-1);
    });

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
};
