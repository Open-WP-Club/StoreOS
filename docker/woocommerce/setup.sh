#!/bin/sh
# One-shot, re-runnable store setup (runs inside the wp-cli container).
set -eu

# WooCommerce install/unzip can exceed the image's default memory limit.
wp() { php -d memory_limit=512M /usr/local/bin/wp "$@"; }

wp core is-installed || wp core install --url=http://localhost:8889 --title='StoreOS test store' \
  --admin_user=admin --admin_password=admin --admin_email=admin@example.test --skip-email
wp plugin is-installed woocommerce || wp plugin install woocommerce --version=11.3.1
wp plugin is-active woocommerce || wp plugin activate woocommerce

# /wp-json/ needs pretty permalinks. The image ships an .htaccess; write one only if it is missing.
[ -s .htaccess ] || printf '%s\n' '<IfModule mod_rewrite.c>' 'RewriteEngine On' \
  'RewriteBase /' 'RewriteRule ^index\.php$ - [L]' 'RewriteCond %{REQUEST_FILENAME} !-f' \
  'RewriteCond %{REQUEST_FILENAME} !-d' 'RewriteRule . /index.php [L]' '</IfModule>' >.htaccess
wp rewrite structure '/%postname%/'

wp eval-file /setup/setup.php
