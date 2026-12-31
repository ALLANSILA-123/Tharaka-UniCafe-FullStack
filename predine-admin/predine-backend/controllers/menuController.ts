import type { Request } from 'express';
import type { RequestHandler } from 'express';
import type { MenuItem } from '../../predine-frontend/src/types';
import { getUploadsPublicUrl } from '../config/config';
import { Store } from '../models/store';

function normalizeImageUrl(
  value: unknown,
  request: Request,
): { valid: true; imageUrl?: string } | { valid: false } {
  if (value === undefined || value === null || value === '') return { valid: true };
  if (typeof value !== 'string' || value.length > 2048 || value.trim() !== value) {
    return { valid: false };
  }
  try {
    const uploadsBase = getUploadsPublicUrl()
      ?? `${request.protocol}://${request.get('host') ?? 'localhost:3001'}`;
    const url = value.startsWith('/uploads/')
      ? new URL(value, uploadsBase)
      : new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) return { valid: false };
    const imageUrl = url.toString();
    if (imageUrl.length > 500) return { valid: false };
    return { valid: true, imageUrl };
  } catch {
    return { valid: false };
  }
}

export function createMenuController(store: Store) {
  const create: RequestHandler = async (request, response, next) => {
    try {
    const item = request.body as MenuItem;
    if (!item || typeof item.name !== 'string' || !item.name.trim()) {
      response.status(400).json({ error: 'A menu item name is required.' });
      return;
    }
    const image = normalizeImageUrl(item.imageUrl, request);
    if (!image.valid) {
      response.status(400).json({ error: 'Image URL must be an absolute HTTP or HTTPS URL. Upload image files using Choose Image File.' });
      return;
    }
    const saved = await store.createMenuItem({ ...item, imageUrl: image.imageUrl });
    response.status(201).json(saved);
    } catch (error) {
      next(error);
    }
  };

  const replace: RequestHandler = async (request, response, next) => {
    try {
    const item = request.body as MenuItem;
    if (!item || typeof item.name !== 'string' || !item.name.trim()) {
      response.status(400).json({ error: 'A menu item name is required.' });
      return;
    }
    const image = normalizeImageUrl(item.imageUrl, request);
    if (!image.valid) {
      response.status(400).json({ error: 'Image URL must be an absolute HTTP or HTTPS URL. Upload image files using Choose Image File.' });
      return;
    }
    response.json(await store.replaceMenuItem(request.params.id, { ...item, imageUrl: image.imageUrl }));
    } catch (error) {
      next(error);
    }
  };

  const update: RequestHandler = async (request, response, next) => {
    try {
    const updates: unknown = request.body;
    if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
      response.status(400).json({ error: 'Menu item changes must be an object.' });
      return;
    }
    const fields = Object.keys(updates);
    if (
      fields.length === 0
      || fields.some((field) => !['available', 'stock'].includes(field))
    ) {
      response.status(400).json({ error: 'Only availability and stock can be changed here.' });
      return;
    }
    const patch = updates as Record<string, unknown>;
    if ('available' in patch && typeof patch.available !== 'boolean') {
      response.status(400).json({ error: 'available must be a boolean.' });
      return;
    }
    if (
      'stock' in patch
      && (typeof patch.stock !== 'number' || !Number.isInteger(patch.stock) || patch.stock < 0)
    ) {
      response.status(400).json({ error: 'stock must be a non-negative integer.' });
      return;
    }
    response.json(await store.patchMenuItem(request.params.id, patch));
    } catch (error) {
      next(error);
    }
  };

  const remove: RequestHandler = async (request, response, next) => {
    try {
    const removed = await store.deleteMenuItem(request.params.id);
    response.json(removed);
    } catch (error) {
      next(error);
    }
  };

  return { create, replace, update, remove };
}
