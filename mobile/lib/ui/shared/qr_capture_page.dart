import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

/// Tela simples que lê UM QR Code e devolve o conteúdo (Navigator.pop).
/// Usada no balcão de prêmios das missões.
class QrCapturePage extends StatefulWidget {
  const QrCapturePage({super.key, this.title = 'Ler QR Code'});
  final String title;

  @override
  State<QrCapturePage> createState() => _QrCapturePageState();
}

class _QrCapturePageState extends State<QrCapturePage> {
  final MobileScannerController _controller = MobileScannerController(
    detectionSpeed: DetectionSpeed.noDuplicates,
    facing: CameraFacing.back,
    formats: const [BarcodeFormat.qrCode],
  );
  bool _done = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _finish(String code) {
    if (_done || code.trim().isEmpty) return;
    _done = true;
    Navigator.pop(context, code.trim());
  }

  Future<void> _manual() async {
    final ctrl = TextEditingController();
    final code = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Digitar código do QR'),
        content: TextField(controller: ctrl, autofocus: true, decoration: const InputDecoration(hintText: 'UBN1.…')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancelar')),
          FilledButton(onPressed: () => Navigator.pop(ctx, ctrl.text), child: const Text('Usar')),
        ],
      ),
    );
    if (code != null) _finish(code);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(widget.title)),
      body: Column(children: [
        Expanded(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(16),
              child: MobileScanner(
                controller: _controller,
                onDetect: (capture) {
                  final codes = capture.barcodes;
                  final value = codes.isEmpty ? null : codes.first.rawValue;
                  if (value != null) _finish(value);
                },
              ),
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
          child: OutlinedButton.icon(
              onPressed: _manual, icon: const Icon(Icons.keyboard), label: const Text('Digitar código')),
        ),
      ]),
    );
  }
}
