#!/usr/bin/env bash
# Backup diário do Nós: pg_dump do banco + tar das fotos. Mantém 14 dias.
# Cron (como root):  30 3 * * * /opt/nos/api/scripts/backup.sh >> /var/log/nos-backup.log 2>&1
set -euo pipefail

DB_NAME="${DB_NAME:-nos}"
MEDIA_DIR="${MEDIA_DIR:-/var/lib/nos/media}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/nos}"
KEEP_DAYS="${KEEP_DAYS:-14}"
STAMP="$(date +%Y-%m-%d_%H%M)"

umask 077
mkdir -p "$BACKUP_DIR"

echo "[$(date -Is)] backup do Nós começando"

# Banco (formato custom, restaura com pg_restore). Roda como o usuário postgres via peer auth.
sudo -u postgres pg_dump -Fc "$DB_NAME" > "$BACKUP_DIR/nos-db-$STAMP.dump"

# Fotos
if [ -d "$MEDIA_DIR" ]; then
  tar -czf "$BACKUP_DIR/nos-media-$STAMP.tar.gz" -C "$(dirname "$MEDIA_DIR")" "$(basename "$MEDIA_DIR")"
fi

# Retenção
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'nos-db-*.dump' -o -name 'nos-media-*.tar.gz' \) -mtime +"$((KEEP_DAYS - 1))" -delete

echo "[$(date -Is)] backup ok: $(ls -1 "$BACKUP_DIR" | wc -l) arquivos em $BACKUP_DIR"
