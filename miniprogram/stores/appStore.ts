import { apiClient } from '../services/apiClient';
import { privacyService } from '../services/privacyService';

type Listener = () => void;

class AppStore {
  private listeners: Set<Listener> = new Set();
  public activeTabIndex = 0;
  public voiceSheetOpen = false;
  public backfillSheetOpen = false;
  public editModalOpen = false;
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
    if (open) {
      this.backfillSheetOpen = false;
      this.editModalOpen = false;
    }
    this.emit();
  }

  openBackfillSheet(open: boolean): void {
    this.backfillSheetOpen = open;
    if (open) {
      this.voiceSheetOpen = false;
      this.editModalOpen = false;
    }
    this.emit();
  }

  setEditModalOpen(open: boolean): void {
    this.editModalOpen = open;
    this.emit();
  }

  isAnyOverlayOpen(): boolean {
    return this.voiceSheetOpen || this.backfillSheetOpen || this.editModalOpen || privacyService.visible;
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
