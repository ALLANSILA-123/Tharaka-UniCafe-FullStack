import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { test } from 'node:test';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createMenuController } from '../controllers/menuController';
import { createImageUploadController } from '../controllers/menuImageController';
import type { Store } from '../models/store';

test('image upload writes the original file and returns an absolute uploads URL', async () => {
  const uploadDirectory = await mkdtemp(path.join(os.tmpdir(), 'predine-image-upload-'));
  const app = express();
  app.post(
    '/upload',
    express.raw({ type: 'image/*', limit: '5mb' }),
    createImageUploadController(uploadDirectory, 'http://localhost:3001'),
  );
  const server = createServer(app);

  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');

    const image = Buffer.from([0xff, 0xd8, 0xff, 0x01, 0x02]);
    const response = await fetch(`http://127.0.0.1:${address.port}/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg' },
      body: image,
    });
    assert.equal(response.status, 201);
    const body = await response.json() as { imageUrl: string };
    const url = new URL(body.imageUrl);
    assert.equal(url.origin, 'http://localhost:3001');
    assert.match(url.pathname, /^\/uploads\/[0-9a-f-]+\.jpg$/);
    assert.deepEqual(await readFile(path.join(uploadDirectory, path.basename(url.pathname))), image);
  } finally {
    if (server.listening) {
      const closed = once(server, 'close');
      server.close();
      await closed;
    }
    await rm(uploadDirectory, { recursive: true, force: true });
  }
});

test('menu items reject data URLs instead of storing base64 image content', async () => {
  const app = express();
  app.use(express.json());
  app.post('/menu', createMenuController({} as Store).create);
  const server = createServer(app);

  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');

    const response = await fetch(`http://127.0.0.1:${address.port}/menu`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test meal',
        imageUrl: 'data:image/png;base64,c2FtcGxl',
      }),
    });
    assert.equal(response.status, 400);
    assert.match((await response.json() as { error: string }).error, /absolute HTTP or HTTPS URL/);
  } finally {
    if (server.listening) {
      const closed = once(server, 'close');
      server.close();
      await closed;
    }
  }
});
