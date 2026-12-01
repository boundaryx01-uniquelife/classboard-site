#!/usr/bin/env bash
# 모둠 활동 보드 실시간 서버 설치 (Ubuntu/Debian, Vultr 등)
# 사용: curl -fsSL https://<사이트>/server/install.sh | sudo CLASSBOARD_SITE=https://<사이트> bash
set -euo pipefail

SITE="${CLASSBOARD_SITE:-}"
SITE="${SITE%/}"
APP=/opt/classboard
PORT="${CLASSBOARD_PORT:-8787}"
say(){ printf '\n\033[1;35m▶ %s\033[0m\n' "$1"; }
die(){ printf '\n\033[1;31m✗ %s\033[0m\n' "$1" >&2; exit 1; }

[ -n "$SITE" ] || die "CLASSBOARD_SITE 값이 없어요. 전자칠판 화면의 '수업 준비'에 있는 설치 명령을 그대로 복사해 실행해 주세요."
case "$SITE" in https://*) ;; *) die "CLASSBOARD_SITE 는 https:// 로 시작하는 Netlify 주소여야 해요.";; esac
[ "$(id -u)" -eq 0 ] || die "관리자 권한이 필요해요. 명령 앞에 sudo 를 붙여 실행해 주세요."
. /etc/os-release
case "${ID:-}" in ubuntu|debian) ;; *) die "Ubuntu 또는 Debian 서버에서만 설치할 수 있어요. (현재: ${ID:-알 수 없음})";; esac
export DEBIAN_FRONTEND=noninteractive

say "1/6 기본 도구 확인"
apt-get update -qq
apt-get install -y -qq curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https iproute2 >/dev/null

say "2/6 서버 주소 확인"
IP="$(curl -4 -fsS --max-time 10 https://api.ipify.org || curl -4 -fsS --max-time 10 https://ifconfig.me || true)"
[ -n "$IP" ] || die "서버의 공인 IP를 알아내지 못했어요."
DOMAIN="${CLASSBOARD_DOMAIN:-classboard.${IP//./-}.sslip.io}"
echo "   공인 IP: $IP"
echo "   주소   : $DOMAIN"

owner(){ ss -ltnpH "sport = :$1" 2>/dev/null | grep -o 'users:(("[^"]*' | head -1 | cut -d'"' -f2 || true; }
O80="$(owner 80)"; O443="$(owner 443)"
same(){ [ -z "$O80" ] || [ "$O80" = "$1" ]; } ; same443(){ [ -z "$O443" ] || [ "$O443" = "$1" ]; }
if same caddy && same443 caddy; then WEB=caddy
elif [ "$O80" = nginx ] && same443 nginx; then WEB=nginx
elif { [ "$O80" = apache2 ] || [ "$O80" = httpd ]; } && { same443 apache2 || same443 httpd; }; then WEB=apache
else
  die "포트 80/443 을 '${O80:-없음}'/'${O443:-없음}' 프로그램이 쓰고 있어요. 이 구성은 자동으로 연결할 수 없어 설치를 멈췄어요(기존 서비스는 건드리지 않았어요). 이 메시지를 Claude에게 알려 주세요."
fi
echo "   웹서버 : $WEB (기존 사이트는 그대로 두고 $DOMAIN 만 새로 추가합니다)"
o="$(owner "$PORT")"
if [ -n "$o" ] && [ "$o" != "node" ]; then die "포트 $PORT 를 '$o' 가 쓰고 있어요. CLASSBOARD_PORT=8790 처럼 다른 번호로 다시 실행해 주세요."; fi

