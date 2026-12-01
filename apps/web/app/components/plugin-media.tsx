'use client';
import {
  createContext,
  useContext,
  type ComponentPropsWithoutRef,
  type ReactElement,
  type ReactNode,
} from 'react';

/** 客户端仅接收公开地址；公司别名与媒体地址共享同一份服务端快照。 */
interface PluginMediaLinks {
  readonly companyLogos: Readonly<Record<string, string>>;
  readonly urls: Readonly<Record<string, string>>;
}

const PluginMedia = createContext<PluginMediaLinks>({ companyLogos: {}, urls: {} });

/** 将当前装配的媒体地址传给扩展、来源、职位与筛选组件。 */
export function PluginMediaProvider({
  links,
  children,
}: {
  links: PluginMediaLinks;
  children: ReactNode;
}): ReactElement {
  return <PluginMedia.Provider value={links}>{children}</PluginMedia.Provider>;
}

/** 未登记名称的公司由调用方显示首字占位。 */
export function useCompanyLogo(name: string): string | undefined {
  const { companyLogos } = useContext(PluginMedia);
  return Object.hasOwn(companyLogos, name) ? companyLogos[name] : undefined;
}

/** 在最终渲染图片时统一应用哈希，普通图片地址可原样使用。 */
export function PluginMediaImage({
  src,
  ...props
}: ComponentPropsWithoutRef<'img'> & { src: string }): ReactElement {
  const { urls } = useContext(PluginMedia);
  return <img {...props} src={Object.hasOwn(urls, src) ? urls[src] : src} />;
}
