import { PHONE_QUERY, WIDTH_VAR } from './host.ts';
import { ACTIONS_OPEN } from './actions.ts';
import { FILES_OPEN } from './files.ts';
import { STATUS_FILL } from './statusbar.ts';

// 只在触屏的抽屉模式下生效。侧栏打开时，中栏、右栏、底栏和左上角按钮区一起右移一个侧栏宽度，
// 时长和曲线与宿主侧栏的滑入相同。收起后不留 transform，免得中栏成为 fixed 元素的定位容器。
const PUSHED = ':is([data-sidebar-mask] + div + div, [data-rightbar-col], [data-shell-bottom], [data-shell-leading])';
/** 视图标签停在第一个"对话"上。停在轨迹等其他视图时不隐藏标签行，免得切不回来。 */
const CHAT_TAB = '[role="tab"]:first-child[aria-selected="true"]';
const ON_CHAT = `[data-conversation-tabs]:has(> ${CHAT_TAB})`;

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

/* 手机上精简界面，电脑上不变。 */
[${STATUS_FILL}] {
  display: none;
}
@media ${PHONE_QUERY} {
  /* 给 WebKit 取色的细条：固定在最上层、铺满宽度、高于 10px（WebKit 直接读背景色的门槛）。
     background-clip: text 让它只声明颜色、不画任何东西，pointer-events: none 不挡点按。 */
  [${STATUS_FILL}] {
    display: block;
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    z-index: 2147483647;
    height: 12px;
    background-color: var(--dsw-alias-bg-base);
    -webkit-background-clip: text;
    background-clip: text;
    pointer-events: none;
  }
  /* 隐藏"对话 / 轨迹 / ⋯"视图标签行。标签行容器的 10px 上边距留作顶栏底部的留白。 */
  ${ON_CHAT},
  ${ON_CHAT} + * {
    display: none;
  }
  /* :has() 不能嵌套，顶栏这条直接写到标签。 */
  header[data-window-drag]:has([data-conversation-tabs] > ${CHAT_TAB}) {
    min-height: 0;
  }
  /* 正文左右边距从 32px 收到 16px，与输入框外沿对齐。 */
  [data-conversation-overscroll] > [tabindex="-1"] {
    padding-inline: 16px;
  }
  /* 每轮末尾去掉赞、踩（插槽外壳带内联 display: contents，只能用 !important 盖过）和这一轮的用量。 */
  [data-turn-tail] [data-slot-item][data-plugin="@deepseek-ai/dsh-client-ui-message-feedback"] {
    display: none !important;
  }
  [data-turn-tail] [data-clock="end"] button[aria-haspopup="dialog"] {
    display: none;
  }
  /* 你发的消息下面的操作行平时收起，点气泡后显示。 */
  [data-chat-flow-kind="user"]:not([${ACTIONS_OPEN}]) [data-clock="start"] {
    display: none;
  }
  /* 输入框下方只留用量和上下文占用。 */
  span[data-composer-stat="activity"] {
    display: none;
  }
  /* 改动文件卡片：概览从 60px 压到 44px、图标框从 40px 缩到 28px，文件行和"全部 N 个文件"从 44px 压到 32px。
     概览按钮多文件时是卡片的第一个子元素，单文件时包在悬浮预览的 span 里；文件行同样包在 span 里。 */
  [data-changed-files] > button:first-child,
  [data-changed-files] > span:first-child > button {
    height: 44px;
    padding-block: 4px;
    gap: 8px;
  }
  [data-changed-files] > button:first-child > span:first-child,
  [data-changed-files] > span:first-child > button > span:first-child {
    width: 28px;
    height: 28px;
    border-radius: 8px;
  }
  [data-changed-files] > button:first-child > span:first-child svg,
  [data-changed-files] > span:first-child > button > span:first-child svg {
    width: 16px;
    height: 16px;
  }
  [data-changed-files] li > span > button,
  [data-changed-files] > button:last-child:not(:first-child) {
    min-height: 32px;
    padding-block: 6px;
  }
  /* 多文件卡片平时只留概览，点概览展开文件列表。概览右侧的箭头提示能展开。 */
  [data-changed-files]:not([${FILES_OPEN}]) > ul,
  [data-changed-files]:not([${FILES_OPEN}]) > button:last-child:not(:first-child) {
    display: none;
  }
  [data-changed-files] > button:first-child::after {
    content: '';
    flex: none;
    width: 6px;
    height: 6px;
    margin-right: 6px;
    border-right: 1.5px solid var(--dsw-alias-label-tertiary);
    border-bottom: 1.5px solid var(--dsw-alias-label-tertiary);
    transform: translateY(-2px) rotate(45deg);
  }
  [data-changed-files][${FILES_OPEN}] > button:first-child::after {
    transform: translateY(2px) rotate(-135deg);
  }
}
`;
