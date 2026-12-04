import type { ZodError } from 'zod';

import { getFixedT } from './index';
import type { Locale } from './locales';

const STRING_FORMAT_KEYS: Record<string, string> = {
  email: 'validation.invalid_string_email',
  url: 'validation.invalid_string_url',
  uuid: 'validation.invalid_string_uuid',
  regex: 'validation.invalid_string_regex',
};

const DEFAULT_ZOD_PREFIXES = [
  'Invalid ',
  'Expected ',
  'Required',
  'String must contain',
  'Number must be',
  'Array must contain',
  'Too small',
  'Too big',
];

function isDefaultZodMessage(rawMsg: string): boolean {
  return rawMsg === 'Invalid input' || DEFAULT_ZOD_PREFIXES.some((p) => rawMsg.startsWith(p));
}

/**
 * Localizes all issue messages within a ZodError according to the target Locale,
 * mapping Zod issue codes to localized dictionary strings.
 */
export function localizeZodError(err: ZodError, locale: Locale): ZodError {
  const translate = getFixedT(locale);

  for (const rawIssue of err.issues) {
    const issue = rawIssue as unknown as Record<string, unknown>;
    const rawMsg = (issue.message as string) || '';

    // If the schema author explicitly provided a custom message, preserve it
    if (!isDefaultZodMessage(rawMsg)) {
      continue;
    }

    const code = String(issue.code || '');

    switch (code) {
      case 'invalid_type':
        if (issue.received === 'undefined') {
          issue.message = translate('validation.invalid_type_received_undefined');
        } else if (issue.received === 'null') {
          issue.message = translate('validation.invalid_type_received_null');
        } else {
          issue.message = translate('validation.invalid_type', {
            expected: issue.expected,
            received: issue.received,
          });
        }
        break;

      case 'too_small': {
        const type = (issue.origin as string) || (issue.type as string) || 'string';
        issue.message = translate(`validation.too_small_${type}`, { minimum: issue.minimum });
        break;
      }

      case 'too_big': {
        const type = (issue.origin as string) || (issue.type as string) || 'string';
        issue.message = translate(`validation.too_big_${type}`, { maximum: issue.maximum });
        break;
      }

      case 'invalid_format':
      case 'invalid_string': {
        const format = (issue.format as string) || (issue.validation as string);
        issue.message = translate(STRING_FORMAT_KEYS[format] ?? 'validation.invalid_string_regex');
        break;
      }

      case 'invalid_enum_value':
      case 'invalid_value':
        issue.message = translate('validation.invalid_enum_value', {
          options: ((issue.options as string[]) || []).join(', '),
        });
        break;

      case 'invalid_date':
        issue.message = translate('validation.invalid_date');
        break;

      case 'invalid_literal':
        issue.message = translate('validation.invalid_literal');
        break;

      case 'not_multiple_of':
        issue.message = translate('validation.not_multiple_of', { multipleOf: issue.multipleOf });
        break;

      case 'not_finite':
        issue.message = translate('validation.not_finite');
        break;

      case 'custom':
        issue.message = rawMsg || translate('validation.custom');
        break;
    }
  }

  return err;
}
