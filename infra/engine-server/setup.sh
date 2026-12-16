#!/usr/bin/env bash
# Installs the FBNEX Cloud Engine on a fresh Ubuntu 22.04/24.04 server (x86 or ARM, such as an
# Oracle Cloud Always Free VM.Standard.A1.Flex). Run as a user with sudo:
#
#   scp infra/engine-server/setup.sh ubuntu@<server>:/tmp/ && ssh ubuntu@<server> sudo bash /tmp/setup.sh
#
# The repository is private: the first run creates a read-only deploy key for the fbnex user and
# prints it; add it in GitHub (FBNEX > Settings > Deploy keys) and run the script again.
# Then put the secret key in /etc/fbnex/engine.env (see services/engine/.env.example) and run
#   sudo systemctl restart fbnex-engine
# Safe to run again: it updates the code and keeps the secrets.
set -euo pipefail

REPO=git@github.com:Fbarata03/FBNEX.git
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
# Read-only deploy key: the engine fetches its own code over SSH from the private repository.
DEPLOY_KEY=/home/fbnex/.ssh/fbnex_deploy
sudo -u fbnex mkdir -p /home/fbnex/.ssh
[ -f "$DEPLOY_KEY" ] || sudo -u fbnex ssh-keygen -q -t ed25519 -N "" -C fbnex-engine-deploy -f "$DEPLOY_KEY"
sudo -u fbnex sh -c "ssh-keyscan -t ed25519 github.com > /home/fbnex/.ssh/known_hosts 2>/dev/null"
export GIT_SSH_COMMAND="ssh -i $DEPLOY_KEY -o IdentitiesOnly=yes"
if ! sudo -u fbnex -E git ls-remote -q "$REPO" HEAD >/dev/null 2>&1; then
  echo "Add this deploy key in GitHub (FBNEX > Settings > Deploy keys, read-only), then run again:" >&2
  cat "$DEPLOY_KEY.pub" >&2; exit 1
fi
if [ -d "$APP_DIR/.git" ]; then
  sudo -u fbnex git -C "$APP_DIR" remote set-url origin "$REPO"
  sudo -u fbnex git -C "$APP_DIR" config core.sshCommand "$GIT_SSH_COMMAND"
  sudo -u fbnex -E git -C "$APP_DIR" pull --ff-only -q
else
  install -d -o fbnex -g fbnex "$APP_DIR"
  sudo -u fbnex -E git clone -q --depth 1 -c core.sshCommand="$GIT_SSH_COMMAND" "$REPO" "$APP_DIR"
fi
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
chown root:fbnex "$ENV_FILE"
chmod 640 "$ENV_FILE"

install -m 644 "$APP_DIR/infra/engine-server/fbnex-engine.service" /etc/systemd/system/fbnex-engine.service
install -m 644 "$APP_DIR/infra/engine-server/Caddyfile" /etc/caddy/Caddyfile

echo "==> Firewall: open HTTP and HTTPS"
# Oracle's Ubuntu images reject everything but SSH in iptables; open 80 and 443 before that rule.
for port in 80 443; do
  iptables -C INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT 2>/dev/null \
    || iptables -I INPUT 1 -p tcp --dport "$port" -m state --state NEW -j ACCEPT
done
echo "==> Firewall: keep customer containers away from the host and the cloud metadata service"
# Containers reach the internet, never the Oracle metadata service (instance details, credentials)
# nor the private cloud network. DNS through the metadata address stays allowed for builds.
for rule in \
  "-d 169.254.0.0/16 -j DROP" \
  "-d 10.0.0.0/8 -j DROP" \
  "-d 169.254.169.254/32 -p tcp --dport 53 -j RETURN" \
  "-d 169.254.169.254/32 -p udp --dport 53 -j RETURN"; do
  # shellcheck disable=SC2086
  iptables -C DOCKER-USER $rule 2>/dev/null || iptables -I DOCKER-USER $rule
done
# Containers cannot open SSH on the host through their network gateway.
for bridge in "docker0" "br-+"; do
  iptables -C INPUT -i "$bridge" -p tcp --dport 22 -j DROP 2>/dev/null || iptables -I INPUT -i "$bridge" -p tcp --dport 22 -j DROP
done
netfilter-persistent save >/dev/null 2>&1 || true

echo "==> Services the engine does not need"
systemctl disable --now rpcbind.socket rpcbind.service >/dev/null 2>&1 || true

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
