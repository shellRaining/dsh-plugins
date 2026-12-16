import { WIDTH_VAR } from './host.ts';

// 只在触屏的抽屉模式下生效。侧栏打开时，中栏、右栏、底栏和左上角按钮区一起右移一个侧栏宽度，
// 时长和曲线与宿主侧栏的滑入相同。收起后不留 transform，免得中栏成为 fixed 元素的定位容器。
const PUSHED = ':is([data-sidebar-mask] + div + div, [data-rightbar-col], [data-shell-bottom], [data-shell-leading])';

export const css = `
@media (pointer: coarse) {
  [data-sidebar-drawer] > ${PUSHED} {
    transition: transform var(--ds-transition-duration-slow) var(--ds-ease-in-out);
  }
  [data-sidebar-drawer]:not([data-sidebar-collapsed]) > ${PUSHED} {
    transform: translateX(var(${WIDTH_VAR}, min(280px, calc(100vw - 48px))));
  }
  /* 遮罩只压暗露出的对话，不再模糊。 */
  [data-sidebar-drawer] > [data-sidebar-mask] {
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
  /* 会话列表滚到头时只在列表里回弹，不连带整页。列表没有可滚动内容时 Safari 忽略这条，由手势脚本拦住。 */
  [data-sidebar-drawer] [data-sidebar-scrollport] {
    overscroll-behavior-y: contain;
  }
}
@media (pointer: coarse) and (prefers-reduced-motion: reduce) {
  [data-sidebar-drawer] > ${PUSHED} {
    transition: none;
  }
}
`;
