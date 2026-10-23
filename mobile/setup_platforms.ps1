# Gera as pastas android/ e ios/ (o código em lib/ não é tocado) e aplica as
# permissões que o app precisa: câmera (leitor de QR), internet e, em dev,
# HTTP sem TLS para falar com a API em http://10.0.2.2:3001.
#   PowerShell:  .\setup_platforms.ps1                    (produção: não libera http)
#                .\setup_platforms.ps1 -AllowCleartext    (só dev local, API em http)
param([switch]$AllowCleartext)
$ErrorActionPreference = "Stop"
flutter create . --platforms=android,ios --project-name ubn_app --org org.ubn
flutter pub get

$manifest = "android\app\src\main\AndroidManifest.xml"
$xml = Get-Content $manifest -Raw
if ($xml -notmatch "android.permission.CAMERA") {
  $perms = "    <uses-permission android:name=`"android.permission.INTERNET`"/>`r`n    <uses-permission android:name=`"android.permission.CAMERA`"/>`r`n    <queries><intent><action android:name=`"android.intent.action.VIEW`"/><data android:scheme=`"https`"/></intent></queries>`r`n"
  $xml = $xml -replace "(<application)", "$perms    `$1"
  # Só com -AllowCleartext (dev, API em http). Sem a flag, o app só fala https.
  if ($AllowCleartext) {
    $xml = $xml -replace "<application", "<application android:usesCleartextTraffic=`"true`""
  }
  Set-Content $manifest $xml -Encoding UTF8
  Write-Host "AndroidManifest.xml: permissões de câmera/internet adicionadas"
}

$plist = "ios\Runner\Info.plist"
$p = Get-Content $plist -Raw
if ($p -notmatch "NSCameraUsageDescription") {
  $p = $p -replace "<dict>", "<dict>`n`t<key>NSCameraUsageDescription</key>`n`t<string>A câmera é usada para ler QR Codes dos participantes.</string>"
  Set-Content $plist $p -Encoding UTF8
  Write-Host "Info.plist: permissão de câmera adicionada"
}
Write-Host "Pronto. Rode: flutter run --dart-define=API_URL=http://10.0.2.2:3001/api/v1"
