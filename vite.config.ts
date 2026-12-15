import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
/*
 * 直接 import package.json 而不是 `readFileSync`：项目的 tsconfig **刻意不装 @types/node**
 * （`types: ["vite/client"]`），而 `resolveJsonModule` 是开着的 —— JSON 导入既能拿到版本，
 * 又不用把 node 类型引进构建配置。
 */
import pkg from './package.json' with { type: 'json' }
// @ts-expect-error -- 纯 Node ESM 开发态桥接插件，仅 serve 阶段加载
import { canvasMcpDevBridgePlugin } from './scripts/viteCanvasMcpBridge.mjs'

/**
 * 应用版本（构建时注入 `__APP_VERSION__`）。
 *
 * 为什么现在才要它：扩展包（#386）带 `minAppVersion` —— 包说"需要 0.2.0 以上"时，
 * 界面必须能如实回答"当前是多少"。写死一份常量迟早与 package.json 漂移，
 * 所以从唯一来源读。
 */
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [react(), canvasMcpDevBridgePlugin()],
  optimizeDeps: {
    /**
     * 只让开发优化器扫描真正的页面入口。
     *
     * 默认扫描会把 `src-tauri/target` 里的 Tauri codegen HTML、临时 Chrome profile
     * 和测试夹具全部当成入口；本机这些目录一多，Vite 会在依赖预构建阶段持续高 CPU，
     * 1420 端口虽然监听但不响应。这里显式收口，不改变生产构建。
     */
    entries: ['index.html', 'dev/**/*.html'],
    /** 依赖按首屏真实请求即时优化，避免把测试夹具 / 生成物当入口预扫。 */
    noDiscovery: true,
    include: [
      'react',
      'react-dom/client',
      'react-router-dom',
      '@xyflow/react',
      'dexie',
      'lucide-react',
      'zustand',
      '@tauri-apps/api',
      '@tauri-apps/plugin-dialog',
      '@tauri-apps/plugin-fs',
      '@tauri-apps/plugin-notification',
      '@tauri-apps/plugin-opener',
      'pdfjs-dist',
    ],
  },
  server: {
    host: '127.0.0.1',
    port: 1420,
    watch: {
      ignored: ['**/.probe-tmp/**', '**/.playwright-verify/**'],
    },
  },
  build: {
    // 生产构建剔除 dev/ 陈列室：入口不引用即被 tree-shake，这里再显式排除源码
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react-vendor',
              test: /node_modules[\\/](?:react|react-dom|react-router|react-router-dom|scheduler)[\\/]/,
              priority: 20,
            },
            {
              name: 'xyflow',
              test: /node_modules[\\/]@xyflow[\\/]/,
              priority: 15,
            },
            {
              name: 'channel-adapters',
              test: /src[\\/]platform[\\/]channels[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
    /*
     * 覆盖率只统计 AgentPanel 目录：那是这次重构的战场，也是回归最容易发生的地方。
     * 报告落到 `.playwright-verify/`（已被忽略），**不在仓库根产生 `coverage/`**。
     * 阈值是**地板不是目标**：用来挡住"改回去"，不是逼着刷数字。
     */
    coverage: {
      provider: 'v8',
      include: ['src/workbenches/canvas/panels/AgentPanel/**/*.{ts,tsx}'],
      exclude: ['**/*.test.*'],
      reporter: ['text-summary'],
      reportsDirectory: '.playwright-verify/coverage',
      /*
       * 地板值。2026-11-05 加上「整块面板渲染冒烟」后实测：
       * 语句 70.4% / 分支 57.8% / 函数 64.8% / 行 72.4%。
       * 每次抬阈值都必须先有行为断言垫着：**阈值只挡回退，不逼刷分**。
       */
      thresholds: {
        statements: 68,
        branches: 56,
        functions: 63,
        lines: 70,
      },
    },
  },
})
