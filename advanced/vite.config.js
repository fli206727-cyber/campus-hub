import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { viteSingleFile } from 'vite-plugin-singlefile'

// base: './' + hash 路由 + 单文件内联：
// Chrome 在 file:// 下会拦截外部 <script type="module"> 与 CSS（CORS），
// 因此把 JS/CSS 全部内联进 dist/index.html，保证双击即可打开。
// 源码中的路由懒加载 () => import() 保留，构建时用 inlineDynamicImports 合并为单文件。
export default defineConfig({
  base: './',
  plugins: [vue(), viteSingleFile({ removeViteModuleLoader: true, useRecommendedBuildConfig: true })],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    cssCodeSplit: false,
    rollupOptions: {
      output: {
        inlineDynamicImports: true
      }
    }
  }
})
