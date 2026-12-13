import type { RenderElementProps } from 'slate-react';
import { ElementWrapper } from '@/plugins/element-wrapper';
import { BlockElementType } from '@/enums';
import styles from './ListItem.module.less';

export const ListItem = ({
  attributes,
  children,
  pluginId,
  element,
}: RenderElementProps & { pluginId?: string }) => (
  <ElementWrapper
    type={BlockElementType.LIST_ITEM}
    pluginId={pluginId}
    attrs={(element as any)?.attrs}
  >
    <li {...attributes} className={styles.item}>
      {children}
    </li>
  </ElementWrapper>
);
