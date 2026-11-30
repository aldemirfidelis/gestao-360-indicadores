<#
.SYNOPSIS
  Release de uma tacada: verificacao -> commit -> push -> deploy na Droplet.
  Roda a PARTIR da sua maquina (Windows) e mostra todo o processo ao vivo.

  Diferenca para scripts/deploy.sh:
    - scripts/deploy.sh  roda DENTRO da Droplet (git pull + build docker + up).
    - scripts/release.ps1 (este) roda na SUA maquina: valida, commita, faz push
      e dispara o `make deploy` na Droplet via SSH.

.EXAMPLE
  # Apos selecionar as alteracoes com git add, verifica, commita e publica:
  .\scripts\release.ps1
.EXAMPLE
  .\scripts\release.ps1 -m "fix: ajuste no mapa"
.EXAMPLE
  # so re-deploy do que ja esta no main (sem commitar nada):
  .\scripts\release.ps1 -SkipCommit
.EXAMPLE
  # deploy + acompanhar os logs da API ao final:
  .\scripts\release.ps1 -Message "feat: x" -Logs
.EXAMPLE
  # rodar o build completo local antes do release:
  .\scripts\release.ps1 -Message "x" -FullBuild

.NOTES
  Pre-requisitos: pnpm, git e a chave SSH da Droplet ja configurados.
#>
param(
  [Alias('m')]
  [string]$Message,
  [switch]$FullBuild,
  [switch]$SkipVerify,
  [switch]$SkipCommit,
  [switch]$SkipDeploy,
  [switch]$Logs
)

$ErrorActionPreference = 'Stop'

# ============== CONFIG (ajuste se necessario) ==============
$Branch      = 'main'
$DropletHost = 'g360-vultr'
$RemoteDir   = '/opt/gestao-360-indicadores'
$ComposeFile = 'docker-compose.droplet.yml'
# ===========================================================

function Section($t) { Write-Host "`n========== $t ==========" -ForegroundColor Cyan }
function Ok($t)       { Write-Host "  [OK] $t" -ForegroundColor Green }
function Warn($t)     { Write-Host "  [!] $t"  -ForegroundColor Yellow }
function Die($t)      { Write-Host "  [ERRO] $t" -ForegroundColor Red; exit 1 }

# Sempre rodar a partir da raiz do repositorio (este script fica em /scripts)
Set-Location (Split-Path $PSScriptRoot -Parent)
Write-Host "Repositorio: $(Get-Location)" -ForegroundColor DarkGray
$cur = (git rev-parse --abbrev-ref HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or $cur -eq 'HEAD') { Die "branch local invalida" }
if (-not $SkipDeploy -and $cur -ne $Branch) { Die "o deploy exige a branch $Branch; branch atual: $cur" }

# ---------- 1/4  Verificacao ----------
if (-not $SkipVerify) {
  if ($FullBuild) {
    Section "1/4  Build completo (pnpm build)"
    pnpm build
    if ($LASTEXITCODE -ne 0) { Die "build falhou" }
  } else {
    Section "1/4  Verificacao (type-check API + Web)"
    Write-Host "-> API..." -ForegroundColor DarkGray
    pnpm -C apps/api exec tsc --noEmit -p tsconfig.json
    if ($LASTEXITCODE -ne 0) { Die "type-check da API falhou" }
    Write-Host "-> Web..." -ForegroundColor DarkGray
    pnpm -C apps/web exec tsc --noEmit
    if ($LASTEXITCODE -ne 0) { Die "type-check do Web falhou" }
  }
  Ok "verificacao passou"
} else {
  Section "1/4  Verificacao"
  Warn "pulada (-SkipVerify)"
}

