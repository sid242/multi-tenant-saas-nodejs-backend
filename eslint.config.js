import fs from 'node:fs';
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const baselineFiles = JSON.parse(
  fs.readFileSync(new URL('./eslint-baseline.json', import.meta.url), 'utf-8'),
);

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: globals.node,
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'error',
      'no-unused-vars': 'off',
    },
  },
  {
    files: baselineFiles,
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  {
    files: ['src/db/schema/**/*.ts'],
    ignores: ['src/db/schema/_columns.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'drizzle-orm/pg-core',
              importNames: ['timestamp'],
              message:
                'Use ts, createdAt, updatedAt, or deletedAt from src/db/schema/_columns.ts instead of raw timestamp().',
            },
          ],
        },
      ],
    },
  },
  {
    ignores: ['node_modules', 'dist', 'drizzle', 'coverage', 'tmp'],
  },
);
