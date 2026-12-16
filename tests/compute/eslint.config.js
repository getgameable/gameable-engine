import tsParser from '@typescript-eslint/parser';

/**
 * The compute specs are TypeScript outside `packages/`, `templates/` and `examples/`, where the
 * root config wires no TypeScript parser. Same shape as `tests/e2e/eslint.config.js`: ESLint
 * resolves this file for `tests/compute/**` only. Types are checked with
 * `npx tsc -p tests/compute/tsconfig.json --noEmit`.
 */
export default [
  { ignores: ['test-results/**', 'playwright-report/**'] },
  {
    files: ['**/*.ts'],
    languageOptions: {
      parser: tsParser,
      ecmaVersion: 2023,
      sourceType: 'module',
      parserOptions: { projectService: false, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // TypeScript resolves names, browser and WebGPU globals included.
      'no-undef': 'off',
      'no-unused-vars': 'off',
    },
  },
];
