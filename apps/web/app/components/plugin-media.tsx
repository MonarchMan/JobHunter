'use client';
import {
  createContext,
  Suspense,
  use,
  useContext,
  type ComponentPropsWithoutRef,
  type ReactElement,
  type ReactNode,
} from 'react';

/** 客户端仅接收公开地址；公司别名与媒体地址共享同一份服务端快照。 */
interface PluginMediaLinks {
  readonly companyLogos: Readonly<Record<string, string>>;
  readonly urls: Promise<Readonly<Record<string, string>>>;
}

const PluginMedia = createContext<PluginMediaLinks>({
  companyLogos: {},
  urls: Promise.resolve({}),
});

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

/** 保留图片原有的尺寸、替代文字和加载失败处理。 */
type ImageProps = ComponentPropsWithoutRef<'img'> & { src: string };

/** 图片单独等待共享的内容摘要，等待期间沿用原有尺寸，不阻塞文字和操作。 */
export function PluginMediaImage(props: ImageProps): ReactElement {
  return (
    <Suspense fallback={<img {...props} src={undefined} />}>
      <ResolvedImage {...props} />
    </Suspense>
  );
}

/** 在最终渲染图片时统一应用哈希，普通图片地址可原样使用。 */
function ResolvedImage({ src, ...props }: ImageProps): ReactElement {
  const urls = use(useContext(PluginMedia).urls);
  return <img {...props} src={Object.hasOwn(urls, src) ? urls[src] : src} />;
}
