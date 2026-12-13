// 内嵌网页插入流程：记录插入位置 → 弹框填网址 → 确定后插入。
// 弹框走 portal，即使主菜单已 forceClose 也要能渲染。
import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from 'slate';
import { Transforms } from 'slate';
import { ReactEditor } from 'slate-react';
import { EmbedSettings, createEmbedElement, type EmbedAttrs } from '@/plugins/embed';

export const useEmbedInsert = (editor: Editor) => {
  const [embedInsertPath, setEmbedInsertPath] = useState<number[] | undefined>();

  // 由「在下方插入 / 文本块的内嵌网页按钮」触发
  const start = (insertPath: number[]) => {
    setEmbedInsertPath(insertPath);
  };

  // 内嵌网页弹框确认：真正插入节点
  const handleEmbedConfirm = (attrs: EmbedAttrs) => {
    if (embedInsertPath) {
      Transforms.insertNodes(editor, createEmbedElement(attrs) as any, { at: embedInsertPath });
      try {
        ReactEditor.focus(editor);
      } catch {
        /* ignore */
      }
    }
    setEmbedInsertPath(undefined);
  };

  // 内嵌网页弹框走 portal，即使主菜单已 forceClose 也要能渲染
  const render = () => {
    if (!embedInsertPath) return null;
    return createPortal(
      <EmbedSettings
        initial={{ url: '', height: 400 }}
        onConfirm={handleEmbedConfirm}
        onCancel={() => setEmbedInsertPath(undefined)}
      />,
      document.body,
    );
  };

  return { start, render };
};
