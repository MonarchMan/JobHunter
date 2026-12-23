import type { IndustryDirections } from '../direction-contract.js';

/** 互联网行业专用方向，算法等通用能力由公共目录提供。 */
export const internetTechnologyDirections = {
  key: 'internet-technology',
  jobDirections: [
    { family: '测试', name: '软件测试', aliases: ['测试开发', '自动化测试'] },
    { family: '研发', name: '游戏开发', aliases: ['游戏程序'] },
    { family: '运营', name: '内容运营' },
    { family: '研发', name: '视频编解码', aliases: ['视频编码算法', '视频解码开发'] },
    { family: '研发', name: '计算机图形学', aliases: ['图形渲染开发'] },
    // 影像是产品领域，器件研发、画质开发和测评需要不同的岗位证据。
    { family: '研发', name: '影像硬件', aliases: ['图像传感器工程师', '相机器件开发'] },
    { family: '研发', name: '影像效果开发', aliases: ['影像效果工程师'] },
    { family: '测试', name: '影像测试', aliases: ['影像测评', 'Camera测试'] },
    // “驱动工程师”也可能承担相机测评，只收录有明确开发含义的别名。
    { family: '研发', name: '驱动开发', aliases: ['存储驱动工程师', 'Charge驱动工程师'] },
  ],
} as const satisfies IndustryDirections;
