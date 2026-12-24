import { apiClient } from '../services/apiClient';

type Listener = () => void;

class AppStore {
  private listeners: Set<Listener> = new Set();
  public activeTabIndex = 0;
  public voiceSheetOpen = false;
  public imageSheetOpen = false;
  public lastActionCanUndo = false;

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

  markUndoAvailable(canUndo: boolean): void {
    this.lastActionCanUndo = canUndo;
    this.emit();
  }

  async undoLast(): Promise<{ undone: boolean; label?: string }> {
    const res = await apiClient.undoLast();
    if (res.undone) {
      this.lastActionCanUndo = false;
    }
    this.emit();
    return res;
  }
}

export const appStore = new AppStore();
