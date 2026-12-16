import { createContext, useContext, useEffect, useId } from 'react';
import { useTranslation } from '../context/LanguageContext';

export const PageHeaderContext = createContext(null);

export function usePageHeader(title, subtitle) {
  const ctx = useContext(PageHeaderContext);
  const { t } = useTranslation();
  const ownerId = useId();

  const translatedTitle = typeof title === 'string' ? t(title) : title;
  const translatedSubtitle = typeof subtitle === 'string' ? t(subtitle) : subtitle;

  useEffect(() => {
    if (!ctx) return undefined;
    ctx.setHeader({ id: ownerId, title: translatedTitle, subtitle: translatedSubtitle });
    return () => {
      ctx.clearHeader(ownerId);
    };
  }, [ctx, ownerId, translatedTitle, translatedSubtitle]);
}
