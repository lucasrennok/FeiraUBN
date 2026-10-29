#!/bin/bash
# Cole este script em "Advanced details → User data" ao criar a EC2
# (Amazon Linux 2023, x86_64). Ele instala Docker + Compose e prepara /opt/ubn.
set -euxo pipefail
dnf update -y
dnf install -y docker
systemctl enable --now docker
usermod -aG docker ec2-user

# Plugin docker compose v2
mkdir -p /usr/local/lib/docker/cli-plugins
curl --proto '=https' --tlsv1.2 -fsSL "https://github.com/docker/compose/releases/download/v2.29.7/docker-compose-linux-x86_64" \
  -o /usr/local/lib/docker/cli-plugins/docker-compose
chmod +x /usr/local/lib/docker/cli-plugins/docker-compose

# Pasta da aplicação; o .env com os segredos é criado depois, à mão.
mkdir -p /opt/ubn
chmod 700 /opt/ubn

# Swap de 1 GB: dá folga para instâncias pequenas (t3.micro).
if [[ ! -f /swapfile ]]; then
  dd if=/dev/zero of=/swapfile bs=1M count=1024
  chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile swap swap defaults 0 0' >> /etc/fstab
fi
