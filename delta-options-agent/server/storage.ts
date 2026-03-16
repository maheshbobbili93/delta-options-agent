import type { ExpirySnapshot } from "./delta";

export interface SnapshotRecord {
  id: string;
  label: string;
  underlying: string;
  fetchedAt: string;
  expiries: ExpirySnapshot[];
}

export interface IStorage {
  getSnapshots(): SnapshotRecord[];
  getSnapshot(id: string): SnapshotRecord | undefined;
  createSnapshot(s: Omit<SnapshotRecord, "id">): SnapshotRecord;
  deleteSnapshot(id: string): void;
  getApiKey(): string | null;
  getApiSecret(): string | null;
  setApiCredentials(key: string, secret: string): void;
}

class MemStorage implements IStorage {
  private snaps = new Map<string, SnapshotRecord>();
  private apiKey: string | null = null;
  private apiSecret: string | null = null;

  getSnapshots() {
    return Array.from(this.snaps.values()).sort(
      (a, b) => new Date(b.fetchedAt).getTime() - new Date(a.fetchedAt).getTime()
    );
  }
  getSnapshot(id: string) { return this.snaps.get(id); }
  createSnapshot(s: Omit<SnapshotRecord, "id">) {
    const id = crypto.randomUUID();
    const rec: SnapshotRecord = { ...s, id };
    this.snaps.set(id, rec);
    return rec;
  }
  deleteSnapshot(id: string) { this.snaps.delete(id); }
  getApiKey() { return this.apiKey; }
  getApiSecret() { return this.apiSecret; }
  setApiCredentials(k: string, s: string) { this.apiKey = k; this.apiSecret = s; }
}

export const storage = new MemStorage();
