# 安装与部署

## 1. 环境要求

- PHP 8.0 及以上（推荐 8.2 / 8.3）
- 扩展：`pdo_sqlite`、`sqlite3`、`zip`、`mbstring`、`json`
- 可选：Nginx 或 Apache、Composer（本项目不依赖 Composer 包）
- 浏览器：Chrome / Edge / Firefox 最近两个大版本，需支持 WebGL2

检查扩展：

```bash
php -m | grep -E "pdo_sqlite|sqlite3|zip|mbstring"
php -v
```

## 2. 本地快速启动

```bash
# Linux / macOS
chmod +x start.sh
./start.sh

# Windows
start.bat
```

默认地址 <http://127.0.0.1:8080>。也可手动启动：

```bash
php -S 0.0.0.0:8080 -t public public/router.php
```

`public/router.php` 会把静态文件交给 PHP 内置服务器，其余请求回落到 `public/index.php`。

## 3. 目录结构

```text
├── bin/wsserver.php         纯 PHP WebSocket 联机服务
├── docs/                    文档
├── packs/builtin/           内置模组 / 材质包 / 光影包
├── public/                  站点根目录（唯一需要对外暴露的目录）
│   ├── index.php            入口与 SPA 控制器
│   ├── router.php           内置服务器路由
│   ├── .htaccess            Apache 重写规则
│   └── assets/              前端 JS / CSS / 图标
├── server/                  后端逻辑（不要对外暴露）
├── storage/                 运行时数据（SQLite、缓存、上传模组）
├── start.sh / start.bat     启动脚本
└── README.md
```

## 4. Nginx 配置示例

```nginx
server {
    listen 80;
    server_name minecraft.example.com;
    root /var/www/minecraft-web/public;
    index index.php;

    location / {
        try_files $uri $uri/ /index.php?$query_string;
    }

    location ~ \.php$ {
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
        fastcgi_pass unix:/run/php/php8.2-fpm.sock;
    }

    location ~ /\.(?!well-known) {
        deny all;
    }

    client_max_body_size 30m;
}
```

## 5. Apache 配置

站点根目录指向 `public/`，并确保允许 `.htaccess`：

```apache
<VirtualHost *:80>
    ServerName minecraft.example.com
    DocumentRoot /var/www/minecraft-web/public
    <Directory /var/www/minecraft-web/public>
        AllowOverride All
        Require all granted
    </Directory>
</VirtualHost>
```

`public/.htaccess` 已包含前端控制器重写规则。

## 6. 权限

Web 服务器用户需要对 `storage/` 可写：

```bash
mkdir -p storage/cache storage/mods storage/tmp
chown -R www-data:www-data storage
chmod -R 775 storage
```

首次访问会自动创建 `storage/mcweb.sqlite` 并完成建表与内置模组同步。

## 7. 子目录部署

支持部署在子路径，例如 `https://example.com/mcweb/`。前端会自动读取 `window.MCWEB_BASE`，API 请求与静态资源均带前缀。Nginx 同样使用 `try_files $uri $uri/ /index.php?$query_string;`。

## 8. WebSocket 联机服务（可选）

HTTP 房间已可直接联机；如需更低延迟或独立联机进程：

```bash
WS_HOST=0.0.0.0 WS_PORT=8081 php bin/wsserver.php
```

前端在「多人游戏 → 通过地址加入」填写 `ws://你的域名:8081`，再输入房间码即可。

生产环境建议用 systemd 托管：

```ini
[Unit]
Description=Minecraft Web WebSocket
After=network.target

[Service]
WorkingDirectory=/var/www/minecraft-web
ExecStart=/usr/bin/php bin/wsserver.php
Environment=WS_PORT=8081
Restart=always

[Install]
WantedBy=multi-user.target
```

反向代理示例（Nginx）：

```nginx
location /ws {
    proxy_pass http://127.0.0.1:8081;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
}
```

## 9. 开服包下载

登录站点后可在「服务器」或接口 `/api/serverpack` 下载完整项目压缩包：

```text
GET /api/serverpack
GET /api/serverpack?fresh=1   # 强制重新打包
```

包内已包含前端、后端、文档与启动脚本，解压后按本文档部署即可。

## 10. 升级与备份

- 备份 `storage/mcweb.sqlite` 与 `storage/mods/`。
- 覆盖代码后保留 `storage/`，数据库会自动迁移。
- 删除 `storage/cache/*.zip` 可强制重新生成开服包。

## 11. 安全建议

- 仅将 `public/` 暴露给 Web，其余目录不可直接访问。
- 生产环境启用 HTTPS，WebSocket 使用 `wss://`。
- 限制上传体积，定期检查 `storage/mods/`。
- 公开站点建议在反向代理层增加访问频率限制。
