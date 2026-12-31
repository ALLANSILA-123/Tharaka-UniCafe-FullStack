import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { RequestHandler } from 'express';

const imageFormats = [
  {
    contentType: 'image/jpeg',
    extension: '.jpg',
    matches: (image: Buffer) =>
      image.length >= 3 && image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff,
  },
  {
    contentType: 'image/png',
    extension: '.png',
    matches: (image: Buffer) =>
      image.length >= 8
      && image.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    contentType: 'image/webp',
    extension: '.webp',
    matches: (image: Buffer) =>
      image.length >= 12
      && image.toString('ascii', 0, 4) === 'RIFF'
      && image.toString('ascii', 8, 12) === 'WEBP',
  },
];

export function createImageUploadController(
  uploadDirectory: string,
  uploadsPublicUrl?: string,
): RequestHandler {
  return async (request, response, next) => {
    try {
      const image = request.body;
      if (!Buffer.isBuffer(image) || image.length === 0) {
        response.status(400).json({ error: 'Choose an image file to upload.' });
        return;
      }

      const contentType = request.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
      const format = imageFormats.find(
        (candidate) => candidate.contentType === contentType && candidate.matches(image),
      );
      if (!format) {
        response.status(415).json({ error: 'Upload a valid JPEG, PNG, or WebP image.' });
        return;
      }

      const fileName = `${randomUUID()}${format.extension}`;
      await mkdir(uploadDirectory, { recursive: true });
      await writeFile(path.join(uploadDirectory, fileName), image, { flag: 'wx' });
      const baseUrl = uploadsPublicUrl ?? `${request.protocol}://${request.get('host') ?? 'localhost:3001'}`;
      response.status(201).json({ imageUrl: `${baseUrl}/uploads/${fileName}` });
    } catch (error) {
      next(error);
    }
  };
}
