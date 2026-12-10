import {
  DEFAULT_RECORDING_CONFIG,
  RecordingConfig,
  RecordingSessionMeta,
  RecordingSessionRecord,
} from '../shared/types';
import { DEFAULT_TTS_CONFIG, TtsConfig } from '../shared/edit-project';

const DB_NAME = 'ego-video-db';
const DB_VERSION = 2;
const STORE_SESSIONS = 'sessions';
const STORE_AUDIO_BLOBS = 'audioBlobs';
const CONFIG_STORAGE_KEY = 'ego_video_recorder_config_v1';
const TTS_CONFIG_STORAGE_KEY = 'ego_video_tts_config_v1';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
        const store = db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_AUDIO_BLOBS)) {
        db.createObjectStore(STORE_AUDIO_BLOBS, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function saveRecordingSession(record: RecordingSessionRecord): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SESSIONS, 'readwrite');
    tx.objectStore(STORE_SESSIONS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save session'));
  });
  db.close();
}

export async function getRecordingSession(id: string): Promise<RecordingSessionRecord | null> {
  const db = await openDatabase();
  const result = await new Promise<RecordingSessionRecord | null>((resolve, reject) => {
    const tx = db.transaction(STORE_SESSIONS, 'readonly');
    const req = tx.objectStore(STORE_SESSIONS).get(id);
    req.onsuccess = () => resolve((req.result as RecordingSessionRecord | undefined) ?? null);
    req.onerror = () => reject(req.error ?? new Error('Failed to read session'));
  });
  db.close();
  return result;
}

export async function listRecordingSessions(): Promise<RecordingSessionMeta[]> {
  const db = await openDatabase();
  const records = await new Promise<RecordingSessionRecord[]>((resolve, reject) => {
    const tx = db.transaction(STORE_SESSIONS, 'readonly');
    const req = tx.objectStore(STORE_SESSIONS).getAll();
    req.onsuccess = () => resolve((req.result as RecordingSessionRecord[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error('Failed to list sessions'));
  });
  db.close();
  return records
    .map(({ videoBlob: _blob, ...meta }) => meta)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function deleteRecordingSession(id: string): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SESSIONS, 'readwrite');
    tx.objectStore(STORE_SESSIONS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete session'));
  });
  db.close();
}

export async function updateRecordingSessionProject(
  id: string,
  editProject: import('../shared/edit-project').EditProject
): Promise<void> {
  const existing = await getRecordingSession(id);
  if (!existing) return;
  await saveRecordingSession({
    ...existing,
    editProject,
  });
}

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
        return { ...DEFAULT_TTS_CONFIG, ...data[TTS_CONFIG_STORAGE_KEY] };
      }
    } else if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(TTS_CONFIG_STORAGE_KEY);
      if (raw) {
        return { ...DEFAULT_TTS_CONFIG, ...JSON.parse(raw) };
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
