# ubn_app (Flutter)

Um app só para os três públicos. A tela inicial muda pelo papel da conta:

- **Participante:** QR Code de entrada (funciona offline com a última cópia), vitrine de empresas, perfil com LinkedIn e consentimento de contato, e histórico.
- **Empresa:** tela "aguardando aprovação" até ser aprovada. Depois: leitor de QR no estande, lista de interesse (notas, estrelas, copiar contatos, abrir LinkedIn) e dados da empresa.
- **Staff:** leitor da portaria (com local/portão), aprovação/recusa de empresas e painel com faltas e movimento por dia.

Leituras feitas sem internet ficam numa fila no aparelho e são enviadas automaticamente quando a rede volta.

## Rodar

```powershell
.\setup_platforms.ps1 -AllowCleartext   # uma vez: gera android/ e ios/ (dev local, API em http)
flutter run --dart-define=API_URL=http://10.0.2.2:3001/api/v1
flutter analyze
flutter test
```

## Estrutura

```
lib/
  config.dart            API_URL (--dart-define)
  api/                   cliente HTTP e modelos
  state/                 sessão (token no Keystore/Keychain) e fila offline de leituras
  ui/auth/               login, cadastro de participante, solicitação de empresa
  ui/participant/        QR, perfil
  ui/company/            leitor, lista de interesse, perfil da empresa
  ui/staff/              portaria, aprovações, painel
  ui/shared/             leitor de QR reutilizável, vitrine, componentes
```

Pacotes: `http`, `provider`, `flutter_secure_storage`, `shared_preferences`, `qr_flutter`, `mobile_scanner` e `url_launcher`.
