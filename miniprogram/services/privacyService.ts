type PrivacyResolveFn = (payload: { buttonId?: string; event: 'agree' | 'disagree' | 'exposureAuthorization' }) => void;
type PrivacyListener = (visible: boolean) => void;

class PrivacyService {
  private initialized = false;
  private pendingResolvers: PrivacyResolveFn[] = [];
  private listeners: Set<PrivacyListener> = new Set();
  public visible = false;

  init(): void {
    if (this.initialized) return;
    this.initialized = true;
    const wxAny = typeof wx !== 'undefined' ? (wx as any) : null;
    if (wxAny && typeof wxAny.onNeedPrivacyAuthorization === 'function') {
      wxAny.onNeedPrivacyAuthorization((resolve: PrivacyResolveFn) => {
        this.pendingResolvers.push(resolve);
        this.visible = true;
        this.notify();
      });
    }
  }

  subscribe(fn: PrivacyListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    for (const fn of this.listeners) fn(this.visible);
  }

  agree(buttonId = 'privacy-agree-btn'): void {
    const resolvers = this.pendingResolvers.splice(0, this.pendingResolvers.length);
    for (const resolve of resolvers) {
      resolve({ buttonId, event: 'agree' });
    }
    this.visible = false;
    this.notify();
  }

  disagree(): void {
    const resolvers = this.pendingResolvers.splice(0, this.pendingResolvers.length);
    for (const resolve of resolvers) {
      resolve({ event: 'disagree' });
    }
    this.visible = false;
    this.notify();
  }

  openPrivacyContract(): void {
    const wxAny = typeof wx !== 'undefined' ? (wx as any) : null;
    if (wxAny && typeof wxAny.openPrivacyContract === 'function') {
      wxAny.openPrivacyContract({
        fail: () => {
          wx.showToast({ title: '请先在微信公众平台配置用户隐私保护指引', icon: 'none' });
        },
      });
    } else if (typeof wx !== 'undefined' && wx.showToast) {
      wx.showToast({ title: '当前微信版本暂不支持打开隐私协议页面', icon: 'none' });
    }
  }
}

export const privacyService = new PrivacyService();