# ---------- 2/4  Commit ----------
if (-not $SkipCommit) {
  Section "2/4  Commit"
  git diff --cached --quiet
  $stagedStatus = $LASTEXITCODE
  if ($stagedStatus -eq 0) {
    if (git status --porcelain) { Die "selecione os arquivos com git add ou use -SkipCommit para publicar apenas commits existentes" }
    Warn "nada para commitar"
  } elseif ($stagedStatus -ne 1) {
    Die "nao foi possivel conferir o indice do Git"
  } else {
    Write-Host "Alteracoes selecionadas para o commit:" -ForegroundColor DarkGray
    git diff --cached --stat
    if ([string]::IsNullOrWhiteSpace($Message)) {
      $Message = Read-Host "`nMensagem do commit"
      if ([string]::IsNullOrWhiteSpace($Message)) { Die "mensagem de commit vazia" }
    }
    git commit -m $Message
    if ($LASTEXITCODE -ne 0) { Die "commit falhou" }
    Ok "commit criado"
  }
} else {
  Section "2/4  Commit"
  Warn "pulado (-SkipCommit)"
}

# ---------- 3/4  Push ----------
Section "3/4  Push (origin/$cur)"
git push origin $cur
if ($LASTEXITCODE -ne 0) { Die "push falhou" }
Ok "push concluido"

# ---------- 4/4  Deploy na Droplet ----------
if (-not $SkipDeploy) {
  Section "4/4  Deploy na Droplet ($DropletHost)"
  Write-Host "Disparando 'make deploy' DESACOPLADO da SSH (sobrevive a quedas de conexao no build)...`n" -ForegroundColor DarkGray
  $sshArgs = @('-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=30', '-o', 'ConnectTimeout=20', '-o', 'StrictHostKeyChecking=yes', $DropletHost)
  $runDir = '/tmp/g360-release-' + [guid]::NewGuid().ToString('N')
  # O processo sobrevive a queda da conexao. Publica o codigo de saida por
  # rename, para o monitor nunca ler um arquivo ainda vazio.
  $run = "flock -n .git/g360-release.lock make deploy; echo `$? > $runDir/status.tmp && mv $runDir/status.tmp $runDir/status"
  ssh @sshArgs "cd $RemoteDir && umask 077 && mkdir $runDir && { setsid sh -c '$run' >$runDir/deploy.log 2>&1 </dev/null & }"
  if ($LASTEXITCODE -ne 0) { Die "nao consegui iniciar o deploy na Droplet" }

  Write-Host "Acompanhando $runDir/deploy.log ..." -ForegroundColor DarkGray
  $deployExit = $null
  for ($i = 0; $i -lt 75; $i++) {
    Start-Sleep -Seconds 12
    $status = ssh @sshArgs "if test -f $runDir/status; then cat $runDir/status; else echo RUNNING; fi"
    if ($LASTEXITCODE -ne 0) { continue }
    if ($status -match '^[0-9]+$') { $deployExit = [int]$status; break }
    ssh @sshArgs "tail -n 1 $runDir/deploy.log"
  }
  if ($null -eq $deployExit) { Die "tempo de acompanhamento esgotado. Consulte $runDir/status e $runDir/deploy.log no servidor." }
  if ($deployExit -ne 0) {
    ssh @sshArgs "tail -n 30 $runDir/deploy.log"
    Die "deploy terminou com codigo $deployExit. Log em $runDir/deploy.log."
  }
  ssh @sshArgs "cd $RemoteDir && docker compose -f $ComposeFile ps --format '{{.Name}} {{.Status}}'"
  if ($LASTEXITCODE -ne 0) { Die "deploy terminou, mas a consulta dos containers falhou. Log em $runDir/deploy.log." }
  Ok "deploy concluido"

  if ($Logs) {
    Section "Logs da API (Ctrl+C para sair)"
    ssh @sshArgs "cd $RemoteDir && docker compose -f $ComposeFile logs -f --tail=50 api"
  } else {
    Write-Host "`nVer logs da API:" -ForegroundColor DarkGray
    Write-Host "  ssh $DropletHost `"cd $RemoteDir && docker compose -f $ComposeFile logs -f api`"" -ForegroundColor DarkGray
  }
} else {
  Section "4/4  Deploy"
  Warn "pulado (-SkipDeploy)"
}

Write-Host "`n========== Release finalizado ==========" -ForegroundColor Green
