#!/usr/bin/env bash
# Installs the FBNEX Cloud Engine on a fresh Ubuntu 22.04/24.04 server (x86 or ARM, such as an
# Oracle Cloud Always Free VM.Standard.A1.Flex). Run as a user with sudo:
#
#   curl -fsSL https://raw.githubusercontent.com/Fbarata03/FBNEX/main/infra/engine-server/setup.sh | sudo bash
#
# Then put the secret key in /etc/fbnex/engine.env (see services/engine/.env.example) and run
#   sudo systemctl restart fbnex-engine
# Safe to run again: it updates the code and keeps the secrets.
set -euo pipefail

REPO=https://github.com/Fbarata03/FBNEX.git
APP_DIR=/opt/fbnex
ENV_FILE=/etc/fbnex/engine.env

[ "$(id -u)" -eq 0 ] || { echo "Run with sudo." >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "==> Packages"
# A fresh VM runs cloud-init and unattended upgrades first; wait for them to release apt.
cloud-init status --wait >/dev/null 2>&1 || true
export APT="apt-get -o DPkg::Lock::Timeout=600"
$APT update -q
$APT install -y -q ca-certificates curl git gnupg debian-keyring debian-archive-keyring apt-transport-https iptables-persistent

echo "==> Docker"
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh
systemctl enable --now docker

echo "==> Node.js 22"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  $APT install -y -q nodejs
fi

echo "==> Caddy (HTTPS)"
if ! command -v caddy >/dev/null; then
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  $APT update -q && $APT install -y -q caddy
fi

echo "==> Engine user and code"
id fbnex >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin fbnex
usermod -aG docker fbnex
if [ -d "$APP_DIR/.git" ]; then sudo -u fbnex git -C "$APP_DIR" pull --ff-only -q; else git clone -q --depth 1 "$REPO" "$APP_DIR"; fi
chown -R fbnex:fbnex "$APP_DIR"

echo "==> Configuration"
mkdir -p /etc/fbnex
PUBLIC_IP=$(curl -fsS https://api.ipify.org || curl -fsS https://ifconfig.me)
if [ ! -f "$ENV_FILE" ]; then
  cat > "$ENV_FILE" <<EOF
SUPABASE_URL=https://lcvhxiluuyaqangvpddj.supabase.co
SUPABASE_SERVICE_ROLE_KEY=
ENGINE_PROXY_HOST=127.0.0.1
ENGINE_PROXY_PORT=8088
ENGINE_URL_TEMPLATE=https://{route}.${PUBLIC_IP//./-}.sslip.io
ENGINE_PUBLIC_IP=${PUBLIC_IP}
ENGINE_MEMORY=1g
ENGINE_CPUS=1
EOF
fi
grep -q '^ENGINE_PUBLIC_IP=' "$ENV_FILE" || echo "ENGINE_PUBLIC_IP=${PUBLIC_IP}" >> "$ENV_FILE"
grep -q '^ASSISTANT_URL=' "$ENV_FILE" || printf 'ASSISTANT_URL=http://127.0.0.1:11434
ASSISTANT_MODEL=qwen2.5:7b
' >> "$ENV_FILE"
chown root:fbnex "$ENV_FILE"
chmod 640 "$ENV_FILE"

install -m 644 "$APP_DIR/infra/engine-server/fbnex-engine.service" /etc/systemd/system/fbnex-engine.service
install -m 644 "$APP_DIR/infra/engine-server/Caddyfile" /etc/caddy/Caddyfile

echo "==> FBNEX assistant (open-source model for help requests; free, no request limit)"
# Ollama listens on 127.0.0.1 only: the engine reaches it, the internet and the sites' containers do not.
# It has no fbnex.service label, so the engine's container cleanup leaves it alone.
# It runs on its own network, never Docker's default bridge, where customer builds run: a build
# step could otherwise reach it by its container address and use the server's CPU.
docker network inspect fbnex-assistant >/dev/null 2>&1 || docker network create fbnex-assistant >/dev/null
docker ps -a --format '{{.Names}}' | grep -qx fbnex-assistant   || docker run -d -q --name fbnex-assistant --restart unless-stopped --cpus 2 --memory 9g --memory-swap 9g        --network fbnex-assistant -p 127.0.0.1:11434:11434 -v fbnex-assistant:/root/.ollama ollama/ollama >/dev/null
if docker inspect fbnex-assistant --format '{{json .NetworkSettings.Networks}}' | grep -q '"bridge"'; then
  docker network connect fbnex-assistant fbnex-assistant && docker network disconnect bridge fbnex-assistant
fi
sleep 3
docker exec fbnex-assistant ollama pull qwen2.5:7b >/dev/null || echo "Model download failed; run this script again later." >&2

echo "==> Firewall: open HTTP and HTTPS"
# Oracle's Ubuntu images reject everything but SSH in iptables; open 80 and 443 before that rule.
for port in 80 443; do
  iptables -C INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT 2>/dev/null \
    || iptables -I INPUT 1 -p tcp --dport "$port" -m state --state NEW -j ACCEPT
done
echo "==> Firewall: isolate customer containers from the host and private networks"
# Containers reach the internet, never the Oracle metadata service, host services or private
# networks. Same-project container traffic stays on its private Docker bridge.
for bridge in "docker0" "br-+"; do
  for subnet in "169.254.0.0/16" "10.0.0.0/8" "172.16.0.0/12" "192.168.0.0/16" "100.64.0.0/10"; do
    rule="-i $bridge -d $subnet -j DROP"
    # shellcheck disable=SC2086
    iptables -C DOCKER-USER $rule 2>/dev/null || iptables -I DOCKER-USER $rule
  done
done
for rule in \
  "-d 169.254.169.254/32 -p tcp --dport 53 -j RETURN" \
  "-d 169.254.169.254/32 -p udp --dport 53 -j RETURN"; do
  # shellcheck disable=SC2086
  iptables -D DOCKER-USER $rule 2>/dev/null || true
  iptables -I DOCKER-USER 1 $rule
done
# Allow a project's containers to reach one another on that same Docker bridge before the
# private-range blocks; traffic between different bridges is still isolated by Docker.
iptables -D DOCKER-USER -i br-+ -o br-+ -j RETURN 2>/dev/null || true
iptables -I DOCKER-USER 1 -i br-+ -o br-+ -j RETURN
iptables -D DOCKER-USER -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN 2>/dev/null || true
iptables -I DOCKER-USER 1 -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
# Containers cannot access services bound to the host through their network gateway.
for bridge in "docker0" "br-+"; do
  iptables -C INPUT -i "$bridge" -j DROP 2>/dev/null || iptables -I INPUT 1 -i "$bridge" -j DROP
done
if ip6tables -nL DOCKER-USER >/dev/null 2>&1; then
  for bridge in "docker0" "br-+"; do
    for subnet in "::1/128" "fc00::/7" "fe80::/10" "ff00::/8" "2001:db8::/32" "::ffff:0:0/96"; do
      rule="-i $bridge -d $subnet -j DROP"
      # shellcheck disable=SC2086
      ip6tables -C DOCKER-USER $rule 2>/dev/null || ip6tables -I DOCKER-USER $rule
    done
  done
  ip6tables -D DOCKER-USER -i br-+ -o br-+ -j RETURN 2>/dev/null || true
  ip6tables -I DOCKER-USER 1 -i br-+ -o br-+ -j RETURN
  ip6tables -D DOCKER-USER -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN 2>/dev/null || true
  ip6tables -I DOCKER-USER 1 -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
  for bridge in "docker0" "br-+"; do
    ip6tables -C INPUT -i "$bridge" -j DROP 2>/dev/null || ip6tables -I INPUT 1 -i "$bridge" -j DROP
  done
fi
netfilter-persistent save >/dev/null 2>&1 || true

echo "==> Services the engine does not need"
systemctl disable --now rpcbind.socket rpcbind.service >/dev/null 2>&1 || true

echo "==> Hardening: SSH by key only, no root, bans after failed logins, security updates on their own"
install -d /etc/ssh/sshd_config.d
printf 'PermitRootLogin no\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nMaxAuthTries 3\n' > /etc/ssh/sshd_config.d/10-fbnex.conf
sshd -t && systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || true
apt-get install -y -qq fail2ban unattended-upgrades >/dev/null
printf '[sshd]\nenabled = true\nmaxretry = 5\nfindtime = 10m\nbantime = 1h\n' > /etc/fail2ban/jail.d/fbnex.local
systemctl enable --now fail2ban >/dev/null
# Security updates install every night; when one needs a restart (a new kernel), the server restarts
# at 04:00 Lisbon time, when fewest people visit, and the engine brings every site back.
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades
printf 'Unattended-Upgrade::Automatic-Reboot "true";\nUnattended-Upgrade::Automatic-Reboot-Time "04:00";\n' > /etc/apt/apt.conf.d/52fbnex-reboot
timedatectl set-timezone Europe/Lisbon

echo "==> Services"
systemctl daemon-reload
systemctl enable --now caddy
systemctl reload caddy
systemctl enable fbnex-engine
if grep -q '^SUPABASE_SERVICE_ROLE_KEY=.\+' "$ENV_FILE"; then
  systemctl restart fbnex-engine
  echo "Engine started. Follow it with: journalctl -u fbnex-engine -f"
else
  echo "Add SUPABASE_SERVICE_ROLE_KEY to $ENV_FILE, then: sudo systemctl restart fbnex-engine"
fi
echo "Services will be published at https://<service>-<project>.${PUBLIC_IP//./-}.sslip.io"
