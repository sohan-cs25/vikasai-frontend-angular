// @ts-check
const eslint = require('@eslint/js');
const { defineConfig } = require('eslint/config');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');

module.exports = defineConfig([
  {
    // Generated from contract/openapi.yaml; never edited by hand (architecture.md §2).
    ignores: ['src/app/api/generated/**'],
  },
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.recommended,
      tseslint.configs.stylistic,
      angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/directive-selector': [
        'error',
        {
          type: 'attribute',
          prefix: 'app',
          style: 'camelCase',
        },
      ],
      '@angular-eslint/component-selector': [
        'error',
        {
          type: 'element',
          prefix: 'app',
          style: 'kebab-case',
        },
      ],
      // architecture.md §2: features call only the generated services; HttpClient is
      // injected only under src/app/api/ (the override below lifts this there).
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@angular/common/http',
              importNames: ['HttpClient', 'HttpBackend', 'HttpXhrBackend'],
              message:
                'Use the generated services in src/app/api/generated/; HttpClient is allowed only in src/app/api/ (architecture.md §2).',
            },
          ],
        },
      ],
      // architecture.md §6: bypassing Angular's sanitizer is forbidden.
      'no-restricted-syntax': [
        'error',
        {
          selector: 'MemberExpression[property.name=/^bypassSecurityTrust/]',
          message: 'bypassSecurityTrust* is forbidden (architecture.md §6).',
        },
        {
          selector: 'Identifier[name=/^bypassSecurityTrust/]',
          message: 'bypassSecurityTrust* is forbidden (architecture.md §6).',
        },
      ],
    },
  },
  {
    files: ['src/app/api/**/*.ts'],
    rules: {
      'no-restricted-imports': 'off',
    },
  },
  {
    files: ['**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    rules: {},
  },
]);
