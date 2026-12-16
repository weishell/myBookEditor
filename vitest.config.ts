// 单元测试配置：只测「纯逻辑」层，不挂 React 插件、不需要 DOM。
// 与 vite.config.ts 分开是有意的：测试不该被构建期的分包 / esbuild 选项影响，
// 以后真要测组件，再用 mergeConfig 把这里和 vite.config.ts 合起来。
import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'node',
    // 测试文件与被测模块放在一起（*.test.ts），src 之外不看
    include: ['src/**/*.test.ts'],
    reporters: 'default',
  },
});
