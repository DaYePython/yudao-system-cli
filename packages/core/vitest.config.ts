import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // api/* 是对后端 REST 的薄封装，由 apps/cli 契约测试直连真后端覆盖（DESIGN.md §10.2）
      exclude: ['src/api/**', 'src/index.ts'],
      thresholds: { statements: 85, branches: 70, functions: 85, lines: 85 }
    }
  }
})
