<?php
// Smoke test: run a few requests against the PHP backend (dev server required).
//
//   tools/run-smoke.sh  # auto-starts the dev server if needed
//
// Manual:
//   php -S 127.0.0.1:8080 -t public   # start HTTP
//   php bin/ws-server.php             # start WS relay (in another shell)
//   php bin/smoke-test.php

$base = 'http://127.0.0.1:8080/api';

// Use curl extension if available; fallback to file_get_contents.
function http(string $method, string $url, ?array $body = null): array {
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CUSTOMREQUEST  => $method,
            CURLOPT_HTTPHEADER     => ['Content-Type: application/json'],
            CURLOPT_TIMEOUT        => 5,
        ]);
        if ($body !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
        $res = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        if ($res === false) return ['code' => 0, 'body' => ['error' => $err]];
        return ['code' => $code, 'body' => json_decode((string)$res, true) ?? []];
    }
    // file_get_contents fallback
    $opts = ['http' => [
        'method' => $method,
        'header' => "Content-Type: application/json\r\n",
        'ignore_errors' => true,
        'timeout' => 5,
    ]];
    if ($body !== null) $opts['http']['content'] = json_encode($body);
    $ctx = stream_context_create($opts);
    $http_response_header = [];
    $res = @file_get_contents($url, false, $ctx);
    $code = 200;
    if (isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m)) {
        $code = (int)$m[1];
    }
    return ['code' => $code, 'body' => json_decode((string)($res ?: '{}'), true) ?? []];
}

$failures = 0;

// 1. Health (skip if the server is up — only validate code)
$r = http('GET', $base . '/healthz');
if ($r['code'] === 200) {
    echo "OK  /healthz\n";
} else {
    echo "FAIL /healthz: " . json_encode($r) . "\n";
    $failures++;
}

// 2. Create room
$r = http('POST', $base . '/rooms', ['name' => 'smoke-room', 'max' => 4, 'mods' => []]);
if ($r['code'] === 200 && !empty($r['body']['room'])) {
    echo "OK  /rooms (created " . $r['body']['room'] . ")\n";
    $roomKey = $r['body']['room'];
} else {
    echo "FAIL /rooms: " . json_encode($r) . "\n";
    $failures++;
    exit(1);
}

// 3. Room info
$r = http('GET', $base . '/rooms/' . $roomKey);
if ($r['code'] === 200 && ($r['body']['name'] ?? '') === 'smoke-room') {
    echo "OK  /rooms/$roomKey (info)\n";
} else {
    echo "FAIL /rooms/$roomKey: " . json_encode($r) . "\n";
    $failures++;
}

// 4. Upload a world (tiny)
$r = http('POST', $base . '/worlds', [
    'name' => 'smoke',
    'format' => 'json',
    'data' => base64_encode(json_encode(['width' => 16, 'height' => 16, 'depth' => 16, 'data' => ''])),
]);
if ($r['code'] === 200 && !empty($r['body']['id'])) {
    echo "OK  /worlds (created #{$r['body']['id']})\n";
    $wid = $r['body']['id'];
} else {
    echo "FAIL /worlds: " . json_encode($r) . "\n";
    $failures++;
    exit(1);
}

// 5. Get world back
$r = http('GET', $base . '/worlds/' . $wid);
if ($r['code'] === 200 && ($r['body']['name'] ?? '') === 'smoke') {
    echo "OK  /worlds/$wid (download)\n";
} else {
    echo "FAIL /worlds/$wid: " . json_encode($r) . "\n";
    $failures++;
}

// 6. Favorite server
$r = http('POST', $base . '/favorite-servers', ['name' => 'test', 'wsUrl' => 'wss://example.com/ws']);
if ($r['code'] === 200) {
    echo "OK  /favorite-servers\n";
} else {
    echo "FAIL /favorite-servers: " . json_encode($r) . "\n";
    $failures++;
}

// 7. Mod install
$r = http('POST', $base . '/mods', [
    'id' => 'smoke.mod', 'name' => 'Smoke', 'version' => '0.1',
    'blocks' => [['id' => 'smoke_block']],
]);
if ($r['code'] === 200 && ($r['body']['id'] ?? '') === 'smoke.mod') {
    echo "OK  /mods (smoke.mod installed)\n";
} else {
    echo "FAIL /mods: " . json_encode($r) . "\n";
    $failures++;
}

// 8. Cleanup
http('DELETE', $base . '/worlds/' . $wid);
http('DELETE', $base . '/mods/smoke.mod');

echo $failures === 0 ? "\nALL SMOKE TESTS PASSED\n" : "\n$failures FAILURES\n";
exit($failures === 0 ? 0 : 1);
