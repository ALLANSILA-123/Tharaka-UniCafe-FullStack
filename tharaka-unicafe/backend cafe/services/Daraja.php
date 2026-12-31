<?php

final class Daraja
{
    private string $baseUrl;

    public function __construct()
    {
        $this->baseUrl = env_value('MPESA_ENV', 'sandbox') === 'production'
            ? 'https://api.safaricom.co.ke'
            : 'https://sandbox.safaricom.co.ke';
    }

    public function accessToken(): string
    {
        $key = (string) env_value('MPESA_CONSUMER_KEY', '');
        $secret = (string) env_value('MPESA_CONSUMER_SECRET', '');
        if ($key === '' || $secret === '') {
            throw new RuntimeException('M-Pesa credentials are not configured.');
        }

        $response = $this->request(
            '/oauth/v1/generate?grant_type=client_credentials',
            'GET',
            null,
            ['Authorization: Basic ' . base64_encode("$key:$secret")]
        );
        if (empty($response['access_token'])) {
            throw new RuntimeException('M-Pesa OAuth failed.');
        }
        return $response['access_token'];
    }

    public function stkPush(string $phone, string $amount, string $reference, string $description): array
    {
        $shortcode = (string) env_value('MPESA_SHORTCODE', '');
        $passkey = (string) env_value('MPESA_PASSKEY', '');
        $callback = (string) env_value('MPESA_CALLBACK_URL', '');
        if ($shortcode === '' || $passkey === '' || $callback === '') {
            throw new RuntimeException('M-Pesa shortcode, passkey or callback URL is not configured.');
        }

        $timestamp = date('YmdHis');
        $password = base64_encode($shortcode . $passkey . $timestamp);
        $token = $this->accessToken();

        $payload = [
            'BusinessShortCode' => $shortcode,
            'Password' => $password,
            'Timestamp' => $timestamp,
            'TransactionType' => 'CustomerPayBillOnline',
            'Amount' => (int) round((float) $amount),
            'PartyA' => $phone,
            'PartyB' => $shortcode,
            'PhoneNumber' => $phone,
            'CallBackURL' => $callback,
            'AccountReference' => $reference,
            'TransactionDesc' => $description,
        ];

        return $this->request(
            '/mpesa/stkpush/v1/processrequest',
            'POST',
            $payload,
            [
                'Authorization: Bearer ' . $token,
                'Content-Type: application/json',
            ]
        );
    }

    private function request(string $path, string $method, ?array $payload, array $headers): array
    {
        $ch = curl_init($this->baseUrl . $path);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_TIMEOUT => 30,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_HEADER => false,
        ]);
        if ($payload !== null) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($payload));
        }

        $body = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        if ($body === false) {
            $error = curl_error($ch);
            curl_close($ch);
            throw new RuntimeException('M-Pesa request failed: ' . $error);
        }
        curl_close($ch);

        $decoded = json_decode($body, true);
        if (!is_array($decoded)) {
            throw new RuntimeException('M-Pesa returned an invalid response.');
        }
        if ($status < 200 || $status >= 300) {
            throw new RuntimeException($decoded['errorMessage'] ?? $decoded['ResponseDescription'] ?? 'M-Pesa request failed.');
        }
        return $decoded;
    }
}
