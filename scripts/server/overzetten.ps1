# Zet apps van deze Windows-pc over naar de Linux-server (map ~/rrm-server, naast jongvandaag).
# Laden (PowerShell als administrator, op de pc waar de apps nu draaien):
#   [Net.ServicePointManager]::SecurityProtocol = 'Tls12'; irm https://raw.githubusercontent.com/RobertMakkink/jongvandaag/main/scripts/server/overzetten.ps1 | iex
# Daarna:
#   Zet-Over donerspot     app op de pc stoppen, gegevens en geheimen naar de server, daar aanzetten
#   Zet-Terug donerspot    als het op de server niet goed gaat: op de pc weer aan, op de server uit
# Apps: donerspot dirkgiveaways tv dcblacklist prijzenbot robertmakkink phillar
# Geheimen (.env) en gegevens gaan via SSH rechtstreeks naar de server, nooit via GitHub of de chat.

$global:RrmServer = 'root@5.222.57.171'
$global:RrmMap = '/root/rrm-server'

function global:RrmApps {
  $b = Join-Path $env:USERPROFILE 'Desktop'
  $db = Join-Path $env:USERPROFILE 'DB'
  @{
    'donerspot' = @{
      pm2 = @('donerspot'); taken = @('DonerSpot DB Backup'); env = "$b\ds\.env"
      kopie = @(
        @{ van = "$b\ds\prisma\dev.db"; naar = 'data/donerspot/dev.db' },
        @{ van = "$b\ds\backups"; naar = 'backups/donerspot/van-de-pc' }
      )
      dns = @('Cloudflare, domein rrmvisuals.nl: record "spot"')
    }
    'dirkgiveaways' = @{
      pm2 = @('dg-public-api'); taken = @('DirkGiveaways-PublicSite-Refresh'); env = "$b\DG\.env"
      kopie = @(
        @{ van = "$b\DG\public-site\data"; naar = 'data/dirkgiveaways/site'; inhoud = $true },
        @{ van = 'C:\inetpub\sites\dirkgiveaways-nl\data'; naar = 'data/dirkgiveaways/site'; inhoud = $true },
        @{ van = "$b\DG\public-site\server"; naar = 'data/dirkgiveaways/gegevens'; inhoud = $true; alleenMappen = $true }
      )
      dns = @('Cloudflare, domein dirkgiveaways.nl: records "dirkgiveaways.nl" (@) en "www"')
    }
    'tv' = @{
      pm2 = @('tv-beheer'); taken = @('TV-Bewaking'); env = $null
      kopie = @(
        @{ van = "$b\tv febo\beheer-app\data"; naar = 'data/tv/data' },
        @{ van = 'C:\inetpub\sites\tv-rrmvisuals'; naar = 'data/tv/site'; inhoud = $true }
      )
      dns = @('Cloudflare, domein rrmvisuals.nl: record "tv"')
    }
    'dcblacklist' = @{
      pm2 = @(); taken = @('DC Blacklist Bot'); env = "$db\.env"
      kopie = @(
        @{ van = "$db\data"; naar = 'data/dcblacklist/data' },
        @{ van = "$db\config"; naar = 'data/dcblacklist/config' }
      )
      dns = @('Cloudflare, domein dcblacklist.com: records "dcblacklist.com" (@) en "www"',
              'Cloudflare, domein rrmvisuals.nl: record "db" (de bot kan maar op een plek draaien)')
    }
    'prijzenbot' = @{
      pm2 = @(); taken = @('PrijzenBot'); env = "$b\30 min\.env"
      kopie = @('dm-extra.json', 'dm-links.json', 'dm-threads.json', 'pending-payments.json', 'newsletter.json',
                'newsletter-emails.json', 'last-giveaway.json', 'dm-attachments') | ForEach-Object { @{ van = "$b\30 min\$_"; naar = "data/prijzenbot/$_" } }
      dns = @()
    }
    'robertmakkink' = @{ pm2 = @(); taken = @(); env = $null; kopie = @(); dns = @('Strato, domein robertmakkink.nl: het A-record van robertmakkink.nl (www volgt vanzelf)') }
    'phillar' = @{ pm2 = @(); taken = @(); env = $null; kopie = @(); dns = @('Strato, domein phillar.nl: het A-record van phillar.nl (www volgt vanzelf)') }
  }
}

