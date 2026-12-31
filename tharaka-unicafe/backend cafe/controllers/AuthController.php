<?php

final class AuthController
{
    public static function register(): never
    {
        $data = Validator::body();
        Csrf::verify($data['csrf_token'] ?? null);
        $data = Validator::required($data, ['username', 'registration_number', 'full_name', 'email', 'password']);
        $username = trim((string) $data['username']);
        $registrationNumber = trim((string) $data['registration_number']);
        $fullName = trim((string) $data['full_name']);
        $email = strtolower(trim((string) $data['email']));
        $password = (string) $data['password'];
        $phone = isset($data['phone']) ? Validator::phone((string) $data['phone']) : null;

        $errors = [];
        if (!preg_match('/^[A-Za-z0-9_.-]{3,50}$/', $username)) $errors['username'] = 'Use 3-50 letters, numbers, dots, underscores or hyphens.';
        if (!preg_match('/^[A-Za-z0-9 -]{3,50}$/', $registrationNumber)) $errors['registration_number'] = 'Enter a valid registration number.';
        if (strlen($fullName) < 3) $errors['full_name'] = 'Enter your full name.';
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) $errors['email'] = 'Enter a valid email address.';
        if (strlen($password) < 8) $errors['password'] = 'Password must contain at least 8 characters.';
        if (isset($data['phone']) && $phone === null) $errors['phone'] = 'Enter a valid Kenyan Safaricom number.';
        if ($errors) Response::error('Validation failed.', 422, $errors);

        $pdo = database();
        $exists = $pdo->prepare('SELECT id FROM students WHERE username = ? OR registration_number = ? OR email = ? LIMIT 1');
        $exists->execute([$username, $registrationNumber, $email]);
        if ($exists->fetch()) Response::error('The username, registration number or email is already registered.', 409);

        $stmt = $pdo->prepare('INSERT INTO students (role_id, username, registration_number, full_name, email, phone, password_hash) VALUES (2, ?, ?, ?, ?, ?, ?)');
        try {
            $stmt->execute([$username, $registrationNumber, $fullName, $email, $phone, password_hash($password, PASSWORD_DEFAULT)]);
        } catch (PDOException $e) {
            if ((int) $e->getCode() === 23000) {
                Response::error('The username, registration number or email is already registered.', 409);
            }
            throw $e;
        }

