# Zet de gekozen apps van de Windows-pc in de prive GitHub-repo rrm-server, zodat ze naar de Linux-server kunnen.
# Alleen code: GEEN .env-bestanden, databases, back-ups, logs, data- of upload-mappen (die gaan later rechtstreeks naar de server).
# Draaien (PowerShell als administrator), nadat je op GitHub een lege prive-repo "rrm-server" hebt gemaakt:
#   irm https://raw.githubusercontent.com/RobertMakkink/jongvandaag/main/scripts/server/export.ps1 | iex
& {
  $ErrorActionPreference = 'Continue'
  $repo = 'https://github.com/RobertMakkink/rrm-server.git'
  $doel = 'C:\rrm-server'
  $bureau = Join-Path $env:USERPROFILE 'Desktop'
  if (-not (Test-Path $bureau)) { $bureau = [Environment]::GetFolderPath('Desktop') }
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Write-Host 'Git is niet geinstalleerd. Installeer het met:  winget install --id Git.Git -e  en open daarna een nieuw PowerShell-venster.' -ForegroundColor Red
    return
  }
  $apps = [ordered]@{
    'donerspot'           = @{ bron = "$bureau\ds"; skip = @() }
    'dirkgiveaways'       = @{ bron = "$bureau\DG\public-site"; skip = @() }
    'tv-beheer'           = @{ bron = "$bureau\tv febo\beheer-app"; skip = @() }
    'dcblacklist'         = @{ bron = "$env:USERPROFILE\DB"; skip = @() }
    'prijzenbot'          = @{ bron = "$bureau\30 min"; skip = @('schulden-app') }
    'sites\robertmakkink' = @{ bron = 'C:\inetpub\sites\portfolio-rrmvisuals'; skip = @() }
    'sites\phillar'       = @{ bron = 'C:\inetpub\sites\arma-rrmvisuals'; skip = @() }
  }
  # Overal overslaan (op naam), en alleen bovenin een app (want src\data kan gewoon code zijn)
  $overal = @('node_modules', '.next', '.git', '.claude', '.cache', '.turbo')
  $bovenin = @('data', 'uploads', 'backups', 'backup', 'logs')
  $bestanden = @('.env', '.env.*', '*.db', '*.db-journal', '*.db-wal', '*.db-shm', '*.sqlite', '*.sqlite3', '*.log', '*.pem', '*.key', '*.pfx')
  $maxGrootte = 50MB

  New-Item -ItemType Directory -Force -Path $doel | Out-Null
  $achter = New-Object System.Collections.Generic.List[string]

  foreach ($naam in $apps.Keys) {
    $bron = $apps[$naam].bron
    $naar = Join-Path $doel $naam
    if (-not (Test-Path $bron)) { Write-Host "NIET GEVONDEN: $bron" -ForegroundColor Red; continue }
    $xd = @() + $overal + ($bovenin | ForEach-Object { Join-Path $bron $_ }) + ($apps[$naam].skip | ForEach-Object { Join-Path $bron $_ })
    $null = robocopy $bron $naar /MIR /R:1 /W:1 /NFL /NDL /NJH /NJS /NP /MAX:$maxGrootte /XD $xd /XF $bestanden
    if ($LASTEXITCODE -ge 8) { Write-Host "FOUT bij kopieren van $bron (robocopy $LASTEXITCODE)" -ForegroundColor Red; return }
    # Voorbeeld-instellingen mogen wel mee (daar staan geen geheimen in)
    Get-ChildItem $bron -Recurse -Force -Filter '.env.example' | Where-Object { $_.FullName -notmatch '\\node_modules\\' } | ForEach-Object {
      $rel = $_.FullName.Substring($bron.Length).TrimStart('\')
      $dst = Join-Path $naar $rel
      New-Item -ItemType Directory -Force -Path (Split-Path $dst) | Out-Null
      Copy-Item $_.FullName $dst -Force
    }
    $mb = (Get-ChildItem $naar -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum / 1MB
    Write-Host ('{0,-22} {1,8:N1} MB  <- {2}' -f $naam, $mb, $bron)

    # Wat er NIET mee gaat (die zetten we later rechtstreeks over)
    foreach ($b in $bovenin) {
      $p = Join-Path $bron $b
      if (Test-Path $p) { $achter.Add(('{0}\{1}\  ({2:N1} MB)' -f $naam, $b, ((Get-ChildItem $p -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum / 1MB))) }
    }
    Get-ChildItem $bron -Recurse -File -Force -Include $bestanden -ErrorAction SilentlyContinue |
      Where-Object { $_.FullName -notmatch '\\(node_modules|\.next|\.git)\\' -and $_.Name -ne '.env.example' } |
      Where-Object { $rel = $_.FullName.Substring($bron.Length).TrimStart('\'); -not ($bovenin | Where-Object { $rel -like "$_\*" }) } |
      ForEach-Object { $achter.Add(('{0}\{1}  ({2:N1} MB)' -f $naam, $_.FullName.Substring($bron.Length).TrimStart('\'), ($_.Length / 1MB))) }
    Get-ChildItem $bron -Recurse -File -Force -ErrorAction SilentlyContinue | Where-Object { $_.Length -gt $maxGrootte -and $_.FullName -notmatch '\\(node_modules|\.next|\.git)\\' } |
      ForEach-Object { $achter.Add(('{0}\{1}  ({2:N0} MB, te groot voor GitHub)' -f $naam, $_.FullName.Substring($bron.Length).TrimStart('\'), ($_.Length / 1MB))) }
  }

  # .gitignore, zodat er later ook nooit per ongeluk geheimen of databases in komen
  @'
node_modules/
.next/
.claude/
.env
.env.*
!.env.example
*.db
*.db-journal
*.db-wal
*.db-shm
*.sqlite
*.sqlite3
*.log
*.pem
*.key
*.pfx
'@ | Set-Content -Path (Join-Path $doel '.gitignore') -Encoding ASCII

  # Controle: staan er sleutels in de code zelf?
  $patronen = @(
    'sk_live_[0-9A-Za-z]{10,}', 'rk_live_[0-9A-Za-z]{10,}', 'whsec_[0-9A-Za-z]{20,}',
    '[MNO][A-Za-z\d_-]{23,27}\.[A-Za-z\d_-]{6}\.[A-Za-z\d_-]{27,}',
    'gh[pousr]_[A-Za-z0-9]{30,}', 'xox[abposr]-[A-Za-z0-9-]{10,}', 'AKIA[0-9A-Z]{16}', 'AIza[0-9A-Za-z_-]{35}',
    '-----BEGIN [A-Z ]*PRIVATE KEY-----'
  )
  $tekst = @(Get-ChildItem $doel -Recurse -File -Force -ErrorAction SilentlyContinue -Include *.js, *.mjs, *.cjs, *.ts, *.tsx, *.jsx, *.json, *.ps1, *.cmd, *.bat, *.html, *.txt, *.md, *.yml, *.yaml, *.ini, *.config, *.env.example |
    Where-Object { $_.FullName -notmatch '\\\.git\\' -and $_.Name -notmatch 'lock' })
  $gevonden = @()
  if ($tekst.Count) { foreach ($pat in $patronen) {
    $gevonden += Select-String -Path ($tekst | ForEach-Object { $_.FullName }) -Pattern $pat -CaseSensitive
  } }
  if ($gevonden) {
    Write-Host ''
    Write-Host 'GESTOPT: er lijken sleutels in de code zelf te staan. Er is NIETS naar GitHub gestuurd.' -ForegroundColor Red
    $gevonden | Sort-Object Path, LineNumber -Unique | ForEach-Object { Write-Host ('  {0} regel {1}' -f $_.Path.Substring($doel.Length + 1), $_.LineNumber) }
    Write-Host 'Plak deze lijst in de chat (alleen bestandsnaam en regelnummer, niet de sleutel zelf).'
    return
  }

  Write-Host ''
  Write-Host 'Blijft op deze pc (gaat later rechtstreeks naar de server):' -ForegroundColor Yellow
  if ($achter.Count) { $achter | ForEach-Object { Write-Host "  $_" } } else { Write-Host '  niets' }

  # Naar GitHub
  Set-Location $doel
  if (-not (Test-Path (Join-Path $doel '.git'))) {
    git init | Out-Null
    git symbolic-ref HEAD refs/heads/main
    git remote add origin $repo
  }
  if (-not (git config user.name)) { git config user.name 'Robert Makkink' }
  if (-not (git config user.email)) { git config user.email 'RobertMakkink@users.noreply.github.com' }
  git add -A
  git commit -q -m 'Apps van de Windows-pc' | Out-Null
  Write-Host ''
  Write-Host 'Versturen naar GitHub (log in als daarom gevraagd wordt)...' -ForegroundColor Cyan
  git push -u origin main
  if ($LASTEXITCODE -eq 0) { Write-Host 'Klaar: de code staat op https://github.com/RobertMakkink/rrm-server' -ForegroundColor Green }
  else { Write-Host 'Versturen naar GitHub lukte niet. Bestaat de prive-repo rrm-server al op GitHub? Plak de foutmelding in de chat.' -ForegroundColor Red }
}
