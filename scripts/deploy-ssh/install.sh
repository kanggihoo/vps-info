#!/usr/bin/env bash
# VPS에서 배포 계정으로 한 번 실행한다. Tailscale IP가 바뀌면 다시 실행한다.
set -euo pipefail
cd "$(dirname "$0")"
ip=$(tailscale ip -4)
if ! [[ "$ip" =~ ^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.[0-9]{1,3}\.[0-9]{1,3}$ ]]; then
  echo 'Tailscale IPv4 주소 하나가 필요합니다.' >&2
  exit 1
fi
if [[ $(loginctl show-user "$(id -un)" -p Linger --value) != yes ]]; then
  echo '로그아웃 후에도 동작하도록 먼저 사용자 linger를 활성화하세요.' >&2
  exit 1
fi
test -x /usr/lib/systemd/systemd-socket-proxyd
units="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mkdir -p "$units"
sed "s/@TAILSCALE_IPV4@/$ip/" vps-info-ssh.socket.in > "$units/vps-info-ssh.socket"
install -m 644 vps-info-ssh.service "$units/vps-info-ssh.service"
systemd-analyze --user verify "$units/vps-info-ssh."{socket,service}
systemctl --user daemon-reload
systemctl --user enable vps-info-ssh.socket
systemctl --user restart vps-info-ssh.socket
systemctl --user is-active vps-info-ssh.socket
