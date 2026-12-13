// 文本块的块类型工具区：标题 H1-H9 / 有序 / 无序 / 待办 / 代码 / 引用 / 提示。
import React from 'react';
import type { DocBarConvertTarget } from '@/plugins/docbar/docbar-commands';
import { blockTypeIconComponent } from '@/components/FloatBar/blockTypeIcons';
import styles from './ContextMenu.module.less';

interface BlockTypeToolbarProps {
  isTextualBlock: boolean;
  disabledActions: string[];
  isConvertActive: (action: DocBarConvertTarget) => boolean;
  onAction: (action: DocBarConvertTarget) => void;
  t: (key: string) => string;
}

export const BlockTypeToolbar: React.FC<BlockTypeToolbarProps> = ({
  isTextualBlock,
  disabledActions,
  isConvertActive,
  onAction,
  t,
}) => {
  if (!isTextualBlock) return null;

  return (
    <>
      <div className={styles.toolbar}>
        <button
          onClick={() => onAction('text')}
          className={isConvertActive('text') ? styles.btnPrimary : styles.btnToolBold}
          disabled={disabledActions.includes('text')}
        >
          T
        </button>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            onClick={() => onAction(`h${n}` as DocBarConvertTarget)}
            className={
              isConvertActive(`h${n}` as DocBarConvertTarget)
                ? styles.btnPrimary
                : styles.btnToolBold
            }
            disabled={disabledActions.includes(`h${n}`)}
          >
            H{n}
          </button>
        ))}
      </div>
      <div className={styles.toolbar}>
        {[6, 7, 8, 9].map((n) => (
          <button
            key={n}
            onClick={() => onAction(`h${n}` as DocBarConvertTarget)}
            className={
              isConvertActive(`h${n}` as DocBarConvertTarget)
                ? styles.btnPrimary
                : styles.btnToolBold
            }
            disabled={disabledActions.includes(`h${n}`)}
          >
            H{n}
          </button>
        ))}
        <button
          onClick={() => onAction('numbered-list')}
          className={isConvertActive('numbered-list') ? styles.btnPrimary : styles.btnTool}
          disabled={disabledActions.includes('numbered-list')}
          title={t('blockPicker.numberedList')}
        >
          {(() => {
            const Cmp = blockTypeIconComponent('numbered');
            return Cmp ? <Cmp size={16} /> : null;
          })()}
        </button>
        <button
          onClick={() => onAction('bulleted-list')}
          className={isConvertActive('bulleted-list') ? styles.btnPrimary : styles.btnTool}
          disabled={disabledActions.includes('bulleted-list')}
          title={t('blockPicker.bulletedList')}
        >
          {(() => {
            const Cmp = blockTypeIconComponent('bulleted');
            return Cmp ? <Cmp size={16} /> : null;
          })()}
        </button>
      </div>
      <div className={styles.divider} />
      <div className={styles.toolbar}>
        <button
          onClick={() => onAction('checkbox')}
          className={isConvertActive('checkbox') ? styles.btnPrimary : styles.btnTool}
          disabled={disabledActions.includes('checkbox')}
          title={t('blockMenu.todoTitle')}
        >
          {(() => {
            const Cmp = blockTypeIconComponent('todo');
            return Cmp ? <Cmp size={16} /> : null;
          })()}
        </button>
        <button
          onClick={() => onAction('code-block')}
          className={isConvertActive('code-block') ? styles.btnPrimary : styles.btnToolMono}
          disabled={disabledActions.includes('code-block')}
          title={t('blockPicker.codeBlock')}
        >
          {(() => {
            const Cmp = blockTypeIconComponent('code-block');
            return Cmp ? <Cmp size={16} /> : null;
          })()}
        </button>
        <button
          onClick={() => onAction('quote')}
          className={isConvertActive('quote') ? styles.btnPrimary : styles.btnTool}
          disabled={disabledActions.includes('quote')}
          title={t('blockMenu.quoteTitle')}
        >
          {(() => {
            const Cmp = blockTypeIconComponent('quote');
            return Cmp ? <Cmp size={16} /> : null;
          })()}
        </button>
        <button
          onClick={() => onAction('hint')}
          className={isConvertActive('hint') ? styles.btnPrimary : styles.btnTool}
          disabled={disabledActions.includes('hint')}
          title={t('blockPicker.hintBlock')}
        >
          {(() => {
            const Cmp = blockTypeIconComponent('hint');
            return Cmp ? <Cmp size={16} /> : null;
          })()}
        </button>
      </div>
      <div className={styles.divider} />
    </>
  );
};
