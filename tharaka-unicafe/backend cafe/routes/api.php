<?php

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../utils/Response.php';
require_once __DIR__ . '/../utils/Validator.php';
require_once __DIR__ . '/../middleware/Auth.php';
require_once __DIR__ . '/../middleware/Csrf.php';
require_once __DIR__ . '/../controllers/AuthController.php';
require_once __DIR__ . '/../controllers/MealController.php';
require_once __DIR__ . '/../controllers/OrderController.php';
require_once __DIR__ . '/../controllers/PaymentController.php';
require_once __DIR__ . '/../controllers/QrController.php';
require_once __DIR__ . '/../controllers/NotificationController.php';
require_once __DIR__ . '/../controllers/StaffController.php';

function route(string $method, string $path): void
{
    $path = '/' . trim($path, '/');

    if ($method === 'GET' && $path === '/api/csrf') {
        Response::success(['csrf_token' => Csrf::token()]);
    }
    if ($method === 'POST' && $path === '/api/student/register') AuthController::register();
    if ($method === 'POST' && $path === '/api/student/login') AuthController::login();
    if ($method === 'POST' && $path === '/api/student/recover-username') AuthController::recoverUsername();
    if ($method === 'POST' && $path === '/api/student/reset-password') AuthController::resetPassword();
    if ($method === 'POST' && $path === '/api/student/logout') AuthController::logout();
    if ($method === 'GET' && $path === '/api/student/profile') AuthController::profile();
    if ($method === 'PUT' && $path === '/api/student/profile') AuthController::updateProfile();
    if ($method === 'POST' && $path === '/api/student/avatar') AuthController::uploadAvatar();

    if ($method === 'GET' && $path === '/api/meals') MealController::index();
    if ($method === 'GET' && preg_match('#^/api/meals/categories$#', $path)) MealController::categories();
    if ($method === 'GET' && preg_match('#^/api/meals/([^/]+)$#', $path, $m)) MealController::show($m[1]);

    if ($method === 'POST' && $path === '/api/orders') OrderController::create();
    if ($method === 'GET' && $path === '/api/orders') OrderController::index();
    if ($method === 'GET' && preg_match('#^/api/orders/([^/]+)$#', $path, $m)) OrderController::show($m[1]);
    if ($method === 'POST' && preg_match('#^/api/orders/([^/]+)/cancel$#', $path, $m)) OrderController::cancel($m[1]);

    if ($method === 'POST' && $path === '/api/payments/stk-push') PaymentController::stkPush();
    if ($method === 'POST' && $path === '/api/payments/callback') PaymentController::callback();
    if ($method === 'GET' && $path === '/api/payments/history') PaymentController::history();
    if ($method === 'GET' && preg_match('#^/api/payments/status/([^/]+)$#', $path, $m)) PaymentController::status($m[1]);

    if ($method === 'GET' && $path === '/api/qr-tickets') QrController::index();
    if ($method === 'GET' && preg_match('#^/api/qr-tickets/([^/]+)$#', $path, $m)) QrController::show($m[1]);
    if ($method === 'POST' && $path === '/api/qr-tickets/verify') QrController::verify();

    if ($method === 'GET' && $path === '/api/notifications') NotificationController::index();
    if ($method === 'PUT' && $path === '/api/notifications/read-all') NotificationController::markAllRead();
    if ($method === 'PUT' && preg_match('#^/api/notifications/([^/]+)/read$#', $path, $m)) NotificationController::markRead($m[1]);

    if ($method === 'POST' && $path === '/api/staff/login') StaffController::login();

    Response::error('API route not found.', 404);
}
