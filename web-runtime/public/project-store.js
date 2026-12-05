"use strict";

// Browser persistence adapter. Project validation, archive serialization, and
// merge rules live in core/project-model.js and are re-exported here to keep the
// existing public API compatible.
import {
  DEFAULT_PROJECT_KEY,
  PROJECT_LIMITS,
  PROJECT_SCHEMA,
  PROJECT_VERSION,
  SUPPORTED_PROJECT_VERSIONS,
  mergeProjects,
  normalizeProject,
  normalizeProjectKey,
  parseProjectArchive,
  serializeProjectArchive,
} from "./core/project-model.js";

export {
  DEFAULT_PROJECT_KEY,
  PROJECT_SCHEMA,
  PROJECT_VERSION,
  SUPPORTED_PROJECT_VERSIONS,
  mergeProjects,
  normalizeProject,
};

const DB_NAME = "pico8-web-runtime.ide";
const DB_VERSION = 2;
const STORE_NAME = "projects";
const SNAPSHOT_STORE_NAME = "snapshots";
const LEGACY_STORAGE_KEY = "pico8-web-runtime.ide.project.v1";

function openDatabase() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
      if (!request.result.objectStoreNames.contains(SNAPSHOT_STORE_NAME)) {
        const snapshots = request.result.createObjectStore(SNAPSHOT_STORE_NAME, { keyPath: "id" });
        snapshots.createIndex("projectKey", "projectKey", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB open failed"));
  });
}

function idbRead(key) {
  return openDatabase().then(db => {
    if (!db) return null;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const request = tx.objectStore(STORE_NAME).get(key);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error("IndexedDB read failed"));
      tx.oncomplete = () => db.close();
      tx.onerror = () => reject(tx.error || new Error("IndexedDB read transaction failed"));
    });
  });
}

function idbWrite(key, value) {
  return openDatabase().then(db => {
    if (!db) return false;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => { db.close(); resolve(true); };
      tx.onerror = () => { db.close(); reject(tx.error || new Error("IndexedDB write failed")); };
      tx.onabort = () => { db.close(); reject(tx.error || new Error("IndexedDB write aborted")); };
    });
  });
}

function localRead() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) || "null");
    return parsed ? normalizeProject(parsed) : null;
  } catch {
    return null;
  }
}

function localWrite(project) {
  localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(project));
}

export async function loadProject(key = DEFAULT_PROJECT_KEY) {
  key = normalizeProjectKey(key);
  try {
    const stored = await idbRead(key);
    if (stored) return normalizeProject(stored);
    const legacy = key === DEFAULT_PROJECT_KEY ? localRead() : null;
    if (legacy) {
      await saveProject(legacy, key);
      return legacy;
    }
  } catch (error) {
    console.warn("IndexedDB project read unavailable; using localStorage", error);
  }
  return null;
}

export async function saveProject(value, key = DEFAULT_PROJECT_KEY) {
  key = normalizeProjectKey(key);
  const project = normalizeProject(value);
  const record = { ...project, updatedAt: new Date().toISOString() };
  try {
    const stored = await idbWrite(key, record);
    if (!stored || key === DEFAULT_PROJECT_KEY) localWrite(project);
  } catch (error) {
    console.warn("IndexedDB project write unavailable; using localStorage", error);
    localWrite(project);
  }
  return project;
}

function idbListProjects() {
  return openDatabase().then(db => {
    if (!db) return [];
    return new Promise((resolve, reject) => {
      const records = [];
      const tx = db.transaction(STORE_NAME, "readonly");
      const request = tx.objectStore(STORE_NAME).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        const value = cursor.value || {};
        records.push({
          key: String(cursor.key),
          active: value.active || null,
          fileCount: value.files && typeof value.files === "object" ? Object.keys(value.files).length : 0,
          updatedAt: value.updatedAt || null,
        });
        cursor.continue();
      };
      request.onerror = () => reject(request.error || new Error("IndexedDB project listing failed"));
      tx.oncomplete = () => { db.close(); resolve(records.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))); };
      tx.onerror = () => { db.close(); reject(tx.error || new Error("IndexedDB project listing failed")); };
    });
  });
}

export async function listProjects() {
  try {
    const projects = await idbListProjects();
    if (projects.length) return projects;
  } catch (error) {
    console.warn("IndexedDB project listing unavailable", error);
  }
  const legacy = localRead();
  return legacy ? [{ key: DEFAULT_PROJECT_KEY, active: legacy.active, fileCount: Object.keys(legacy.files).length, updatedAt: null }] : [];
}

function idbDelete(storeName, key) {
  return openDatabase().then(db => {
    if (!db) return false;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => { db.close(); resolve(true); };
      tx.onerror = () => { db.close(); reject(tx.error || new Error("IndexedDB delete failed")); };
    });
  });
}

