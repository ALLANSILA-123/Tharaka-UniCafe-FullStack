<?php

final class StaffController
{
    public static function login(): never
    {
        $data = Validator::required(Validator::body(), ['username', 'password']);
        Csrf::verify($data['csrf_token'] ?? null);
        $stmt = database()->prepare('SELECT s.*, r.name AS role_name FROM staff s JOIN roles r ON r.id = s.role_id WHERE s.username = ?');
        $stmt->execute([trim((string) $data['username'])]);
        $staff = $stmt->fetch();
        if (!$staff || !password_verify((string) $data['password'], (string) $staff['password_hash'])) {
            Response::error('Incorrect staff username or password.', 401);
        }
        Auth::start();
        session_regenerate_id(true);
        $_SESSION['staff_id'] = (int) $staff['id'];
        $_SESSION['role'] = 'staff';
        Csrf::ensure();
        unset($staff['password_hash']);
        Response::success($staff + ['csrf_token' => Csrf::token()], 'Staff signed in successfully.');
    }
}
