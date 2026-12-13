// 表格相关的基础几何类型，供 Table.tsx 与各 hooks / 渲染组件共享。

export interface DotPosition {
  top: number;
  left: number;
}

export interface TableSize {
  width: number;
  height: number;
}

/** 跨格拖选矩形：r0/c0=锚点格，r1/c1=当前格（顺序不保证） */
export interface CellRange {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}
