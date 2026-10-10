import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api/api_client.dart';
import '../api/models.dart';

/// Chave única por leitura, gerada no aparelho. A API usa para não duplicar
/// quando a mesma leitura é reenviada (rede instável na feira).
String newClientKey() {
  final r = Random.secure();
  final bytes = List<int>.generate(16, (_) => r.nextInt(256));
  return 'app-${bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join()}';
}

class PendingScan {
  final String kind; // checkin | interest
  final Map<String, dynamic> data;

  PendingScan(this.kind, this.data);

  Map<String, dynamic> toJson() => {'kind': kind, 'data': data};
  factory PendingScan.fromJson(Map<String, dynamic> j) =>
      PendingScan(j['kind'] as String, Map<String, dynamic>.from(j['data'] as Map));
}

/// Fila offline de leituras de QR (portaria e estandes).
///
/// Se a rede cair, a leitura é guardada com o horário real e o `clientKey`, e
/// enviada depois — automaticamente a cada 30 s ou pelo botão "Enviar".
/// Erros da API (QR inválido, sem permissão) NÃO entram na fila: são
/// definitivos e aparecem na hora para quem está lendo.
class ScanQueue extends ChangeNotifier {
  ScanQueue(this.api);

  final ApiClient api;
  static const _prefsKey = 'ubn_pending_scans';
  final List<PendingScan> _items = [];
  Timer? _timer;
  bool _flushing = false;
  String? lastError;

  int get pending => _items.length;

  Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_prefsKey);
    _items.clear();
    if (raw != null) {
      final list = jsonDecode(raw) as List;
      _items.addAll(list.map((e) => PendingScan.fromJson(Map<String, dynamic>.from(e as Map))));
    }
    _timer?.cancel();
    _timer = Timer.periodic(const Duration(seconds: 30), (_) => flush());
    notifyListeners();
  }

  Future<void> _save() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_prefsKey, jsonEncode(_items.map((e) => e.toJson()).toList()));
  }

  /// Envia agora; se estiver sem rede, enfileira e devolve resultado "queued".
  Future<ScanResult> submit(String kind, Map<String, dynamic> data) async {
    final payload = {
      ...data,
      'clientKey': data['clientKey'] ?? newClientKey(),
      'capturedAt': data['capturedAt'] ?? DateTime.now().toUtc().toIso8601String(),
    };
    try {
      return await api.sendQueued(kind, payload);
    } on OfflineException {
      _items.add(PendingScan(kind, payload));
      await _save();
      notifyListeners();
      return ScanResult(result: 'queued');
    }
  }

  Future<void> flush() async {
    if (_flushing || _items.isEmpty) return;
    _flushing = true;
    lastError = null;
    try {
      while (_items.isNotEmpty) {
        final item = _items.first;
        try {
          await api.sendQueued(item.kind, item.data);
        } on OfflineException {
          break; // continua sem rede; tenta no próximo ciclo
        } on ApiException catch (e) {
          // Sessão expirada, limite de requisições ou erro no servidor: mantém
          // na fila e tenta de novo depois (nada é perdido).
          if (e.status == 401 || e.status == 408 || e.status == 429 || e.status >= 500) {
            lastError = 'Envio pendente: ${e.message}';
            break;
          }
          // Recusa definitiva (ex.: QR revogado/inválido). Descarta e avisa.
          lastError = 'Uma leitura pendente foi recusada: ${e.message}';
        }
        _items.removeAt(0);
        await _save();
        notifyListeners();
      }
    } finally {
      _flushing = false;
      notifyListeners();
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }
}
