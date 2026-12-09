import type { CacheStats } from './types';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

async function collectOpfsEntries(
  dir: FileSystemDirectoryHandle,
  prefix: string,
  depth: number,
  out: Array<{ name: string; sizeBytes: number }>
): Promise<void> {
  if (depth > 2) return;
  const iterable = dir as unknown as {
    entries: () => AsyncIterable<[string, FileSystemHandle]>;
  };
  if (typeof iterable.entries !== 'function') return;

  for await (const [name, handle] of iterable.entries()) {
    const fullName = prefix ? `${prefix}/${name}` : name;
    if (handle.kind === 'file') {
      const file = await (handle as FileSystemFileHandle).getFile();
      out.push({ name: fullName, sizeBytes: file.size });
    } else if (handle.kind === 'directory') {
      await collectOpfsEntries(handle as FileSystemDirectoryHandle, fullName, depth + 1, out);
    }
  }
}

export async function inspectStorageCaches(): Promise<CacheStats> {
  const opfsFiles: Array<{ name: string; sizeBytes: number }> = [];
  const cacheNames: Array<{ name: string; entriesCount: number }> = [];
  let storageEstimate: { usageMB: number; quotaMB: number } | null = null;

  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      storageEstimate = {
        usageMB: Number(((est.usage ?? 0) / (1024 * 1024)).toFixed(1)),
        quotaMB: Number(((est.quota ?? 0) / (1024 * 1024)).toFixed(1)),
      };
    } catch {
      // Ignore restricted storage environments
    }
  }

  if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
    try {
      const root = await navigator.storage.getDirectory();
      await collectOpfsEntries(root, '', 0, opfsFiles);
    } catch {
      // Ignore if OPFS is unavailable
    }
  }

  if (typeof caches !== 'undefined') {
    try {
      const keys = await caches.keys();
      for (const name of keys) {
        const cache = await caches.open(name);
        const entries = await cache.keys();
        cacheNames.push({ name, entriesCount: entries.length });
      }
    } catch {
      // Ignore CacheStorage errors
    }
  }

  return { opfsFiles, cacheNames, storageEstimate };
}

export async function clearModelCaches(): Promise<{
  clearedCaches: number;
  clearedOpfsEntries: number;
}> {
  let clearedCaches = 0;
  let clearedOpfsEntries = 0;

  if (typeof caches !== 'undefined') {
    const keys = await caches.keys();
    for (const key of keys) {
      const ok = await caches.delete(key);
      if (ok) clearedCaches += 1;
    }
  }

  if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
    try {
      const root = await navigator.storage.getDirectory();
      const iterable = root as unknown as {
        entries: () => AsyncIterable<[string, FileSystemHandle]>;
      };
      if (typeof iterable.entries === 'function') {
        const names: string[] = [];
        for await (const [name] of iterable.entries()) {
          names.push(name);
        }
        for (const name of names) {
          await root.removeEntry(name, { recursive: true });
          clearedOpfsEntries += 1;
        }
      }
    } catch {
      // Ignore OPFS cleanup failure
    }
  }

  return { clearedCaches, clearedOpfsEntries };
}
