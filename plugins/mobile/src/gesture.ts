import { drawerWidth, findDrawer, WIDTH_VAR, type Drawer } from './host.ts';

export interface SidebarToggle {
  toggleSidebar(): void;
}

// 单位：CSS px、ms、px/ms。
/** 移动这么远时判断方向。要小于浏览器开始滚动的距离（约 8px），否则滚动先开始，touchmove 就不能取消了。 */
const SLOP = 6;
/** 横向位移至少是竖向的这么多倍才算横滑，否则交给页面滚动。 */
const HORIZONTAL = 1.5;
/** 按住这么久才开始移动，多半是在选文字。 */
const LONG_PRESS = 500;
/** 松手时速度超过它就按甩动方向完成，不看拖过多少。 */
const FLING = 0.35;
/** 只用松手前这段时间内的移动计算速度。 */
const VELOCITY_WINDOW = 100;
/** 横滑结束后这段时间内的一次点击视为横滑的一部分，不触发链接、按钮或遮罩。下一次触摸开始时提前解除。 */
const CLICK_GUARD = 400;
/** 只在触屏的窄视口监听；其余设备不挂阻塞滚动的 touchmove。 */
const ACTIVE = '(pointer: coarse) and (max-width: 767.98px)';
const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
/** 手指松开时还朝终点移动，用起始斜率为 2 的减速曲线接上手指速度。 */
const RELEASE_EASE = 'cubic-bezier(0.25, 0.5, 0.25, 1)';
const RELEASE_SLOPE = 2;
const MIN_RELEASE = 120;

interface Sample {
  t: number;
  x: number;
}

/** 按下后、还没判断方向的触摸。 */
interface Pending {
  id: number;
  target: Element;
  startX: number;
  startY: number;
  startTime: number;
  /** 这次触摸能开合侧栏时才有。 */
  drawer: Drawer | null;
  width: number;
}

/** 正在跟手开合侧栏的触摸。 */
interface Drag {
  id: number;
  drawer: Drawer;
  width: number;
  /** 判定为横滑时的手指位置，进度从这里算，开始跟手时不跳。 */
  originX: number;
  /** 0 为收起，1 为打开。 */
  progress: number;
  samples: Sample[];
}

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function findTouch(list: TouchList, id: number): Touch | null {
  for (let i = 0; i < list.length; i++) {
    const touch = list.item(i);
    if (touch?.identifier === id) return touch;
  }
  return null;
}

/** 起手处的内容自己要这次横滑：还能朝手指方向横向滚动，或用 touch-action 自己处理横向拖动。 */
function contentClaims(target: Element, stop: Element, dx: number): boolean {
  for (let el: Element | null = target; el && el !== stop; el = el.parentElement) {
    const style = getComputedStyle(el);
    const action = style.touchAction || 'auto';
    if (action !== 'auto' && action !== 'manipulation' && !action.includes('pan-x')) return true;
    if ((style.overflowX === 'auto' || style.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1) {
      const max = el.scrollWidth - el.clientWidth;
      if (dx > 0 ? el.scrollLeft > 0 : el.scrollLeft < max - 1) return true;
    }
  }
  return false;
}

/**
 * 起手处有能竖向滚动的容器。没有时 iOS 会把整页拖下来回弹，露出页面下面的空白；
 * Safari 的 overscroll-behavior 对没有可滚动内容的容器（包括这里的根元素）不起作用，只能取消这次滑动。
 * 有可滚动容器时交给浏览器，列表自己到头回弹。
 */
function scrollsVertically(target: Element): boolean {
  for (let el: Element | null = target; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1) return true;
  }
  return false;
}

/** 宿主侧栏滑入的时长 --ds-transition-duration-slow，读不到时用 DSH 0.3 的取值 300ms。 */
function slowDuration(el: HTMLElement): number {
  const text = getComputedStyle(el).getPropertyValue('--ds-transition-duration-slow').trim();
  const value = Number.parseFloat(text);
  if (!Number.isFinite(value) || value < 0) return 300;
  return text.endsWith('ms') ? value : value * 1000;
}

/**
 * 松手后的过渡。手指还朝终点走得够快时，用减速曲线并让起步速度等于手指速度；
 * 手指停住、往回走或太慢时，用宿主的先加速后减速曲线从静止起步，时长按剩余比例折算，最短四成。
 */
function releaseTiming(distance: number, speed: number, slow: number, fraction: number): { duration: number; easing: string } {
  const matched = speed > 0 ? (RELEASE_SLOPE * distance) / speed : Infinity;
  if (matched <= slow) return { duration: Math.max(MIN_RELEASE, Math.round(matched)), easing: RELEASE_EASE };
  return { duration: Math.round(slow * Math.max(0.4, fraction)), easing: 'var(--ds-ease-in-out)' };
}

function isOpen(drawer: Drawer): boolean {
  return !drawer.frame.hasAttribute('data-sidebar-collapsed');
}

function moved(drawer: Drawer): HTMLElement[] {
  return [drawer.sidebar, drawer.mask, ...drawer.pushed];
}

