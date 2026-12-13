// 菜单位置自适应 + 滚轮守卫：菜单打开期间滚轮不穿透到页面。
import { useCallback, useEffect } from 'react';
import type { RefObject } from 'react';

interface Params {
  visible: boolean;
  position: { x: number; y: number };
  menuRef: RefObject<HTMLDivElement | null>;
}

export const useMenuShell = ({ visible, position, menuRef }: Params) => {
  const adjustPosition = useCallback(() => {
    if (!menuRef.current) return;
    const menu = menuRef.current;
    const rect = menu.getBoundingClientRect();
    const windowHeight = window.innerHeight;
    const maxHeight = windowHeight - 40;
    if (rect.height > maxHeight) {
      menu.style.maxHeight = `${maxHeight}px`;
      menu.style.overflowY = 'auto';
    } else {
      menu.style.maxHeight = 'none';
      menu.style.overflowY = 'visible';
    }
    if (rect.bottom > windowHeight) {
      const newTop = windowHeight - rect.height - 20;
      if (newTop >= 0) menu.style.top = `${newTop}px`;
    }
  }, [menuRef]);

  useEffect(() => {
    if (visible) requestAnimationFrame(adjustPosition);
  }, [visible, position, adjustPosition]);

  // 菜单打开期间：滚轮不能穿透到页面。
  //
  // 背景：浮层（主菜单 + antd Popover 子面板）浮在页面之上，但 wheel 事件仍会
  // 冒泡到 document 触发页面滚动 —— 在菜单上滚一下鼠标、下面的文档跟着跑。
  //
  // 规则：
  //  - 事件发生在浮层内部且该浮层自身可滚动 → 放它内部滚（长菜单要能滚到底）；
  //    滚到顶/底边界后 preventDefault，避免"滚动链接"继续带动页面。
  //  - 其余情况（遮罩上、浮层不可滚动）→ 直接 preventDefault，页面不动。
  //
  // 注意必须 { passive: false }：现代浏览器在 document 上把 wheel 默认设为
  // passive，不显式声明的话 preventDefault 会被忽略并告警。
  useEffect(() => {
    if (!visible) return;

    const findScrollableLayer = (target: EventTarget | null): HTMLElement | null => {
      const el = target instanceof HTMLElement ? target : null;
      if (!el) return null;
      // antd Popover 是 portal 到 body 的，不在 menuRef 里，单独判断
      const popover = el.closest('.ant-popover') as HTMLElement | null;
      if (popover) return popover;
      const menu = menuRef.current;
      if (menu && menu.contains(el)) return menu;
      return null;
    };

    const handleWheel = (e: WheelEvent) => {
      const layer = findScrollableLayer(e.target);
      // 不在浮层内（例如在遮罩上滚）→ 直接吃掉，页面不动
      if (!layer) {
        e.preventDefault();
        return;
      }
      // 浮层可滚动时让它内部滚；到顶/底后再滚就要拦住，否则带动页面
      const canScroll = layer.scrollHeight > layer.clientHeight + 1;
      if (!canScroll) {
        e.preventDefault();
        return;
      }
      const atTop = layer.scrollTop <= 0;
      const atBottom = layer.scrollTop + layer.clientHeight >= layer.scrollHeight - 1;
      if ((e.deltaY < 0 && atTop) || (e.deltaY > 0 && atBottom)) {
        e.preventDefault();
      }
    };

    document.addEventListener('wheel', handleWheel, { passive: false });
    return () => document.removeEventListener('wheel', handleWheel);
  }, [visible, menuRef]);
};
