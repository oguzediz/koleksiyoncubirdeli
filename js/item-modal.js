// === ESER EKLEME / DÜZENLEME MODALI, KADRO, ŞABLONLAR VE LAZY EMOJİ ===
import { auth, db, collection, addDoc, doc, setDoc, updateDoc, deleteDoc, isSafeUrl, safeUrl, cldMini, uploadImageToCloud } from './firebase.js?v=2';
import { state, escapeHtml, showToast } from './state.js?v=2';
import { updateSubSelect, updateSubSubSelect } from './sidebar.js?v=2';

let currentCastArray = [];
let currentImagesArray = [];
let pendingImageFiles = [];
let activePreviewObjectUrls = [];
let emojiModulePromise = null;

const ensureEmojiPicker = async () => {
    if (!emojiModulePromise) {
        emojiModulePromise = import('./emoji-picker.js?v=2').then((mod) => {
            mod.initEmojiPicker();
            return mod;
        });
    }
    return emojiModulePromise;
};

export const revokePreviewUrls = () => {
    activePreviewObjectUrls.forEach(u => { try { URL.revokeObjectURL(u); } catch {} });
    activePreviewObjectUrls = [];
};

export const renderTemplateTabs = () => {
    const el = document.getElementById('savedTemplatesList');
    if (!el) return;
    el.innerHTML = state.savedTemplates.map(t => `
        <div class="tab-btn" id="tab-${escapeHtml(t.id)}" onclick="window.loadCustomTemplate('${escapeHtml(t.id)}')">
            <i class="fa-solid fa-star" style="color:var(--accent-color)"></i>
            <span>${escapeHtml(t.name)}</span>
            <i class="fa-solid fa-trash admin-only" style="margin-left:auto; font-size:12px; color:var(--text-muted);" onclick="window.delTemplate('${escapeHtml(t.id)}', event)"></i>
        </div>`).join('');
};

export const saveCustomTemplate = async () => {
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

    state.savedTemplates.push({ id: Date.now().toString(), name: name.trim(), activeMods, fields, type: 'ozel' });
    await setDoc(doc(db, "settings", "templates"), { list: state.savedTemplates });
    showToast('Şablon kaydedildi!');
};

export const delTemplate = async (id, e) => {
    if (e) e.stopPropagation();
    if (!auth.currentUser) return;
    if (confirm('Şablon silinsin mi?')) {
        state.savedTemplates = state.savedTemplates.filter(t => t.id !== id);
        await setDoc(doc(db, "settings", "templates"), { list: state.savedTemplates });
        showToast('Şablon silindi.');
    }
};

export const loadCustomTemplate = (id) => {
    const t = state.savedTemplates.find(x => x.id === id);
    if (!t) return;
    document.getElementById('currentItemType').value = t.id;
    document.querySelectorAll('#addModal .tab-btn').forEach(tb => tb.classList.remove('active'));
    document.getElementById(`tab-${id}`)?.classList.add('active');

    document.getElementById('moduleToolbar').style.display = 'flex';
    document.querySelectorAll('.mod-btn').forEach(b => b.classList.remove('added'));
    ['images', 'cast', 'desc', 'custom'].forEach(m => { document.getElementById(`wrap-${m}`).style.display = 'none'; });

    (t.activeMods || []).forEach(m => {
        document.getElementById(`wrap-${m}`).style.display = 'block';
        document.getElementById(`btn-mod-${m}`)?.classList.add('added');
    });

    document.getElementById('dynamicFieldsContainer').innerHTML = '';
    (t.fields || []).forEach(f => addDynamicFieldRow(f.key, '', f.type));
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

export const handleLocalImageSelect = (e) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    for (let i = 0; i < files.length; i++) pendingImageFiles.push(files[i]);
    e.target.value = '';
    renderExistingImagesPreview();
};

export const removeExistingImage = (idx) => { currentImagesArray.splice(idx, 1); renderExistingImagesPreview(); };
export const removePendingImage = (idx) => { pendingImageFiles.splice(idx, 1); renderExistingImagesPreview(); };

const renderCastChips = () => {
    document.getElementById('castChipsContainer').innerHTML = currentCastArray.map(c => `
        <div class="cast-chip">
            ${isSafeUrl(c.imageUrl) ? `<img src="${escapeHtml(safeUrl(c.imageUrl))}" alt="">` : `<div style="width:30px;height:30px;border-radius:50%;background:#444;display:flex;align-items:center;justify-content:center;font-size:10px;">${escapeHtml((c.name || '?').substring(0, 1))}</div>`}
            <div class="cast-chip-info"><span class="cast-chip-name">${escapeHtml(c.name)}</span><span class="cast-chip-role">${escapeHtml(c.role)}</span></div>
            <div class="cast-chip-actions"><i class="fa-solid fa-pen cast-chip-edit" onclick="window.editCast('${escapeHtml(c.id)}')"></i><i class="fa-solid fa-xmark cast-chip-del" onclick="window.removeCast('${escapeHtml(c.id)}')"></i></div>
        </div>`).join('');
};

