#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $EUID == 0 ]] || exit 1
units=(kavosh-api kavosh-worker kavosh-web)
action=${1:-help}
shift || true
app(){ runuser -u kavosh -- bash "/opt/kavosh/scripts/linux/$1.sh" "${@:2}"; }
case "$action" in
  start|stop|restart) systemctl "$action" "${units[@]}" ;;
  status) systemctl is-active "${units[@]}" nginx ;;
  logs) journalctl -n 100 --no-pager -u kavosh-api -u kavosh-web -u kavosh-worker ;;
  health) bash /usr/local/sbin/kavosh-diagnostics health ;;
  diagnostics) bash /usr/local/sbin/kavosh-diagnostics ;;
  upgrade) bash /usr/local/sbin/kavosh-upgrade "$@" ;;
  version) runuser -u kavosh -- node -p 'require("/opt/kavosh/RELEASE-MANIFEST.json").commit' ;;
  admin) app initialize-admin ;;
  backup)
    exec 9>/run/kavosh-upgrade.lock
    flock -n 9
    for service in "${units[@]}"; do systemctl is-active --quiet "$service"; done
    install -d -m 700 -o kavosh -g kavosh /var/backups/kavosh
    bundle=/var/backups/kavosh/$(date -u +%Y%m%dT%H%M%SZ)
    systemctl stop "${units[@]}"
    trap 'systemctl start "${units[@]}"' EXIT
    app backup --quiesced "$bundle"
    echo "$bundle"
    ;;
  restore) app restore "$@" ;;
  *) echo 'Use start|stop|restart|status|health|logs|diagnostics|version|admin|backup|restore|upgrade'; exit 2 ;;
esac
