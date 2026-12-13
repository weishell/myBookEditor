// 图表插入两步式流程：类型选择弹框 → 配置页弹框 → 确定插入。
// 弹框走 portal，即使主菜单已 forceClose 也要能渲染。
import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from 'slate';
import { Transforms } from 'slate';
import { ReactEditor } from 'slate-react';
import {
  ChartTypePicker,
  ChartConfigDialog,
  createChartElement,
  type ChartKind,
} from '@/plugins/chart';

export const useChartInsert = (editor: Editor) => {
  const [chartFlow, setChartFlow] = useState<'pick' | 'config' | null>(null);
  const [chartChoice, setChartChoice] = useState<{ kind: ChartKind; variant: string } | null>(null);
  const [chartInsertPath, setChartInsertPath] = useState<number[] | undefined>();

  // 由「在下方插入 / 空段落插入」触发：记录插入位置并打开类型选择
  const start = (insertPath: number[]) => {
    setChartInsertPath(insertPath);
    setChartFlow('pick');
  };

  const handleChartPick = (kind: ChartKind, variant: string) => {
    setChartChoice({ kind, variant });
    setChartFlow('config');
  };

  const handleChartConfirm = (attrs: Parameters<typeof createChartElement>[0]) => {
    if (chartInsertPath && chartChoice) {
      Transforms.insertNodes(editor, createChartElement({ ...attrs, ...chartChoice }) as any, {
        at: chartInsertPath,
      });
      try {
        ReactEditor.focus(editor);
      } catch {
        /* ignore */
      }
    }
    setChartFlow(null);
    setChartChoice(null);
  };

  // 图表两步式弹框走 portal，即使主菜单已 forceClose 也要能渲染
  const render = () => {
    if (!chartFlow) return null;
    if (chartFlow === 'pick') {
      return createPortal(
        <ChartTypePicker onPick={handleChartPick} onCancel={() => setChartFlow(null)} />,
        document.body,
      );
    }
    return createPortal(
      <ChartConfigDialog
        kind={chartChoice?.kind ?? 'bar'}
        variant={chartChoice?.variant ?? 'vertical'}
        initial={undefined}
        onConfirm={handleChartConfirm}
        onCancel={() => setChartFlow(null)}
      />,
      document.body,
    );
  };

  return { start, render };
};
