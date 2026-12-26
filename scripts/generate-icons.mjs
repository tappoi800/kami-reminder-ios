import sharp from 'sharp';

await Promise.all(
  [192, 512].map((size) =>
    sharp('public/icons/icon.svg')
      .resize(size, size)
      .png({ compressionLevel: 9 })
      .toFile(`public/icons/icon-${size}.png`),
  ),
);
