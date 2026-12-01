/** 供匹配搜索计划派生使用的纯平台协议，不加载连接器。 */
export * from '../platform/contracts/index.js';
export {
  platformCommandPayloadSchema,
  platformCommandSchema,
  type PlatformCommand,
} from '../platform/contracts/commands.js';
