<?php

final class QrService
{
    public static function create(array $payment, array $order): array
    {
        $pdo = database();
        $existing = $pdo->prepare('SELECT id, token_hash, token_ciphertext, token_nonce, expires_at, status FROM qr_tickets WHERE order_id = ?');
        $existing->execute([$order['id']]);
        $ticket = $existing->fetch();
        if ($ticket && $ticket['status'] === 'active') {
            $token = self::decrypt((string) $ticket['token_ciphertext'], (string) $ticket['token_nonce']);
            return ['token' => $token, 'expires_at' => $ticket['expires_at'], 'ticket_id' => (int) $ticket['id']];
        }

        $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $hash = hash('sha256', $token);
        [$ciphertext, $nonce] = self::encrypt($token);
        $expiresAt = date('Y-m-d H:i:s', strtotime('+24 hours'));

        $stmt = $pdo->prepare('INSERT INTO qr_tickets
            (order_id, student_id, token_hash, token_ciphertext, token_nonce, expires_at, status)
            VALUES (?, ?, ?, ?, ?, ?, "active")
            ON DUPLICATE KEY UPDATE token_hash = VALUES(token_hash), token_ciphertext = VALUES(token_ciphertext),
                                    token_nonce = VALUES(token_nonce), expires_at = VALUES(expires_at),
                                    status = "active", served_at = NULL');
        $stmt->execute([$order['id'], $order['student_id'], $hash, $ciphertext, $nonce, $expiresAt]);

        $idStmt = $pdo->prepare('SELECT id FROM qr_tickets WHERE order_id = ?');
        $idStmt->execute([$order['id']]);
        $ticketRow = $idStmt->fetch();
        return ['token' => $token, 'expires_at' => $expiresAt, 'ticket_id' => (int) $ticketRow['id']];
    }

    private static function key(): string
    {
        $secret = (string) env_value('QR_TOKEN_KEY', env_value('APP_KEY', 'change-this-qr-key'));
        return hash('sha256', $secret, true);
    }

    private static function encrypt(string $token): array
    {
        if (!function_exists('sodium_crypto_secretbox')) {
            throw new RuntimeException('PHP Sodium is required to encrypt QR tickets.');
        }
        $nonce = random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
        $ciphertext = sodium_crypto_secretbox($token, $nonce, self::key());
        return [base64_encode($ciphertext), base64_encode($nonce)];
    }

    public static function decrypt(string $ciphertext, string $nonce): string
    {
        if (!function_exists('sodium_crypto_secretbox_open')) {
            throw new RuntimeException('PHP Sodium is required to decrypt QR tickets.');
        }
        $plain = sodium_crypto_secretbox_open(
            base64_decode($ciphertext, true),
            base64_decode($nonce, true),
            self::key()
        );
        if ($plain === false) throw new RuntimeException('QR ticket could not be decrypted.');
        return $plain;
    }

    public static function verifyToken(string $token, int $staffId): array
    {
        $hash = hash('sha256', $token);
        $pdo = database();
        try {
            $pdo->beginTransaction();
            $stmt = $pdo->prepare('SELECT qt.*, o.status AS order_status, p.status AS payment_status
                                   FROM qr_tickets qt
                                   JOIN orders o ON o.id = qt.order_id
                                   JOIN payments p ON p.order_id = o.id
                                   WHERE qt.token_hash = ? FOR UPDATE');
            $stmt->execute([$hash]);
            $ticket = $stmt->fetch();
            if (!$ticket) {
                $pdo->commit();
                return ['success' => false, 'message' => 'QR ticket is invalid.', 'code' => 'INVALID'];
            }
            if ($ticket['status'] !== 'active') {
                $pdo->prepare('INSERT INTO order_verifications (qr_ticket_id, staff_id, result, reason) VALUES (?, ?, "duplicate", ?)')
                    ->execute([$ticket['id'], $staffId, 'Ticket is not active']);
                $pdo->commit();
                return ['success' => false, 'message' => 'QR ticket has already been used or cancelled.', 'code' => 'USED'];
            }
            if (strtotime((string) $ticket['expires_at']) < time()) {
                $pdo->prepare('UPDATE qr_tickets SET status = "expired" WHERE id = ?')->execute([$ticket['id']]);
                $pdo->prepare('INSERT INTO order_verifications (qr_ticket_id, staff_id, result, reason) VALUES (?, ?, "rejected", "Ticket expired")')
                    ->execute([$ticket['id'], $staffId]);
                $pdo->commit();
                return ['success' => false, 'message' => 'QR ticket has expired.', 'code' => 'EXPIRED'];
            }
            if ($ticket['payment_status'] !== 'successful') {
                $pdo->commit();
                return ['success' => false, 'message' => 'Payment is not successful.', 'code' => 'UNPAID'];
            }

            $pdo->prepare('UPDATE qr_tickets SET status = "served", served_at = NOW() WHERE id = ?')->execute([$ticket['id']]);
            $pdo->prepare('UPDATE orders SET status = "served" WHERE id = ?')->execute([$ticket['order_id']]);
            $pdo->prepare('INSERT INTO order_verifications (qr_ticket_id, staff_id, result, reason) VALUES (?, ?, "served", NULL)')
                ->execute([$ticket['id'], $staffId]);
            $pdo->prepare('INSERT INTO notifications (student_id, type, title, message) VALUES (?, "order_served", "Meal served", "Your order has been served.")')
                ->execute([$ticket['student_id']]);
            $pdo->commit();
            return ['success' => true, 'message' => 'Order verified and served.', 'order_id' => (int) $ticket['order_id']];
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
    }
}
