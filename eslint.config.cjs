const { FlatCompat } = require('@eslint/eslintrc');
const js = require('@eslint/js');
const compat = new FlatCompat({
  baseDirectory: __dirname,
  recommendedConfig: js.configs.recommended,
  allConfig: js.configs.all,
});
module.exports = [
  { ignores: ['dist/**', 'node_modules/**', '**/*.mjs', '**/*.cjs'] },
  ...compat.config(require('./.eslintrc.cjs')),
  { settings: { react: { version: 'detect' }, }, rules: { 'no-unused-vars': ['error', { caughtErrors: 'none' }] } },
];
