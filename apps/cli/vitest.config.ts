import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 20000,
    hookTimeout: 60000,
    // 契约测试操作真实后端，文件间串行避免互相干扰
    fileParallelism: false
  }
})
