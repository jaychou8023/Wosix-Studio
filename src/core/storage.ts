import {
  DEFAULT_RECORDING_CONFIG,
  DraftSessionMeta,
  RecordingConfig,
  RecordingSessionMeta,
  RecordingSessionRecord,
} from '../shared/types';
import {
  createInitialEditProject,
  DEFAULT_TTS_CONFIG,
  EditProject,
  TtsConfig,
} from '../shared/edit-project';

import type { BrandPreset } from '../shared/brand-presets';

const DB_NAME = 'ego-video-db';
const DB_VERSION = 4;

const STORE_LEGACY_SESSIONS = 'sessions';
const STORE_SESSION_META = 'sessionMeta';
const STORE_SESSION_BLOBS = 'sessionBlobs';
const STORE_AUDIO_BLOBS = 'audioBlobs';
const STORE_DRAFT_SESSIONS = 'draftSessions';
const STORE_RECORDING_CHUNKS = 'recordingChunks';
const STORE_BRAND_ASSETS = 'brandAssets';

const CONFIG_STORAGE_KEY = 'ego_video_recorder_config_v1';
const TTS_CONFIG_STORAGE_KEY = 'ego_video_tts_config_v1';
const CUSTOM_BRAND_PRESETS_KEY = 'ego_video_custom_brand_presets_v1';

interface RecordingChunkRow {
  sessionId: string;
  seq: number;
  blob: Blob;
  createdAt: number;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const tx = req.transaction;

      if (!db.objectStoreNames.contains(STORE_LEGACY_SESSIONS)) {
        const legacy = db.createObjectStore(STORE_LEGACY_SESSIONS, { keyPath: 'id' });
        legacy.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_AUDIO_BLOBS)) {
        db.createObjectStore(STORE_AUDIO_BLOBS, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_SESSION_META)) {
        const metaStore = db.createObjectStore(STORE_SESSION_META, { keyPath: 'id' });
        metaStore.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_SESSION_BLOBS)) {
        db.createObjectStore(STORE_SESSION_BLOBS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DRAFT_SESSIONS)) {
        const draftStore = db.createObjectStore(STORE_DRAFT_SESSIONS, { keyPath: 'id' });
        draftStore.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_RECORDING_CHUNKS)) {
        const chunkStore = db.createObjectStore(STORE_RECORDING_CHUNKS, {
          keyPath: ['sessionId', 'seq'],
        });
        chunkStore.createIndex('bySession', 'sessionId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_BRAND_ASSETS)) {
        db.createObjectStore(STORE_BRAND_ASSETS, { keyPath: 'key' });
      }

      // Migrate legacy monolithic `sessions` rows into split `sessionMeta` + `sessionBlobs`
      if (event.oldVersion > 0 && event.oldVersion < 3 && tx) {
        try {
          const legacyStore = tx.objectStore(STORE_LEGACY_SESSIONS);
          const metaStore = tx.objectStore(STORE_SESSION_META);
          const blobStore = tx.objectStore(STORE_SESSION_BLOBS);
          const cursorReq = legacyStore.openCursor();
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (!cursor) return;
            const row = cursor.value as RecordingSessionRecord;
            if (row && row.id) {
              const { videoBlob, ...meta } = row;
              metaStore.put(meta);
              if (videoBlob) {
                blobStore.put({ id: row.id, videoBlob });
              }
            }
            cursor.continue();
          };
        } catch {
          // ignore migration error on fresh/empty stores
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

/**
 * Persists session metadata and raw video Blob in separate object stores (P1-4)
 * so listing sessions and saving EditProject changes never read/write huge Blobs.
 */
export async function saveRecordingSession(record: RecordingSessionRecord): Promise<void> {
  const { videoBlob, ...meta } = record;
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_SESSION_META, STORE_SESSION_BLOBS], 'readwrite');
    tx.objectStore(STORE_SESSION_META).put(meta);
    tx.objectStore(STORE_SESSION_BLOBS).put({ id: record.id, videoBlob });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save session'));
  });
  db.close();
}

