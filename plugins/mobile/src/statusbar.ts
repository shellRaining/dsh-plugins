// iOS 26 起，添加到主屏幕的网页会在状态栏下面盖一层渐隐的模糊，一直延伸到页面顶部约 40px。
// WebKit 只在页面顶部中央往下 4px 处找到固定或粘性定位、宽度至少九成视口、有背景色的元素时，
// 才用它的背景色把状态栏下方涂成实色并去掉模糊；theme-color 和页面背景色都不起作用。
// DSH 的顶栏不是固定定位，所以在页面最上层放一条看不见的固定细条给 WebKit 取色，样式在 style.ts。
// 规则整理见 https://github.com/rexdotsh/ios-pwa-top-blur 。

/** 写在这条细条上，供样式定位。 */
export const STATUS_FILL = 'data-dsh-mobile-status-fill';

export function installStatusBarFill(): () => void {
  const strip = document.createElement('div');
  strip.setAttribute(STATUS_FILL, '');
  strip.setAttribute('aria-hidden', 'true');
  document.body.append(strip);
  return () => { strip.remove(); };
}
