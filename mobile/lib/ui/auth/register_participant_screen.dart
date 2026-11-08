import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../api/api_client.dart';
import '../../state/session.dart';
import '../shared/terms_screen.dart';
import '../shared/widgets.dart';

class RegisterParticipantScreen extends StatefulWidget {
  const RegisterParticipantScreen({super.key});

  @override
  State<RegisterParticipantScreen> createState() => _RegisterParticipantScreenState();
}

class _RegisterParticipantScreenState extends State<RegisterParticipantScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _phone = TextEditingController();
  final _university = TextEditingController();
  final _course = TextEditingController();
  final _cpf = TextEditingController();
  // O campo de CPF só aparece quando a API diz que o e-mail já está na lista
  // de inscritos do Sympla (para provar que a inscrição é da pessoa).
  bool _askCpf = false;
  // Consentimento opt-in: começa desmarcado e a conta é criada com ou sem ele.
  bool _share = false;
  // Termo de Aceite: obrigatório para criar a conta.
  bool _terms = false;

  @override
  void dispose() {
    for (final c in [_name, _email, _password, _phone, _university, _course, _cpf]) {
      c.dispose();
    }
    super.dispose();
  }

  String? _opt(TextEditingController c) => c.text.trim().isEmpty ? null : c.text.trim();

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    final session = context.read<Session>();
    try {
      await session.registerParticipant({
        'name': _name.text.trim(),
        'email': _email.text.trim(),
        'password': _password.text,
        'phone': _opt(_phone),
        'university': _opt(_university),
        'course': _opt(_course),
        'shareContact': _share,
        'acceptTerms': _terms,
        if (_askCpf) 'cpf': _opt(_cpf),
      });
      if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);
    } on ApiException catch (e) {
      if (!mounted) return;
      if (e.code == 'roster_claim_requires_cpf') {
        setState(() => _askCpf = true);
        showSnack(context, e.message);
      } else {
        showSnack(context, e.toString(), error: true);
      }
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Criar conta de participante')),
      body: Form(
        key: _form,
        child: ListView(padding: const EdgeInsets.all(20), children: [
          TextFormField(
            controller: _name,
            decoration: const InputDecoration(labelText: 'Nome completo *'),
            textCapitalization: TextCapitalization.words,
            validator: (v) => (v == null || v.trim().length < 2) ? 'Informe seu nome' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: _email,
            keyboardType: TextInputType.emailAddress,
            decoration: const InputDecoration(
              labelText: 'E-mail *',
              helperText: 'Use o mesmo e-mail da inscrição no Sympla, se tiver',
            ),
            validator: (v) => (v == null || !v.contains('@')) ? 'E-mail inválido' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: _password,
            obscureText: true,
            decoration: const InputDecoration(labelText: 'Senha * (mínimo 8 caracteres)'),
            validator: (v) => (v == null || v.length < 8) ? 'Mínimo de 8 caracteres' : null,
          ),
          if (_askCpf) ...[
            const SizedBox(height: 12),
            TextFormField(
              controller: _cpf,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(
                labelText: 'CPF *',
                helperText: 'Só para confirmar sua inscrição. O CPF não é armazenado.',
              ),
              validator: (v) => (v == null || v.replaceAll(RegExp(r'\D'), '').length != 11) ? 'CPF com 11 dígitos' : null,
            ),
          ],
          const SizedBox(height: 12),
          TextFormField(controller: _phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Telefone / WhatsApp')),
          const SizedBox(height: 12),
          TextFormField(controller: _university, decoration: const InputDecoration(labelText: 'Universidade')),
          const SizedBox(height: 12),
          TextFormField(controller: _course, decoration: const InputDecoration(labelText: 'Curso')),
          const SizedBox(height: 12),
          CheckboxListTile(
            contentPadding: EdgeInsets.zero,
            controlAffinity: ListTileControlAffinity.leading,
            value: _share,
            onChanged: (v) => setState(() => _share = v ?? false),
            title: const Text('Compartilhar meu contato com as empresas'),
            subtitle: const Text('Opcional. Se marcar, a empresa que ler seu QR no estande recebe seu e-mail, '
                'telefone e LinkedIn. Se não marcar, ela vê só seu nome e curso. Você pode mudar isso no perfil.'),
          ),
          TermsCheckboxField(onChanged: (v) => _terms = v),
          const SizedBox(height: 12),
          BusyButton(label: 'Criar conta', onPressed: _submit),
        ]),
      ),
    );
  }
}
