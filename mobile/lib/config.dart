import 'package:flutter/foundation.dart' show kIsWeb;

/// Endereço da API. Defina ao rodar/compilar:
///
///   flutter run --dart-define=API_URL=http://10.0.2.2:3001/api/v1   (emulador Android)
///   flutter run --dart-define=API_URL=http://192.168.0.10:3001/api/v1 (celular na mesma rede)
///   flutter build apk --dart-define=API_URL=https://api.feiraubn.org/api/v1
///
/// Sem API_URL:
///   - no navegador (site publicado), usa o mesmo domínio de onde o site foi
///     aberto: https://DOMINIO/api/v1. O site e a API ficam no mesmo endereço
///     (o Caddy separa as rotas), então não precisa de CORS e o mesmo build
///     serve para qualquer domínio;
///   - no celular, 10.0.2.2, o "localhost do computador" visto de dentro do
///     emulador Android.
const String _apiUrlDefine = String.fromEnvironment('API_URL');

String get apiUrl {
  if (_apiUrlDefine.isNotEmpty) return _apiUrlDefine;
  if (kIsWeb) return '${Uri.base.origin}/api/v1';
  return 'http://10.0.2.2:3001/api/v1';
}