say "3/6 Node.js 준비"
NODE_MAJOR="$(command -v node >/dev/null && node -p 'process.versions.node.split(".")[0]' || echo 0)"
if [ "$NODE_MAJOR" -lt 18 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
echo "   node $(node -v)"

say "4/6 실시간 서버 설치"
id -u classboard >/dev/null 2>&1 || useradd --system --home-dir "$APP" --shell /usr/sbin/nologin classboard
mkdir -p "$APP"
curl -fsSL "$SITE/server/server.js" -o "$APP/server.js"
curl -fsSL "$SITE/server/package.json" -o "$APP/package.json"
(cd "$APP" && npm install --omit=dev --no-audit --no-fund --loglevel=error >/dev/null)
chown -R classboard:classboard "$APP"
cat >/etc/systemd/system/classboard.service <<EOF
[Unit]
Description=Classboard realtime server
After=network.target

[Service]
User=classboard
WorkingDirectory=$APP
Environment=PORT=$PORT
Environment=HOST=127.0.0.1
Environment=ALLOWED_ORIGINS=$SITE
ExecStart=/usr/bin/env node $APP/server.js
Restart=always
RestartSec=2
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable classboard >/dev/null 2>&1
systemctl restart classboard
sleep 1
curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null || die "실시간 서버가 켜지지 않았어요. 'journalctl -u classboard -n 50' 결과를 Claude에게 알려 주세요."

say "5/6 https 연결 설정 ($WEB)"
setup_caddy(){
  if ! command -v caddy >/dev/null; then
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq
    apt-get install -y -qq caddy >/dev/null
  fi
  CF=/etc/caddy/Caddyfile
  if ! grep -q "# classboard" "$CF" 2>/dev/null; then
    if [ -f "$CF" ] && grep -q 'root \* /usr/share/caddy' "$CF"; then
      cp "$CF" "$CF.bak.$(date +%s)"; : > "$CF"   # 설치 직후 기본 환영 페이지 설정만 교체
    fi
    printf '\n# classboard\n%s {\n\treverse_proxy 127.0.0.1:%s\n}\n' "$DOMAIN" "$PORT" >> "$CF"
  fi
  caddy validate --config "$CF" --adapter caddyfile >/dev/null 2>&1 || die "Caddy 설정 검사에 실패했어요. 'caddy validate --config $CF' 결과를 Claude에게 알려 주세요."
  systemctl enable caddy >/dev/null 2>&1
  systemctl reload caddy 2>/dev/null || systemctl restart caddy
}
setup_nginx(){
  apt-get install -y -qq certbot python3-certbot-nginx >/dev/null
  if [ -d /etc/nginx/sites-enabled ]; then CONF=/etc/nginx/sites-available/classboard; LINK=/etc/nginx/sites-enabled/classboard; else CONF=/etc/nginx/conf.d/classboard.conf; LINK=""; fi
  if [ ! -f "$CONF" ] && nginx -T 2>/dev/null | grep -qE "server_name[^;]*[[:space:]]$DOMAIN[[:space:]]*;"; then
    die "nginx에 이미 $DOMAIN 을 쓰는 사이트가 있어요. CLASSBOARD_DOMAIN=board.${IP//./-}.sslip.io 처럼 다른 주소를 앞에 붙여 다시 실행해 주세요."
  fi
  if [ ! -f "$CONF" ]; then
    cat >"$CONF" <<NGX
# classboard: 모둠 활동 보드 실시간 서버 (이 파일만 추가됨)
map \$http_upgrade \$classboard_upgrade { default upgrade; '' close; }
server {
    listen 80;
    server_name $DOMAIN;
    location / {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$classboard_upgrade;
        proxy_set_header Host \$host;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
NGX
    if [ -n "$LINK" ]; then ln -sf "$CONF" "$LINK"; fi
  fi
  if ! nginx -t >/dev/null 2>&1; then
    rm -f "$CONF" ${LINK:+"$LINK"}
    die "nginx 설정 검사에 실패해서 추가한 파일을 되돌렸어요. 'nginx -t' 결과를 Claude에게 알려 주세요."
  fi
  systemctl reload nginx
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email --redirect >/tmp/classboard-certbot.log 2>&1 \
    || echo "   인증서 발급이 아직 안 됐어요(아래 확인 단계 참고). 기록: /tmp/classboard-certbot.log"
  nginx -t >/dev/null 2>&1 && systemctl reload nginx
}
setup_apache(){
  apt-get install -y -qq certbot python3-certbot-apache >/dev/null
  a2enmod proxy proxy_http proxy_wstunnel rewrite headers >/dev/null
  CONF=/etc/apache2/sites-available/classboard.conf
  if [ ! -f "$CONF" ]; then
    cat >"$CONF" <<APC
# classboard: 모둠 활동 보드 실시간 서버 (이 파일만 추가됨)
<VirtualHost *:80>
    ServerName $DOMAIN
    ProxyPreserveHost On
    ProxyTimeout 3600
    RewriteEngine On
    RewriteCond %{HTTP:Upgrade} =websocket [NC]
    RewriteRule ^/(.*) ws://127.0.0.1:$PORT/\$1 [P,L]
    ProxyPass / http://127.0.0.1:$PORT/
    ProxyPassReverse / http://127.0.0.1:$PORT/
</VirtualHost>
APC
    a2ensite classboard >/dev/null
  fi
  if ! apache2ctl configtest >/dev/null 2>&1; then
    a2dissite classboard >/dev/null 2>&1; rm -f "$CONF"
    die "Apache 설정 검사에 실패해서 추가한 파일을 되돌렸어요. 'apache2ctl configtest' 결과를 Claude에게 알려 주세요."
  fi
  systemctl reload apache2
  certbot --apache -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email --redirect >/tmp/classboard-certbot.log 2>&1 \
    || echo "   인증서 발급이 아직 안 됐어요(아래 확인 단계 참고). 기록: /tmp/classboard-certbot.log"
  apache2ctl configtest >/dev/null 2>&1 && systemctl reload apache2
}
case "$WEB" in caddy) setup_caddy;; nginx) setup_nginx;; apache) setup_apache;; esac
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
  echo "   ufw 방화벽에 80, 443 열었어요"
fi

say "6/6 인증서 발급 확인 (최대 1분)"
OK=0
for _ in $(seq 1 30); do
  if curl -fsS --max-time 5 "https://$DOMAIN/health" >/dev/null 2>&1; then OK=1; break; fi
  sleep 2
done
echo
if [ "$OK" = 1 ]; then
  printf '\033[1;32m✓ 설치 완료\033[0m\n\n'
  echo "  전자칠판 화면: $SITE/board.html"
  echo "  '수업 준비'의 서버 주소 칸에 아래 주소를 넣으세요:"
  printf '\n      \033[1m%s\033[0m\n\n' "$DOMAIN"
else
  printf '\033[1;33m! 서버는 켜졌지만 https 주소가 아직 열리지 않았어요.\033[0m\n'
  echo "  - Vultr 관리 화면 > Firewall 에서 80, 443(TCP)이 허용돼 있는지 확인해 주세요."
  echo "  - 몇 분 뒤 브라우저로 https://$DOMAIN/health 를 열어 'ok' 가 보이면 정상입니다."
  echo "  - 서버 주소: $DOMAIN"
fi