        $student = [
            'id' => (int) $pdo->lastInsertId(),
            'full_name' => $fullName,
            'username' => $username,
            'registration_number' => $registrationNumber,
            'email' => $email,
            'phone' => $phone,
            'avatar_url' => null,
        ];
        Auth::loginStudent($student);
        Csrf::ensure();
        Response::success($student + ['csrf_token' => Csrf::token()], 'Student registered successfully.', 201);
    }

    public static function login(): never
    {
        $data = Validator::body();
        Csrf::verify($data['csrf_token'] ?? null);
        $identifierValue = $data['identifier'] ?? $data['username'] ?? null;
        $password = $data['password'] ?? null;
        $errors = [];
        if (!is_string($identifierValue) || trim($identifierValue) === '') {
            $errors['identifier'] = 'Enter a username, email address or registration number.';
        }
        if (!is_string($password) || $password === '') $errors['password'] = 'Enter your password.';
        if ($errors) Response::error('Validation failed.', 422, $errors);
        $identifier = trim($identifierValue);
        $pdo = database();
        $stmt = $pdo->prepare('SELECT s.*, r.name AS role_name FROM students s JOIN roles r ON r.id = s.role_id WHERE s.username = ? OR s.email = ? OR s.registration_number = ? LIMIT 1');
        $stmt->execute([$identifier, strtolower($identifier), $identifier]);
        $student = $stmt->fetch();

        if (!$student || !password_verify($password, (string) $student['password_hash'])) {
            Response::error('Incorrect username, email, registration number or password.', 401);
        }

        Auth::loginStudent($student);
        Csrf::ensure();
        unset($student['password_hash']);
        Response::success($student + ['csrf_token' => Csrf::token()], 'Signed in successfully.');
    }

    public static function recoverUsername(): never
    {
        $data = Validator::body();
        Csrf::verify($data['csrf_token'] ?? null);
        [$registrationNumber, $email] = self::recoveryIdentity($data);

        $stmt = database()->prepare('SELECT username FROM students WHERE role_id = 2 AND registration_number = ? AND email = ? LIMIT 1');
        $stmt->execute([$registrationNumber, $email]);
        $student = $stmt->fetch();
        if (!$student) Response::error('No student account matched those details.', 404);

        Response::success(['username' => (string) $student['username']], 'Username recovered.');
    }

    public static function resetPassword(): never
    {
        $data = Validator::body();
        Csrf::verify($data['csrf_token'] ?? null);
        [$registrationNumber, $email] = self::recoveryIdentity($data);

        if (!array_key_exists('verification_code', $data) && !array_key_exists('new_password', $data)) {
            $stmt = database()->prepare('SELECT id FROM students WHERE role_id = 2 AND registration_number = ? AND email = ? LIMIT 1');
            $stmt->execute([$registrationNumber, $email]);
            $student = $stmt->fetch();
            if (!$student) Response::error('No student account matched those details.', 404);

            $environment = strtolower((string) env_value('APP_ENV', 'development'));
            if (!in_array($environment, ['development', 'dev', 'local'], true)) {
                Response::error('Password reset code delivery is not configured. Please contact the cafeteria administrator.', 503);
            }

            $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
            $_SESSION['student_password_reset'] = [
                'student_id' => (int) $student['id'],
                'registration_number' => $registrationNumber,
                'email' => $email,
                'code_hash' => hash('sha256', $code),
                'expires_at' => time() + 600,
                'attempts' => 0,
            ];
            Response::success(
                ['verification_code' => $code, 'expires_in' => 600],
                'Verification code generated. Use it within 10 minutes.'
            );
        }

        $codeValue = $data['verification_code'] ?? null;
        $newPassword = $data['new_password'] ?? null;
        if (!is_string($codeValue) || !is_string($newPassword) || $newPassword === '') {
            Response::error('Verification code and new password are required.', 422);
        }
        $code = trim($codeValue);
        if (!preg_match('/^\d{6}$/', $code)) Response::error('Enter the 6-digit verification code.', 422);
        if (strlen($newPassword) < 8) Response::error('Password must contain at least 8 characters.', 422);

        $reset = $_SESSION['student_password_reset'] ?? null;
        if (!is_array($reset)
            || !hash_equals((string) ($reset['registration_number'] ?? ''), $registrationNumber)
            || !hash_equals((string) ($reset['email'] ?? ''), $email)) {
            Response::error('Request a new password reset code and try again.', 410);
        }
        if ((int) ($reset['expires_at'] ?? 0) < time()) {
            unset($_SESSION['student_password_reset']);
            Response::error('The verification code expired. Request a new code.', 410);
        }
        if ((int) ($reset['attempts'] ?? 0) >= 5) {
            unset($_SESSION['student_password_reset']);
            Response::error('Too many incorrect attempts. Request a new code.', 429);
        }

        $_SESSION['student_password_reset']['attempts'] = (int) ($reset['attempts'] ?? 0) + 1;
        if (!hash_equals((string) ($reset['code_hash'] ?? ''), hash('sha256', $code))) {
            if ($_SESSION['student_password_reset']['attempts'] >= 5) {
                unset($_SESSION['student_password_reset']);
                Response::error('Too many incorrect attempts. Request a new code.', 429);
            }
            Response::error('The verification code is incorrect.', 422);
        }

        $stmt = database()->prepare('UPDATE students SET password_hash = ? WHERE id = ? AND role_id = 2 AND registration_number = ? AND email = ?');
        $stmt->execute([
            password_hash($newPassword, PASSWORD_DEFAULT),
            (int) $reset['student_id'],
            $registrationNumber,
            $email,
        ]);
        if ($stmt->rowCount() !== 1) {
            unset($_SESSION['student_password_reset']);
            Response::error('No student account matched those details.', 404);
        }

        unset($_SESSION['student_password_reset']);
        Response::success(null, 'Password reset successfully. You can now sign in.');
    }

    private static function recoveryIdentity(array $data): array
    {
        $registrationNumber = $data['registration_number'] ?? null;
        $email = $data['email'] ?? null;
        $errors = [];
        if (!is_string($registrationNumber) || trim($registrationNumber) === '') {
            $errors['registration_number'] = 'Enter your registration number.';
        }
        if (!is_string($email) || trim($email) === '') {
            $errors['email'] = 'Enter your email address.';
        }
        if ($errors) Response::error('Validation failed.', 422, $errors);

        $registrationNumber = trim($registrationNumber);
        $email = strtolower(trim($email));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            Response::error('Enter a valid email address.', 422, ['email' => 'Enter a valid email address.']);
        }
        return [$registrationNumber, $email];
    }

    public static function logout(): never
    {
        Csrf::verify(Validator::body()['csrf_token'] ?? null);
        Auth::logout();
        Response::success(null, 'Signed out successfully.');
    }

    public static function profile(): never
    {
        $student = Auth::student();
        $stmt = database()->prepare('SELECT id, username, registration_number, full_name, email, phone, avatar_url, created_at FROM students WHERE id = ?');
        $stmt->execute([$student['id']]);
        $profile = $stmt->fetch();
        if (!$profile) Response::error('Student not found.', 404);
        Response::success($profile + ['csrf_token' => Csrf::token()]);
    }

    public static function updateProfile(): never
    {
        $student = Auth::student();
        $data = Validator::body();
        Csrf::verify($data['csrf_token'] ?? null);
        $updates = [];
        $params = [];
        if (array_key_exists('full_name', $data)) {
            $fullName = trim((string) $data['full_name']);
            if (strlen($fullName) < 3 || strlen($fullName) > 150) Response::error('Enter a valid full name.', 422);
            $updates[] = 'full_name = ?'; $params[] = $fullName;
        }
        if (array_key_exists('email', $data)) {
            $email = strtolower(trim((string) $data['email']));
            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) Response::error('Enter a valid email address.', 422);
            $updates[] = 'email = ?'; $params[] = $email;
        }
        if (array_key_exists('phone', $data)) {
            $phoneValue = trim((string) ($data['phone'] ?? ''));
            $phone = $phoneValue === '' ? null : Validator::phone($phoneValue);
            if ($phoneValue !== '' && $phone === null) Response::error('Enter a valid Kenyan phone number.', 422);
            $updates[] = 'phone = ?'; $params[] = $phone;
        }

        $currentPassword = $data['current_password'] ?? null;
        $newPassword = $data['new_password'] ?? null;
        if ($currentPassword !== null || $newPassword !== null) {
            if (!is_string($currentPassword) || $currentPassword === ''
                || !is_string($newPassword) || strlen($newPassword) < 8) {
                Response::error('Enter your current password and a new password with at least 8 characters.', 422);
            }
            $passwordStmt = database()->prepare('SELECT password_hash FROM students WHERE id = ? AND role_id = 2');
            $passwordStmt->execute([$student['id']]);
            $passwordHash = $passwordStmt->fetchColumn();
            if (!is_string($passwordHash) || !password_verify($currentPassword, $passwordHash)) {
                Response::error('The current password is incorrect.', 403);
            }
            $updates[] = 'password_hash = ?';
            $params[] = password_hash($newPassword, PASSWORD_DEFAULT);
        }
        if (!$updates) Response::error('No profile changes supplied.', 422);

        $params[] = $student['id'];
        $pdo = database();
        try {
            $pdo->prepare('UPDATE students SET ' . implode(', ', $updates) . ' WHERE id = ?')->execute($params);
        } catch (PDOException $e) {
            if ((int) $e->getCode() === 23000) Response::error('That email is already in use.', 409);
            throw $e;
        }
        self::profile();
    }

    public static function uploadAvatar(): never
    {
        $student = Auth::student();
        Csrf::verify($_SERVER['HTTP_X_CSRF_TOKEN'] ?? null);

        $imageBytes = file_get_contents('php://input');
        if (!is_string($imageBytes) || $imageBytes === '') Response::error('Choose an image to upload.', 422);
        if (strlen($imageBytes) > 5 * 1024 * 1024) Response::error('Profile images must be 5 MB or smaller.', 413);

        $imageInfo = @getimagesizefromstring($imageBytes);
        $allowedTypes = [
            'image/jpeg' => '.jpg',
            'image/png' => '.png',
            'image/webp' => '.webp',
        ];
        $contentType = strtolower(trim(explode(';', (string) ($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
        $detectedType = is_array($imageInfo) ? ($imageInfo['mime'] ?? '') : '';
        if (!isset($allowedTypes[$detectedType]) || $contentType !== $detectedType) {
            Response::error('Upload a valid JPEG, PNG, or WebP image.', 422);
        }

        $uploadDirectory = dirname(__DIR__) . '/uploads';
        if (!is_dir($uploadDirectory) && !mkdir($uploadDirectory, 0755, true) && !is_dir($uploadDirectory)) {
            Response::error('The profile image directory is not available.', 500);
        }
        $filename = bin2hex(random_bytes(16)) . $allowedTypes[$detectedType];
        $filePath = $uploadDirectory . '/' . $filename;
        $written = file_put_contents($filePath, $imageBytes, LOCK_EX);
        if ($written !== strlen($imageBytes)) {
            if (is_file($filePath)) unlink($filePath);
            Response::error('The profile image could not be saved.', 500);
        }

        $scriptPath = str_replace('\\', '/', (string) ($_SERVER['SCRIPT_NAME'] ?? ''));
        $backendPath = preg_replace('#/index\.php$#i', '', $scriptPath);
        if (!is_string($backendPath) || $backendPath === '') $backendPath = '/Cafe/backend%20cafe';
        $host = (string) ($_SERVER['HTTP_HOST'] ?? '');
        if ($host === '' || preg_match('/^[A-Za-z0-9.\-\[\]:]+$/', $host) !== 1) {
            unlink($filePath);
            Response::error('The profile image host could not be determined.', 500);
        }
        $scheme = !empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off'
            ? 'https'
            : 'http';
        $avatarUrl = $scheme . '://' . $host . rtrim(str_replace(' ', '%20', $backendPath), '/') . '/uploads/' . $filename;
        if (strlen($avatarUrl) > 255) {
            unlink($filePath);
            Response::error('The generated profile image URL is too long.', 500);
        }

        try {
            $stmt = database()->prepare('UPDATE students SET avatar_url = ? WHERE id = ? AND role_id = 2');
            $stmt->execute([$avatarUrl, $student['id']]);
        } catch (Throwable $error) {
            unlink($filePath);
            throw $error;
        }
        if ($stmt->rowCount() !== 1) {
            unlink($filePath);
            Response::error('Student account not found.', 404);
        }

        Response::success(['avatar_url' => $avatarUrl], 'Profile photo updated.');
    }
}
