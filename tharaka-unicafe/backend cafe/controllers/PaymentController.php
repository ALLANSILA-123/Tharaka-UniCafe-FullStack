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
            $result = (new Daraja())->stkPush($phone, (string) $order['total_amount'], (string) $order['order_reference'], 'Tharaka UniCafe order payment');
        } catch (Throwable $e) {
            Response::error($e->getMessage(), 502);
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
            'message' => 'Check your phone and enter your M-Pesa PIN.',
        ]);
    }

    public static function callback(): never
    {
        $body = file_get_contents('php://input');
        $data = json_decode($body, true);
        if (!is_array($data)) Response::json(['success' => false, 'message' => 'Invalid callback'], 400);

        $callback = $data['Body']['stkCallback'] ?? null;
        if (!is_array($callback) || empty($callback['CheckoutRequestID'])) {
            Response::json(['success' => true, 'message' => 'Callback acknowledged'], 200);
        }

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
                Response::json(['success' => true, 'message' => 'Unknown transaction acknowledged'], 200);
            }
            if ($payment['status'] === 'successful') {
                $pdo->commit();
                Response::json(['success' => true, 'message' => 'Duplicate callback ignored'], 200);
            }

            $resultCode = (int) ($callback['ResultCode'] ?? -1);
            $resultDesc = (string) ($callback['ResultDesc'] ?? 'Payment failed');
            $receipt = null;
            $items = $callback['CallbackMetadata']['Item'] ?? [];
            foreach ($items as $item) {
                if (($item['Name'] ?? '') === 'MpesaReceiptNumber') $receipt = (string) $item['Value'];
            }

            if ($resultCode === 0) {
                $pdo->prepare('UPDATE payments SET status = "successful", result_code = ?, result_desc = ?, mpesa_receipt_number = ? WHERE id = ?')
                    ->execute([$resultCode, $resultDesc, $receipt, $payment['id']]);
                $pdo->prepare('UPDATE orders SET status = "awaiting_collection" WHERE id = ?')->execute([$payment['order_id']]);
                $orderStmt = $pdo->prepare('SELECT id, student_id, order_reference, total_amount FROM orders WHERE id = ?');
                $orderStmt->execute([$payment['order_id']]);
                $order = $orderStmt->fetch();
                QrService::create($payment, $order);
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
            Response::json(['success' => true, 'message' => 'Callback processed'], 200);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            error_log('Daraja callback error: ' . $e->getMessage());
            Response::json(['success' => false, 'message' => 'Callback processing failed'], 500);
        }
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
