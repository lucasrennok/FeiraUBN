import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../state/session.dart';
import '../shared/widgets.dart';
import 'register_participant_screen.dart' show EthnicityField, cpfValid;

/// Primeiro acesso de participante com cadastro incompleto.
///
/// Acontece com contas criadas antes de etnia, CPF, curso e telefone serem
/// obrigatórios, ou com dados importados que vieram faltando. Aparece ANTES do
/// Termo de Aceite: a pessoa completa os dados, depois aceita o termo, como um
/// usuário novo. Até completar, nenhuma outra tela do app abre.
class CompleteProfileScreen extends StatefulWidget {
  const CompleteProfileScreen({super.key});

  @override
  State<CompleteProfileScreen> createState() => _CompleteProfileScreenState();
}

class _CompleteProfileScreenState extends State<CompleteProfileScreen> {
  final _form = GlobalKey<FormState>();
  late final TextEditingController _course;
  late final TextEditingController _phone;
  late final TextEditingController _university;
  final _cpf = TextEditingController();
  String? _ethnicity;
  late final bool _needsCpf;

  @override
  void initState() {
    super.initState();
    final p = context.read<Session>().account!.participant;
    _course = TextEditingController(text: p?.course ?? '');
    _phone = TextEditingController(text: p?.phone ?? '');
    _university = TextEditingController(text: p?.university ?? '');
    _ethnicity = p?.ethnicity;
    _needsCpf = !(p?.hasCpf ?? false);
  }

  @override
  void dispose() {
    for (final c in [_course, _phone, _university, _cpf]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    final session = context.read<Session>();
    try {
      final acc = await session.api.completeProfile({
        'ethnicity': _ethnicity,
        'course': _course.text.trim(),
        'phone': _phone.text.trim(),
        if (_university.text.trim().isNotEmpty) 'university': _university.text.trim(),
        if (_needsCpf) 'cpf': _cpf.text.replaceAll(RegExp(r'\D'), ''),
      });
      // Com o cadastro completo, o app segue sozinho para o Termo de Aceite.
      session.setAccount(acc);
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = context.read<Session>();
    final acc = session.account!;
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Complete seu cadastro'),
        actions: [TextButton(onPressed: session.logout, child: const Text('Sair'))],
      ),
      body: Form(
        key: _form,
        child: ListView(padding: const EdgeInsets.all(20), children: [
          const Card(
            child: Padding(
              padding: EdgeInsets.all(14),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Icon(Icons.assignment_ind_outlined),
                SizedBox(width: 12),
                Expanded(
                  child: Text('Para participar do evento, alguns dados obrigatórios do cadastro estão faltando. '
                      'Preencha abaixo; em seguida você vai ler e aceitar o Termo de Aceite.'),
                ),
              ]),
            ),
          ),
          const SizedBox(height: 16),
          Text(acc.participant?.name ?? acc.name ?? '', style: theme.textTheme.titleMedium),
          Text(acc.email, style: theme.textTheme.bodyMedium),
          const SizedBox(height: 16),
          EthnicityField(value: _ethnicity, onChanged: (v) => setState(() => _ethnicity = v)),
          const SizedBox(height: 12),
          TextFormField(
            controller: _course,
            decoration: const InputDecoration(labelText: 'Curso *'),
            validator: (v) => (v == null || v.trim().length < 2) ? 'Informe seu curso' : null,
          ),
          const SizedBox(height: 12),
          if (_needsCpf) ...[
            TextFormField(
              controller: _cpf,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(
                labelText: 'CPF *',
                hintText: '000.000.000-00',
                helperText: 'Guardado criptografado. Confirma sua inscrição e compõe o mailing do evento.',
                helperMaxLines: 2,
              ),
              validator: (v) => cpfValid(v) ? null : 'CPF inválido',
            ),
            const SizedBox(height: 12),
          ],
          TextFormField(
            controller: _phone,
            keyboardType: TextInputType.phone,
            decoration: const InputDecoration(labelText: 'Telefone / WhatsApp *'),
            validator: (v) => (v == null || v.replaceAll(RegExp(r'\D'), '').length < 8) ? 'Telefone inválido' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(controller: _university, decoration: const InputDecoration(labelText: 'Universidade')),
          const SizedBox(height: 20),
          BusyButton(label: 'Continuar', onPressed: _submit),
        ]),
      ),
    );
  }
}
