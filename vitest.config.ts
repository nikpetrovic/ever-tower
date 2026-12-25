import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/{server,shared,web}/**/*.test.{ts,tsx}'],
    coverage: { include: ['src/server/**', 'src/shared/**', 'pi/**'], exclude: ['src/shared/types.ts'], thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 } },
  },
})
