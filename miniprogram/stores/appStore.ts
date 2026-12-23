import { apiClient } from '../services/apiClient';

type Listener = () => void;

class AppStore {
  private listeners: Set<Listener> = new Set();
  public activeTabIndex = 0;
  public voiceSheetOpen = false;
  public imageSheetOpen = false;

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(): void {
    for (const fn of this.listeners) fn();
  }

  setTab(idx: number): void {
    this.activeTabIndex = idx;
    this.emit();
  }

  openVoiceSheet(open: boolean): void {
    this.voiceSheetOpen = open;
    this.emit();
  }

  openImageSheet(open: boolean): void {
    this.imageSheetOpen = open;
    this.emit();
  }

  undoLast(): { undone: boolean; label?: string } {
    const engine = apiClient.getEngine();
    const u = engine.getCurrentUser();
    const res = engine.undoLastAction(u.userId);
    this.emit();
    return res;
  }
}

export const appStore = new AppStore();
