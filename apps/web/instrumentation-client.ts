// 先初始化 Next 水合时会复用的 React DOM 模块。根布局的 beforeInteractive 标记分隔后续路由启动。
import 'react-dom/client';
import { captureStartupClicks } from './src/client/startup-clicks.js';

captureStartupClicks();
