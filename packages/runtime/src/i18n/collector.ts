import { isCollectableCandidate } from './skip.ts';

export class UntranslatedCollector {
  private readonly entries = new Set<string>();
  private readonly maxEntries: number;

  constructor(maxEntries = 1000) {
    this.maxEntries = maxEntries;
  }

  record(raw: string): void {
    if (this.entries.size >= this.maxEntries) return;
    if (!isCollectableCandidate(raw)) return;
    const normalized = raw.trim().replace(/\s+/g, ' ');
    this.entries.add(normalized);
  }

  clear(): void {
    this.entries.clear();
  }

  size(): number {
    return this.entries.size;
  }

  list(): string[] {
    return Array.from(this.entries).sort((a, b) => a.localeCompare(b));
  }

  toJSON(): string {
    const obj: Record<string, string> = {};
    for (const key of this.list()) {
      obj[key] = '';
    }
    return JSON.stringify(obj, null, 2);
  }
}
