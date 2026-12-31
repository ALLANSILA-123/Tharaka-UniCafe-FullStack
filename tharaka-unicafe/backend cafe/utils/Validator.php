<?php

final class Validator
{
    public static function body(): array
    {
        $body = file_get_contents('php://input');
        $decoded = $body ? json_decode($body, true) : [];
        if (!is_array($decoded)) {
            Response::error('Invalid JSON request body.', 400);
        }
        return array_merge($_POST, $decoded);
    }

    public static function required(array $data, array $fields): array
    {
        $errors = [];
        foreach ($fields as $field) {
            if (!isset($data[$field]) || trim((string) $data[$field]) === '') {
                $errors[$field] = 'This field is required.';
            }
        }
        if ($errors) {
            Response::error('Validation failed.', 422, $errors);
        }
        return $data;
    }

    public static function phone(string $phone): ?string
    {
        $phone = preg_replace('/\D/', '', $phone) ?? '';
        if (str_starts_with($phone, '254')) {
            $phone = substr($phone, 3);
        } elseif (str_starts_with($phone, '0')) {
            $phone = substr($phone, 1);
        }
        return preg_match('/^[71]\d{8}$/', $phone) === 1 ? '254' . $phone : null;
    }
}
