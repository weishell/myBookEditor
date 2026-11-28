// 正文水印开关
//
// 和字数统计一样用极小的外部 store：设置页和正文页共享同一个开关，
// 但正文输入时不会因为水印状态变化而触发大范围重渲染。
import { useSyncExternalStore } from 'react';

// v2：旧版本测试时可能把开关留在了关闭状态，换 key 让水印默认重新显示
const ENABLED_KEY = 'mybook-watermark-enabled:v2';

function readEnabled(): boolean {
  try {
    return localStorage.getItem(ENABLED_KEY) !== '0';
  } catch {
    return true;
  }
}

let enabled = readEnabled();
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getWatermarkEnabled(): boolean {
  return enabled;
}

export function setWatermarkEnabled(next: boolean) {
  if (next === enabled) return;
  enabled = next;
  try {
    localStorage.setItem(ENABLED_KEY, next ? '1' : '0');
  } catch {
    /* 忽略存储异常 */
  }
  emit();
}

/** 订阅「是否显示正文水印」这一设置项 */
export function useWatermarkEnabled(): boolean {
  return useSyncExternalStore(subscribe, getWatermarkEnabled);
}
