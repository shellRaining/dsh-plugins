import type { ModelSelection } from './host.ts';

// 每个供应商和模型单独存一项，避免不同窗口保存偏好时互相覆盖整张表。
function keyOf(route: ModelSelection): string {
  return `dsh-effort-picker:v1:${JSON.stringify([route.provider, route.model])}`;
}

// 浏览器禁用存储或配额不足时，仍在当前页面内记忆。
const fallback = new Map<string, string | null>();

export function rememberedId(route: ModelSelection): string | null {
  const key = keyOf(route);
  if (fallback.has(key)) return fallback.get(key) ?? null;
  try { return localStorage.getItem(key); } catch { return null; }
}

export function remember(route: ModelSelection, id: string | null): void {
  const key = keyOf(route);
  try {
    if (id === null) localStorage.removeItem(key);
    else localStorage.setItem(key, id);
    fallback.delete(key);
  } catch {
    fallback.set(key, id);
  }
}
