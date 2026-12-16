import tsParser from '@typescript-eslint/parser';

// CI tooling tests are outside the root TypeScript project graph.
export default [
  {
    files: ['**/*.ts', '**/*.js'],
    languageOptions: {
      parser: tsParser,
      ecmaVersion: 2023,
      sourceType: 'module',
      parserOptions: { projectService: false, tsconfigRootDir: import.meta.dirname },
      globals: { process: 'readonly', URL: 'readonly' },
    },
    rules: { 'no-undef': 'error', 'no-unused-vars': 'off' },
  },
];
