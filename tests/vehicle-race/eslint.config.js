import tsParser from '@typescript-eslint/parser';

/**
 * The vehicle-race fixture is TypeScript, and the root flat config only wires the
 * TypeScript parser for `packages/`, `templates/` and `examples/`. ESLint 10
 * resolves a config from the linted file's own directory upwards, so this file
 * governs `tests/vehicle-race/**` and nothing else (as tests/boundary and tests/e2e do).
 *
 * Deliberately plain: it does not call `tseslint.config()`, because that
 * registers a second candidate `tsconfigRootDir` and would break type-aware
 * linting for the rest of the repository. Types are checked with
 * `npx tsc -p tests/vehicle-race/tsconfig.json --noEmit`.
 */
export default [
  { ignores: ['build/**', 'node_modules/**'] },
  {
    files: ['**/*.ts'],
    languageOptions: {
      parser: tsParser,
      ecmaVersion: 2023,
      sourceType: 'module',
      parserOptions: { projectService: false, tsconfigRootDir: import.meta.dirname },
      globals: {
        process: 'readonly',
        console: 'readonly',
        URL: 'readonly',
        globalThis: 'readonly',
        WebAssembly: 'readonly',
        performance: 'readonly',
        TextDecoder: 'readonly',
        TextEncoder: 'readonly',
      },
    },
    rules: {
      'no-undef': 'error',
      // The TypeScript compiler already reports these, and it understands type-only declarations.
      'no-unused-vars': 'off',
    },
  },
];
