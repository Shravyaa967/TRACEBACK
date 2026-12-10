// Flat ESLint config for the TraceBack monorepo (server + client).
//
// Scope is deliberately the rules that catch real defects rather than style:
// unused code, unsafe patterns, broken hooks rules, floating promises are
// left to `tsc` (typecheck) and the test suite. Formatting is not contested
// here — there is no prettier fight to pick.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      'node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      'server/uploads/**',
      '*.config.js',
      '**/*.d.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Shared defaults for every TS/TSX file.
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      // The codebase uses explicit `as` sparingly and `unknown` for
      // untrusted input; ban only the lossy casts.
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      // Empty catches are always a deliberate choice in this repo (stream
      // teardown, storage probes) — require the comment by convention.
      'no-empty': ['error', { allowEmptyCatch: false }],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'smart'],
      'prefer-const': 'error',
      'no-var': 'error',
    },
  },
  {
    // Server runs on Node with ESM.
    files: ['server/**/*.ts'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // Client runs in the browser; React hooks rules apply here only.
    files: ['client/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    // Test files legitimately use loose typing for fixtures.
    files: ['**/*.test.ts', '**/*.test.tsx', 'server/scripts/**', 'server/src/test/**'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      'no-console': 'off',
    },
  },
  {
    // Node scripts (smoke suite, config files) run under Node ESM.
    files: ['server/scripts/**/*.mjs', '*.config.mjs'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // The service worker runs in the worker global scope, not the page.
    files: ['client/public/**/*.js'],
    languageOptions: { globals: { ...globals.serviceworker, ...globals.browser } },
  },
);
