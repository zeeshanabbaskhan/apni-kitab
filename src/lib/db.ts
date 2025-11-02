// Storage helpers for Meri Kitaab
// Goals:
// - Stop storing book contents in web cache (IndexedDB)
// - Save PDFs to a user-chosen local folder using the File System Access API
// - Keep lightweight metadata and reading progress in IndexedDB only
//
// Notes:
// - File System Access API is supported in Chromium-based browsers. When unavailable
//   we fall back to session-only reading (no persistence of file bytes).
// - We keep using IndexedDB for: book metadata, last opened id, and the directory handle.

export type BookId = string;

export interface StoredBookMeta {
  id: BookId;
  name: string;
  size: number;
  type: string; // mime
  addedAt: number;
  lastPage?: number;
  // FS-based fields (optional for legacy rows)
  fileName?: string; // saved file name in the chosen directory
}

const DB_NAME = "meri-kitaab";
const DB_VERSION = 2;
const STORE_BOOKS = "books";
const STORE_SETTINGS = "settings"; // key/value store for directory handle and lastOpened

type SettingsKey = "booksDirHandle" | "lastOpenedId";

// Some TypeScript environments may not include the FS Access API types; use minimal shims.
type FSHandle = FileSystemDirectoryHandle | FileSystemFileHandle;
type FSMode = "read" | "readwrite";
type FSPermissionDescriptor = { mode: FSMode };

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_BOOKS)) {
        const store = db.createObjectStore(STORE_BOOKS, { keyPath: "id" });
        store.createIndex("addedAt", "addedAt", { unique: false });
        store.createIndex("name", "name", { unique: false });
      }
      // v2: add settings store
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getSetting<T = unknown>(key: SettingsKey): Promise<T | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SETTINGS, "readonly");
    const store = tx.objectStore(STORE_SETTINGS);
    const req = store.get(key);
    req.onsuccess = () => resolve((req.result?.value as T) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function setSetting<T = unknown>(key: SettingsKey, value: T): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SETTINGS, "readwrite");
    const store = tx.objectStore(STORE_SETTINGS);
    const req = store.put({ key, value });
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function ensurePermission(handle: FSHandle, mode: FSMode = "read"): Promise<boolean> {
  try {
    const h = handle as unknown as {
      queryPermission?: (opts?: FSPermissionDescriptor) => Promise<PermissionState>;
      requestPermission?: (opts?: FSPermissionDescriptor) => Promise<PermissionState>;
    };
    if (!h || typeof h.queryPermission !== "function") return false;
    const opts: FSPermissionDescriptor = { mode };
    const cur: PermissionState = await h.queryPermission(opts);
    if (cur === "granted") return true;
    const req: PermissionState = await (h.requestPermission?.(opts) ?? Promise.resolve("denied" as PermissionState));
    return req === "granted";
  } catch {
    return false;
  }
}

async function getOrPickBooksDirectory(): Promise<FileSystemDirectoryHandle | null> {
  // Try stored handle first
  const dirHandle = await getSetting<FileSystemDirectoryHandle>("booksDirHandle");
  if (dirHandle) {
    const ok = await ensurePermission(dirHandle, "readwrite");
    if (ok) return dirHandle;
  }
  // Ask user to choose a folder
  if (typeof window.showDirectoryPicker !== "function") return null;
  try {
    const picked = await window.showDirectoryPicker!({ id: "meri-kitaab-books" });
    const ok = await ensurePermission(picked, "readwrite");
    if (!ok) return null;
    await setSetting("booksDirHandle", picked);
    // request persistent storage for better reliability
    try { await navigator.storage?.persist?.(); } catch (e) { /* ignore */ }
    return picked;
  } catch {
    return null;
  }
}

export async function addBook(file: File): Promise<StoredBookMeta> {
  // Save the file to user-chosen directory (not IndexedDB)
  const dirHandle = await getOrPickBooksDirectory();
  if (!dirHandle) {
    throw new Error("No directory permission or unsupported browser");
  }
  const db = await openDB();
  const id = crypto.randomUUID();
  const meta: StoredBookMeta = {
    id,
    name: file.name,
    size: file.size,
    type: file.type,
    addedAt: Date.now(),
    lastPage: 1,
    fileName: file.name,
  };

  // Write file contents into the chosen folder (overwrite if exists)
  try {
    const fileHandle: FileSystemFileHandle = await dirHandle.getFileHandle(file.name, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(file);
    await writable.close();
  } catch (e) {
    console.error("Failed writing to chosen folder", e);
    throw e;
  }

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, "readwrite");
    const store = tx.objectStore(STORE_BOOKS);
    // We store metadata only (no blob)
    store.add({ ...meta });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  return meta;
}