function global:RrmSsh([string]$opdracht) {
  & ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 $global:RrmServer $opdracht | Out-Host
  return ($LASTEXITCODE -eq 0)
}

function global:RrmVerbinding {
  if (-not (Get-Command ssh -ErrorAction SilentlyContinue)) {
    Write-Host 'SSH ontbreekt op deze pc. Installeer het met:  Add-WindowsCapability -Online -Name OpenSSH.Client~~~~0.0.1.0' -ForegroundColor Red
    return $false
  }
  $sleutel = Join-Path $env:USERPROFILE '.ssh\id_ed25519'
  if (-not (Test-Path $sleutel)) {
    New-Item -ItemType Directory -Force -Path (Split-Path $sleutel) | Out-Null
    & ssh-keygen -q -t ed25519 -f $sleutel -N '""' -C "pc-$env:COMPUTERNAME"
  }
  if (RrmSsh 'true') {
    if (RrmSsh "test -f $global:RrmMap/scripts/app.sh") { return $true }
    Write-Host "De server is bereikbaar, maar $global:RrmMap staat er nog niet. Doe eerst de installatie op de server (README van rrm-server)." -ForegroundColor Red
    return $false
  }
  $pub = (Get-Content "$sleutel.pub" -Raw).Trim()
  Write-Host ''
  Write-Host 'Deze pc mag nog niet bij de server. Geef hem eenmalig toegang:' -ForegroundColor Yellow
  Write-Host 'Voer dit uit op de computer waar "ssh jv" werkt (een regel):'
  Write-Host ''
  Write-Host "ssh jv `"echo '$pub' >> ~/.ssh/authorized_keys`"" -ForegroundColor Cyan
  Write-Host ''
  Write-Host 'Daarna hier opnieuw het commando dat je net gaf.'
  return $false
}

function global:RrmPm2([string]$actie, [string]$naam) {
  $pm2 = Get-Command pm2 -ErrorAction SilentlyContinue
  $exe = if ($pm2) { 'pm2' } else { Join-Path $env:APPDATA 'npm\pm2.cmd' }
  $oud = $env:PM2_HOME
  foreach ($h in @($env:PM2_HOME, (Join-Path $env:USERPROFILE '.pm2'), 'C:\ProgramData\pm2\home', 'C:\etc\.pm2')) {
    if (-not $h -or -not (Test-Path $h)) { continue }
    $env:PM2_HOME = $h
    $lijst = (& $exe jlist 2>$null) -join ''
    if ($lijst -match ('"name":"' + [regex]::Escape($naam) + '"')) {
      & $exe $actie $naam | Out-Null
      & $exe save | Out-Null
      $env:PM2_HOME = $oud
      Write-Host "  pm2 $actie $naam"
      return
    }
  }
  $env:PM2_HOME = $oud
  Write-Host "  pm2: $naam niet gevonden" -ForegroundColor Yellow
}

function global:RrmStop([string]$app, $def) {
  foreach ($t in $def.taken) {
    $taak = Get-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue
    if ($taak) { $taak | Disable-ScheduledTask | Out-Null; Write-Host "  taak uitgezet: $t" } else { Write-Host "  taak niet gevonden: $t" -ForegroundColor Yellow }
  }
  if ($app -eq 'dcblacklist') {
    # Netjes stoppen zoals de bot het zelf kent: bot.stop + herstart.verzoek (hij slaat eerst alles op)
    $d = Join-Path $env:USERPROFILE 'DB\data'
    Set-Content -Path (Join-Path $d 'bot.stop') -Value 'Verhuisd naar de server' -Encoding ASCII
    Set-Content -Path (Join-Path $d 'herstart.verzoek') -Value '' -Encoding ASCII
    for ($i = 0; $i -lt 30 -and (Test-Path (Join-Path $d 'bot.pid')); $i++) { Start-Sleep -Seconds 2 }
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*houd-draaiend*' -or $_.CommandLine -like '*\DB\src\index.js*' } |
      ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Write-Host '  DC Blacklist Bot gestopt'
  }
  if ($app -eq 'prijzenbot') {
    # run-forever.ps1 en alles wat die gestart heeft (de bot en de waakhond)
    Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*run-forever.ps1*' } | ForEach-Object {
      $w = $_.ProcessId
      Get-CimInstance Win32_Process -Filter "ParentProcessId=$w" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
      Stop-Process -Id $w -Force -ErrorAction SilentlyContinue
    }
    Write-Host '  PrijzenBot gestopt'
  }
  foreach ($p in $def.pm2) { RrmPm2 'stop' $p }
}

function global:RrmKopieer($item) {
  $doel = "$global:RrmMap/$($item.naar)"
  if (-not (Test-Path $item.van)) { Write-Host "  bestaat niet, overgeslagen: $($item.van)"; return $true }
  $ouder = $doel.Substring(0, $doel.LastIndexOf('/'))
  if ($item.inhoud) {
    if (-not (RrmSsh "mkdir -p '$doel'")) { return $false }
    foreach ($k in Get-ChildItem -LiteralPath $item.van -Force) {
      if ($item.alleenMappen -and -not $k.PSIsContainer) { continue }
      if ($k.PSIsContainer) { RrmSsh "rm -rf '$doel/$($k.Name)'" | Out-Null; & scp -r -q $k.FullName "$($global:RrmServer):$doel/$($k.Name)" }
      else { & scp -q $k.FullName "$($global:RrmServer):$doel/$($k.Name)" }
      if ($LASTEXITCODE -ne 0) { return $false }
    }
  } elseif ((Get-Item -LiteralPath $item.van).PSIsContainer) {
    if (-not (RrmSsh "mkdir -p '$ouder' && rm -rf '$doel'")) { return $false }
    & scp -r $item.van "$($global:RrmServer):$doel"
    if ($LASTEXITCODE -ne 0) { return $false }
  } else {
    if (-not (RrmSsh "mkdir -p '$ouder'")) { return $false }
    & scp -q $item.van "$($global:RrmServer):$doel"
    if ($LASTEXITCODE -ne 0) { return $false }
  }
  Write-Host "  $($item.van)  ->  $($item.naar)"
  return $true
}

function global:Zet-Over([string]$App) {
  $apps = RrmApps
  if (-not $apps.ContainsKey($App)) { Write-Host "Kies een app: $(($apps.Keys | Sort-Object) -join ', ')" -ForegroundColor Red; return }
  $def = $apps[$App]
  if (-not (RrmVerbinding)) { return }

  Write-Host ''
  Write-Host "Dit gaat er gebeuren met $App`:" -ForegroundColor Cyan
  if ($def.pm2 -or $def.taken) { Write-Host "  1. stoppen op deze pc (pm2: $($def.pm2 -join ', ')  taken: $($def.taken -join ', '))" }
  if ($def.env -or $def.kopie) { Write-Host '  2. geheimen en gegevens rechtstreeks naar de server kopieren' }
  Write-Host '  3. op de server aanzetten'
  if ($def.dns) { Write-Host '  4. jij zet de DNS om, het script controleert HTTPS' }
  if ((Read-Host 'Doorgaan? (j/n)') -ne 'j') { return }

  Write-Host '== Stoppen op de pc' -ForegroundColor Cyan
  RrmStop $App $def

  Write-Host '== Kopieren naar de server' -ForegroundColor Cyan
  $ok = $true
  if ($def.env) {
    if (Test-Path $def.env) {
      RrmSsh "mkdir -p $global:RrmMap/env" | Out-Null
      & scp -q $def.env "$($global:RrmServer):$global:RrmMap/env/$App.env"
      if ($LASTEXITCODE -ne 0) { $ok = $false } else { Write-Host "  $($def.env)  ->  env/$App.env" }
    } else { Write-Host "  geheimen niet gevonden: $($def.env)" -ForegroundColor Red; $ok = $false }
  }
  foreach ($item in $def.kopie) { if ($ok -and -not (RrmKopieer $item)) { $ok = $false } }
  if ($App -eq 'dcblacklist') { RrmSsh "cd $global:RrmMap/data/dcblacklist/data && rm -f bot.pid houd-draaiend.pid bot.stop herstart.verzoek" | Out-Null }
  if (-not $ok) {
    Write-Host "Kopieren mislukt. Er is op de server nog niets aangezet. App op de pc weer aan:  Zet-Terug $App" -ForegroundColor Red
    return
  }

  Write-Host '== Aanzetten op de server (de eerste keer bouwen kan een paar minuten duren)' -ForegroundColor Cyan
  if (-not (RrmSsh "cd $global:RrmMap && bash scripts/app.sh aan $App")) {
    Write-Host "Aanzetten op de server mislukt (zie hierboven). App op de pc weer aan:  Zet-Terug $App" -ForegroundColor Red
    return
  }

  if ($def.dns) {
    Write-Host ''
    Write-Host "== Zet nu de DNS om naar $($global:RrmServer.Split('@')[1])" -ForegroundColor Yellow
    foreach ($r in $def.dns) { Write-Host "  - $r" }
    Write-Host '  In Cloudflare: record bewerken, IPv4-adres 5.222.57.171, en Proxy status op "DNS only" (grijze wolk).'
    Write-Host '  De server regelt het slotje (HTTPS) dan zelf.'
    Read-Host 'Druk op Enter als de DNS is aangepast'
    RrmSsh "cd $global:RrmMap && bash scripts/app.sh https" | Out-Null
  }
  Write-Host ''
  Write-Host "$App draait nu op de server." -ForegroundColor Green
}

