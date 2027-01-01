# Run in a new pwsh process from the repository root after building the CLI.
param([Parameter(Mandatory)][string]$PgBin,[string]$Postgrest)
$fixture=Join-Path ([IO.Path]::GetTempPath()) ("driftmap-pg-"+[Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory $fixture -ErrorAction Stop|Out-Null
if(Get-NetTCPConnection -State Listen -LocalPort 41787 -ErrorAction SilentlyContinue){throw "Test port in use"}
$ErrorActionPreference="Stop"
$pg=(Resolve-Path -LiteralPath $PgBin).Path
$env:PATH="$pg;$env:PATH"
$env:PGPASSWORD=[guid]::NewGuid().ToString("N")
$env:PGPORT="41787";$env:PGUSER='postgres';$env:PGHOST="127.0.0.1";$env:PGDATABASE="postgres"
$env:PGSERVICE=$null;$env:PGHOSTADDR=$null;$env:PGOPTIONS=$null
$root="$fixture/pg-$([guid]::NewGuid().ToString('N'))"
$env:PGPASSWORD|Set-Content "$root.pw"
try {& "$pg/initdb.exe" -D $root -U postgres --auth=scram-sha-256 --no-sync --locale=C -E UTF8 --pwfile="$root.pw" *> "$root.init"} finally {Remove-Item -LiteralPath "$root.pw"}
if($LASTEXITCODE){throw "init failed"}
& "$pg/pg_ctl.exe" -D $root -l "$root.log" -o "-h 127.0.0.1 -p 41787" -w start
if($LASTEXITCODE){throw "start failed"}
try{
$env:DRIFTMAP_LOCAL_PASSWORD=[guid]::NewGuid().ToString("N")
$env:DRIFTMAP_LOCAL_PORT="41787";$env:DRIFTMAP_LOCAL_ROLE="reader";$env:DRIFTMAP_LOCAL_DB="postgres"
"CREATE ROLE reader LOGIN PASSWORD '$env:DRIFTMAP_LOCAL_PASSWORD'; GRANT USAGE ON SCHEMA public TO reader;" |psql -X -v ON_ERROR_STOP=1 *> "$root.role"
if($LASTEXITCODE){throw "role failed"}
@'
CREATE SCHEMA restricted;
CREATE TABLE restricted.hidden (id int);
CREATE TABLE public.accounts (id int PRIMARY KEY);
CREATE TABLE public.orders (id integer PRIMARY KEY, account integer REFERENCES accounts(id),amount integer CHECK(amount>0),currency text NOT NULL DEFAULT 'SECRET_FIXTURE');
CREATE VIEW public.invoice AS SELECT id, amount FROM orders;
CREATE INDEX account_index ON orders(account);
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
'@|psql -X -v ON_ERROR_STOP=1
if($LASTEXITCODE){throw "fixture failed"}
function Read-Catalog([string]$name){
 $s=node packages/driftmap/dist/cli.js connectors snapshot supabase public --exposed
 if($LASTEXITCODE -or $s -match 'SECRET_FIXTURE|hidden'){throw "snapshot failed"}
 $s|Set-Content "$fixture/$name.json" -Encoding utf8
}
Read-Catalog before
if($Postgrest){
 "CREATE ROLE restguest NOLOGIN; GRANT USAGE ON SCHEMA public TO restguest; GRANT SELECT ON public.orders TO restguest; CREATE ROLE restauth NOINHERIT LOGIN PASSWORD '$env:DRIFTMAP_LOCAL_PASSWORD'; GRANT restguest TO restauth;" |psql -X -v ON_ERROR_STOP=1 *> "$root.rest"
 if($LASTEXITCODE){throw 'role setup failed'}
 function Read-Api([string]$stage){
  $env:PGRST_DB_URI="postgres://restauth:$($env:DRIFTMAP_LOCAL_PASSWORD)@127.0.0.1:41787/postgres"
  $env:PGRST_DB_ANON_ROLE="restguest";$env:PGRST_DB_SCHEMAS="public"
  $env:PGRST_SERVER_HOST="127.0.0.1";$env:PGRST_SERVER_PORT="41957"
  if(Get-NetTCPConnection -State Listen -LocalPort 41957 -ErrorAction SilentlyContinue){throw 'Port busy'}
  $svc=Start-Process -WindowStyle Hidden -FilePath $Postgrest -PassThru -RedirectStandardError "$root.resterr" -RedirectStandardOutput "$root.restout"
  try{
   $env:PGRST_DB_URI=$null
   $env:DRIFTMAP_LOCAL_PORT="41957"
   for($i=0;$i -lt 20;$i++){
    if($svc.HasExited){throw 'PostgREST stopped'}
    curl.exe -fs http://127.0.0.1:41957/ -o "$root.discovery"
    if(!$LASTEXITCODE){break}
    Start-Sleep -Milliseconds 350
   }
   $res=node packages/driftmap/dist/cli.js connectors snapshot postgrest public
   if($LASTEXITCODE -or $res -notmatch '/orders' -or $res -match 'SECRET_FIXTURE|/accounts|/hidden'){throw 'discovery failure'}
   $res|Set-Content "$fixture/$stage-rest.json" -Encoding utf8
  }finally{$env:DRIFTMAP_LOCAL_PORT="41787";if(!$svc.HasExited){Stop-Process -InputObject $svc}}
 }
 Read-Api before
}
node packages/driftmap/dist/cli.js connectors snapshot postgres restricted
if($LASTEXITCODE -ne 2){throw "scope failure"}
node packages/driftmap/dist/cli.js connectors snapshot postgres public > "$fixture/postgres.json"
if($LASTEXITCODE){throw "postgres failure"}
"ALTER TABLE orders DROP COLUMN currency, ADD COLUMN status text NOT NULL, ADD COLUMN tracking text;" |psql -X -v ON_ERROR_STOP=1
if($LASTEXITCODE){throw "fixture change failed"}
Read-Catalog after
if($Postgrest){
 Read-Api after
 $diff=node packages/driftmap/dist/cli.js connectors api supabase "$fixture/before-rest.json" "$fixture/after-rest.json"
 if($LASTEXITCODE -ne 1 -or $diff -notmatch 'currency'){throw 'PostgREST diff failed'}
 "PostgREST discovery and API comparison passed"
}
'[{"relation":"orders","column":"currency","apiPointer":"/money/currency"}]'|Set-Content "$fixture/map.json"
$r=node packages/driftmap/dist/cli.js connectors schema "$fixture/before.json" "$fixture/after.json" breaking "$fixture/map.json"
if($LASTEXITCODE -ne 1 -or $r -notmatch '/money/currency'){throw 'gate failed'}
$obj=$r|ConvertFrom-Json
if($obj.summary.breaking -ne 2 -or $obj.summary.safe -ne 1){throw 'mismatch'}
$obj.summary
$s=Get-Content "$fixture/before.json"|ConvertFrom-Json
if($s.relations.Count -ne 3 -or $s.relations[2].constraints.Count -ne 3 -or !$s.relations[2].rls -or !$s.relations[1].dependsOn -or $s.relations[2].indexes.Count -ne 2){throw "metadata failed"}
"read-only role, defaults, isolation, FK, checks, indexes, view, RLS and mapping passed"
}finally{& "$pg/pg_ctl.exe" -D $root -m fast -w stop}
