import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { v2 as cloudinary } from 'cloudinary';
import { env } from '../config/env.js';
import { badRequest } from '../utils/errors.js';

export const UPLOAD_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../uploads');
export const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const;

if (env.cloudinaryEnabled) {
  cloudinary.config({ cloud_name: env.CLOUDINARY_CLOUD_NAME, api_key: env.CLOUDINARY_API_KEY, api_secret: env.CLOUDINARY_API_SECRET, secure: true });
}

/** Checks magic bytes so a renamed .exe cannot pass as an image just by its Content-Type. */
export function sniffImageType(buf: Buffer): (typeof ALLOWED_MIME)[number] | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

const EXT: Record<(typeof ALLOWED_MIME)[number], string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export async function storeImage(file: { buffer: Buffer; mimetype: string; originalname: string }): Promise<{ url: string; publicId?: string }> {
  const sniffed = sniffImageType(file.buffer);
  if (!sniffed || sniffed !== file.mimetype) throw badRequest(`"${file.originalname}" is not a valid JPEG, PNG or WebP image.`);

  if (env.cloudinaryEnabled) {
    const result = await new Promise<{ secure_url: string; public_id: string }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream({ folder: 'live-auction-platform', resource_type: 'image' }, (err, res) => {
        if (err || !res) reject(err ?? new Error('Upload failed'));
        else resolve(res as { secure_url: string; public_id: string });
      });
      stream.end(file.buffer);
    });
    return { url: result.secure_url, publicId: result.public_id };
  }

  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  const name = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${EXT[sniffed]}`;
  await fs.writeFile(path.join(UPLOAD_DIR, name), file.buffer);
  return { url: `${env.PUBLIC_SERVER_URL}/uploads/${name}` };
}
