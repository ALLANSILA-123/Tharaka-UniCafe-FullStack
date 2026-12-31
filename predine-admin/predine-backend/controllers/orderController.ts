import type { RequestHandler } from 'express';
import type { OrderStatus } from '../../predine-frontend/src/types';
import { Store } from '../models/store';

const orderStatuses: OrderStatus[] = [
  'pending',
  'preparing',
  'ready',
  'completed',
  'cancelled',
];

export function createOrderController(store: Store) {
  const updateStatus: RequestHandler = async (request, response, next) => {
    try {
    const status = request.body?.status;
    if (!orderStatuses.includes(status)) {
      response.status(400).json({ error: 'Invalid order status.' });
      return;
    }
    response.json(await store.updateOrderStatus(request.params.id, status));
    } catch (error) {
      next(error);
    }
  };

  return { updateStatus };
}
