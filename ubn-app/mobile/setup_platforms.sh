#!/usr/bin/env bash
# Mesmo que setup_platforms.ps1, para Linux/macOS.
set -euo pipefail
# ALLOW_CLEARTEXT=0 para builds de produção (API em https): não libera http.
ALLOW_CLEARTEXT="${ALLOW_CLEARTEXT:-1}"
flutter create . --platforms=android,ios --project-name ubn_app --org org.ubn
flutter pub get
M=android/app/src/main/AndroidManifest.xml
if ! grep -q android.permission.CAMERA "$M"; then
  python3 - "$M" "$ALLOW_CLEARTEXT" <<'PY'
import sys,re
p=sys.argv[1]; cleartext=sys.argv[2]=='1'; s=open(p,encoding='utf-8').read()
perms='    <uses-permission android:name="android.permission.INTERNET"/>\n    <uses-permission android:name="android.permission.CAMERA"/>\n    <queries><intent><action android:name="android.intent.action.VIEW"/><data android:scheme="https"/></intent></queries>\n    '
s=s.replace('<application', perms+('<application android:usesCleartextTraffic="true"' if cleartext else '<application'), 1)
open(p,'w',encoding='utf-8').write(s)
PY
fi
P=ios/Runner/Info.plist
if ! grep -q NSCameraUsageDescription "$P"; then
  python3 - "$P" <<'PY'
import sys
p=sys.argv[1]; s=open(p,encoding='utf-8').read()
s=s.replace('<dict>','<dict>\n\t<key>NSCameraUsageDescription</key>\n\t<string>A câmera é usada para ler QR Codes dos participantes.</string>',1)
open(p,'w',encoding='utf-8').write(s)
PY
fi
echo "Pronto. Rode: flutter run --dart-define=API_URL=http://10.0.2.2:3001/api/v1"
