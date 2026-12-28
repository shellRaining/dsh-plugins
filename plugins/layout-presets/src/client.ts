import { connectLayout, desiredWidth, findFrame, measure, measureClosed, rightHandle } from './host';
import { createGuides, reachablePresets } from './guides';

interface Context {
  layout: unknown;
  effect(effect: () => () => void, label: string): void;
}

export const name = 'layout-presets';
export const inject = ['layout'];
const STORAGE_KEY = '@shellraining/dsh-layout-presets:right-ratio:v1';
// 进入和脱离使用不同阈值，避免指针在吸附边缘来回跳动。单位为屏幕 CSS px。
const SNAP_ENTER = 8;
const SNAP_LEAVE = 22;
// 右栏关闭时，宽度停止变化这么久之后才预写下次打开的宽度，拖动窗口时不必每帧重排隐藏的右栏内容。
const CLOSED_SETTLE_MS = 150;

function loadRatio(): number {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 1) return value;
  } catch { /* 存储不可用时仅保留内存状态。 */ }
  return 0.5;
}

interface Drag {
  id: number;
  x: number;
  y: number;
  startX: number;
  startWidth: number;
  scale: number;
  moved: boolean;
  snapped: number | null;
  frame: HTMLElement;
  handle: HTMLElement;
}

