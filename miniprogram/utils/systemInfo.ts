export interface SafeAreaMetrics {
  statusBarHeight: number;
  navBarHeight: number;
  capsuleTop: number;
  capsuleRight: number;
  capsuleWidth: number;
  capsuleHeight: number;
  totalHeaderHeight: number;
  windowWidth: number;
  safeBottomHeight: number;
}

export function getSafeAreaMetrics(): SafeAreaMetrics {
  const sys = wx.getWindowInfo();
  const statusBarHeight = sys.statusBarHeight || 20;
  let capsuleTop = statusBarHeight + 6;
  let capsuleHeight = 32;
  let capsuleWidth = 87;
  let capsuleRight = 10;

  try {
    const rect = wx.getMenuButtonBoundingClientRect();
    if (rect && rect.height > 0) {
      capsuleTop = rect.top;
      capsuleHeight = rect.height;
      capsuleWidth = rect.width;
      capsuleRight = sys.windowWidth - rect.right;
    }
  } catch {
    // Fallback for simulators lacking MenuButton rect
  }

  const navBarHeight = (capsuleTop - statusBarHeight) * 2 + capsuleHeight;
  const safeBottomHeight = sys.safeArea ? Math.max(0, sys.screenHeight - sys.safeArea.bottom) : 0;

  return {
    statusBarHeight,
    navBarHeight,
    capsuleTop,
    capsuleRight,
    capsuleWidth,
    capsuleHeight,
    totalHeaderHeight: statusBarHeight + navBarHeight,
    windowWidth: sys.windowWidth,
    safeBottomHeight,
  };
}
