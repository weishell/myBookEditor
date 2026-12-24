// FloatBar 定位算法单测
//
// computeFloatBarPosition 是纯几何计算：输入选区矩形 + 视口尺寸 + 容器约束，输出坐标。
// 工具条位置一旦算错就是"浮在选区之外"的明显 bug，这里把四条约束边界都钉住。
import { describe, expect, it } from 'vitest';
import {
  VIEWPORT_GAP,
  TOOLBAR_HALF_WIDTH,
  TOOLBAR_HEIGHT,
  TOOLBAR_WIDTH,
  computeFloatBarPosition,
} from './layout';

interface FakeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const rect = (left: number, top: number, width: number, height = 20): FakeRect => ({
  left,
  top,
  width,
  height,
});

/** 造一个只实现算法用到的那几个方法的假 Selection */
const fakeSelection = (r: FakeRect, clientRects?: FakeRect[]) =>
  ({
    rangeCount: 1,
    isCollapsed: false,
    getRangeAt: () => ({
      getBoundingClientRect: () => r,
      getClientRects: () => clientRects ?? [r],
    }),
  }) as unknown as Selection;

const VIEWPORT = { w: 1200, h: 800 };

describe('computeFloatBarPosition', () => {
  it('没有选区 / 选区折叠 / 取不到 range 时返回 null', () => {
    expect(computeFloatBarPosition(null, VIEWPORT)).toBeNull();
    expect(
      computeFloatBarPosition(
        { rangeCount: 1, isCollapsed: true } as unknown as Selection,
        VIEWPORT,
      ),
    ).toBeNull();
    expect(
      computeFloatBarPosition(
        { rangeCount: 0, isCollapsed: false } as unknown as Selection,
        VIEWPORT,
      ),
    ).toBeNull();
  });

  it('横向以选区中心为锚点居中，纵向紧贴选区上沿', () => {
    const result = computeFloatBarPosition(fakeSelection(rect(600, 500, 200)), VIEWPORT);
    // 中心 700，左边缘 = 700 - TOOLBAR_HALF_WIDTH
    expect(result).toEqual({
      x: 600 + 200 / 2 - TOOLBAR_HALF_WIDTH,
      y: 500 - TOOLBAR_HEIGHT - VIEWPORT_GAP,
    });
  });

  it('贴近视口左边缘时留出安全距', () => {
    const result = computeFloatBarPosition(fakeSelection(rect(0, 100, 10)), VIEWPORT);
    expect(result?.x).toBe(20);
  });

  it('贴近视口右边缘时钳制到右侧边界，不超出视口', () => {
    const result = computeFloatBarPosition(fakeSelection(rect(1100, 100, 100)), VIEWPORT);
    expect(result?.x).toBe(VIEWPORT.w - TOOLBAR_WIDTH);
    expect(result!.x + TOOLBAR_WIDTH).toBeLessThanOrEqual(VIEWPORT.w);
  });

  it('传了文档容器时，浮栏不越出容器左右边界', () => {
    const result = computeFloatBarPosition(
      fakeSelection(rect(800, 300, 300)),
      { w: 1440, h: 900 },
      { left: 200, right: 800 },
    );
    // 容器右边界 800 - 414 - 20 = 366 比视口边界更紧
    expect(result?.x).toBe(366);
  });

  it('容器比工具条还窄时取中点兜底，不会算成负数或越界', () => {
    const result = computeFloatBarPosition(fakeSelection(rect(400, 300, 100)), VIEWPORT, {
      left: 300,
      right: 500,
    });
    // minX = 320，maxX = 66 → 两者取中点
    expect(result?.x).toBe(Math.round((320 + 66) / 2));
  });

  it('选区矩形是 0×0 时退回 clientRects 的第一个矩形', () => {
    const result = computeFloatBarPosition(
      fakeSelection(rect(700, 100, 0, 0), [rect(700, 100, 40, 18)]),
      VIEWPORT,
    );
    expect(result?.x).toBe(700 + 40 / 2 - TOOLBAR_HALF_WIDTH);
    expect(result?.y).toBe(100 - TOOLBAR_HEIGHT - VIEWPORT_GAP);
  });

  it('纵向完全跟随选区，不做视口钳制（避免"选区走了浮栏还挂着"）', () => {
    const top = 10;
    const result = computeFloatBarPosition(fakeSelection(rect(600, top, 100)), VIEWPORT);
    // 即使会顶到视口外，也保持与选区的固定间距
    expect(result?.y).toBe(top - TOOLBAR_HEIGHT - VIEWPORT_GAP);
  });
});
