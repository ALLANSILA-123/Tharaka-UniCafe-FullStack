import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, Response } from 'express';
import { createOrderController } from '../controllers/orderController';
import type { Store } from '../models/store';

test('admin status updates cannot mark orders collected without QR verification', () => {
  let updateCalls = 0;
  const controller = createOrderController({
    updateOrderStatus: async () => {
      updateCalls += 1;
      throw new Error('The store must not be called for manual collection.');
    },
  } as unknown as Store);
  let statusCode = 200;
  let responseBody: unknown;
  const response = {
    status(code: number) {
      statusCode = code;
      return response;
    },
    json(body: unknown) {
      responseBody = body;
      return response;
    },
  } as unknown as Response;

  controller.updateStatus(
    { body: { status: 'completed' }, params: { id: 'UC-ORDER-1' } } as unknown as Request,
    response,
    (error?: unknown) => {
      if (error) throw error;
    },
  );

  assert.equal(statusCode, 409);
  assert.deepEqual(responseBody, {
    error: 'Orders can only be marked collected after a successful QR ticket scan.',
  });
  assert.equal(updateCalls, 0);
});
