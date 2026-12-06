import assert from 'node:assert/strict';
import test from 'node:test';

import { imageDimensions, uploadMediaSchema } from '../src/modules/blog/blog-assets.repository';

test('blog images reject unsafe formats, false MIME signatures and excessive dimensions', () => {
  assert.equal(
    uploadMediaSchema.safeParse({
      filename: 'x.svg',
      size: 100,
      contentType: 'image/svg+xml',
      alt: 'x',
    }).success,
    false,
  );
  assert.equal(
    uploadMediaSchema.safeParse({
      filename: 'x.png',
      size: 6 * 1024 * 1024,
      contentType: 'image/png',
      alt: 'x',
    }).success,
    false,
  );
  assert.throws(() => imageDimensions(Buffer.from('<html><script>x</script></html>'), 'image/png'));
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aTp0AAAAASUVORK5CYII=',
    'base64',
  );
  assert.deepEqual(imageDimensions(png, 'image/png'), { width: 1, height: 1 });
  assert.throws(() => imageDimensions(png, 'image/jpeg'));
  png.writeUInt32BE(9000, 16);
  assert.throws(() => imageDimensions(png, 'image/png'));
});
