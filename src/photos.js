'use strict';
// Member photos live on the server's own disk (DATA_DIR/photos/<gymId>/). Every upload is resized and
// compressed to WebP before it is saved; the original file is never written to disk.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sharp = require('sharp');

const MAX_SIDE = Number(process.env.PHOTO_MAX_PX || 800);
const QUALITY = Number(process.env.PHOTO_QUALITY || 72);

function photoDir(dataDir, gymId) {
  return path.join(dataDir, 'photos', String(gymId));
}

/**
 * Compress an uploaded image buffer and save it. Returns the stored file name.
 * Throws if the buffer is not an image sharp can read.
 */
async function savePhoto(dataDir, gymId, buffer) {
  const out = await sharp(buffer, { failOn: 'error', limitInputPixels: 50_000_000 })
    .rotate() // respect the phone camera's orientation, then drop EXIF (location etc.)
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: QUALITY })
    .toBuffer();
  const dir = photoDir(dataDir, gymId);
  fs.mkdirSync(dir, { recursive: true });
  const name = crypto.randomBytes(12).toString('hex') + '.webp';
  fs.writeFileSync(path.join(dir, name), out);
  return name;
}

function photoPath(dataDir, gymId, name) {
  if (!name || !/^[a-f0-9]{24}\.webp$/.test(name)) return null;
  return path.join(photoDir(dataDir, gymId), name);
}

function deletePhoto(dataDir, gymId, name) {
  const p = photoPath(dataDir, gymId, name);
  if (p) fs.rm(p, { force: true }, () => {});
}

module.exports = { savePhoto, photoPath, deletePhoto };
