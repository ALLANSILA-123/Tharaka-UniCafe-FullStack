<?php

final class Auth
{
    public static function start(): void
    {
        if (session_status() === PHP_SESSION_NONE) {
            ini_set('session.use_strict_mode', '1');
            ini_set('session.cookie_httponly', '1');
            ini_set('session.cookie_samesite', 'Lax');
            session_set_cookie_params([
                'lifetime' => 0,
                'path' => '/Cafe/',
                'secure' => filter_var(env_value('SESSION_COOKIE_SECURE', false), FILTER_VALIDATE_BOOLEAN),
                'httponly' => true,
                'samesite' => 'Lax',
            ]);
            session_start();
        }
    }

    public static function student(): array
    {
        self::start();
        if (!isset($_SESSION['student_id']) || !isset($_SESSION['role']) || $_SESSION['role'] !== 'student') {
            Response::error('Authentication required.', 401);
        }
        return [
            'id' => (int) $_SESSION['student_id'],
            'role' => 'student',
            'name' => (string) ($_SESSION['student_name'] ?? ''),
        ];
    }

    public static function staff(): array
    {
        self::start();
        if (!isset($_SESSION['staff_id']) || ($_SESSION['role'] ?? '') !== 'staff') {
            Response::error('Staff authentication required.', 403);
        }
        return ['id' => (int) $_SESSION['staff_id'], 'role' => 'staff'];
    }

    public static function loginStudent(array $student): void
    {
        self::start();
        session_regenerate_id(true);
        $_SESSION['student_id'] = (int) $student['id'];
        $_SESSION['student_name'] = $student['full_name'];
        $_SESSION['role'] = 'student';
    }

    public static function logout(): void
    {
        self::start();
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            $params = session_get_cookie_params();
            setcookie(session_name(), '', time() - 42000, $params['path'], $params['domain'], $params['secure'], $params['httponly']);
        }
        session_destroy();
    }
}
