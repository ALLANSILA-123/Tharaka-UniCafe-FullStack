<?php

final class Csrf
{
    public static function ensure(): void
    {
        Auth::start();
        $token = $_SESSION['csrf_token'] ?? null;
        if (!$token) {
            $token = bin2hex(random_bytes(32));
            $_SESSION['csrf_token'] = $token;
        }
    }

    public static function token(): string
    {
        self::ensure();
        return $_SESSION['csrf_token'];
    }

    public static function verify(mixed $provided): void
    {
        self::ensure();
        if (!is_string($provided) || !hash_equals($_SESSION['csrf_token'], $provided)) {
            Response::error('Invalid CSRF token.', 419);
        }
    }
}
