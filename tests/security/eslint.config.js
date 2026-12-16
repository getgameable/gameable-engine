import tsParser from '@typescript-eslint/parser';

// Match tests/deploy's standalone test config. Hostile fixture programs deliberately
// contain infinite loops, unreachable declarations and otherwise forbidden code.
export default [
  { ignores: ['**/fixtures/**'] },
  {
    files: ['**/*.ts', '**/*.js'],
    languageOptions: {
      parser: tsParser,
      ecmaVersion: 2023,
      sourceType: 'module',
      parserOptions: { projectService: false, tsconfigRootDir: import.meta.dirname },
      globals: {
        process: 'readonly',
        console: 'readonly',
        Buffer: 'readonly',
        URL: 'readonly',
        performance: 'readonly',
        window: 'readonly',
        document: 'readonly',
        location: 'readonly',
        Window: 'readonly',
        MessageEvent: 'readonly',
      },
    },
    rules: { 'no-undef': 'error', 'no-unused-vars': 'off' },
  },
];
