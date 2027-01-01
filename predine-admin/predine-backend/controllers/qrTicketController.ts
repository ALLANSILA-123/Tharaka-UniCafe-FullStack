import type { RequestHandler } from 'express';
import { authenticatedOperator } from '../middleware/auth';
import { Store } from '../models/store';
import { verifyQrTicket } from '../services/qrTicketService';

export function createQrTicketController(store: Store) {
  const verify: RequestHandler = async (request, response, next) => {
    const token = request.body?.token;
    if (typeof token !== 'string' || !token.trim() || token.trim().length > 512) {
      response.status(400).json({
        valid: false,
        code: 'INVALID',
        message: 'A QR token or order reference is required.',
      });
      return;
    }

    try {
      const identity = response.locals.operator
        ? authenticatedOperator(response).email
        : response.locals.counterStaffUsername;
      if (typeof identity !== 'string' || !identity.trim()) {
        response.status(403).json({
          valid: false,
          code: 'STAFF_NOT_MAPPED',
          message: 'The counter is not linked to a UniCafe staff account.',
        });
        return;
      }
      const result = await verifyQrTicket(store, token.trim(), identity);
      response.status(result.status).json(result.body);
    } catch (error) {
      next(error);
    }
  };

  return { verify };
}