export async function getRecordingSession(id: string): Promise<RecordingSessionRecord | null> {
  const db = await openDatabase();
  const result = await new Promise<RecordingSessionRecord | null>((resolve, reject) => {
    const tx = db.transaction(
      [STORE_SESSION_META, STORE_SESSION_BLOBS, STORE_LEGACY_SESSIONS],
      'readonly'
    );
    const metaReq = tx.objectStore(STORE_SESSION_META).get(id);
    const blobReq = tx.objectStore(STORE_SESSION_BLOBS).get(id);

    tx.oncomplete = () => {
      const meta = metaReq.result as RecordingSessionMeta | undefined;
      const blobRow = blobReq.result as { id: string; videoBlob: Blob } | undefined;
      if (meta && blobRow?.videoBlob) {
        resolve({ ...meta, videoBlob: blobRow.videoBlob });
        return;
      }
      resolve(null);
    };
    tx.onerror = () => reject(tx.error ?? new Error('Failed to read session'));
  });

  if (result) {
    db.close();
    return result;
  }

  // Fallback check legacy store if migration hadn't run
  const legacy = await new Promise<RecordingSessionRecord | null>((resolve) => {
    const tx = db.transaction(STORE_LEGACY_SESSIONS, 'readonly');
    const req = tx.objectStore(STORE_LEGACY_SESSIONS).get(id);
    req.onsuccess = () => resolve((req.result as RecordingSessionRecord | undefined) ?? null);
    req.onerror = () => resolve(null);
  });
  db.close();
  return legacy;
}

/**
 * Lightweight session list: reads ONLY `sessionMeta`, zero video Blob allocations!
 */
export async function listRecordingSessions(): Promise<RecordingSessionMeta[]> {
  const db = await openDatabase();
  const metas = await new Promise<RecordingSessionMeta[]>((resolve, reject) => {
    const tx = db.transaction(STORE_SESSION_META, 'readonly');
    const req = tx.objectStore(STORE_SESSION_META).getAll();
    req.onsuccess = () => resolve((req.result as RecordingSessionMeta[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error('Failed to list sessions'));
  });
  db.close();
  return metas.sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Deletes a recording session including its raw video Blob and any linked audioBlobs (P0-2).
 */
export async function deleteRecordingSession(id: string): Promise<void> {
  const db = await openDatabase();
  // Read meta first to clean up linked audio blobs
  const meta = await new Promise<RecordingSessionMeta | null>((resolve) => {
    const tx = db.transaction(STORE_SESSION_META, 'readonly');
    const req = tx.objectStore(STORE_SESSION_META).get(id);
    req.onsuccess = () => resolve((req.result as RecordingSessionMeta | undefined) ?? null);
    req.onerror = () => resolve(null);
  });

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(
      [STORE_SESSION_META, STORE_SESSION_BLOBS, STORE_LEGACY_SESSIONS, STORE_AUDIO_BLOBS],
      'readwrite'
    );
    tx.objectStore(STORE_SESSION_META).delete(id);
    tx.objectStore(STORE_SESSION_BLOBS).delete(id);
    tx.objectStore(STORE_LEGACY_SESSIONS).delete(id);
    if (meta?.editProject?.audioClips?.length) {
      const audioStore = tx.objectStore(STORE_AUDIO_BLOBS);
      for (const clip of meta.editProject.audioClips) {
        if (clip.audioBlobKey) audioStore.delete(clip.audioBlobKey);
      }
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete session'));
  });
  db.close();
}

/**
 * Metadata-only update: saves EditProject without touching the multi-MB videoBlob (P1-4).
 */
export async function updateRecordingSessionProject(
  id: string,
  editProject: EditProject
): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SESSION_META, 'readwrite');
    const store = tx.objectStore(STORE_SESSION_META);
    const req = store.get(id);
    req.onsuccess = () => {
      const existing = req.result as RecordingSessionMeta | undefined;
      if (existing) {
        store.put({ ...existing, editProject });
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to update project'));
  });
  db.close();
}

