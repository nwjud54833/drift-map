param([Parameter(Mandatory)][string]$MysqlHome)
$ErrorActionPreference="Stop"
$mysql=(Resolve-Path -LiteralPath $MysqlHome).Path
$bin="$mysql/bin"
$env:PATH="$bin;$env:PATH"
$dir=Join-Path ([IO.Path]::GetTempPath()) ("driftmap-fixture-"+[Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory $dir|Out-Null
$port=Get-Random -Minimum 32000 -Maximum 35000
if(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue){throw "Port busy"}
$env:MYSQL_PWD=[guid]::NewGuid().ToString("N")
$env:DRIFTMAP_LOCAL_ROLE="reader"
$env:DRIFTMAP_LOCAL_DB="orders"
$env:DRIFTMAP_LOCAL_PASSWORD=[guid]::NewGuid().ToString("N")
$env:DRIFTMAP_LOCAL_PORT="$port"
& "$bin/mysqld.exe" --no-defaults "--basedir=$mysql" "--datadir=$dir/data" --initialize-insecure --console *> "$dir/init.log"
if($LASTEXITCODE){throw 'init failed'}
$init="$dir/setup.sql"
@"
ALTER USER 'root'@'localhost' IDENTIFIED BY '$env:MYSQL_PWD';
CREATE DATABASE orders;
CREATE USER 'reader'@'127.0.0.1' IDENTIFIED BY '$env:DRIFTMAP_LOCAL_PASSWORD';
GRANT REFERENCES,SHOW VIEW ON orders.* TO 'reader'@'127.0.0.1';
CREATE TABLE orders.customers(id INT PRIMARY KEY);
CREATE TABLE orders.invoice(id INT PRIMARY KEY, customer INT REFERENCES customers(id), total INT CHECK(total>0), currency VARCHAR(32) NOT NULL DEFAULT 'FIXTURE_PRIVATE', FOREIGN KEY(customer) REFERENCES customers(id));
CREATE VIEW orders.receipts AS SELECT total FROM orders.invoice;
GRANT SELECT ON orders.receipts TO 'reader'@'127.0.0.1';
"@|Set-Content $init -Encoding ascii
$server=Start-Process -WindowStyle Hidden -FilePath "$bin/mysqld.exe" -ArgumentList @('--no-defaults',"--basedir=`"$mysql`"","--datadir=`"$dir/data`"","--port=$port",'--bind-address=127.0.0.1','--mysqlx=OFF','--skip-log-bin',"--init-file=`"$init`"","--log-error=`"$dir/server.log`"") -PassThru
$opts=@("--no-defaults","--no-login-paths","-h","127.0.0.1","-P","$port","-u","root")
try {
 for($i=0;$i -lt 55;$i++){
  if($server.HasExited){throw 'fixture failed to start'}
  if((Test-Path "$dir/server.log") -and (Select-String -Quiet -Path "$dir/server.log" -Pattern 'ready for connections')){break}
  Start-Sleep -Milliseconds 500
 }
 function Read-Snapshot([string]$name){
  $s=node packages/driftmap/dist/cli.js connectors snapshot mysql orders
  if($LASTEXITCODE -or $s -match 'FIXTURE_PRIVATE'){throw 'snapshot failed'}
  $s|Set-Content "$dir/$name.json" -Encoding utf8
  $snapshot=$s|ConvertFrom-Json
  if($snapshot.relations.Count -ne 3 -or $snapshot.relations[1].constraints.Count -ne 3 -or !$snapshot.relations[1].dependsOn){throw 'incomplete metadata'}
 }
 Read-Snapshot before
 'ALTER TABLE orders.invoice DROP COLUMN currency, ADD COLUMN note TEXT;'| & "$bin/mysql.exe" @opts
 if($LASTEXITCODE){throw 'fixture change failed'}
 # ALTER may invalidate the restricted reader's catalog view until the
 # fixture owner refreshes it. Never interpret that state as a removal.
 $probe=node packages/driftmap/dist/cli.js connectors snapshot mysql orders 2>&1
 if($LASTEXITCODE -eq 2){
  if("$probe" -notmatch 'incomplete_catalog|invalid_definition'){throw 'unexpected catalog error'}
  Write-Output 'Incomplete view metadata rejected'
 }elseif($LASTEXITCODE -ne 0 -or !(($probe|ConvertFrom-Json).relations[2].columns.name -contains 'total')){
  throw 'reader accepted incomplete view metadata'
 }
 'CREATE OR REPLACE VIEW orders.receipts AS SELECT total FROM orders.invoice;' | & "$bin/mysql.exe" @opts
 if($LASTEXITCODE){throw 'fixture view refresh failed'}
 Read-Snapshot after
 $r=node packages/driftmap/dist/cli.js connectors schema "$dir/before.json" "$dir/after.json"
 if($LASTEXITCODE -ne 1 -or ($r|ConvertFrom-Json).summary.breaking -ne 1 -or ($r|ConvertFrom-Json).summary.safe -ne 1){throw "comparison failed"}
 ($r|ConvertFrom-Json).summary
}finally{
 Remove-Item -LiteralPath $init
 if(!$server.HasExited){
  & "$bin/mysqladmin.exe" @opts shutdown
  if(!$server.WaitForExit(15000)){throw "Check fixture shutdown"}
 }
}
