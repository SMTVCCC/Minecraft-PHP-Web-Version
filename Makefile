.PHONY: assets build run-dev run-prod ws pack install clean test

install:
	npm install
	composer install

assets:
	bash tools/fetch-assets.sh

build:
	npm run build

run-dev:
	@echo "Starting HTTP dev server on :8080 and WS on :8081 (Ctrl-C stops both)"
	@php -S 127.0.0.1:8080 -t public & \
	PHP_PID=$$!; \
	php bin/ws-server.php & \
	WS_PID=$$!; \
	trap "kill $$PHP_PID $$WS_PID 2>/dev/null" EXIT; \
	wait

run-prod:
	@echo "Use nginx + php-fpm + ratchet-supervisor (see docs/deployment.md)"

ws:
	php bin/ws-server.php

init-db:
	php bin/init-db.php

pack:
	bash tools/pack-server.sh

test:
	php bin/smoke-test.php

clean:
	rm -rf dist public/assets/bundle.js