/** 撤掉跟手和收尾写的内联样式，交回宿主和推开样式。 */
function release(drawer: Drawer): void {
  for (const el of moved(drawer)) {
    el.style.removeProperty('transform');
    el.style.removeProperty('transition');
    el.style.removeProperty('visibility');
    el.style.removeProperty('opacity');
    el.style.removeProperty('will-change');
  }
}

export function installGestures(layout: SidebarToggle): () => void {
  const media = matchMedia(ACTIVE);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let pending: Pending | null = null;
  let drag: Drag | null = null;
  /** 正在被拦住、不让整页回弹的触摸。 */
  let holding: number | null = null;
  let settling: { drawer: Drawer; timer: number } | null = null;
  let sized: HTMLElement | null = null;
  let listening: AbortController | null = null;
  let raf = 0;
  let guard = 0;

  function paint(): void {
    raf = 0;
    if (!drag) return;
    const { drawer, width, progress } = drag;
    drawer.sidebar.style.transform = `translateX(${(progress - 1) * width}px)`;
    for (const el of drawer.pushed) el.style.transform = `translateX(${progress * width}px)`;
    drawer.mask.style.opacity = String(progress);
  }

  function finishSettle(): void {
    if (!settling) return;
    clearTimeout(settling.timer);
    release(settling.drawer);
    settling = null;
  }

  /** 立即撤掉进行中的触摸、跟手和收尾，不播动画。 */
  function drop(): void {
    cancelAnimationFrame(raf);
    raf = 0;
    pending = null;
    holding = null;
    const current = drag;
    drag = null;
    if (current) release(current.drawer);
    finishSettle();
  }

  // 用内联过渡从手指停下的位置播到终点，再撤掉内联样式。终点写成与宿主和推开样式相同的位置
  // （打开的侧栏、收起时的中栏等都是 transform: none），撤掉时画面不动。
  function settle(current: Drag, open: boolean, velocity: number): void {
    finishSettle();
    cancelAnimationFrame(raf);
    raf = 0;
    const { drawer, width } = current;
    const distance = Math.abs((open ? 1 : 0) - current.progress) * width;
    const speed = open ? velocity : -velocity;
    const { duration, easing } = reduced.matches
      ? { duration: 0, easing: '' }
      : releaseTiming(distance, speed, slowDuration(drawer.frame), distance / width);
    for (const el of moved(drawer)) {
      el.style.transition = duration > 0 ? `${el === drawer.mask ? 'opacity' : 'transform'} ${duration}ms ${easing}` : 'none';
    }
    drawer.sidebar.style.transform = open ? 'none' : `translateX(${-width}px)`;
    for (const el of drawer.pushed) el.style.transform = open ? `translateX(${width}px)` : 'none';
    drawer.mask.style.opacity = open ? '1' : '0';
    // 按此刻的状态决定是否切换：手势期间侧栏可能已被别处开合。
    if (open !== isOpen(drawer)) {
      try {
        layout.toggleSidebar();
      } catch (error) {
        console.warn('[mobile] toggleSidebar failed.', error);
      }
    }
    settling = { drawer, timer: window.setTimeout(finishSettle, duration + 50) };
  }

  function swallowClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopImmediatePropagation();
    stopGuard();
  }
  function stopGuard(): void {
    clearTimeout(guard);
    guard = 0;
    document.removeEventListener('click', swallowClick, true);
  }
  function guardClick(): void {
    stopGuard();
    document.addEventListener('click', swallowClick, true);
    guard = window.setTimeout(stopGuard, CLICK_GUARD);
  }

  /** 中途打断（第二根手指、touchcancel、切到后台）时放下触摸，跟手中的侧栏回到宿主当前的状态。 */
  function abort(): void {
    pending = null;
    holding = null;
    const current = drag;
    drag = null;
    if (!current) return;
    settle(current, isOpen(current.drawer), 0);
    guardClick();
  }

  /** 这次触摸能开合侧栏时返回抽屉和宽度。顺带把实际抽屉宽度同步给推开样式，按钮开关时也用得上。 */
  function drawerFor(target: Element): { drawer: Drawer; width: number } | null {
    const drawer = findDrawer();
    if (!drawer) return null;
    const width = drawerWidth(drawer);
    if (width <= 0) return null;
    const value = `${width}px`;
    if (drawer.frame.style.getPropertyValue(WIDTH_VAR) !== value) {
      sized?.style.removeProperty(WIDTH_VAR);
      drawer.frame.style.setProperty(WIDTH_VAR, value);
      sized = drawer.frame;
    }
    // 有选中的文字时，可能是在拖选区手柄。
    if (settling || document.getSelection()?.isCollapsed === false) return null;
    const region = drawer.open ? [drawer.sidebar, drawer.mask] : drawer.pushed;
    return region.some(el => el.contains(target)) ? { drawer, width } : null;
  }

  function onStart(event: TouchEvent): void {
    // 横滑之后浏览器若补发 click，总在下一次触摸之前；到这里还没来，就不再拦。
    stopGuard();
    // 第二根手指落下时放下当前触摸，交给浏览器缩放；上一次触摸的结束事件丢了时也先清掉。
    if (pending || drag || holding !== null) {
      abort();
      if (event.touches.length > 1) return;
    }
    if (event.touches.length !== 1) return;
    const touch = event.changedTouches.item(0);
    const target = event.target;
    // 页面被双指放大后，拖动是在看页面。输入框里的拖动留给光标和文字。
    if (!touch || !(target instanceof Element) || target.closest(EDITABLE)) return;
    if ((window.visualViewport?.scale ?? 1) > 1.01) return;
    const candidate = drawerFor(target);
    pending = {
      id: touch.identifier, target,
      startX: touch.clientX, startY: touch.clientY, startTime: event.timeStamp,
      drawer: candidate?.drawer ?? null, width: candidate?.width ?? 0,
    };
  }

  function beginDrag(from: Pending, drawer: Drawer, x: number): Drag {
    for (const el of moved(drawer)) {
      el.style.transition = 'none';
      el.style.willChange = el === drawer.mask ? 'opacity' : 'transform';
    }
    drawer.sidebar.style.visibility = 'visible';
    return { id: from.id, drawer, width: from.width, originX: x, progress: drawer.open ? 1 : 0, samples: [] };
  }

  function onMove(event: TouchEvent): void {
    if (holding !== null) {
      if (findTouch(event.changedTouches, holding) && event.cancelable) event.preventDefault();
      return;
    }
    if (drag) {
      const touch = findTouch(event.changedTouches, drag.id);
      if (!touch) return;
      // 浏览器已经接管时 touchmove 不可取消，放弃这次跟手。
      if (!event.cancelable) {
        abort();
        return;
      }
      event.preventDefault();
      drag.progress = clamp((drag.drawer.open ? 1 : 0) + (touch.clientX - drag.originX) / drag.width);
      drag.samples.push({ t: event.timeStamp, x: touch.clientX });
      while (drag.samples.length > 2 && (drag.samples[0]?.t ?? 0) < event.timeStamp - VELOCITY_WINDOW) drag.samples.shift();
      if (!raf) raf = requestAnimationFrame(paint);
      return;
    }
    const from = pending;
    if (!from) return;
    const touch = findTouch(event.changedTouches, from.id);
    if (!touch) return;
    const dx = touch.clientX - from.startX;
    const dy = touch.clientY - from.startY;
    if (Math.hypot(dx, dy) < SLOP) return;
    pending = null;
    // 浏览器已经开始滚动，或者按住很久才动（多半在选文字），都交给页面。
    if (!event.cancelable || event.timeStamp - from.startTime > LONG_PRESS) return;
    const drawer = from.drawer;
    if (drawer && Math.abs(dx) >= HORIZONTAL * Math.abs(dy) && (drawer.open ? dx < 0 : dx > 0)
      && !contentClaims(from.target, drawer.frame, dx)) {
      drag = beginDrag(from, drawer, touch.clientX);
      event.preventDefault();
      return;
    }
    if (Math.abs(dy) > Math.abs(dx) && !scrollsVertically(from.target)) {
      holding = from.id;
      event.preventDefault();
    }
  }

  function onEnd(event: TouchEvent): void {
    if (holding !== null && findTouch(event.changedTouches, holding)) {
      holding = null;
      return;
    }
    if (pending && findTouch(event.changedTouches, pending.id)) {
      pending = null;
      return;
    }
    const current = drag;
    if (!current) return;
    const touch = findTouch(event.changedTouches, current.id);
    if (!touch) return;
    if (event.type === 'touchcancel') {
      abort();
      return;
    }
    drag = null;
    const recent = current.samples.filter(sample => sample.t >= event.timeStamp - VELOCITY_WINDOW);
    recent.push({ t: event.timeStamp, x: touch.clientX });
    const first = recent[0];
    const last = recent[recent.length - 1];
    const velocity = first && last && last.t - first.t > 0 ? (last.x - first.x) / (last.t - first.t) : 0;
    settle(current, Math.abs(velocity) > FLING ? velocity > 0 : current.progress > 0.5, velocity);
    guardClick();
  }

  function onVisibility(): void {
    if (document.hidden) abort();
  }

  function listen(): void {
    if (media.matches && !listening) {
      listening = new AbortController();
      const passive = { capture: true, passive: true, signal: listening.signal };
      document.addEventListener('touchstart', onStart, passive);
      // 判定为横滑或要拦住整页回弹时要取消滚动，只有这一个监听不能是 passive。
      document.addEventListener('touchmove', onMove, { capture: true, passive: false, signal: listening.signal });
      document.addEventListener('touchend', onEnd, passive);
      document.addEventListener('touchcancel', onEnd, passive);
      document.addEventListener('visibilitychange', onVisibility, { signal: listening.signal });
    } else if (!media.matches && listening) {
      // 转屏等原因离开窄视口时布局已经换了，直接撤掉，不在新布局上播回弹。
      listening.abort();
      listening = null;
      stopGuard();
      drop();
    }
  }

  media.addEventListener('change', listen);
  listen();
  return () => {
    media.removeEventListener('change', listen);
    listening?.abort();
    listening = null;
    stopGuard();
    drop();
    sized?.style.removeProperty(WIDTH_VAR);
    sized = null;
  };
}