function global:Zet-Terug([string]$App) {
  $apps = RrmApps
  if (-not $apps.ContainsKey($App)) { Write-Host "Kies een app: $(($apps.Keys | Sort-Object) -join ', ')" -ForegroundColor Red; return }
  $def = $apps[$App]
  if (RrmVerbinding) { RrmSsh "cd $global:RrmMap && bash scripts/app.sh uit $App" | Out-Null }
  if ($App -eq 'dcblacklist') { Remove-Item (Join-Path $env:USERPROFILE 'DB\data\bot.stop') -Force -ErrorAction SilentlyContinue }
  foreach ($p in $def.pm2) { RrmPm2 'start' $p }
  foreach ($t in $def.taken) {
    $taak = Get-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue
    if ($taak) { $taak | Enable-ScheduledTask | Out-Null; Write-Host "  taak weer aan: $t" }
  }
  foreach ($t in @('DC Blacklist Bot', 'PrijzenBot')) {
    if ($def.taken -contains $t) { Start-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue }
  }
  Write-Host "$App draait weer op de pc. Zet de DNS ook terug naar 31.70.116.183 (en in Cloudflare weer de oranje wolk als die eerst aan stond)." -ForegroundColor Green
  Write-Host 'Let op: wat er in de tussentijd op de server is veranderd, staat niet op de pc.'
}

Write-Host 'Overzetten geladen. Gebruik:  Zet-Over <app>   of   Zet-Terug <app>' -ForegroundColor Green
Write-Host 'Apps: donerspot dirkgiveaways tv dcblacklist prijzenbot robertmakkink phillar'
