'use client';
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ComponentPropsWithoutRef,
  type ReactElement,
  type ReactNode,
} from 'react';
import { pluginImageKey, subscribePluginImage } from '../../src/client/plugin-media.js';

/** 公司名与别名共享逻辑地址，不在布局中传输所有图片的摘要。 */
const CompanyLogos = createContext<Readonly<Record<string, string>>>({});

/** 将当前装配的媒体地址传给扩展、来源、职位与筛选组件。 */
export function PluginMediaProvider({
  companyLogos,
  children,
}: {
  companyLogos: Readonly<Record<string, string>>;
  children: ReactNode;
}): ReactElement {
  return <CompanyLogos.Provider value={companyLogos}>{children}</CompanyLogos.Provider>;
}

/** 未登记名称的公司由调用方显示首字占位。 */
export function useCompanyLogo(name: string): string | undefined {
  const companyLogos = useContext(CompanyLogos);
  return Object.hasOwn(companyLogos, name) ? companyLogos[name] : undefined;
}

/** 保留图片原有的尺寸、替代文字和加载失败处理。 */
type ImageProps = ComponentPropsWithoutRef<'img'> & { src: string };

/** 等待期间保留原始尺寸，首个图片请求直接使用带摘要地址。 */
export function PluginMediaImage({ src, ...props }: ImageProps): ReactElement {
  const key = pluginImageKey(src);
  const [resolved, setResolved] = useState<{ key: string; url: string }>();
  useEffect(() => {
    if (!key) return;
    return subscribePluginImage(key, (url) => {
      setResolved((current) =>
        current?.key === key && current.url === url ? current : { key, url },
      );
    });
  }, [key]);
  const url = !key ? src : resolved?.key === key ? resolved.url : undefined;
  return <img {...props} src={url} />;
}
