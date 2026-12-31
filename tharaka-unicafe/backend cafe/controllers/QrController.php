<?php

require_once __DIR__ . '/../services/QrService.php';

final class QrController
{
    public static function index(): never
    {
        $student = Auth::student();
        $pdo = database();
        $stmt = $pdo->prepare('SELECT qt.id, qt.order_id, o.order_reference, qt.status, qt.expires_at, qt.served_at
                               FROM qr_tickets qt JOIN orders o ON o.id = qt.order_id
                               WHERE qt.student_id = ? ORDER BY qt.created_at DESC');
        $stmt->execute([$student['id']]);
        $tickets = $stmt->fetchAll();
        Response::success($tickets);
    }

    public static function show(string $orderId): never
    {
        $student = Auth::student();
        if (!ctype_digit($orderId)) Response::error('Invalid order ID.', 404);
        $pdo = database();
        $stmt = $pdo->prepare('SELECT qt.*, o.order_reference, o.status AS order_status, p.status AS payment_status
                               FROM qr_tickets qt
                               JOIN orders o ON o.id = qt.order_id
                               JOIN payments p ON p.order_id = o.id
                               WHERE qt.order_id = ? AND qt.student_id = ?');
        $stmt->execute([(int) $orderId, $student['id']]);
        $ticket = $stmt->fetch();
        if (!$ticket) Response::error('QR ticket not found.', 404);
        if ($ticket['payment_status'] !== 'successful') Response::error('QR ticket is only available after successful payment.', 409);
        if ($ticket['status'] !== 'active') Response::error('This QR ticket is no longer active.', 409);
        if (strtotime((string) $ticket['expires_at']) < time()) Response::error('This QR ticket has expired.', 410);

        $token = QrService::decrypt((string) $ticket['token_ciphertext'], (string) $ticket['token_nonce']);
        Response::success([
            'order_id' => (int) $ticket['order_id'],
            'order_reference' => $ticket['order_reference'],
            'token' => $token,
            'expires_at' => $ticket['expires_at'],
        ]);
    }

    public static function verify(): never
    {
        $staff = Auth::staff();
        $data = Validator::body();
        Csrf::verify($data['csrf_token'] ?? null);
        $token = trim((string) ($data['token'] ?? ''));
        if ($token === '') Response::error('A QR token is required.', 422);
        $result = QrService::verifyToken($token, $staff['id']);
        if (!$result['success']) Response::error($result['message'], 409, ['code' => $result['code']]);
        Response::success($result, $result['message']);
    }
}