export async function deleteProject(key) {
  key = normalizeProjectKey(key);
  const deleted = await idbDelete(STORE_NAME, key);
  if (key === DEFAULT_PROJECT_KEY) {
    try { localStorage.removeItem(LEGACY_STORAGE_KEY); } catch {}
  }
  return deleted;
}

export async function duplicateProject(sourceKey, targetKey) {
  sourceKey = normalizeProjectKey(sourceKey);
  targetKey = normalizeProjectKey(targetKey);
  if (sourceKey === targetKey) throw new Error("new project name must be different");
  if (await loadProject(targetKey)) throw new Error(`project already exists: ${targetKey}`);
  const source = await loadProject(sourceKey);
  if (!source) throw new Error(`project not found: ${sourceKey}`);
  await saveProject(source, targetKey);
  return source;
}

export async function renameProject(sourceKey, targetKey) {
  sourceKey = normalizeProjectKey(sourceKey);
  targetKey = normalizeProjectKey(targetKey);
  const project = await duplicateProject(sourceKey, targetKey);
  await moveProjectSnapshots(sourceKey, targetKey);
  await deleteProject(sourceKey);
  return project;
}

async function moveProjectSnapshots(sourceKey, targetKey) {
  const db = await openDatabase();
  if (!db) return;
  await new Promise((resolve, reject) => {
    const tx = db.transaction(SNAPSHOT_STORE_NAME, "readwrite");
    const store = tx.objectStore(SNAPSHOT_STORE_NAME);
    const request = store.index("projectKey").openCursor(IDBKeyRange.only(sourceKey));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      store.put({ ...cursor.value, projectKey: targetKey });
      cursor.continue();
    };
    request.onerror = () => reject(request.error || new Error("IndexedDB snapshot migration failed"));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB snapshot migration failed"));
  });
  db.close();
}

function snapshotId(projectKey) {
  return `${encodeURIComponent(projectKey)}:${new Date().toISOString()}:${crypto.getRandomValues(new Uint32Array(1))[0].toString(16)}`;
}

export async function saveProjectSnapshot(value, key = DEFAULT_PROJECT_KEY, reason = "autosave") {
  key = normalizeProjectKey(key);
  const project = normalizeProject(value);
  const record = {
    id: snapshotId(key),
    projectKey: key,
    createdAt: new Date().toISOString(),
    reason: String(reason || "autosave").slice(0, 80),
    project,
  };
  const db = await openDatabase();
  if (!db) return null;
  await new Promise((resolve, reject) => {
    const tx = db.transaction(SNAPSHOT_STORE_NAME, "readwrite");
    tx.objectStore(SNAPSHOT_STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB snapshot write failed"));
  });
  db.close();
  const snapshots = await listProjectSnapshots(key);
  await Promise.all(snapshots.slice(PROJECT_LIMITS.maxSnapshotsPerProject).map(item => idbDelete(SNAPSHOT_STORE_NAME, item.id)));
  return record;
}

export async function listProjectSnapshots(key = DEFAULT_PROJECT_KEY) {
  key = normalizeProjectKey(key);
  const db = await openDatabase();
  if (!db) return [];
  return new Promise((resolve, reject) => {
    const records = [];
    const tx = db.transaction(SNAPSHOT_STORE_NAME, "readonly");
    const index = tx.objectStore(SNAPSHOT_STORE_NAME).index("projectKey");
    const request = index.openCursor(IDBKeyRange.only(key));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      records.push(cursor.value);
      cursor.continue();
    };
    request.onerror = () => reject(request.error || new Error("IndexedDB snapshot listing failed"));
    tx.oncomplete = () => { db.close(); resolve(records.sort((a, b) => b.createdAt.localeCompare(a.createdAt))); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error("IndexedDB snapshot listing failed")); };
  });
}

export async function restoreProjectSnapshot(id, key = DEFAULT_PROJECT_KEY) {
  key = normalizeProjectKey(key);
  const record = await idbReadFromStore(SNAPSHOT_STORE_NAME, String(id));
  if (!record || record.projectKey !== key) throw new Error("project snapshot not found");
  const project = normalizeProject(record.project);
  await saveProject(project, key);
  return project;
}

function idbReadFromStore(storeName, key) {
  return openDatabase().then(db => {
    if (!db) return null;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const request = tx.objectStore(storeName).get(key);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error("IndexedDB read failed"));
      tx.oncomplete = () => db.close();
      tx.onerror = () => { db.close(); reject(tx.error || new Error("IndexedDB read failed")); };
    });
  });
}

export function makeProjectArchive(value, options = {}) {
  return new Blob([serializeProjectArchive(value, options)], { type: "application/json" });
}

export async function readProjectArchive(file) {
  return parseProjectArchive(await file.text());
}

export function projectStorageInfo() {
  return {
    backend: typeof indexedDB === "undefined" ? "localStorage" : "IndexedDB+localStorage-migration",
    schema: PROJECT_SCHEMA,
    version: PROJECT_VERSION,
    ...PROJECT_LIMITS,
  };
}
