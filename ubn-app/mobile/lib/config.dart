/// Endereço da API. Defina ao rodar/compilar:
///
///   flutter run --dart-define=API_URL=http://10.0.2.2:3001/api/v1   (emulador Android)
///   flutter run --dart-define=API_URL=http://192.168.0.10:3001/api/v1 (celular na mesma rede)
///   flutter build apk --dart-define=API_URL=https://api.feiraubn.org/api/v1
///
/// O padrão 10.0.2.2 é o "localhost do computador" visto de dentro do emulador Android.
const String apiUrl = String.fromEnvironment(
  'API_URL',
  defaultValue: 'http://10.0.2.2:3001/api/v1',
);
