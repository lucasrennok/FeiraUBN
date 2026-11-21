import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../api/api_client.dart';
import '../../api/models.dart';
import '../../state/session.dart';
import 'widgets.dart';

/// Texto do termo, rolável. Usado no aceite do primeiro login e na leitura
/// a partir dos cadastros.
class TermsText extends StatelessWidget {
  const TermsText({super.key, required this.terms});
  final Terms terms;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(terms.title, style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w600)),
      const SizedBox(height: 4),
      Text('Versão ${terms.version}', style: theme.textTheme.bodySmall),
      const SizedBox(height: 12),
      SelectableText(terms.text, style: theme.textTheme.bodyMedium?.copyWith(height: 1.45)),
    ]);
  }
}

/// Primeiro login (ou termo atualizado): a pessoa só segue depois de aceitar.
class TermsGateScreen extends StatefulWidget {
  const TermsGateScreen({super.key});

  @override
  State<TermsGateScreen> createState() => _TermsGateScreenState();
}

class _TermsGateScreenState extends State<TermsGateScreen> {
  bool _checked = false;
  int _version = 0;

  Future<void> _accept(Terms terms) async {
    final session = context.read<Session>();
    try {
      await session.acceptTerms(terms.version);
    } on ApiException catch (e) {
      if (!mounted) return;
      if (e.code == 'terms_outdated') {
        // O texto mudou enquanto a pessoa lia: recarrega a versão nova.
        setState(() {
          _checked = false;
          _version++;
        });
      }
      showSnack(context, e.message, error: true);
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  /// Recusou: agradece, explica e volta para o login. A conta continua lá;
  /// basta entrar de novo e aceitar quando quiser.
  Future<void> _decline() async {
    final session = context.read<Session>();
    await showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => AlertDialog(
        icon: const Icon(Icons.favorite_outline),
        title: const Text('Obrigado pelo interesse!'),
        content: const Text(
          'Sem aceitar o termo não é possível prosseguir: ele traz condições específicas para participar do evento, '
          'como o compartilhamento dos seus dados com as empresas participantes.\n\n'
          'Você será levado de volta para a tela de login. Se mudar de ideia, é só entrar de novo e aceitar o termo.',
        ),
        actions: [FilledButton(onPressed: () => Navigator.pop(ctx), child: const Text('Voltar ao login'))],
      ),
    );
    await session.logout();
  }

  @override
  Widget build(BuildContext context) {
    final session = context.read<Session>();
    return Scaffold(
      appBar: AppBar(
        title: const Text('Termo de Aceite'),
        actions: [TextButton(onPressed: session.logout, child: const Text('Sair'))],
      ),
      body: AsyncView<Terms>(
        key: ValueKey(_version),
        load: session.api.terms,
        builder: (context, terms, reload) => Column(children: [
          Expanded(
            child: ListView(padding: const EdgeInsets.all(20), children: [
              const Card(
                child: Padding(
                  padding: EdgeInsets.all(14),
                  child: Row(children: [
                    Icon(Icons.privacy_tip_outlined),
                    SizedBox(width: 12),
                    Expanded(
                      child: Text('Antes de continuar, leia e aceite como seus dados são usados, '
                          'armazenados e compartilhados no evento. Sem o aceite não é possível participar do evento.'),
                    ),
                  ]),
                ),
              ),
              const SizedBox(height: 16),
              TermsText(terms: terms),
            ]),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  value: _checked,
                  onChanged: (v) => setState(() => _checked = v ?? false),
                  title: const Text(
                      'Li e aceito o Termo de Aceite de uso, armazenamento e compartilhamento dos meus dados'),
                ),
                BusyButton(label: 'Aceitar e continuar', onPressed: _checked ? () => _accept(terms) : null),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: TextButton(onPressed: _decline, child: const Text('Não aceito')),
                ),
              ]),
            ),
          ),
        ]),
      ),
    );
  }
}

/// Só leitura (aberto pelo link "ler o termo" dos cadastros).
class TermsReaderScreen extends StatelessWidget {
  const TermsReaderScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final api = context.read<Session>().api;
    return Scaffold(
      appBar: AppBar(title: const Text('Termo de Aceite')),
      body: AsyncView<Terms>(
        load: api.terms,
        builder: (context, terms, reload) =>
            ListView(padding: const EdgeInsets.all(20), children: [TermsText(terms: terms)]),
      ),
    );
  }
}

/// Caixa obrigatória dos cadastros (participante, empresa e funcionário).
class TermsCheckboxField extends FormField<bool> {
  TermsCheckboxField({
    super.key,
    required ValueChanged<bool> onChanged,
    String label = 'Li e aceito o Termo de Aceite de uso, armazenamento e compartilhamento de dados',
  }) : super(
          initialValue: false,
          validator: (v) => v == true ? null : 'Sem aceitar o termo não é possível participar do evento',
          builder: (state) {
            final context = state.context;
            return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                controlAffinity: ListTileControlAffinity.leading,
                value: state.value ?? false,
                onChanged: (v) {
                  state.didChange(v ?? false);
                  onChanged(v ?? false);
                },
                title: Text(label),
                subtitle: Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton(
                    style: TextButton.styleFrom(padding: EdgeInsets.zero),
                    onPressed: () =>
                        Navigator.push(context, MaterialPageRoute(builder: (_) => const TermsReaderScreen())),
                    child: const Text('Ler o termo completo'),
                  ),
                ),
              ),
              if (state.hasError)
                Padding(
                  padding: const EdgeInsets.only(left: 12),
                  child: Text(state.errorText!,
                      style: TextStyle(color: Theme.of(context).colorScheme.error, fontSize: 12)),
                ),
            ]);
          },
        );
}
