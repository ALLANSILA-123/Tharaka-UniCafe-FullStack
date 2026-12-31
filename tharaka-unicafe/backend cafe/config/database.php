<?php

require_once __DIR__ . '/env.php';
load_env(dirname(__DIR__, 2) . '/.env');

function database(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $dsn = sprintf(
        'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
        env_value('DB_HOST', '127.0.0.1'),
        env_value('DB_PORT', '3306'),
        env_value('DB_NAME', 'unicafe')
    );

    $pdo = new PDO($dsn, (string) env_value('DB_USER', 'root'), (string) env_value('DB_PASSWORD', ''), [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    $avatarColumn = $pdo->query("SHOW COLUMNS FROM students LIKE 'avatar_url'")->fetch();
    if (!$avatarColumn) {
        try {
            $pdo->exec('ALTER TABLE students ADD COLUMN avatar_url VARCHAR(255) NULL AFTER phone');
        } catch (PDOException $error) {
            if ($error->getCode() !== '42S21') throw $error;
        }
    }
    $nonceColumn = $pdo->query("SHOW COLUMNS FROM qr_tickets LIKE 'token_nonce'")->fetch();
    if ($nonceColumn && strtolower((string) $nonceColumn['Type']) !== 'char(32)') {
        $pdo->exec('ALTER TABLE qr_tickets MODIFY token_nonce CHAR(32) NULL');
    }
    return $pdo;
}
