import { readFile } from 'node:fs/promises';
import sharp from 'sharp';

// iOS rounds the corners itself and refuses an icon with transparency.
const svg = (await readFile('scripts/icon.svg', 'utf8')).replace(' rx="112"', '');
await sharp(Buffer.from(svg), { density: 144 })
  .resize(1024, 1024)
  .flatten({ background: '#2563eb' })
  .png({ compressionLevel: 9 })
  .toFile('ios/KamiReminder/Assets.xcassets/AppIcon.appiconset/icon.png');
