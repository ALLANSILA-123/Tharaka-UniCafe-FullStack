<?php

final class NotificationController
{
    public static function index(): never
    {
        $student = Auth::student();
        $stmt = database()->prepare('SELECT id, type, title, message, is_read, created_at
                                     FROM notifications WHERE student_id = ? ORDER BY created_at DESC');
        $stmt->execute([$student['id']]);
        Response::success($stmt->fetchAll());
    }

    public static function markRead(string $id): never
    {
        $student = Auth::student();
        $data = Validator::body();
        Csrf::verify($data['csrf_token'] ?? null);
        if (!ctype_digit($id)) Response::error('Invalid notification ID.', 404);
        $stmt = database()->prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND student_id = ?');
        $stmt->execute([(int) $id, $student['id']]);
        if ($stmt->rowCount() === 0) Response::error('Notification not found.', 404);
        Response::success(['id' => (int) $id, 'is_read' => true], 'Notification marked as read.');
    }

    public static function markAllRead(): never
    {
        $student = Auth::student();
        $data = Validator::body();
        Csrf::verify($data['csrf_token'] ?? null);
        $stmt = database()->prepare('UPDATE notifications SET is_read = 1 WHERE student_id = ? AND is_read = 0');
        $stmt->execute([$student['id']]);
        Response::success(['updated' => $stmt->rowCount(), 'is_read' => true], 'Notifications marked as read.');
    }
}
