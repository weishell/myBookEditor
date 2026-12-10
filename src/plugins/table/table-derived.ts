// 表格渲染所需的纯派生计算：边框色、行列数、列宽。
// 从 Table.tsx 抽出，保持原有兼容性处理与注释。
import React from 'react';
import type { CustomElement } from '@/core/types';
import type { TableAttrs } from './table-operations';
import { computeGrid } from './table-grid';
import { LIGHT_BG_PATTERN } from '@/core/renderLeaf';

/** 暗色模式下把浅色边框替换为深色，避免表格边框在深色背景上「消失」 */
export const resolveBorderColor = (rawBorderColor: string, isDarkMode: boolean): string => {
  if (!isDarkMode) return rawBorderColor;
  const c = rawBorderColor.trim();
  if (LIGHT_BG_PATTERN.test(c)) return '#2b3240';
  if (
    /^#(?:d9d9d9|dadada|dbdbdb|dcdcdc|dddddd|dedede|dfdfdf|e0e0e0|e1e1e1|e2e2e2|e3e3e3|e4e4e4|e5e5e5|e6e6e6|e7e7e7|e8e8e8|e9e9e9|eaeaea|ebebeb|ececec|ededed|eeeeee)$/i.test(
      c,
    )
  ) {
    return '#2b3240';
  }
  return rawBorderColor;
};

export interface TableLayout {
  rowCount: number;
  colCount: number;
  colWidths: number[];
  totalWidth: number;
  colWidthsKey: string;
}

export const getTableLayout = (element: CustomElement, children: React.ReactNode): TableLayout => {
  // 行/列数一律从 Slate 数据读取（element.children），不依赖 React.Children.count：
  // slate-react 0.126 + React 19 下 props.children 可能是可迭代对象而非数组，
  // Children.count 会把它数成 1（列手柄只渲染了一个的根因）
  const rowCount = element.children?.length || React.Children.count(children);
  const firstRow = React.Children.toArray(children)[0];
  const colCount = (() => {
    // 真实逻辑列数必须由 colspan/rowspan 摊开得出（computeGrid），这是唯一权威来源。
    // 不能取 colWidths.length —— 旧文档或合并之后它常短于真实列数，
    // 会让 colgroup 列数不足，table-layout:fixed 下多出的列被压成 0 宽、内容整列"消失"。
    try {
      const g = computeGrid(element).cols;
      if (g > 0) return g;
    } catch {
      /* 网格解析失败则回退 */
    }
    const fromAttrs = (element.attrs as TableAttrs | undefined)?.colWidths;
    if (Array.isArray(fromAttrs) && fromAttrs.length > 0) return fromAttrs.length;
    const firstRowCells = (element.children?.[0] as CustomElement | undefined)?.children;
    // 回退：首行物理格数 ≠ 逻辑列数（存在合并格时），按 colspan 摊开
    if (firstRowCells && firstRowCells.length > 0) {
      return (firstRowCells as CustomElement[]).reduce(
        (sum, c) => sum + Math.max(1, Number(c.attrs?.colspan) || 1),
        0,
      );
    }
    return firstRow && React.isValidElement(firstRow)
      ? React.Children.count(
          (firstRow as React.ReactElement<{ children?: React.ReactNode }>).props.children,
        )
      : 0;
  })();

  const colWidths: number[] = (() => {
    const fromAttrs = (element.attrs as TableAttrs | undefined)?.colWidths;
    let widths: number[];
    if (Array.isArray(fromAttrs) && fromAttrs.length > 0) {
      widths = fromAttrs.map((w) => Number(w) || 160);
    } else {
      widths = [];
      const firstRowCells = ((element.children?.[0] as CustomElement | undefined)?.children ||
        []) as CustomElement[];
      if (firstRowCells.length > 0) {
        // 回退：感知 colspan —— 合并格的宽度应摊到其覆盖的每一逻辑列，
        // 否则合并后列宽数组长度塌缩、后位列被压没（内容视觉"缺失"）
        firstRowCells.forEach((c) => {
          const span = Math.max(1, Number(c.attrs?.colspan) || 1);
          const w = parseInt(((c as any).attrs?.width as string) || '160px', 10) || 160;
          for (let i = 0; i < span; i++) widths.push(w);
        });
      }
    }
    // 关键：列宽数组必须补齐到「逻辑列数」。否则合并/旧文档下 colWidths 短于真实列数，
    // table-layout:fixed 会把多出的列按 colWidths 之和以外的空间分配：totalWidth 之外的列没有
    // totalWidth 的剩余空间（= 0），会被压成 0 宽、内容整列不可见。
    // 旧文档 / 合并后 colWidths 常短于真实列数，这里统一兜底。
    while (widths.length < colCount) widths.push(160);
    return widths;
  })();

  // 表格总宽 = 各列宽之和，显式写回 <table> 的 width。
  // 关键：覆盖全局/组件库可能设的 table{width:100%}。否则 table-layout:fixed 会把各列
  // 「缩放到填满容器宽度」——拖宽一列其他列就被压窄，且表格永不溢出（出不来横向滚动条）。
  const totalWidth = colWidths.reduce((sum, w) => sum + w, 0);
  // 列宽签名：变化（插列/删列/拖宽）时驱动测量 effect 重跑，保证浮层几何同步
  const colWidthsKey = colWidths.join(',');

  return { rowCount, colCount, colWidths, totalWidth, colWidthsKey };
};
