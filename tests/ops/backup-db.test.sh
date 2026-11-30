#!/usr/bin/env bash
# Testa a política de backup sem acessar Docker, banco ou armazenamento remoto.
set -euo pipefail
base="$(cd "${TMPDIR:-/tmp}" && pwd -P)"
fixture="$(mktemp -d "$base/g360-backup-test.XXXXXXXX")"
[[ "${fixture%/*}" == "$base" && "${fixture##*/}" == g360-backup-test.* ]]
trap 'rm -rf -- "$fixture"' EXIT
mkdir -p "$fixture/scripts" "$fixture/backup com espaços"
cp "$(dirname "$0")/../../scripts/backup-db.sh" "$fixture/scripts/"
export BACKUP_DIR="$fixture/backup com espaços"
export KEEP=2
export result="$fixture/result"
script="$fixture/scripts/backup-db.sh"

docker() {
  case "$7" in
    pg_dump)
      printf '%s' "${DUMP_CONTENT:-dados}"
      [[ "${DUMP_STATUS:-ok}" == ok ]]
      ;;
    pg_restore)
      [[ "$8" == --file=/dev/null && "$(cat)" == dados ]]
      ;;
    psql) return 1 ;; # Métrica indisponível, backup ainda precisa sair.
    *) return 1 ;;
  esac
}
aws() {
  [[ "$1" == s3 && "$2" == cp && -s "$3" && "$4" == s3://teste/* ]]
}
export -f docker aws
if ! command -v flock >/dev/null; then
  # Git Bash não inclui util-linux.
  flock() { [[ "$1" == -n && "$2" == 9 ]]; }
  export -f flock
fi
fails() {
  if "$@" > "$result" 2>&1; then
    echo "Esperava falha: $*" >&2
    exit 1
  fi
}

old="$BACKUP_DIR/g360-20260101-030000.dump"
recent="$BACKUP_DIR/g360-20260102-030000.dump"
manual="$BACKUP_DIR/g360-manual.dump"
touch "$old" "$recent" "$manual"
fails env KEEP=0 bash "$script"
fails env DUMP_STATUS=erro bash "$script"
fails env DUMP_CONTENT=incompleto bash "$script"
[[ -f "$old" && -f "$recent" && -f "$manual" ]]
[[ -z "$(find "$BACKUP_DIR" -name '.g360-*' -print)" ]]

bash "$script" > "$result"
[[ ! -e "$old" && -f "$recent" && -f "$manual" ]]
shopt -s nullglob
created=("$BACKUP_DIR"/g360-????????-??????-?????????.dump)
[[ "${#created[@]}" == 1 && "$(cat "${created[0]}")" == dados ]]
if [[ "$(uname -s)" == Linux ]]; then
  [[ "$(stat -c '%a' "${created[0]}")" == 600 ]]
  # Outra execução no mesmo diretório deve ser rejeitada antes de criar um dump.
  (
    flock -n 8
    fails bash "$script"
  ) 8>"$BACKUP_DIR/.backup.lock"
fi

printf 'OFFSITE_BACKUP="1"\r\n' > "$fixture/.env"
fails bash "$script"
printf 'S3_BUCKET=teste\nS3_ENDPOINT=https://exemplo.invalid\n' >> "$fixture/.env"
aws() { return 1; }
export -f aws
fails bash "$script"
archives=("$BACKUP_DIR"/g360-????????-??????-?????????.dump)
[[ "${#archives[@]}" == 2 && -f "$manual" ]]
aws() { [[ "$1" == s3 && "$2" == cp && -s "$3" && "$4" == s3://teste/* ]]; }
export -f aws
bash "$script" > "$result"
grep -q 'Off-site OK' "$result"
echo 'Backup: retenção, arquivo parcial, validação, monitoramento e cópia off-site aprovados.'
