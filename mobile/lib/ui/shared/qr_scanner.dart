import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../../api/models.dart';
import 'widgets.dart';

/// Leitor de QR reutilizado pela portaria (staff) e pelos estandes (empresas).
///
/// - Câmera traseira, só QR Code.
/// - Ignora o mesmo código por 4 s (a câmera detecta várias vezes por segundo).
/// - "Digitar código" permite colar o conteúdo do QR — útil no emulador e
///   quando a câmera falha.
class QrScannerPanel extends StatefulWidget {
  const QrScannerPanel({
    super.key,
    required this.onScan,
    required this.newLabel,
    required this.repeatLabel,
    this.header,
    this.resultExtra,
  });

  /// Envia o conteúdo lido para a API (ou fila offline) e devolve o resultado.
  final Future<ScanResult> Function(String code) onScan;
  final String newLabel; // ex.: "Entrada liberada"
  final String repeatLabel; // ex.: "Já entrou hoje"
  final Widget? header;
  final Widget Function(ScanResult result)? resultExtra;

  @override
  State<QrScannerPanel> createState() => _QrScannerPanelState();
}

class _QrScannerPanelState extends State<QrScannerPanel> {
  final MobileScannerController _controller = MobileScannerController(
    detectionSpeed: DetectionSpeed.normal,
    facing: CameraFacing.back,
    formats: const [BarcodeFormat.qrCode],
  );

  bool _busy = false;
  String? _lastCode;
  DateTime _lastAt = DateTime.fromMillisecondsSinceEpoch(0);
  ScanResult? _result;
  String? _error;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _handle(String code) async {
    final now = DateTime.now();
    if (_busy) return;
    if (code == _lastCode && now.difference(_lastAt) < const Duration(seconds: 4)) return;
    _lastCode = code;
    _lastAt = now;
    setState(() => _busy = true);
    try {
      final r = await widget.onScan(code.trim());
      if (!mounted) return;
      setState(() {
        _result = r;
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _result = null;
        _error = errorText(e);
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _manualEntry() async {
    final ctrl = TextEditingController();
    final code = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Digitar código do QR'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: const InputDecoration(hintText: 'UBN1.…'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancelar')),
          FilledButton(onPressed: () => Navigator.pop(ctx, ctrl.text), child: const Text('Enviar')),
        ],
      ),
    );
    if (code != null && code.trim().isNotEmpty) {
      _lastCode = null; // digitado conta sempre
      await _handle(code);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        if (widget.header != null) widget.header!,
        Expanded(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(16),
              child: Stack(
                fit: StackFit.expand,
                children: [
                  MobileScanner(
                    controller: _controller,
                    onDetect: (capture) {
                      final codes = capture.barcodes;
                      final value = codes.isEmpty ? null : codes.first.rawValue;
                      if (value != null) _handle(value);
                    },
                  ),
                  Center(
                    child: Container(
                      width: 220,
                      height: 220,
                      decoration: BoxDecoration(
                        border: Border.all(color: Colors.white, width: 3),
                        borderRadius: BorderRadius.circular(16),
                      ),
                    ),
                  ),
                  if (_busy) const Center(child: CircularProgressIndicator()),
                ],
              ),
            ),
          ),
        ),
        _ResultCard(
          result: _result,
          error: _error,
          newLabel: widget.newLabel,
          repeatLabel: widget.repeatLabel,
          extra: _result != null && widget.resultExtra != null ? widget.resultExtra!(_result!) : null,
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
          child: Row(children: [
            Expanded(
              child: OutlinedButton.icon(
                onPressed: _manualEntry,
                icon: const Icon(Icons.keyboard),
                label: const Text('Digitar código'),
              ),
            ),
            const SizedBox(width: 12),
            IconButton.outlined(
              tooltip: 'Lanterna',
              onPressed: () => _controller.toggleTorch(),
              icon: const Icon(Icons.flashlight_on),
            ),
          ]),
        ),
      ],
    );
  }
}

class _ResultCard extends StatelessWidget {
  const _ResultCard({this.result, this.error, required this.newLabel, required this.repeatLabel, this.extra});

  final ScanResult? result;
  final String? error;
  final String newLabel;
  final String repeatLabel;
  final Widget? extra;

  @override
  Widget build(BuildContext context) {
    if (result == null && error == null) {
      return const Padding(
        padding: EdgeInsets.all(12),
        child: Text('Aponte a câmera para o QR Code do participante'),
      );
    }

    late final Color color;
    late final IconData icon;
    late final String title;
    if (error != null) {
      color = const Color(0xFFC62828);
      icon = Icons.block;
      title = error!;
    } else if (result!.isQueued) {
      color = const Color(0xFF1565C0);
      icon = Icons.cloud_upload_outlined;
      title = 'Sem internet: leitura salva e será enviada depois';
    } else if (result!.isNew) {
      color = const Color(0xFF2E7D32);
      icon = Icons.check_circle;
      title = newLabel;
    } else {
      color = const Color(0xFFEF6C00);
      icon = Icons.info;
      title = repeatLabel;
    }

    final p = result?.participant;
    return Card(
      margin: const EdgeInsets.fromLTRB(16, 0, 16, 12),
      color: color,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: DefaultTextStyle(
          style: const TextStyle(color: Colors.white),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Icon(icon, color: Colors.white),
              const SizedBox(width: 8),
              Expanded(child: Text(title, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16))),
            ]),
            if (p != null) ...[
              const SizedBox(height: 8),
              Text(p.name, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600)),
              if (p.subtitle.isNotEmpty) Text(p.subtitle),
            ],
            if (result?.outsideEventDays == true)
              const Text('Atenção: hoje não está cadastrado como dia do evento.'),
            if (extra != null) extra!,
          ]),
        ),
      ),
    );
  }
}
