# Overzicht van de pm2-apps op een Windows-pc (met IIS ervoor), voor de verhuizing naar de Linux-server.
# Draaien (PowerShell als administrator):
#   irm https://raw.githubusercontent.com/RobertMakkink/jongvandaag/main/scripts/server/inventaris.ps1 | iex
# Toont GEEN wachtwoorden of sleutels: van .env-bestanden alleen de namen, en alles wat op een geheim lijkt wordt ***.
# Het resultaat staat ook in inventaris.txt op het bureaublad.
& {
  $ErrorActionPreference = 'SilentlyContinue'
  $uit = Join-Path ([Environment]::GetFolderPath('Desktop')) 'inventaris.txt'
  $regels = New-Object System.Collections.Generic.List[string]

  function Mask([string]$s) {
    if (-not $s) { return $s }
    $s = $s -replace '(?i)((password|passwd|pwd|secret|token|apikey|api_key|access_key)\s*[=:]\s*)[^\s;"&]+', '$1***'
    $s = $s -replace '(?i)(--?(password|token|secret|key)[= ])\S+', '$1***'
    $s = $s -replace '://([^:/@\s]+):([^@\s]+)@', '://$1:***@'
    return $s
  }
  function W([string]$s) { $regels.Add((Mask $s)) }

  # Poorten per proces (ook van kindprocessen, bv. npm start -> node)
  $poorten = @{}
  foreach ($c in (Get-NetTCPConnection -State Listen)) {
    $k = [int]$c.OwningProcess
    if (-not $poorten[$k]) { $poorten[$k] = @() }
    if ($poorten[$k] -notcontains $c.LocalPort) { $poorten[$k] += $c.LocalPort }
  }
  function PoortenVan([int]$procId) {
    $r = @()
    if ($poorten[$procId]) { $r += $poorten[$procId] }
    foreach ($kind in (Get-CimInstance Win32_Process -Filter "ParentProcessId=$procId")) { $r += PoortenVan $kind.ProcessId }
    return $r | Sort-Object -Unique
  }

  # IIS: welk domein stuurt door naar welke poort
  Import-Module WebAdministration
  $domeinVoorPoort = @{}
  $iisRegels = @()
  foreach ($s in (Get-Website | Sort-Object Name)) {
    $pad = [Environment]::ExpandEnvironmentVariables($s.physicalPath)
    $hosts = ($s.bindings.Collection | ForEach-Object { ($_.bindingInformation -split ':')[-1] } | Where-Object { $_ } | Sort-Object -Unique) -join ', '
    $doel = ''
    $wc = Join-Path $pad 'web.config'
    if (Test-Path $wc) {
      $x = Get-Content $wc -Raw
      foreach ($m in [regex]::Matches($x, 'url="https?://(127\.0\.0\.1|localhost):(\d+)')) {
        $p = [int]$m.Groups[2].Value
        $doel = "poort $p"
        $domeinVoorPoort[$p] = ($(if ($domeinVoorPoort[$p]) { $domeinVoorPoort[$p] + ', ' } else { '' }) + $hosts)
      }
    }
    if (-not $doel) {
      $n = Get-ChildItem $pad -Recurse -File -Force | Measure-Object -Property Length -Sum
      $doel = 'eigen bestanden: {0} stuks, {1:N1} MB' -f $n.Count, ($n.Sum / 1MB)
    }
    $iisRegels += "$($s.name) | $($s.state) | $hosts | $doel"
  }

  # ---------- 1. pm2-apps ----------
  # Node leest de pm2-lijst uit: die kan dubbele namen (Path/PATH) bevatten waar Windows PowerShell op vastloopt.
  W '=== pm2-apps ==='
  $js = @'
const { execSync } = require('child_process');
const fs = require('fs');
const homes = [process.env.PM2_HOME, require('os').homedir() + '\\.pm2', 'C:\\ProgramData\\pm2\\home', 'C:\\etc\\.pm2'].filter(Boolean);
let apps = [], used = '';
for (const h of [...new Set(homes)]) {
  if (!fs.existsSync(h)) continue;
  let out = '';
  try { out = execSync('pm2 jlist', { env: { ...process.env, PM2_HOME: h }, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch { continue; }
  const line = out.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('[{') || l === '[]').pop() || '[]';
  const a = JSON.parse(line);
  if (a.length) { apps = a; used = h; break; }
}
console.log(JSON.stringify({ home: used, apps: apps.map((p) => ({ name: p.name, pid: p.pid, status: p.pm2_env.status, cwd: p.pm2_env.pm_cwd, script: p.pm2_env.pm_exec_path, args: [].concat(p.pm2_env.args || []).join(' '), interp: p.pm2_env.exec_interpreter, cron: p.pm2_env.cron_restart || '', mem: (p.monit || {}).memory || 0 })) }));
'@
  $jsPad = Join-Path $env:TEMP 'pm2-lijst.js'
  Set-Content -Path $jsPad -Value $js -Encoding ASCII
  $res = (node $jsPad) -join '' | ConvertFrom-Json
  Remove-Item $jsPad
  $lijst = @()
  if ($res) { $lijst = $res.apps }
  if (-not (Get-Command node)) { W 'node niet gevonden' }
  if (-not $lijst) { W 'Geen apps gevonden in pm2.' } else { W "pm2-map: $($res.home)" }
  foreach ($q in $lijst) {
    $cwd = $q.cwd
    $poortenApp = @()
    if ($q.pid) { $poortenApp = PoortenVan ([int]$q.pid) }
    W ''
    W "--- $($q.name)  [$($q.status)]"
    W "    map: $cwd"
    W ('    start: {0} {1} {2}' -f $q.interp, $q.script, $q.args)
    if ($q.cron) { W "    herstart volgens schema: $($q.cron)" }
    W ('    geheugen: {0:N0} MB' -f ($q.mem / 1MB))
    foreach ($p in $poortenApp) {
      $dom = $domeinVoorPoort[[int]$p]
      if ($dom) { W "    poort $p  <- $dom" } else { W "    poort $p  (geen domein in IIS)" }
    }
    if (-not $poortenApp) { W '    luistert niet op een poort (achtergrondprogramma, bot of taak)' }
    if (-not $cwd -or -not (Test-Path $cwd)) { continue }
    $pj = Join-Path $cwd 'package.json'
    if (Test-Path $pj) {
      $j = Get-Content $pj -Raw | ConvertFrom-Json
      $deps = @()
      if ($j.dependencies) { $deps = $j.dependencies.PSObject.Properties.Name }
      W ('    package.json: {0} | start-script: {1} | build-script: {2}' -f $j.name, $j.scripts.start, $j.scripts.build)
      W ('    pakketten: ' + ($deps -join ', '))
    }
    foreach ($f in 'requirements.txt', 'composer.json', 'Dockerfile') { if (Test-Path (Join-Path $cwd $f)) { W "    heeft $f" } }
    $schema = Get-ChildItem $cwd -Recurse -Depth 2 -Filter schema.prisma | Where-Object { $_.FullName -notmatch 'node_modules' } | Select-Object -First 1
    if ($schema) {
      $prov = Select-String -Path $schema.FullName -Pattern 'provider\s*=\s*"(\w+)"' | ForEach-Object { $_.Matches[0].Groups[1].Value }
      W ('    prisma: ' + ($prov -join ', '))
    }
    foreach ($ef in '.env', '.env.local', '.env.production') {
      $envPad = Join-Path $cwd $ef
      if (Test-Path $envPad) {
        $namen = Get-Content $envPad | Where-Object { $_ -match '^\s*[A-Za-z_][A-Za-z0-9_]*\s*=' } | ForEach-Object { ($_ -split '=')[0].Trim() }
        W ("    $ef (alleen namen): " + ($namen -join ', '))
      }
    }
    Get-ChildItem $cwd -Recurse -Depth 3 -File -Include *.db, *.sqlite, *.sqlite3 |
      Where-Object { $_.FullName -notmatch 'node_modules|\\backups?\\' } | Select-Object -First 5 |
      ForEach-Object { W ('    databasebestand: {0} ({1:N1} MB)' -f $_.FullName, ($_.Length / 1MB)) }
    $code = Get-ChildItem $cwd -Recurse -File -Force | Where-Object { $_.FullName -notmatch '\\node_modules\\|\\\.next\\|\\\.git\\' } | Measure-Object -Property Length -Sum
    W ('    grootte zonder node_modules: {0:N1} MB' -f ($code.Sum / 1MB))
    if (Test-Path (Join-Path $cwd '.git')) { W ('    git: ' + ((git -C $cwd remote get-url origin) -join ' ')) } else { W '    git: nee' }
  }

  # ---------- 2. IIS ----------
  W ''
  W '=== IIS-sites (naam | status | domeinen | waarheen) ==='
  foreach ($r in $iisRegels) { W $r }

  # ---------- 3. Geplande taken (bv. back-ups) ----------
  W ''
  W '=== Geplande taken (naam | status | volgende keer | wat) ==='
  foreach ($t in (Get-ScheduledTask | Where-Object { $_.TaskPath -notlike '\Microsoft\*' })) {
    $info = Get-ScheduledTaskInfo -TaskName $t.TaskName -TaskPath $t.TaskPath
    $a = ($t.Actions | ForEach-Object { "$($_.Execute) $($_.Arguments) (in $($_.WorkingDirectory))" }) -join '; '
    W ('{0}{1} | {2} | {3} | {4}' -f $t.TaskPath, $t.TaskName, $t.State, $info.NextRunTime, $a)
  }

  $regels | Set-Content -Path $uit -Encoding UTF8
  $regels
  Write-Host ''
  Write-Host "Klaar. Opgeslagen in $uit" -ForegroundColor Green
}