export const resetFormState = () => {
    revokePreviewUrls();
    const editId = document.getElementById('editId');
    if (editId) editId.value = '';
    const hdr = document.getElementById('modalHeaderTitle');
    if (hdr) hdr.innerText = "Yeni Eser Ekle";
    ['in-title', 'in-desc', 'in-file', 'tempCastName', 'tempCastFile', 'tempCastImageUrl'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    const castBtn = document.getElementById('castAddBtn');
    if (castBtn) {
        castBtn.innerText = "Ekle";
        castBtn.removeAttribute('data-editing-id');
    }
    const castPreview = document.getElementById('castExistingImgPreview');
    if (castPreview) castPreview.style.display = 'none';

    currentCastArray = [];
    currentImagesArray = [];
    pendingImageFiles = [];
    renderCastChips();
    renderExistingImagesPreview();
    const dyn = document.getElementById('dynamicFieldsContainer');
    if (dyn) dyn.innerHTML = '';

    const emojiContainer = document.getElementById('emojiPickerContainer');
    if (emojiContainer) emojiContainer.style.display = 'none';
};

export const addDynamicFieldRow = (key = '', val = '', type = 'text') => {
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

export const setFormType = (type) => {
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

    if (!document.getElementById('editId').value && !state.savedTemplates.some(t => t.id === type)) {
        document.getElementById('dynamicFieldsContainer').innerHTML = '';
        if (type === 'film') addDynamicFieldRow('IMDB Puanı', '', 'text');
        if (type === 'kitap') addDynamicFieldRow('Sayfa Sayısı', '', 'text');
    }
};

export const showModule = (wrapId, btnEl) => {
    document.getElementById(wrapId).style.display = 'block';
    btnEl?.classList.add('added');
};

export const openModal = () => {
    if (!auth.currentUser) return;
    document.getElementById('sidebar')?.classList.remove('mobile-open');
    resetFormState();
    document.getElementById('adminModal')?.classList.remove('show');
    document.getElementById('addModal').classList.add('show');
    document.getElementById('globalOverlay').classList.add('show');
    setFormType('film');
    ensureEmojiPicker().catch(console.warn);
};

export const toggleEmojiPicker = async (e) => {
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

export const addCastMember = async () => {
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

export const removeTempCastImg = () => {
    document.getElementById('tempCastImageUrl').value = '';
    document.getElementById('castExistingImgPreview').style.display = 'none';
};

export const editCast = (id) => {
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

export const removeCast = (id) => {
    currentCastArray = currentCastArray.filter(c => c.id !== id);
    renderCastChips();
};

export const editItemById = (id) => {
    if (!auth.currentUser) return;
    const item = state.allItems.find(i => i.id === id);
    if (!item) return;
    state.activeId = id;
    resetFormState();
    document.getElementById('editId').value = item.id;
    document.getElementById('modalHeaderTitle').innerText = "Eseri Düzenle";
    document.getElementById('in-title').value = item.title || '';
    document.getElementById('in-cat').value = item.category || '';
    updateSubSelect();
    document.getElementById('in-sub').value = item.subCategory || '';
    updateSubSubSelect();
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
    if (item.customFields) item.customFields.forEach(f => addDynamicFieldRow(f.key, f.val, f.type));

    const type = item.itemType || 'ozel';
    if (['film', 'kitap', 'ayrac', 'ozel'].includes(type) || state.savedTemplates.some(t => t.id === type)) {
        setFormType(type);
    } else {
        setFormType('ozel');
    }

    if (type === 'ozel' || state.savedTemplates.some(t => t.id === type)) {
        if (currentImagesArray.length > 0) showModule('wrap-images', document.getElementById('btn-mod-images'));
        if (currentCastArray.length > 0) showModule('wrap-cast', document.getElementById('btn-mod-cast'));
        if (item.description) showModule('wrap-desc', document.getElementById('btn-mod-desc'));
        if (item.customFields && item.customFields.length > 0) showModule('wrap-custom', document.getElementById('btn-mod-custom'));
    }

    document.getElementById('detailPanel').classList.remove('open');
    document.getElementById('adminModal')?.classList.remove('show');
    document.getElementById('addModal').classList.add('show');
    document.getElementById('globalOverlay').classList.add('show');
    ensureEmojiPicker().catch(console.warn);
};

export const editCurrentItem = () => {
    if (state.activeId) editItemById(state.activeId);
};

export const deleteCurrentItem = async (closeAllFn) => {
    if (!auth.currentUser || !state.activeId) return;
    if (confirm("Bu eseri silmek istediğine emin misin?")) {
        try {
            await deleteDoc(doc(db, "arsiv", state.activeId));
            closeAllFn?.();
            showToast('Eser silindi.');
        } catch (err) {
            console.error(err);
            showToast('Eser silinemedi.', true);
        }
    }
};

export const saveItem = async (closeAllFn) => {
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
        const existing = id ? state.allItems.find(i => i.id === id) : null;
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
            timestamp: existing ? (existing.timestamp || originalCreatedAt) : now,
            images: currentImagesArray
        };

        if (id) await updateDoc(doc(db, "arsiv", id), data);
        else await addDoc(collection(db, "arsiv"), data);

        loaderText.innerText = id ? "Güncellendi!" : "Mühürlendi! Arşive eklendi.";
        setTimeout(() => {
            loader.classList.remove('show');
            closeAllFn?.();
        }, 700);
    } catch (e) {
        console.error(e);
        loaderText.innerText = "HATA: İşlem başarısız oldu!";
        showToast(e.message || 'Kayıt sırasında hata oluştu.', true);
        setTimeout(() => { loader.classList.remove('show'); }, 1800);
    }
};
