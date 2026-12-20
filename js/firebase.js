// === FIREBASE, CLOUDINARY VE SADECE ADMİN İÇİN LAZY SORTABLEJS ===
import { firebaseConfig, CLOUDINARY_URL, CLOUDINARY_PRESET } from '../config.js';
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-app.js";
import {
    getFirestore, collection, addDoc, onSnapshot, query, orderBy,
    doc, setDoc, updateDoc, deleteDoc, writeBatch
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";
import {
    getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

export {
    collection, addDoc, onSnapshot, query, orderBy,
    doc, setDoc, updateDoc, deleteDoc, writeBatch,
    signInWithEmailAndPassword, onAuthStateChanged, signOut
};

export const isSafeUrl = (url) => {
    if (!url || typeof url !== 'string') return false;
    return /^(https?:\/\/|blob:|\/|\.)/i.test(url.trim());
};

export const safeUrl = (url) => (isSafeUrl(url) ? url.trim() : '');

export const isCloudinaryUrl = (url) => typeof url === 'string' && url.includes('/upload/');

const cld = (url, transform) => {
    if (!isCloudinaryUrl(url)) return safeUrl(url);
    return safeUrl(url).replace('/upload/', `/upload/${transform}/`);
};

export const cldThumb = (url) => cld(url, 'w_500,h_500,c_limit,q_auto,f_auto');
export const cldBlur  = (url) => cld(url, 'w_40,q_auto,f_auto,e_blur:400');
export const cldFull  = (url) => cld(url, 'w_1200,q_auto,f_auto');
export const cldMini  = (url) => cld(url, 'w_100,h_100,c_fill,q_auto,f_auto');
export const cldLogo  = (url) => cld(url, 'e_trim:18,w_480,h_480,c_limit,q_auto:best,f_auto');
export const cldWall  = (url) => cld(url, 'w_340,h_440,c_fill,g_auto,q_auto:eco,f_auto');

export const uploadImageToCloud = async (file) => {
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

let sortablePromise = null;
export const ensureSortable = () => {
    if (window.Sortable) return Promise.resolve(window.Sortable);
    if (!sortablePromise) {
        sortablePromise = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'https://cdn.jsdelivr.net/npm/sortablejs@1.15.6/Sortable.min.js';
            s.async = true;
            s.onload = () => resolve(window.Sortable);
            s.onerror = () => {
                sortablePromise = null;
                reject(new Error('SortableJS yüklenemedi'));
            };
            document.head.appendChild(s);
        });
    }
    return sortablePromise;
};