export async function listBooks(): Promise<StoredBookMeta[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, "readonly");
    const store = tx.objectStore(STORE_BOOKS);
    const request = store.getAll();
    request.onsuccess = () => {
      const rows = (request.result || []) as Array<StoredBookMeta & { blob?: Blob }>;
      resolve(
        rows
          .map((r) => ({
            id: r.id,
            name: r.name,
            size: r.size,
            type: r.type,
            addedAt: r.addedAt,
            lastPage: r.lastPage,
            fileName: (r as unknown as StoredBookMeta).fileName,
          }))
          .sort((a, b) => b.addedAt - a.addedAt)
      );
    };
    request.onerror = () => reject(request.error);
  });
}

export async function getBookBlob(id: BookId): Promise<Blob | null> {
  const db = await openDB();
  const row = await new Promise<(StoredBookMeta & { blob?: Blob }) | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, "readonly");
    const store = tx.objectStore(STORE_BOOKS);
    const request = store.get(id);
    request.onsuccess = () => resolve(request.result as unknown as (StoredBookMeta & { blob?: Blob }) | undefined);
    request.onerror = () => reject(request.error);
  });
  if (!row) return null;

  // Prefer file system handle via stored directory + fileName
  const dirHandle = await getSetting<FileSystemDirectoryHandle>("booksDirHandle");
  if (dirHandle && row.fileName) {
    try {
      const ok = await ensurePermission(dirHandle, "read");
      if (!ok) throw new Error("permission denied");
      const fileHandle: FileSystemFileHandle = await dirHandle.getFileHandle(row.fileName, { create: false });
      const f: File = await fileHandle.getFile();
      return f;
    } catch (e) {
      console.warn("Could not read from chosen folder, falling back", e);
    }
  }

  // Legacy fallback: if blob exists in IDB, return it (will be removed as users migrate)
  return row.blob ?? null;
}

export async function getBookMeta(id: BookId): Promise<StoredBookMeta | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, "readonly");
    const store = tx.objectStore(STORE_BOOKS);
    const request = store.get(id);
    request.onsuccess = () => {
      const row = request.result as (StoredBookMeta & { blob?: Blob }) | undefined;
      if (!row) return resolve(null);
      resolve({ id: row.id, name: row.name, size: row.size, type: row.type, addedAt: row.addedAt, lastPage: row.lastPage, fileName: (row as unknown as StoredBookMeta).fileName });
    };
    request.onerror = () => reject(request.error);
  });
}

export async function updateBookProgress(id: BookId, lastPage: number): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, "readwrite");
    const store = tx.objectStore(STORE_BOOKS);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const row = getReq.result as (StoredBookMeta & { blob?: Blob }) | undefined;
      if (!row) {
        resolve(undefined);
        return;
      }
      row.lastPage = lastPage;
      const putReq = store.put(row);
      putReq.onsuccess = () => resolve(undefined);
      putReq.onerror = () => reject(putReq.error);
    };
    getReq.onerror = () => reject(getReq.error);
  });
}

export async function getBookProgress(id: BookId): Promise<number | null> {
  const meta = await getBookMeta(id);
  return meta?.lastPage ?? null;
}

export async function deleteBook(id: BookId): Promise<void> {
  const db = await openDB();
  const row = await new Promise<(StoredBookMeta & { blob?: Blob }) | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, "readonly");
    const store = tx.objectStore(STORE_BOOKS);
    const request = store.get(id);
    request.onsuccess = () => resolve(request.result as unknown as (StoredBookMeta & { blob?: Blob }) | undefined);
    request.onerror = () => reject(request.error);
  });

  // Try removing the file from the chosen directory
  try {
  const dirHandle = await getSetting<FileSystemDirectoryHandle>("booksDirHandle");
    if (dirHandle && row?.fileName) {
      const ok = await ensurePermission(dirHandle, "readwrite");
      if (ok && typeof dirHandle.removeEntry === "function") {
        await dirHandle.removeEntry(row.fileName);
      }
    }
  } catch (e) {
    console.warn("Failed to remove file from disk", e);
  }

  // Remove metadata entry
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, "readwrite");
    const store = tx.objectStore(STORE_BOOKS);
    const request = store.delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

// Last opened tracking for auto-load
export async function setLastOpenedId(id: BookId): Promise<void> {
  await setSetting("lastOpenedId", id);
}

export async function getLastOpenedId(): Promise<BookId | null> {
  return (await getSetting<BookId>("lastOpenedId")) ?? null;
}

// Optional: allow changing storage directory from UI
export async function changeStorageDirectory(): Promise<boolean> {
  const dir = await getOrPickBooksDirectory();
  return !!dir;
}
