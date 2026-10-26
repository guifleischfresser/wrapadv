'use strict';
// Origem: guifleischfresser/claude-code-wrap@430b050 (eslint.config.js), MIT. Adaptado para o WrapAdv.
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['public/vendor/**', 'node_modules/**', 'docs/**'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: { ...globals.node } },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  {
    files: ['public/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { ...globals.browser, marked: 'readonly', DOMPurify: 'readonly', WrapDiff: 'readonly', module: 'readonly' },
    },
  },
  {
    // Callbacks de page.evaluate() rodam no navegador.
    files: ['scripts/capturas.js'],
    languageOptions: { globals: { document: 'readonly', window: 'readonly' } },
  },
];
