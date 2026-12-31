import type { RequestHandler } from 'express';
import { Store } from '../models/store';

export function createGatewayController(store: Store) {
  const update: RequestHandler = async (request, response, next) => {
    try {
    const gateway = store.data.gateways.find((item) => item.id === request.params.id);
    if (!gateway) {
      response.status(404).json({ error: 'Gateway not found.' });
      return;
    }
    const updates: unknown = request.body;
    if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
      response.status(400).json({ error: 'Gateway settings must be an object.' });
      return;
    }
    const fields = Object.keys(updates);
    if (
      fields.length === 0
      || fields.some((field) => !['enabled', 'feePercent', 'dailyLimit'].includes(field))
    ) {
      response.status(400).json({ error: 'Only enabled, feePercent, and dailyLimit can be updated.' });
      return;
    }
    const patch = updates as Record<string, unknown>;
    if ('enabled' in patch && typeof patch.enabled !== 'boolean') {
      response.status(400).json({ error: 'enabled must be a boolean.' });
      return;
    }
    if (
      'feePercent' in patch
      && (typeof patch.feePercent !== 'number' || !Number.isFinite(patch.feePercent) || patch.feePercent < 0 || patch.feePercent > 100)
    ) {
      response.status(400).json({ error: 'feePercent must be a number from 0 to 100.' });
      return;
    }
    if (
      'dailyLimit' in patch
      && (typeof patch.dailyLimit !== 'number' || !Number.isFinite(patch.dailyLimit) || patch.dailyLimit < 0)
    ) {
      response.status(400).json({ error: 'dailyLimit must be a non-negative number.' });
      return;
    }
    Object.assign(gateway, patch);
    await store.save();
    response.json(gateway);
    } catch (error) {
      next(error);
    }
  };

  const test: RequestHandler = async (request, response, next) => {
    try {
    const gateway = store.data.gateways.find((item) => item.id === request.params.id);
    if (!gateway) {
      response.status(404).json({ error: 'Gateway not found.' });
      return;
    }
    response.status(501).json({
      error: `Live connection checks are not configured for ${gateway.provider}.`,
    });
    } catch (error) {
      next(error);
    }
  };

  return { update, test };
}