/**
 * Updates only the title of a recording session without touching videoBlob.
 */
export async function updateRecordingSessionTitle(id: string, title: string): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SESSION_META, 'readwrite');
    const store = tx.objectStore(STORE_SESSION_META);
    const req = store.get(id);
    req.onsuccess = () => {
      const existing = req.result as RecordingSessionMeta | undefined;
      if (existing) {
        store.put({ ...existing, title });
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to update title'));
  });
  db.close();
}

/**
 * Updates only the thumbnail data URL of a recording session without touching videoBlob.
 */
export async function updateRecordingSessionThumbnail(
  id: string,
  thumbnailDataUrl: string
): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SESSION_META, 'readwrite');
    const store = tx.objectStore(STORE_SESSION_META);
    const req = store.get(id);
    req.onsuccess = () => {
      const existing = req.result as RecordingSessionMeta | undefined;
      if (existing) {
        store.put({ ...existing, thumbnailDataUrl });
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to update thumbnail'));
  });
  db.close();
}

/**
 * Permanently wipes ALL local recordings, raw unblurred blobs, drafts, and audio caches (P0-2).
 */
export async function clearAllRecordings(): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(
      [
        STORE_SESSION_META,
        STORE_SESSION_BLOBS,
        STORE_LEGACY_SESSIONS,
        STORE_AUDIO_BLOBS,
        STORE_DRAFT_SESSIONS,
        STORE_RECORDING_CHUNKS,
      ],
      'readwrite'
    );
    tx.objectStore(STORE_SESSION_META).clear();
    tx.objectStore(STORE_SESSION_BLOBS).clear();
    tx.objectStore(STORE_LEGACY_SESSIONS).clear();
    tx.objectStore(STORE_AUDIO_BLOBS).clear();
    tx.objectStore(STORE_DRAFT_SESSIONS).clear();
    tx.objectStore(STORE_RECORDING_CHUNKS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to clear recordings'));
  });
  db.close();
}

// ---------- Crash-Resilient Chunked Recording Drafts (P0-3 & P1-4) ----------

export async function saveDraftSessionMeta(meta: DraftSessionMeta): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_DRAFT_SESSIONS, 'readwrite');
    tx.objectStore(STORE_DRAFT_SESSIONS).put(meta);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save draft metadata'));
  });
  db.close();
}

export async function appendRecordingChunk(
  sessionId: string,
  seq: number,
  blob: Blob
): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_RECORDING_CHUNKS, 'readwrite');
    const row: RecordingChunkRow = {
      sessionId,
      seq,
      blob,
      createdAt: Date.now(),
    };
    tx.objectStore(STORE_RECORDING_CHUNKS).put(row);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to append recording chunk'));
  });
  db.close();
}

export async function readRecordingChunks(sessionId: string): Promise<Blob[]> {
  const db = await openDatabase();
  const rows = await new Promise<RecordingChunkRow[]>((resolve, reject) => {
    const tx = db.transaction(STORE_RECORDING_CHUNKS, 'readonly');
    const idx = tx.objectStore(STORE_RECORDING_CHUNKS).index('bySession');
    const req = idx.getAll(IDBKeyRange.only(sessionId));
    req.onsuccess = () => resolve((req.result as RecordingChunkRow[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error('Failed to read recording chunks'));
  });
  db.close();
  return rows.sort((a, b) => a.seq - b.seq).map((r) => r.blob);
}

export async function listDraftSessions(): Promise<DraftSessionMeta[]> {
  const db = await openDatabase();
  const drafts = await new Promise<DraftSessionMeta[]>((resolve, reject) => {
    const tx = db.transaction(STORE_DRAFT_SESSIONS, 'readonly');
    const req = tx.objectStore(STORE_DRAFT_SESSIONS).getAll();
    req.onsuccess = () => resolve((req.result as DraftSessionMeta[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error('Failed to list drafts'));
  });
  db.close();
  return drafts.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteDraftSession(sessionId: string): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_DRAFT_SESSIONS, STORE_RECORDING_CHUNKS], 'readwrite');
    tx.objectStore(STORE_DRAFT_SESSIONS).delete(sessionId);
    const idx = tx.objectStore(STORE_RECORDING_CHUNKS).index('bySession');
    const cursorReq = idx.openCursor(IDBKeyRange.only(sessionId));
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor) return;
      cursor.delete();
      cursor.continue();
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete draft'));
  });
  db.close();
}

