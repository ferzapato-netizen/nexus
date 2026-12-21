import { DEFAULT_GLB_NORMALIZATION, GlbNormalizationConfig } from './ModelLoader';

export interface CustomVehicleRecord {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  sizeBytes: number;
  buffer: ArrayBuffer;
  normalization: GlbNormalizationConfig;
}

export type CustomVehicleMeta = Omit<CustomVehicleRecord, 'buffer'>;

const DB_NAME = 'nexus_custom_vehicles_db';
const DB_VERSION = 1;
const STORE_NAME = 'vehicles';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no disponible en este navegador.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('No se pudo abrir la biblioteca de vehículos.'));
  });
}

function txPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Error de lectura/escritura en IndexedDB.'));
  });
}

/**
 * Persistent IndexedDB library for user-imported .GLB vehicles.
 * Original catalog vehicles (VALKYRIE-IX, SPECTRE-K8) remain untouched in static catalog.
 */
export class CustomVehicleStore {
  public async listMeta(): Promise<CustomVehicleMeta[]> {
    const db = await openDb();
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const all = (await txPromise(tx.objectStore(STORE_NAME).getAll())) as CustomVehicleRecord[];
      return all
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map(({ buffer: _buffer, ...meta }) => meta);
    } finally {
      db.close();
    }
  }

  public async get(id: string): Promise<CustomVehicleRecord | null> {
    const db = await openDb();
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const record = (await txPromise(tx.objectStore(STORE_NAME).get(id))) as CustomVehicleRecord | undefined;
      return record ?? null;
    } finally {
      db.close();
    }
  }

  public async save(params: {
    id?: string;
    name: string;
    buffer: ArrayBuffer;
    normalization: GlbNormalizationConfig;
  }): Promise<CustomVehicleMeta> {
    const db = await openDb();
    try {
      const now = Date.now();
      const id = params.id ?? `custom-${now}-${Math.random().toString(36).slice(2, 7)}`;
      const safeName = params.name.trim().slice(0, 42) || 'VEHÍCULO GLB';
      const record: CustomVehicleRecord = {
        id,
        name: safeName,
        createdAt: now,
        updatedAt: now,
        sizeBytes: params.buffer.byteLength,
        buffer: params.buffer.slice(0),
        normalization: {
          ...DEFAULT_GLB_NORMALIZATION,
          ...params.normalization,
        },
      };
      const tx = db.transaction(STORE_NAME, 'readwrite');
      await txPromise(tx.objectStore(STORE_NAME).put(record));
      const { buffer: _b, ...meta } = record;
      return meta;
    } finally {
      db.close();
    }
  }

  public async rename(id: string, name: string): Promise<CustomVehicleMeta | null> {
    const db = await openDb();
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record = (await txPromise(store.get(id))) as CustomVehicleRecord | undefined;
      if (!record) return null;
      record.name = name.trim().slice(0, 42) || record.name;
      record.updatedAt = Date.now();
      await txPromise(store.put(record));
      const { buffer: _b, ...meta } = record;
      return meta;
    } finally {
      db.close();
    }
  }

  public async updateNormalization(
    id: string,
    normalization: GlbNormalizationConfig
  ): Promise<CustomVehicleMeta | null> {
    const db = await openDb();
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record = (await txPromise(store.get(id))) as CustomVehicleRecord | undefined;
      if (!record) return null;
      record.normalization = { ...DEFAULT_GLB_NORMALIZATION, ...normalization };
      record.updatedAt = Date.now();
      await txPromise(store.put(record));
      const { buffer: _b, ...meta } = record;
      return meta;
    } finally {
      db.close();
    }
  }

  public async remove(id: string): Promise<void> {
    const db = await openDb();
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      await txPromise(tx.objectStore(STORE_NAME).delete(id));
    } finally {
      db.close();
    }
  }
}

export const customVehicleStore = new CustomVehicleStore();
