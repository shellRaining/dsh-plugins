// 非公开宿主契约集中在这里；不读取 React 内部对象，不修改宿主方法。
export interface LayoutBridge {
  /**
   * 写宽度会清掉宿主的“立即就位”标记。instant 为真时随后重报一次右栏已打开，保留这个标记，
   * 否则 0.4 加载页面或切换会话时，右栏会先停在旧宽度再缓动过去。0.3 忽略多出的参数，重报不改变状态。
   */
  setWidth(width: number, instant: boolean): void;
  /** 宿主自己的视口测量晚一帧；先同步视口，避免右栏上限按旧视口截断。缺少该方法时为空操作。 */
  setViewport(width: number): void;
  subscribe(listener: () => void): () => void;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function connectLayout(value: unknown): LayoutBridge | null {
  if (!record(value) || !record(value.panels) || !record(value.panelInfo)) return null;
  const panels = value.panels;
  const info = value.panelInfo;
  const setWidth = panels.setRightbar;
  const setViewport = panels.setViewportWidth;
  const openRightbar = value.openRightbar;
  const subscribe = info.subscribe;
  if (typeof setWidth !== 'function' || typeof subscribe !== 'function') return null;
  return {
    setWidth(width, instant) {
      setWidth.call(panels, width);
      if (instant && typeof openRightbar === 'function') openRightbar.call(value, true, false, true);
    },
    setViewport(width) { if (typeof setViewport === 'function') setViewport.call(panels, width); },
    subscribe(listener) {
      const off: unknown = subscribe.call(info, listener);
      if (typeof off !== 'function') throw new Error('layout.panelInfo.subscribe did not return a disposer');
      return () => { off(); };
    },
  };
}

export interface FrameGeometry {
  frame: HTMLElement;
  handle: HTMLElement;
  /** 目标布局中对话区与右栏的总宽度，即视口减去左栏的终点宽度。 */
  available: number;
  /** 当前渲染出的右栏轨道宽度，开合动画中是插值。 */
  right: number;
  /** 宿主当前请求的右栏宽度，即内联模板中右栏轨道的上限。 */
  preferred: number;
  viewport: number;
  /** 轨道正在缓动。 */
  animating: boolean;
  /** 宿主处于开合阶段但要求立即就位，轨道不缓动。 */
  instant: boolean;
}

export function findFrame(): HTMLElement | null {
  const columns = document.querySelectorAll<HTMLElement>('[data-rightbar-col]');
  if (columns.length !== 1) return null;
  const frame = columns[0]?.parentElement;
  if (!frame || !frame.querySelector(':scope > [data-shell-overlay]')) return null;
  return frame;
}

export function rightHandle(target: EventTarget | null, frame: HTMLElement | null): HTMLElement | null {
  if (!(target instanceof Element) || !frame) return null;
  const handle = target.closest<HTMLElement>('[data-side="rightbar"]');
  return handle?.parentElement === frame ? handle : null;
}

// 使用未缩放的 CSS 网格轨道，而非 getBoundingClientRect，兼容整体 CSS zoom。
function tracks(frame: HTMLElement): [left: number, center: number, right: number] | null {
  const style = getComputedStyle(frame);
  if (style.display !== 'grid') return null;
  const values = style.gridTemplateColumns.trim().split(/\s+/);
  if (values.length !== 3 || values.some(track => !/^\d+(?:\.\d+)?px$/.test(track))) return null;
  const [left = 0, center = 0, right = 0] = values.map(Number.parseFloat);
  return [left, center, right];
}

// AppFrame 内联写入的目标模板：`<左栏>px minmax(<中栏下限>px, 1fr) minmax(0px, <右栏上限>px)`。
const TEMPLATE = /^(\d+(?:\.\d+)?)px\s.*\s(\d+(?:\.\d+)?)px\)$/;

export function measure(frame: HTMLElement): FrameGeometry | null {
  if (!frame.isConnected || frame.hasAttribute('data-rightbar-collapsed') || frame.hasAttribute('data-rightbar-fullscreen')) return null;
  const handles = frame.querySelectorAll<HTMLElement>(':scope > [data-side="rightbar"]');
  const handle = handles.length === 1 ? handles[0] : undefined;
  if (!handle || handle.getClientRects().length === 0) return null;
  const size = tracks(frame);
  if (!size) return null;
  const [left, center, right] = size;
  if (center <= 0) return null;
  // 轨道总和在动画中也等于视口；左栏和右栏的终点改读内联模板，让开合动画直接走向目标宽度。
  const viewport = left + center + right;
  const target = TEMPLATE.exec(frame.style.gridTemplateColumns.trim());
  const toggling = frame.hasAttribute('data-animating');
  const instant = toggling && frame.hasAttribute('data-rightbar-instant');
  const animating = toggling && !instant;
  if (!target && animating) return null;
  const sidebar = target ? Number(target[1]) : left;
  const preferred = target ? Number(target[2]) : right;
  return { frame, handle, available: viewport - sidebar, right, preferred, viewport, animating, instant };
}

// 右栏关闭后右侧轨道为 0，中栏宽度就是下次打开时对话区与右栏共分的宽度。
// 全屏或收起动画尚未结束时返回 null。
export function measureClosed(frame: HTMLElement): Pick<FrameGeometry, 'available' | 'viewport'> | null {
  if (!frame.isConnected || !frame.hasAttribute('data-rightbar-collapsed') || frame.hasAttribute('data-rightbar-fullscreen')) return null;
  const size = tracks(frame);
  if (!size) return null;
  const [left, center, right] = size;
  if (center <= 0 || right !== 0) return null;
  return { available: center, viewport: left + center };
}

export function desiredWidth(geometry: Pick<FrameGeometry, 'available' | 'viewport'>, ratio: number): number | null {
  // 0.2.1-rc.3 至 0.4.0-rc.2 的边界：中栏至少 400px，右栏至少 300px，最多视口的 70%。
  const maximum = Math.min(geometry.available - 400, geometry.viewport * 0.7);
  if (maximum < 300) return null;
  return Math.max(300, Math.min(maximum, geometry.available * ratio));
}
