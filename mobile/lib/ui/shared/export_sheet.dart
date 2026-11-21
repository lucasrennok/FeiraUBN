import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:share_plus/share_plus.dart';

import '../../api/models.dart';
import 'widgets.dart';

/// Salva/compartilha um arquivo gerado no app. No celular abre o menu do
/// sistema (salvar em Arquivos, Drive, WhatsApp...); no navegador, baixa.
Future<void> saveFile(BuildContext context,
    {required List<int> bytes, required String fileName, required String mimeType}) async {
  try {
    await SharePlus.instance.share(ShareParams(
      files: [XFile.fromData(Uint8List.fromList(bytes), name: fileName, mimeType: mimeType)],
      fileNameOverrides: [fileName],
      subject: fileName,
    ));
  } catch (e) {
    if (context.mounted) showSnack(context, 'Não foi possível salvar o arquivo: $e', error: true);
  }
}

/// Exportação protegida por senha (CSV dentro de .zip AES-256, ou Excel com
/// senha de abertura).
///
/// 1. A pessoa escolhe o formato.
/// 2. A API gera o arquivo e uma senha aleatória (16 caracteres, maiúsculas,
///    minúsculas, números e símbolos). A senha não fica salva em lugar nenhum.
/// 3. O app mostra a senha UMA vez e oferece salvar/compartilhar o arquivo.
Future<void> runProtectedExport(
  BuildContext context, {
  required String title,
  required Future<ExportFile> Function(String format) fetch,
}) async {
  final format = await showModalBottomSheet<String>(
    context: context,
    showDragHandle: true,
    builder: (ctx) => SafeArea(
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        ListTile(title: Text(title, style: Theme.of(ctx).textTheme.titleMedium)),
        ListTile(
          leading: const Icon(Icons.grid_on),
          title: const Text('Excel (.xlsx)'),
          subtitle: const Text('Abre no Excel ou LibreOffice pedindo a senha'),
          onTap: () => Navigator.pop(ctx, 'xlsx'),
        ),
        ListTile(
          leading: const Icon(Icons.description_outlined),
          title: const Text('CSV (dentro de .zip com senha)'),
          subtitle: const Text('Abra o .zip com 7-Zip, WinRAR ou Keka e digite a senha'),
          onTap: () => Navigator.pop(ctx, 'csv'),
        ),
        const SizedBox(height: 8),
      ]),
    ),
  );
  if (format == null || !context.mounted) return;

  // Indicador de progresso: fica aberto enquanto a API gera o arquivo e é
  // fechado logo abaixo (por isso não espera o diálogo terminar).
  unawaited(showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (_) => const Center(child: CircularProgressIndicator()),
  ));
  ExportFile file;
  try {
    file = await fetch(format);
  } catch (e) {
    if (context.mounted) {
      Navigator.of(context, rootNavigator: true).pop();
      showSnack(context, errorText(e), error: true);
    }
    return;
  }
  if (!context.mounted) return;
  Navigator.of(context, rootNavigator: true).pop();
  await showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (_) => _PasswordDialog(file: file),
  );
}

class _PasswordDialog extends StatelessWidget {
  const _PasswordDialog({required this.file});
  final ExportFile file;

  Future<void> _share(BuildContext context) =>
      saveFile(context, bytes: file.bytes, fileName: file.fileName, mimeType: file.mimeType);

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isZip = file.fileName.endsWith('.zip');
    return AlertDialog(
      title: const Text('Arquivo pronto'),
      content: SingleChildScrollView(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${file.fileName}\n${file.rows} registro(s)', style: theme.textTheme.bodySmall),
          const SizedBox(height: 16),
          const Text('Senha para abrir o arquivo:'),
          const SizedBox(height: 6),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: theme.colorScheme.surfaceContainerHighest,
              borderRadius: BorderRadius.circular(8),
            ),
            child: SelectableText(
              file.password,
              style:
                  const TextStyle(fontFamily: 'monospace', fontSize: 20, fontWeight: FontWeight.bold, letterSpacing: 1),
            ),
          ),
          const SizedBox(height: 12),
          Text(
            'Anote ou copie a senha agora: ela não fica salva e não será mostrada de novo. '
            'Envie a senha por um canal diferente do arquivo.',
            style: TextStyle(color: theme.colorScheme.error),
          ),
          if (isZip) ...[
            const SizedBox(height: 8),
            const Text(
                'O .zip usa AES-256: o descompactador nativo do Windows não abre; use 7-Zip, WinRAR, PeaZip ou Keka.'),
          ],
        ]),
      ),
      actions: [
        TextButton.icon(
          onPressed: () async {
            await Clipboard.setData(ClipboardData(text: file.password));
            if (context.mounted) showSnack(context, 'Senha copiada');
          },
          icon: const Icon(Icons.copy),
          label: const Text('Copiar senha'),
        ),
        FilledButton.icon(
          onPressed: () => _share(context),
          icon: const Icon(Icons.save_alt),
          label: const Text('Salvar arquivo'),
        ),
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Fechar')),
      ],
    );
  }
}
