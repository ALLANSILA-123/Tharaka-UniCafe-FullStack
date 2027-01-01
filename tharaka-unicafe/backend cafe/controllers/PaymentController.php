<?php

require_once __DIR__ . '/../services/Daraja.php';
require_once __DIR__ . '/../services/QrService.php';

final class PaymentController
{
    public static function stkPush(): never
    {
        $student = Auth::student();
        $data = Validator::body();
        Csrf::verify($data['csrf_token'] ?? null);
        $orderId = (int) ($data['order_id'] ?? 0);
        $phone = Validator::phone((string) ($data['phone'] ?? ''));
        if (!$orderId) Response::error('A valid order_id is required.', 422);
        if (!$phone) Response::error('Enter a valid Kenyan phone number.', 422);

        $pdo = database();
        $stmt = $pdo->prepare('SELECT id, order_reference, status, total_amount FROM orders WHERE id = ? AND student_id = ?');
        $stmt->execute([$orderId, $student['id']]);
        $order = $stmt->fetch();
        if (!$order) Response::error('Order not found.', 404);
        if (!in_array($order['status'], ['pending_payment', 'payment_failed'], true)) {
            Response::error('This order is not awaiting payment.', 409);
        }

        try {
            $mode = self::paymentMode();
        } catch (RuntimeException $e) {
            Response::error($e->getMessage(), 500);
        }
        if ($mode === 'demo') {
            $result = [
                'CheckoutRequestID' => 'ws_CO_DEMO_' . strtoupper(bin2hex(random_bytes(8))),
                'MerchantRequestID' => 'ws_DEMO_' . strtoupper(bin2hex(random_bytes(6))),
                'ResponseCode' => '0',
                'ResponseDescription' => 'Demo STK Push initiated.',
            ];
        } else {
            try {
                $result = (new Daraja())->stkPush($phone, (string) $order['total_amount'], (string) $order['order_reference'], 'Tharaka UniCafe order payment');
            } catch (Throwable $e) {
                Response::error($e->getMessage(), 502);
            }
        }

        if (empty($result['CheckoutRequestID']) || empty($result['MerchantRequestID'])) {
            Response::error($result['errorMessage'] ?? 'M-Pesa could not initiate the payment.', 502);
        }

        $pdo->prepare('INSERT INTO payments (order_id, phone, amount, merchant_request_id, checkout_request_id, status)
                       VALUES (?, ?, ?, ?, ?, "pending")
                       ON DUPLICATE KEY UPDATE phone = VALUES(phone), amount = VALUES(amount),
                                               merchant_request_id = VALUES(merchant_request_id),
                                               checkout_request_id = VALUES(checkout_request_id),
                                               result_code = NULL, result_desc = NULL, status = "pending"')
            ->execute([$orderId, $phone, $order['total_amount'], $result['MerchantRequestID'], $result['CheckoutRequestID']]);

        $paymentId = (int) $pdo->query('SELECT id FROM payments WHERE order_id = ' . (int) $orderId)->fetchColumn();
        $pdo->prepare('INSERT INTO transactions (payment_id, transaction_type, result_code, result_desc, raw_payload)
                       VALUES (?, "stk_push", NULL, ?, ?)')
            ->execute([$paymentId, 'STK Push initiated', json_encode($result)]);

        Response::success([
            'order_id' => $orderId,
            'checkout_request_id' => $result['CheckoutRequestID'],
            'merchant_request_id' => $result['MerchantRequestID'],
            'amount' => (float) $order['total_amount'],
            'mode' => $mode,
            'demo_mode' => $mode === 'demo',
            'message' => $mode === 'demo'
                ? 'Demo STK Push is ready. Confirm the simulated payment to complete checkout.'
                : 'Check your phone and enter your M-Pesa PIN.',
        ]);
    }

    public static function callback(): never
    {
        $body = file_get_contents('php://input');
        $data = json_decode($body, true);
        if (!is_array($data)) Response::json(['success' => false, 'message' => 'Invalid callback'], 400);

        if (($data['demo_confirmation'] ?? false) === true) {
            self::confirmDemo($data);
        }
        if (self::paymentMode() === 'demo') {
            Response::json(['success' => true, 'message' => 'Daraja callback ignored in demo mode'], 200);
        }

        $callback = $data['Body']['stkCallback'] ?? null;
        if (!is_array($callback) || empty($callback['CheckoutRequestID'])) {
            Response::json(['success' => true, 'message' => 'Callback acknowledged'], 200);
        }

        try {
            $result = self::processCallback($callback, $body);
            Response::json(['success' => true, 'message' => $result['message']], 200);
        } catch (Throwable $e) {
            error_log('Daraja callback error: ' . $e->getMessage());
            Response::json(['success' => false, 'message' => 'Callback processing failed'], 500);
        }
    }

    private static function confirmDemo(array $data): never
    {
        if (self::paymentMode() !== 'demo') Response::error('Demo payment confirmation is disabled.', 403);
        $student = Auth::student();
        Csrf::verify($data['csrf_token'] ?? $_SERVER['HTTP_X_CSRF_TOKEN'] ?? null);
        $checkoutRequestId = $data['checkout_request_id'] ?? null;
        $pin = $data['pin'] ?? null;
        if (!is_string($checkoutRequestId) || $checkoutRequestId === ''
            || !is_string($pin) || !preg_match('/^\d{4,6}$/', $pin)) {
            Response::error('Enter a 4- to 6-digit demo PIN and retry the payment.', 422);
        }

        $pdo = database();
        $paymentStmt = $pdo->prepare('SELECT p.id, p.order_id, p.status, p.mpesa_receipt_number
                                      FROM payments p JOIN orders o ON o.id = p.order_id
                                      WHERE p.checkout_request_id = ? AND o.student_id = ?');
        $paymentStmt->execute([$checkoutRequestId, $student['id']]);
        $payment = $paymentStmt->fetch();
        if (!$payment) Response::error('Demo payment not found.', 404);
        if ($payment['status'] === 'successful') {
            Response::success([
                'order_id' => (int) $payment['order_id'],
                'payment_status' => 'successful',
                'receipt_number' => (string) $payment['mpesa_receipt_number'],
            ], 'Demo payment was already completed.');
        }
        if ($payment['status'] !== 'pending') Response::error('This demo payment is no longer pending.', 409);

        $receipt = 'SIM' . strtoupper(substr(bin2hex(random_bytes(5)), 0, 7));
        $callback = [
            'CheckoutRequestID' => $checkoutRequestId,
            'ResultCode' => 0,
            'ResultDesc' => 'Demo M-Pesa payment completed successfully.',
            'CallbackMetadata' => [
                'Item' => [
                    ['Name' => 'MpesaReceiptNumber', 'Value' => $receipt],
                ],
            ],
        ];
        $callbackBody = json_encode(['Body' => ['stkCallback' => $callback]], JSON_THROW_ON_ERROR);
        try {
            $result = self::processCallback($callback, $callbackBody);
        } catch (Throwable $e) {
            error_log('Demo payment callback error: ' . $e->getMessage());
            $message = env_value('APP_ENV', 'development') === 'development'
                ? $e->getMessage()
                : 'The demo payment could not be completed.';
            Response::error($message, 500);
        }
        Response::success($result, 'Demo payment completed successfully.');
    }

    private static function processCallback(array $callback, string $body): array
    {
        $pdo = database();
        try {
            $pdo->beginTransaction();
            $stmt = $pdo->prepare('SELECT p.*, o.student_id, o.id AS order_id, o.order_reference, o.status AS order_status
                                   FROM payments p JOIN orders o ON o.id = p.order_id
                                   WHERE p.checkout_request_id = ? FOR UPDATE');
            $stmt->execute([(string) $callback['CheckoutRequestID']]);
            $payment = $stmt->fetch();
            if (!$payment) {
                $pdo->commit();
                return ['message' => 'Unknown transaction acknowledged'];
            }
            if ($payment['status'] === 'successful') {
                $pdo->commit();
                return [
                    'message' => 'Duplicate callback ignored',
                    'order_id' => (int) $payment['order_id'],
                    'payment_status' => 'successful',
                    'receipt_number' => $payment['mpesa_receipt_number'],
                ];
            }

            $resultCode = (int) ($callback['ResultCode'] ?? -1);
            $resultDesc = (string) ($callback['ResultDesc'] ?? 'Payment failed');
            $receipt = null;
            $items = $callback['CallbackMetadata']['Item'] ?? [];
            foreach (is_array($items) ? $items : [] as $item) {
                if (is_array($item) && ($item['Name'] ?? '') === 'MpesaReceiptNumber') {
                    $receipt = (string) ($item['Value'] ?? '');
                }
            }

            $qrTicket = null;
            if ($resultCode === 0) {
                $pdo->prepare('UPDATE payments SET status = "successful", result_code = ?, result_desc = ?, mpesa_receipt_number = ? WHERE id = ?')
                    ->execute([$resultCode, $resultDesc, $receipt, $payment['id']]);
                $pdo->prepare('UPDATE orders SET status = "awaiting_collection" WHERE id = ?')->execute([$payment['order_id']]);
                $orderStmt = $pdo->prepare('SELECT id, student_id, order_reference, total_amount FROM orders WHERE id = ?');
                $orderStmt->execute([$payment['order_id']]);
                $order = $orderStmt->fetch();
                if (!$order) throw new RuntimeException('The paid order could not be loaded.');
                $qrTicket = QrService::create($payment, $order);
                $pdo->prepare('INSERT INTO notifications (student_id, type, title, message) VALUES (?, "payment_success", "Payment successful", "Your M-Pesa payment was received and your pickup QR is ready.")')
                    ->execute([$payment['student_id']]);
                $pdo->prepare('INSERT INTO notifications (student_id, type, title, message) VALUES (?, "qr_generated", "Pickup QR generated", "Your paid order ticket is ready for collection.")')
                    ->execute([$payment['student_id']]);
                $transactionType = 'payment_success';
            } else {
                $pdo->prepare('UPDATE payments SET status = "failed", result_code = ?, result_desc = ? WHERE id = ?')
                    ->execute([$resultCode, $resultDesc, $payment['id']]);
                $pdo->prepare('UPDATE orders SET status = "payment_failed" WHERE id = ?')->execute([$payment['order_id']]);
                $pdo->prepare('INSERT INTO notifications (student_id, type, title, message) VALUES (?, "payment_failed", "Payment failed", ?)')
                    ->execute([$payment['student_id'], $resultDesc]);
                $transactionType = 'payment_failed';
            }

            $pdo->prepare('INSERT INTO transactions (payment_id, transaction_type, mpesa_transaction_id, result_code, result_desc, raw_payload)
                           VALUES (?, ?, ?, ?, ?, ?)')
                ->execute([$payment['id'], $transactionType, $receipt, $resultCode, $resultDesc, $body]);
            $pdo->commit();
            return [
                'message' => 'Callback processed',
                'order_id' => (int) $payment['order_id'],
                'payment_status' => $resultCode === 0 ? 'successful' : 'failed',
                'receipt_number' => $receipt,
                'qr_ticket_id' => $qrTicket['ticket_id'] ?? null,
            ];
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
    }

    private static function paymentMode(): string
    {
        $environment = strtolower(trim((string) env_value('MPESA_ENV', 'sandbox')));
        if (in_array($environment, ['demo', 'sandbox'], true)) return 'demo';

        $mode = strtolower(trim((string) env_value('MPESA_MODE', 'auto')));
        if ($mode === 'demo') return 'demo';
        if ($mode === 'live') return 'live';
        if ($mode !== '' && $mode !== 'auto') {
            throw new RuntimeException('MPESA_MODE must be set to auto, demo, or live.');
        }

        foreach ([
            'MPESA_CONSUMER_KEY',
            'MPESA_CONSUMER_SECRET',
            'MPESA_SHORTCODE',
            'MPESA_PASSKEY',
            'MPESA_CALLBACK_URL',
        ] as $key) {
            if (trim((string) env_value($key, '')) === '') return 'demo';
        }
        return 'live';
    }

    public static function status(string $orderId): never
    {
        $student = Auth::student();
        if (!ctype_digit($orderId)) Response::error('Invalid order ID.', 404);
        $stmt = database()->prepare('SELECT p.status, p.amount, p.phone, p.mpesa_receipt_number, p.result_code, p.result_desc,
                                            p.checkout_request_id, p.created_at, p.updated_at
                                     FROM payments p JOIN orders o ON o.id = p.order_id
                                     WHERE p.order_id = ? AND o.student_id = ?');
        $stmt->execute([(int) $orderId, $student['id']]);
        $payment = $stmt->fetch();
        if (!$payment) Response::error('Payment not found.', 404);
        Response::success($payment);
    }

    public static function history(): never
    {
        $student = Auth::student();
        $stmt = database()->prepare('SELECT p.id, p.order_id, o.order_reference, p.status, p.amount,
                                            p.mpesa_receipt_number, p.result_desc, p.created_at, p.updated_at
                                     FROM payments p JOIN orders o ON o.id = p.order_id
                                     WHERE o.student_id = ? ORDER BY p.created_at DESC');
        $stmt->execute([$student['id']]);
        Response::success($stmt->fetchAll());
    }
}