/**
 * Recovers an interrupted draft recording by assembling its persisted IndexedDB chunks
 * into a normal editable RecordingSessionRecord.
 */
export async function recoverDraftSession(sessionId: string): Promise<RecordingSessionRecord | null> {
  const drafts = await listDraftSessions();
  const draft = drafts.find((d) => d.id === sessionId);
  if (!draft) return null;

  const chunks = await readRecordingChunks(sessionId);
  if (chunks.length === 0) {
    await deleteDraftSession(sessionId);
    return null;
  }

  const videoBlob = new Blob(chunks, { type: draft.mimeType || 'video/webm' });
  const durationMs = Math.max(400, draft.durationMs || chunks.length * 2000);
  const editProject = createInitialEditProject({
    sessionId: draft.id,
    durationMs,
    events: draft.events ?? [],
    config: draft.config,
    viewportWidth: draft.viewportWidth,
    viewportHeight: draft.viewportHeight,
    isRawCapture: true,
  });

  const record: RecordingSessionRecord = {
    id: draft.id,
    title: `${draft.title || '未命名录制'}（已恢复）`,
    url: draft.url,
    createdAt: draft.createdAt,
    durationMs,
    width: draft.width,
    height: draft.height,
    mimeType: draft.mimeType,
    sizeBytes: videoBlob.size,
    config: draft.config,
    events: draft.events ?? [],
    isRawCapture: true,
    cursorTrack: draft.cursorTrack ?? [],
    viewportWidth: draft.viewportWidth,
    viewportHeight: draft.viewportHeight,
    editProject,
    videoBlob,
  };

  await saveRecordingSession(record);
  await deleteDraftSession(sessionId);
  return record;
}

export async function getStorageQuotaInfo(): Promise<{
  usageBytes: number;
  quotaBytes: number;
  freeBytes: number;
}> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      const usage = est.usage ?? 0;
      const quota = est.quota ?? 0;
      return {
        usageBytes: usage,
        quotaBytes: quota,
        freeBytes: Math.max(0, quota - usage),
      };
    }
  } catch {
    // ignore
  }
  return { usageBytes: 0, quotaBytes: 0, freeBytes: 0 };
}

// ---------- Config & Audio Blob Storage ----------

export async function loadRecordingConfig(): Promise<RecordingConfig> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const data = await chrome.storage.local.get(CONFIG_STORAGE_KEY);
      if (data[CONFIG_STORAGE_KEY]) {
        return { ...DEFAULT_RECORDING_CONFIG, ...data[CONFIG_STORAGE_KEY] };
      }
    }
  } catch {
    // fallback to default
  }
  return { ...DEFAULT_RECORDING_CONFIG };
}

export async function saveRecordingConfig(
  partial: Partial<RecordingConfig>
): Promise<RecordingConfig> {
  const current = await loadRecordingConfig();
  const next: RecordingConfig = { ...current, ...partial };
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [CONFIG_STORAGE_KEY]: next });
    }
  } catch {
    // ignore storage errors in non-extension contexts
  }
  return next;
}

export async function saveAudioBlob(key: string, blob: Blob): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIO_BLOBS, 'readwrite');
    tx.objectStore(STORE_AUDIO_BLOBS).put({ key, blob, updatedAt: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save audio blob'));
  });
  db.close();
}

