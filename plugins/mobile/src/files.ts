import { PHONE_QUERY } from './host.ts';

// 手机上改动文件卡片只显示概览（"已编辑 N 个文件 +x −y"），点概览展开逐个文件的列表，再点收起。
// 宿主点概览是在右栏打开审阅；手机上改成展开列表，点列表里的文件仍由宿主打开该文件的对比。
// 单文件卡片没有列表，点概览照常打开对比。样式在 style.ts。

/** 写在展开的卡片（[data-changed-files]）上。 */
export const FILES_OPEN = 'data-dsh-mobile-files';

export function installChangedFilesToggle(): () => void {
  const media = matchMedia(PHONE_QUERY);

  function onClick(event: MouseEvent): void {
    if (!media.matches || !(event.target instanceof Element)) return;
    const card = event.target.closest('[data-changed-files]');
    // 多文件卡片的概览按钮是卡片的第一个子元素；单文件时第一个子元素是悬浮预览的外壳。
    const header = card?.firstElementChild;
    if (!card || !(header instanceof HTMLButtonElement) || !header.contains(event.target)) return;
    // 在 document 捕获阶段拦下，宿主（React 挂在根节点上）收不到这次点击，不会打开右栏。
    event.preventDefault();
    event.stopImmediatePropagation();
    card.toggleAttribute(FILES_OPEN);
  }

  document.addEventListener('click', onClick, true);
  return () => {
    document.removeEventListener('click', onClick, true);
    for (const card of document.querySelectorAll(`[${FILES_OPEN}]`)) card.removeAttribute(FILES_OPEN);
  };
}
