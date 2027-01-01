# Fresh Windows loopback fixture. No external database configuration is used.
param([Parameter(Mandatory)][string]$Mongod,[Parameter(Mandatory)][string]$ShellBin)
$ErrorActionPreference='Stop'
$dir=Join-Path ([IO.Path]::GetTempPath()) ("driftmap-mongo-"+[Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory $dir|Out-Null
$env:PATH="$ShellBin;$env:PATH"
$env:DRIFTMAP_LOCAL_DB='orders'
$env:DRIFTMAP_LOCAL_ROLE='reviewer'
$env:DRIFTMAP_LOCAL_PASSWORD=[Guid]::NewGuid().ToString("N")
$env:FIXTURE_ADMIN=[Guid]::NewGuid().ToString("N")
$env:MONGOSH_DISABLE_TELEMETRY='1'
$port=Get-Random -Minimum 26000 -Maximum 29000
$env:DRIFTMAP_LOCAL_PORT="$port"
if(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue){throw "Port busy"}
$proc=Start-Process -WindowStyle Hidden -PassThru -FilePath $Mongod -ArgumentList @('--dbpath',"`"$dir`"",'--logpath',"`"$dir/mongo.log`"",'--bind_ip','127.0.0.1','--port',"$port",'--auth','--wiredTigerCacheSizeGB','0.25')
function Invoke-Fixture([string]$Program){
 if($proc.HasExited){throw 'fixture stopped'}
 $output=& "$ShellBin/mongosh.exe" --norc --quiet "mongodb://127.0.0.1:$port/admin?directConnection=true&serverSelectionTimeoutMS=4000" --eval $Program 2>&1
 if($LASTEXITCODE){throw 'fixture setup failed'}
}
try{
 for($i=0;$i -lt 30;$i++){
  if((Test-Path "$dir/mongo.log") -and (Select-String -Quiet 'Waiting for connections' -Path "$dir/mongo.log")){break}
  Start-Sleep -Milliseconds 400
 }
 if($proc.HasExited -or !(Get-Content "$dir/mongo.log" | ForEach-Object {$_|ConvertFrom-Json} | Where-Object {$_.msg -eq 'Waiting for connections' -and $_.attr.port -eq $port})){throw 'fixture not ready'}
 Invoke-Fixture @'
db.createUser({user:"fixture",pwd:process.env.FIXTURE_ADMIN,roles:["root"]});
'@
 Invoke-Fixture @'
db.auth("fixture",process.env.FIXTURE_ADMIN);
const d=db.getSiblingDB("orders");
d.createRole({role:"metadata",privileges:[{resource:{db:"orders",collection:""},actions:["listCollections"]}],roles:[]});
d.createUser({user:"reviewer",pwd:process.env.DRIFTMAP_LOCAL_PASSWORD,roles:["metadata"]});
d.createCollection("invoice",{validator:{$jsonSchema:{bsonType:"object",properties:{id:{bsonType:"int",description:"hiddenAnnotation"}}}}});
d.invoice.insertOne({id:1,private:"hiddenRecord"});
db.getSiblingDB("other").createCollection("invoice",{validator:{$jsonSchema:{bsonType:"object"}}});
'@
 function Capture([string]$side){
  $s=node packages/driftmap/dist/cli.js connectors snapshot mongodb invoice
  if($LASTEXITCODE -or $s -match 'hiddenAnnotation|hiddenRecord' -or $s -notmatch 'bsonType'){throw "Capture failed"}
  $s|Set-Content "$dir/$side.json" -Encoding utf8
 }
 Capture before
 $env:DRIFTMAP_LOCAL_DB='other'
 node packages/driftmap/dist/cli.js connectors snapshot mongodb invoice *> $null
 if($LASTEXITCODE -ne 2){throw "cross-tenant access"}
 $env:DRIFTMAP_LOCAL_DB='orders'
 Invoke-Fixture @'
db.auth("fixture",process.env.FIXTURE_ADMIN);
const d=db.getSiblingDB("orders");
if(d.runCommand({collMod:"invoice",validator:{$jsonSchema:{bsonType:"object",required:["id"],properties:{id:{bsonType:"int"}}}}}).ok!==1)throw Error("migration failed");
'@
 Capture after
 $r=node packages/driftmap/dist/cli.js connectors mongo validator "$dir/before.json" "$dir/after.json"
 if($LASTEXITCODE -ne 1 -or ($r|ConvertFrom-Json).summary.breaking -ne 1){throw 'comparison failed'}
 'Read-only validator capture, annotation removal, isolation and required field passed'
}finally{
 if(!$proc.HasExited){
  try{Invoke-Fixture 'db.auth("fixture",process.env.FIXTURE_ADMIN);db.shutdownServer()'}catch{}
  if(!$proc.WaitForExit(10000)){Stop-Process -InputObject $proc}
 }
}