export async function getAudioBlob(key: string): Promise<Blob | null> {
  const db = await openDatabase();
  const result = await new Promise<Blob | null>((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIO_BLOBS, 'readonly');
    const req = tx.objectStore(STORE_AUDIO_BLOBS).get(key);
    req.onsuccess = () => {
      const row = req.result as { key: string; blob: Blob } | undefined;
      resolve(row?.blob ?? null);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to read audio blob'));
  });
  db.close();
  return result;
}

export async function deleteAudioBlob(key: string): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIO_BLOBS, 'readwrite');
    tx.objectStore(STORE_AUDIO_BLOBS).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete audio blob'));
  });
  db.close();
}

export async function loadTtsConfig(): Promise<TtsConfig> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const data = await chrome.storage.local.get(TTS_CONFIG_STORAGE_KEY);
      if (data[TTS_CONFIG_STORAGE_KEY]) {
        const stored = data[TTS_CONFIG_STORAGE_KEY] as Partial<TtsConfig>;
        return {
          ...DEFAULT_TTS_CONFIG,
          ...stored,
          provider: stored.provider ?? 'indextts2',
        };
      }
    } else if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(TTS_CONFIG_STORAGE_KEY);
      if (raw) {
        const stored = JSON.parse(raw) as Partial<TtsConfig>;
        return {
          ...DEFAULT_TTS_CONFIG,
          ...stored,
          provider: stored.provider ?? 'indextts2',
        };
      }
    }
  } catch {
    // fallback
  }
  return { ...DEFAULT_TTS_CONFIG };
}

export async function saveTtsConfig(partial: Partial<TtsConfig>): Promise<TtsConfig> {
  const current = await loadTtsConfig();
  const next: TtsConfig = { ...current, ...partial };
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [TTS_CONFIG_STORAGE_KEY]: next });
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(TTS_CONFIG_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
  return next;
}

// ---------- Brand Assets (Custom Wallpapers / Logos / QR) & Custom Brand Presets ----------

export async function saveBrandAsset(key: string, blob: Blob): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_BRAND_ASSETS, 'readwrite');
    tx.objectStore(STORE_BRAND_ASSETS).put({ key, blob, updatedAt: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save brand asset'));
  });
  db.close();
}

export async function getBrandAsset(key: string): Promise<Blob | null> {
  const db = await openDatabase();
  const result = await new Promise<Blob | null>((resolve, reject) => {
    const tx = db.transaction(STORE_BRAND_ASSETS, 'readonly');
    const req = tx.objectStore(STORE_BRAND_ASSETS).get(key);
    req.onsuccess = () => {
      const row = req.result as { key: string; blob: Blob } | undefined;
      resolve(row?.blob ?? null);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to read brand asset'));
  });
  db.close();
  return result;
}

export async function deleteBrandAsset(key: string): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_BRAND_ASSETS, 'readwrite');
    tx.objectStore(STORE_BRAND_ASSETS).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete brand asset'));
  });
  db.close();
}

export async function loadCustomBrandPresets(): Promise<BrandPreset[]> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const data = await chrome.storage.local.get(CUSTOM_BRAND_PRESETS_KEY);
      if (Array.isArray(data[CUSTOM_BRAND_PRESETS_KEY])) {
        return data[CUSTOM_BRAND_PRESETS_KEY] as BrandPreset[];
      }
    } else if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CUSTOM_BRAND_PRESETS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as BrandPreset[];
      }
    }
  } catch {
    // fallback
  }
  return [];
}

export async function saveCustomBrandPresets(list: BrandPreset[]): Promise<void> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [CUSTOM_BRAND_PRESETS_KEY]: list });
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CUSTOM_BRAND_PRESETS_KEY, JSON.stringify(list));
    }
  } catch {
    // ignore
  }
}
