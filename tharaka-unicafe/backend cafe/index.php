<?php

declare(strict_types=1);

ini_set('display_errors', '0');
ini_set('display_startup_errors', '0');
error_reporting(E_ALL);
set_error_handler(static function (int $severity, string $message, string $file, int $line): bool {
    if (!(error_reporting() & $severity)) {
        return false;
    }
    throw new ErrorException($message, 0, $severity, $file, $line);
});

header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowedOrigin = 'http://localhost';
if (
    $origin === $allowedOrigin
    || str_starts_with($origin, 'http://localhost:')
    || $origin === 'http://127.0.0.1'
    || str_starts_with($origin, 'http://127.0.0.1:')
    || $origin === 'http://172.32.186.14'
) {
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Vary: Origin');
    header('Access-Control-Allow-Credentials: true');
    header('Access-Control-Allow-Headers: Content-Type, X-CSRF-Token');
    header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
}
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

try {
    require_once __DIR__ . '/utils/Response.php';
    require_once __DIR__ . '/routes/api.php';

    $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
    $path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
    $script = str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/'));
    $script = rtrim($script, '/');
    if ($script !== '' && str_starts_with($path, $script)) {
        $path = substr($path, strlen($script));
    }
    $path = preg_replace('#^.*?/index\.php(?:/|$)#', '/', $path) ?: '/';
    $path = preg_replace('#/{2,}#', '/', $path) ?: '/';

    route($method, $path);
} catch (Throwable $e) {
    error_log('API error: ' . $e->getMessage());
    if (env_value('APP_ENV', 'development') === 'development') {
        Response::error($e->getMessage(), 500);
    }
    Response::error('An internal server error occurred.', 500);
}
