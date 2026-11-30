#!/usr/bin/env bash
# =====================================================
# Backup do Postgres LOCAL da droplet (substitui o backup gerenciado da Neon)
# Gera um dump custom-format rotacionado. Pensado para rodar via cron.
#
# Cron diario as 03:00 (crontab -e):
#   0 3 * * * cd /opt/gestao-360-indicadores && bash scripts/backup-db.sh >> /var/log/g360-backup.log 2>&1
#
# Restaurar um backup:
#   docker compose -f docker-compose.droplet.yml exec -T postgres \
#     pg_restore -U g360 -d g360 --clean --if-exists --no-owner --no-privileges < db-backups/g360-XXXX.dump
#
# Variaveis (opcionais):
#   BACKUP_DIR (default ./db-backups)   KEEP (default 14 backups mantidos)
#
# Copia OFF-SITE (recomendado — backup no mesmo disco nao protege contra perda
# do droplet). Habilite no .env com a aws-cli instalada na droplet:
#   OFFSITE_BACKUP=1
#   S3_ENDPOINT=https://nyc3.digitaloceanspaces.com   (endpoint do seu Space)
#   S3_BUCKET=meu-space/g360                            (nome do Space + prefixo)
#   AWS_ACCESS_KEY_ID=...      AWS_SECRET_ACCESS_KEY=...  (chaves do Spaces)
# Instalar aws-cli: apt-get install -y awscli   (ou: pip install awscli)
# Retencao remota: configure uma Lifecycle Rule no proprio Space.
# =====================================================
set -euo pipefail
umask 077

COMPOSE_FILE="docker-compose.droplet.yml"
BACKUP_DIR="${BACKUP_DIR:-./db-backups}"
KEEP="${KEEP:-14}"
if ! [[ "$KEEP" =~ ^[1-9][0-9]{0,8}$ ]]; then
  echo "KEEP deve ser um inteiro entre 1 e 999999999." >&2
  exit 1
fi

cd "$(dirname "$0")/.."
# Le o .env de forma SEGURA (sem 'source', que quebra com valores com espacos,
# ex.: PLATFORM_ADMIN_BOOTSTRAP_NAME=Platform Owner).
read_env() {
  if [ -f .env ]; then
    sed -nE "/^$1=/{s/^$1=//;s/\r$//;s/^\"(.*)\"$/\\1/;p;q;}" .env
  fi
}
POSTGRES_USER="$(read_env POSTGRES_USER)"; POSTGRES_USER="${POSTGRES_USER:-g360}"
POSTGRES_DB="$(read_env POSTGRES_DB)"; POSTGRES_DB="${POSTGRES_DB:-g360}"
OFFSITE_BACKUP="$(read_env OFFSITE_BACKUP)"
S3_ENDPOINT="$(read_env S3_ENDPOINT)"
S3_BUCKET="$(read_env S3_BUCKET)"
export AWS_ACCESS_KEY_ID="$(read_env AWS_ACCESS_KEY_ID)"
export AWS_SECRET_ACCESS_KEY="$(read_env AWS_SECRET_ACCESS_KEY)"

mkdir -p "$BACKUP_DIR"
exec 9>"$BACKUP_DIR/.backup.lock"
if ! flock -n 9; then
  echo "Não foi possível obter exclusividade no diretório de backups." >&2
  exit 1
fi
STAMP="$(date +%Y%m%d-%H%M%S-%N)"
OUT="$BACKUP_DIR/g360-$STAMP.dump"
PARTIAL="$(mktemp "$BACKUP_DIR/.g360-XXXXXXXX")"
trap 'rm -f -- "$PARTIAL"' EXIT
trap 'exit 1' HUP INT TERM

if ! docker compose -f "$COMPOSE_FILE" exec -T postgres \
      pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges -Fc > "$PARTIAL"; then
  echo "[$(date -Is)] FALHA no backup (pg_dump)." >&2
  exit 1
fi
if ! docker compose -f "$COMPOSE_FILE" exec -T postgres pg_restore --file=/dev/null < "$PARTIAL"; then
  echo "[$(date -Is)] FALHA na leitura do arquivo pelo pg_restore." >&2
  exit 1
fi
mv -- "$PARTIAL" "$OUT"

# Nomes diários antigos e novos, em ordem cronológica. Preserva dumps manuais.
export LC_ALL=C
shopt -s nullglob
daily=()
for archive in "$BACKUP_DIR"/g360-*.dump; do
  if [[ "$archive" != "$OUT" && "${archive##*/}" =~ ^g360-[0-9]{8}-[0-9]{6}(-[0-9]{9})?\.dump$ ]]; then
    daily+=("$archive")
  fi
done
excess=$((${#daily[@]} + 1 - KEEP))
if ((excess > 0)); then rm -f -- "${daily[@]:0:excess}"; fi

echo "[$(date -Is)] Backup OK: $OUT ($(du -h "$OUT" | cut -f1)). Mantidos os $KEEP mais recentes."

# --- Monitoramento de espaco (item 16: volume g360_pgdata e disco do backup) ---
WARN_PCT="${DISK_WARN_PCT:-85}"
DISK_USE="$(df -P "$BACKUP_DIR" 2>/dev/null | awk 'NR==2{gsub("%","",$5); print $5}')"
if [ -n "${DISK_USE:-}" ] && [ "$DISK_USE" -ge "$WARN_PCT" ]; then
  echo "[$(date -Is)] AVISO: disco do backup em ${DISK_USE}% (limite ${WARN_PCT}%). Libere espaco ou reduza KEEP." >&2
fi
if PG_SIZE="$(docker compose -f "$COMPOSE_FILE" exec -T postgres \
  psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc 'SELECT pg_size_pretty(pg_database_size(current_database()))' 2>/dev/null)"; then
  echo "[$(date -Is)] Tamanho do banco $POSTGRES_DB (volume g360_pgdata): $PG_SIZE."
fi

# --- Copia off-site (opcional): DigitalOcean Spaces / S3 ---
if [ "${OFFSITE_BACKUP:-0}" = "1" ]; then
  if command -v aws >/dev/null 2>&1 && [ -n "${S3_BUCKET:-}" ] && [ -n "${S3_ENDPOINT:-}" ]; then
    if aws s3 cp "$OUT" "s3://$S3_BUCKET/$(basename "$OUT")" --endpoint-url "$S3_ENDPOINT" --only-show-errors; then
      echo "[$(date -Is)] Off-site OK: s3://$S3_BUCKET/$(basename "$OUT")"
    else
      echo "[$(date -Is)] FALHA no envio off-site (backup local preservado)." >&2
      exit 1
    fi
  else
    echo "[$(date -Is)] FALHA: OFFSITE_BACKUP=1 exige aws-cli e S3_BUCKET/S3_ENDPOINT (backup local preservado)." >&2
    exit 1
  fi
fi
