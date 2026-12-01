# 安装与部署

Minecraft Web 由「PHP 后端 + 静态前端」组成，没有数据库服务依赖（使用 SQLite），也不需要 Node.js 运行时。

## 1. 环境要求

- PHP **8.0+**（推荐 8.1 / 8.2 / 8.3）
- PHP 扩展：
  - `pdo_sqlite`（必需）
  - `zip`（模组上传与开服包打包）
  - `mbstring`（昵称与聊天长度处理）
  - `json`、`fileinfo`（默认开启）
- Web 服务器：Nginx、Apache，或 PHP 内置服务器
- 可写目录：`storage/`（数据库、上传模组、缓存）

检查扩展：

```bash
php -m | grep -E "pdo_sqlite|zip|mbstring"
```

## 2. 目录结构

```text
minecraft-web/
├── public/            # Web 根目录（唯一对外暴露目录）
│   ├── index.php      # 前端控制器（API + SPA）
│   ├── router.php     # PHP 内置服务器路由
│   ├── .htaccess      # Apache 重写规则
│   └── assets/        # CSS / JS / 字体 / 图标
├── server/            # PHP 后端（禁止直接对外暴露）
│   ├── bootstrap.php
│   ├── api.php
│   ├── db.php
│   ├── helpers.php
│   ├── pack.php
│   └── views/layout.php
├── packs/builtin/     # 内置模组 / 材质 / 光影
├── bin/wsserver.php   # 纯 PHP WebSocket 服务
├── docs/              # 站内帮助文档
├── storage/           # 运行期数据（自动创建，需可写）
├── start.sh           # Linux / macOS 一键启动
└── start.bat          # Windows 一键启动
```

## 3. 方式一：PHP 内置服务器（最快）

```bash
cd minecraft-web
chmod +x start.sh
./start.sh            # 默认 http://localhost:8000，同时启动 ws://localhost:8081
```

或手动启动：

```bash
mkdir -p storage/mods storage/cache storage/tmp
PHP_CLI_SERVER_WORKERS=8 php -S 0.0.0.0:8000 -t public public/router.php
```

仅启动 HTTP 不启动 WebSocket：

```bash
WITH_WS=0 ./start.sh 8080
```

Windows 双击 `start.bat`，或在命令行执行：

```bat
start.bat 8000
```

> 内置服务器适合本地体验与内网测试。公网生产环境请使用 Nginx / Apache。

## 4. 方式二：Nginx + PHP-FPM（推荐生产）

站点根目录必须指向 `public/`，不能指向项目根目录。

```nginx
server {
    listen 80;
    server_name mc.example.com;
    root /var/www/minecraft-web/public;
    index index.php;

    client_max_body_size 30m;

    location / {
        try_files $uri $uri/ /index.php?$query_string;
    }

    location ~ \.php$ {
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
        fastcgi_param SCRIPT_NAME $fastcgi_script_name;
        fastcgi_pass unix:/run/php/php8.2-fpm.sock;
        fastcgi_read_timeout 60s;
    }

    # 静态资源缓存
    location ~* \.(css|js|woff2|png|jpg|svg|ico)$ {
        expires 7d;
        add_header Cache-Control "public";
    }
}
```

赋权：

```bash
sudo chown -R www-data:www-data /var/www/minecraft-web/storage
sudo chmod -R 775 /var/www/minecraft-web/storage
```

## 5. 方式三：Apache

确保启用 `mod_rewrite` 与 `mod_headers`，站点根目录指向 `public/`，并允许 `.htaccess`：

```apache
<Directory /var/www/minecraft-web/public>
    AllowOverride All
    Require all granted
</Directory>
```

项目已包含 `public/.htaccess`，会自动把非静态请求转发到 `index.php`。

## 6. 子目录部署

支持部署到 `https://example.com/mc/`：

- Nginx 将 `root` 指向 `public/`，并用 `location /mc/ { try_files $uri $uri/ /mc/index.php?$query_string; }`。
- 应用会根据 `SCRIPT_NAME` 自动计算基础路径，前端资源与 API 均带正确前缀。
- 使用 PHP 内置服务器时，可通过反向代理加子路径。

## 7. 启动 WebSocket 服务（可选）

```bash
php bin/wsserver.php 0.0.0.0 8081
```

- 默认端口 `8081`，与 HTTP 服务共用同一个 SQLite 数据库。
- 玩家在「服务器管理」中添加 `ws://你的域名:8081` 即可直连。
- 生产环境建议用 Supervisor / systemd 守护：

```ini
[program:mcweb-ws]
command=/usr/bin/php /var/www/minecraft-web/bin/wsserver.php 0.0.0.0 8081
directory=/var/www/minecraft-web
autostart=true
autorestart=true
user=www-data
```

### HTTPS 站点使用 wss://

浏览器会阻止 HTTPS 页面连接明文 `ws://`。需要在 Nginx 增加反向代理：

```nginx
location /ws/ {
    proxy_pass http://127.0.0.1:8081/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 3600s;
}
```

然后把服务器地址填写为 `wss://mc.example.com/ws/`。

## 8. 权限与安全

- 只暴露 `public/`，`server/`、`storage/`、`packs/` 不应能被直接访问。
- `storage/mcweb.sqlite` 含用户与房间数据，务必保证 Web 进程可写、其他用户不可读。
- 模组上传需要登录，单文件上限 25MB，解压上限 40MB / 300 文件，仅允许白名单扩展名。
- 公网部署建议开启 HTTPS，并定期备份 `storage/`。

## 9. 升级

1. 备份 `storage/`（数据库、上传模组）。
2. 覆盖除 `storage/` 外的项目文件。
3. 访问任意页面，数据库会自动迁移（`CREATE TABLE IF NOT EXISTS`）。
4. 内置模组会在下次请求时自动同步。

## 10. 常见部署问题

- **首页空白 / 500**：检查 `storage/` 是否可写，PHP 是否安装 `pdo_sqlite`。
- **API 404**：Web 服务器未正确重写到 `index.php`。
- **上传模组失败**：检查 `upload_max_filesize`、`post_max_size`、`client_max_body_size`。
- **无法连接 WebSocket**：检查端口是否放行、HTTPS 页面是否使用 `wss://`。
- **字体加载失败**：确认 `public/assets/fonts/*.woff2` 存在且 MIME 为 `font/woff2`。
