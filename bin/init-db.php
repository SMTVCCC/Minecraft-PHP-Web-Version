<?php
// Initialize the database (create data/db.sqlite + schema).
require_once __DIR__ . '/../vendor/autoload.php';
require_once __DIR__ . '/../api/Service/Db.php';

use VoxelCraft\Api\Service\Db;

$dataDir = __DIR__ . '/../data';
Db::init($dataDir);
echo "DB initialized at $dataDir/db.sqlite\n";