function install(layout: unknown): () => void {
  const bridge = connectLayout(layout);
  if (!bridge) {
    console.warn('[layout-presets] Unsupported layout service; plugin disabled.');
    return () => {};
  }
  let disposed = false;
  let ratio = loadRatio();
  let frame: HTMLElement | null = null;
  let raf = 0;
  let off: (() => void) | undefined;
  // 本插件最近一次写给宿主的宽度。右栏关闭时量不到实际宽度，只能据此判断是否需要重写。
  let applied: number | null = null;
  let settle = 0;
  let drag: Drag | null = null;
  const guides = createGuides();
  const events = new AbortController();
  const capture = { capture: true, signal: events.signal };

  function save(next: number): void {
    ratio = next;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(ratio)); } catch { /* 内存模式。 */ }
  }
  function tick(): void {
    raf = 0;
    if (drag) updateDrag();
    else sync();
  }
  function schedule(): void {
    if (!disposed && !raf) raf = requestAnimationFrame(tick);
  }
  // instant 只在右栏打开时传，见 LayoutBridge.setWidth。
  // viewport 是框架宽度，右栏打开时先同步宿主的视口测量；关闭时和拖动中不需要。
  function setWidth(width: number, instant = false, viewport = 0): void {
    try {
      if (viewport > 0) bridge?.setViewport(viewport);
      bridge?.setWidth(width, instant);
      applied = width;
    } catch (error) {
      console.warn('[layout-presets] Width API failed; plugin disabled.', error);
      cleanup();
    }
  }
  // 两个观察器都在本帧绘制前回调；就地写入，宿主在同一帧按新宽度布局，不会先画出旧宽度。
  // store 通知时 DOM 尚未更新，只作为下一帧的兜底。
  const resize = new ResizeObserver(() => { sync(); });
  const mutations = new MutationObserver(() => { sync(); });
  const discovery = new MutationObserver(() => { if (!frame?.isConnected) sync(); });

  function releaseDrag(): void {
    const finished = drag;
    drag = null;
    guides.hide();
    if (!finished) return;
    finished.frame.removeAttribute('data-layout-presets-dragging');
    if (finished.handle.hasPointerCapture(finished.id)) finished.handle.releasePointerCapture(finished.id);
  }

  function updateDrag(): number | null {
    const current = drag;
    if (!current) return null;
    const geometry = current.frame === frame && measure(current.frame);
    if (!geometry || geometry.animating) {
      releaseDrag();
      schedule();
      return null;
    }
    // 与当前面板宽度无关，脱离吸附后继续跟随原始指针轨迹，不累计误差。
    const raw = current.startWidth - (current.x - current.startX) / current.scale;
    const targets = reachablePresets(geometry);
    const retained = targets.find(target => target.ratio === current.snapped
      && Math.abs(raw - geometry.available * target.ratio) * current.scale <= SNAP_LEAVE);
    const nearest = targets.reduce<(typeof targets)[number] | undefined>((best, target) =>
      !best || Math.abs(raw - geometry.available * target.ratio) < Math.abs(raw - geometry.available * best.ratio)
        ? target : best, undefined);
    const snap = retained ?? (nearest && Math.abs(raw - geometry.available * nearest.ratio) * current.scale <= SNAP_ENTER ? nearest : undefined);
    current.snapped = current.moved ? snap?.ratio ?? null : null;
    guides.show(geometry, current.y, current.snapped);
    if (!current.moved) return null;
    const next = current.snapped ?? raw / geometry.available;
    const width = desiredWidth(geometry, next);
    if (width === null) return null;
    // 宿主写入相同值时不会通知订阅者，逐帧调用不会形成循环。
    if (Math.abs(width - geometry.preferred) >= 0.5) setWidth(width, geometry.instant);
    return current.snapped ?? width / geometry.available;
  }

  // 右栏关闭期间宿主仍按上次的像素宽度打开它。窗口或左栏宽度变了以后先按比例改写，
  // 下次打开的动画就直接展开到目标宽度，不会在动画结束后再被插件拉回比例而跳一下。
  function closedWidth(): number | null {
    if (drag || !frame || frame.hasAttribute('data-animating') || frame.hasAttribute('data-dragging')) return null;
    const geometry = measureClosed(frame);
    const width = geometry && desiredWidth(geometry, ratio);
    if (width === null || (applied !== null && Math.abs(width - applied) < 1)) return null;
    return width;
  }
  function writeClosed(): void {
    settle = 0;
    // 延时期间右栏可能已经打开，写入前重新测量。
    const width = disposed ? null : closedWidth();
    if (width !== null) setWidth(width);
  }

  function sync(): void {
    if (disposed) return;
    const nextFrame = findFrame();
    if (nextFrame !== frame) {
      releaseDrag();
      resize.disconnect();
      mutations.disconnect();
      frame = nextFrame;
      if (frame) {
        resize.observe(frame);
        mutations.observe(frame, { attributes: true, childList: true, attributeFilter: [
          'style', 'data-sidebar-collapsed', 'data-rightbar-collapsed', 'data-rightbar-fullscreen', 'data-animating', 'data-dragging',
        ] });
      }
    }
    clearTimeout(settle);
    settle = 0;
    if (drag) { schedule(); return; }
    const geometry = frame && measure(frame);
    if (!geometry) {
      if (closedWidth() !== null) settle = setTimeout(writeClosed, CLOSED_SETTLE_MS);
      return;
    }
    // 宿主自己的右栏拖动未被接管时不抢写；拖动左栏时继续按比例跟随。
    if (geometry.handle.hasAttribute('data-dragging')) return;
    const width = desiredWidth(geometry, ratio);
    if (width === null || Math.abs(width - geometry.preferred) < 1) return;
    setWidth(width, geometry.instant, geometry.frame.getBoundingClientRect().width);
  }

  function onDoubleClick(event: MouseEvent): void {
    if (!rightHandle(event.target, frame)) return;
    releaseDrag();
    save(0.5);
    sync();
  }
  function onDown(event: PointerEvent): void {
    if (event.button !== 0 || !event.isPrimary || drag || !frame) return;
    const handle = rightHandle(event.target, frame);
    const geometry = handle && measure(frame);
    if (!handle || !geometry || geometry.animating || frame.hasAttribute('data-dragging')) return;
    const scale = frame.getBoundingClientRect().width / geometry.viewport;
    if (!Number.isFinite(scale) || scale <= 0) return;
    // 在宿主 React 处理前接管这一条手柄，避免两个 rAF 写入者争抢宽度。
    try { handle.setPointerCapture(event.pointerId); } catch { return; }
    event.preventDefault();
    event.stopImmediatePropagation();
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX,
      startWidth: geometry.right, scale, moved: false, snapped: null, frame, handle };
    frame.setAttribute('data-layout-presets-dragging', '');
    guides.show(geometry, event.clientY, null);
  }
  function onMove(event: PointerEvent): void {
    if (!drag || drag.id !== event.pointerId) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (Math.abs(drag.x - drag.startX) > 2) drag.moved = true;
    schedule();
  }
  function onEnd(event: PointerEvent): void {
    if (!drag || drag.id !== event.pointerId) return;
    event.stopImmediatePropagation();
    if (event.type === 'pointerup') {
      drag.x = event.clientX;
      drag.y = event.clientY;
      if (Math.abs(drag.x - drag.startX) > 2) drag.moved = true;
      const next = updateDrag();
      if (!disposed && next !== null) save(next);
    }
    releaseDrag();
    schedule();
  }
  function cancelDrag(): void { releaseDrag(); schedule(); }
  function onKey(event: KeyboardEvent): void {
    if (!drag || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    cancelDrag();
  }
  function onStorage(event: StorageEvent): void {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    releaseDrag();
    ratio = loadRatio();
    schedule();
  }
  function cleanup(): void {
    if (disposed) return;
    disposed = true;
    events.abort();
    releaseDrag();
    cancelAnimationFrame(raf);
    clearTimeout(settle);
    resize.disconnect(); mutations.disconnect(); discovery.disconnect();
    off?.();
    guides.dispose();
  }

  try {
    off = bridge.subscribe(schedule);
    guides.mount();
    document.addEventListener('dblclick', onDoubleClick, { signal: events.signal });
    document.addEventListener('pointerdown', onDown, capture);
    document.addEventListener('pointermove', onMove, { ...capture, passive: false });
    document.addEventListener('pointerup', onEnd, capture);
    document.addEventListener('pointercancel', onEnd, capture);
    document.addEventListener('lostpointercapture', onEnd, capture);
    document.addEventListener('keydown', onKey, capture);
    window.addEventListener('blur', cancelDrag, { signal: events.signal });
    window.addEventListener('resize', cancelDrag, { signal: events.signal });
    window.addEventListener('storage', onStorage, { signal: events.signal });
    discovery.observe(document.body, { childList: true, subtree: true });
    sync();
  } catch (error) {
    console.warn('[layout-presets] Initialization failed; plugin disabled.', error);
    cleanup();
  }
  return cleanup;
}

export function apply(ctx: Context): void {
  ctx.effect(() => install(ctx.layout), 'layout-presets: proportional right panel');
}
