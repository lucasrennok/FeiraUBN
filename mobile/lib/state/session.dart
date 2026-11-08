import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../api/api_client.dart';
import '../api/models.dart';

/// Quem está logado. O token da API fica no armazenamento seguro do aparelho
/// (Keychain no iOS, Keystore no Android) — nunca em SharedPreferences.
class Session extends ChangeNotifier {
  Session(this.api) {
    api.onUnauthorized = () {
      if (account == null) return;
      _clear().then((_) => notifyListeners());
    };
  }

  final ApiClient api;
  final _storage = const FlutterSecureStorage();
  static const _tokenKey = 'ubn_token';
  static const _qrKey = 'ubn_qr_cache';
  static const _accountKey = 'ubn_account_cache';

  Account? account;
  bool loading = true;

  bool get loggedIn => account != null;

  Future<void> restore() async {
    loading = true;
    notifyListeners();
    try {
      final token = await _storage.read(key: _tokenKey);
      if (token != null) {
        api.token = token;
        account = await api.me();
        await _storage.write(key: _accountKey, value: jsonEncode(account!.raw));
      }
    } on ApiException catch (_) {
      // Token expirado ou conta desativada: volta para o login.
      await _clear();
    } on OfflineException catch (_) {
      // Sem rede ao abrir (fila da entrada!): usa a última conta salva, para o
      // participante conseguir mostrar o QR mesmo offline.
      final cached = await _storage.read(key: _accountKey);
      if (cached != null && api.token != null) {
        account = Account.fromJson(jsonDecode(cached) as Map<String, dynamic>);
      }
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<void> _store(String token, Account acc) async {
    api.token = token;
    account = acc;
    await _storage.write(key: _tokenKey, value: token);
    await _storage.write(key: _accountKey, value: jsonEncode(acc.raw));
    notifyListeners();
  }

  /// `login`: e-mail ou usuário.
  Future<void> login(String login, String password) async {
    final (token, acc) = await api.login(login.trim().toLowerCase(), password);
    await _store(token, acc);
  }

  /// Aceite do Termo (primeiro login ou nova versão do texto).
  Future<void> acceptTerms(String version) async {
    setAccount(await api.acceptTerms(version));
  }

  Future<void> changePassword(String current, String next) async {
    await api.changePassword(current, next);
    await _storage.write(key: _tokenKey, value: api.token);
  }

  Future<void> registerParticipant(Map<String, dynamic> data) async {
    final (token, acc) = await api.registerParticipant(data);
    await _store(token, acc);
  }

  Future<void> registerCompany(Map<String, dynamic> data) async {
    final (token, acc) = await api.registerCompany(data);
    await _store(token, acc);
  }

  Future<void> refresh() async {
    setAccount(await api.me());
  }

  void setAccount(Account acc) {
    account = acc;
    _storage.write(key: _accountKey, value: jsonEncode(acc.raw));
    notifyListeners();
  }

  Future<void> logout() async {
    try {
      await api.logout();
    } catch (_) {
      // Sem rede: apaga localmente mesmo assim.
    }
    await _clear();
    notifyListeners();
  }

  Future<void> _clear() async {
    api.token = null;
    account = null;
    await _storage.delete(key: _tokenKey);
    await _storage.delete(key: _qrKey);
    await _storage.delete(key: _accountKey);
  }

  // O QR fica guardado para aparecer mesmo sem internet na fila da entrada.
  Future<String?> cachedQr() => _storage.read(key: _qrKey);
  Future<void> cacheQr(String qr) => _storage.write(key: _qrKey, value: qr);
}
