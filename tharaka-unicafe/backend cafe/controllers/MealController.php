<?php

final class MealController
{
    public static function index(): never
    {
        $pdo = database();
        $category = trim((string) ($_GET['category'] ?? ''));
        $search = trim((string) ($_GET['search'] ?? ''));
        $sql = 'SELECT m.id, m.name, m.description, m.price, m.image_url, m.stock, m.available,
                       c.name AS category
                FROM meals m
                JOIN meal_categories c ON c.id = m.category_id
                WHERE m.available = 1';
        $params = [];
        if ($category !== '') {
            $sql .= ' AND c.name = ?';
            $params[] = $category;
        }
        if ($search !== '') {
            $sql .= ' AND (m.name LIKE ? OR m.description LIKE ?)';
            $params[] = "%$search%";
            $params[] = "%$search%";
        }
        $sql .= ' ORDER BY c.name, m.name';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        Response::success($stmt->fetchAll());
    }

    public static function show(string $id): never
    {
        if (!ctype_digit($id)) Response::error('Invalid meal ID.', 404);
        $stmt = database()->prepare('SELECT m.id, m.name, m.description, m.price, m.image_url, m.stock, m.available,
                                            c.name AS category
                                     FROM meals m JOIN meal_categories c ON c.id = m.category_id
                                     WHERE m.id = ?');
        $stmt->execute([(int) $id]);
        $meal = $stmt->fetch();
        if (!$meal) Response::error('Meal not found.', 404);
        Response::success($meal);
    }

    public static function categories(): never
    {
        $stmt = database()->query('SELECT id, name FROM meal_categories ORDER BY name');
        Response::success($stmt->fetchAll());
    }
}
