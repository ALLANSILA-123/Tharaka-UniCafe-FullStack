<?php

final class OrderController
{
    public static function create(): never
    {
        $student = Auth::student();
        $data = Validator::body();
        Csrf::verify($data['csrf_token'] ?? null);
        $items = $data['items'] ?? null;
        if (!is_array($items) || !$items) Response::error('The order must contain at least one meal.', 422);

        $pdo = database();
        try {
            $pdo->beginTransaction();
            $mealStmt = $pdo->prepare('SELECT id, name, price, stock, available FROM meals WHERE id = ?');
            $normalized = [];
            foreach ($items as $item) {
                if (!isset($item['meal_id'], $item['quantity']) || !ctype_digit((string) $item['meal_id']) || !ctype_digit((string) $item['quantity'])) {
                    throw new DomainException('Each item requires a valid meal_id and quantity.');
                }
                $mealId = (int) $item['meal_id'];
                $quantity = (int) $item['quantity'];
                if ($quantity < 1 || $quantity > 50) throw new DomainException('Meal quantities must be between 1 and 50.');
                $mealStmt = $pdo->prepare('SELECT id, name, price, stock, available FROM meals WHERE id = ? FOR UPDATE');
                $mealStmt->execute([$mealId]);
                $meal = $mealStmt->fetch();
                if (!$meal || !$meal['available']) throw new DomainException('One of the selected meals is unavailable.');
                if ((int) $meal['stock'] < $quantity) throw new DomainException('Insufficient stock for ' . $meal['name'] . '.');
                if (!isset($normalized[$mealId])) $normalized[$mealId] = ['meal' => $meal, 'quantity' => 0];
                $normalized[$mealId]['quantity'] += $quantity;
                if ($normalized[$mealId]['quantity'] > 50) throw new DomainException('Meal quantities must be between 1 and 50.');
            }

            $subtotal = 0.0;
            foreach ($normalized as $item) {
                $subtotal += (float) $item['meal']['price'] * $item['quantity'];
            }
            $serviceFee = $normalized ? 20.00 : 0.0;
            $total = round($subtotal + $serviceFee, 2);
            $reference = 'UC-' . strtoupper(bin2hex(random_bytes(5)));

            $orderStmt = $pdo->prepare('INSERT INTO orders (student_id, order_reference, status, subtotal, service_fee, total_amount) VALUES (?, ?, "pending_payment", ?, ?, ?)');
            $orderStmt->execute([$student['id'], $reference, $subtotal, $serviceFee, $total]);
            $orderId = (int) $pdo->lastInsertId();

            $itemStmt = $pdo->prepare('INSERT INTO order_items (order_id, meal_id, quantity, unit_price, line_total) VALUES (?, ?, ?, ?, ?)');
            $stockStmt = $pdo->prepare('UPDATE meals SET stock = stock - ? WHERE id = ?');
            foreach ($normalized as $mealId => $item) {
                $line = round((float) $item['meal']['price'] * $item['quantity'], 2);
                $itemStmt->execute([$orderId, $mealId, $item['quantity'], $item['meal']['price'], $line]);
                $stockStmt->execute([$item['quantity'], $mealId]);
            }

            $pdo->commit();
            self::getById((string) $orderId, true);
        } catch (DomainException $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            Response::error($e->getMessage(), 422);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
    }

    public static function index(): never
    {
        $student = Auth::student();
        $stmt = database()->prepare('SELECT id, order_reference, status, subtotal, service_fee, total_amount, created_at
                                     FROM orders WHERE student_id = ? ORDER BY created_at DESC');
        $stmt->execute([$student['id']]);
        $orders = $stmt->fetchAll();
        $itemStmt = database()->prepare('SELECT oi.order_id, m.name, oi.quantity, oi.unit_price, oi.line_total
                                         FROM order_items oi JOIN meals m ON m.id = oi.meal_id
                                         WHERE oi.order_id = ?');
        foreach ($orders as &$order) {
            $itemStmt->execute([$order['id']]);
            $order['items'] = $itemStmt->fetchAll();
        }
        Response::success($orders);
    }

    public static function show(string $id): never
    {
        self::getById($id, false);
    }

    private static function getById(string $id, bool $created): never
    {
        $student = Auth::student();
        if (!ctype_digit($id)) Response::error('Invalid order ID.', 404);
        $pdo = database();
        $stmt = $pdo->prepare('SELECT id, order_reference, status, subtotal, service_fee, total_amount, created_at
                               FROM orders WHERE id = ? AND student_id = ?');
        $stmt->execute([(int) $id, $student['id']]);
        $order = $stmt->fetch();
        if (!$order) Response::error('Order not found.', 404);
        $itemStmt = $pdo->prepare('SELECT oi.meal_id, m.name, oi.quantity, oi.unit_price, oi.line_total
                                   FROM order_items oi JOIN meals m ON m.id = oi.meal_id
                                   WHERE oi.order_id = ?');
        $itemStmt->execute([$order['id']]);
        $order['items'] = $itemStmt->fetchAll();
        Response::success($order, $created ? 'Order created successfully.' : 'Success', $created ? 201 : 200);
    }

    public static function cancel(string $id): never
    {
        $student = Auth::student();
        $data = Validator::body();
        Csrf::verify($data['csrf_token'] ?? null);
        if (!ctype_digit($id)) Response::error('Invalid order ID.', 404);
        $pdo = database();
        try {
            $pdo->beginTransaction();
            $stmt = $pdo->prepare('SELECT id, status FROM orders WHERE id = ? AND student_id = ? FOR UPDATE');
            $stmt->execute([(int) $id, $student['id']]);
            $order = $stmt->fetch();
            if (!$order) throw new DomainException('Order not found.');
            if (!in_array($order['status'], ['pending_payment', 'paid'], true)) throw new DomainException('This order cannot be cancelled.');

            $items = $pdo->prepare('SELECT meal_id, quantity FROM order_items WHERE order_id = ?');
            $items->execute([(int) $id]);
            $stock = $pdo->prepare('UPDATE meals SET stock = stock + ? WHERE id = ?');
            foreach ($items->fetchAll() as $item) $stock->execute([$item['quantity'], $item['meal_id']]);

            $pdo->prepare('UPDATE orders SET status = "cancelled" WHERE id = ?')->execute([(int) $id]);
            $pdo->prepare('UPDATE qr_tickets SET status = "cancelled" WHERE order_id = ?')->execute([(int) $id]);
            $pdo->prepare('UPDATE payments SET status = "failed" WHERE order_id = ? AND status = "pending"')->execute([(int) $id]);
            $pdo->commit();
            Response::success(['order_id' => (int) $id, 'status' => 'cancelled'], 'Order cancelled.');
        } catch (DomainException $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            Response::error($e->getMessage(), 422);
        }
    }
}
