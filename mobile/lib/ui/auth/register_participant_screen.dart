import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../api/models.dart';
import '../../state/session.dart';
import '../shared/terms_screen.dart';
import '../shared/widgets.dart';

/// CPF com dígitos verificadores válidos (aceita com ou sem pontuação).
/// Mesma regra da API (`cpfValid` em api/src/security/crypto.js).
bool cpfValid(String? input) {
  final d = (input ?? '').replaceAll(RegExp(r'\D'), '');
  if (d.length != 11 || RegExp(r'^(\d)\1{10}$').hasMatch(d)) return false;
  final n = d.split('').map(int.parse).toList();
  for (final len in [9, 10]) {
    var sum = 0;
    for (var i = 0; i < len; i++) {
      sum += n[i] * (len + 1 - i);
    }
    final digit = (sum * 10) % 11 % 10;
    if (digit != n[len]) return false;
  }
  return true;
}

/// Campo de etnia (autodeclaração, categorias do IBGE). Usado no cadastro e no perfil.
class EthnicityField extends StatelessWidget {
  const EthnicityField({super.key, required this.value, required this.onChanged});

  final String? value;
  final ValueChanged<String?> onChanged;

  @override
  Widget build(BuildContext context) {
    return DropdownButtonFormField<String>(
      initialValue: value,
      decoration: const InputDecoration(
        labelText: 'Etnia (raça/cor) *',
        helperText: 'Autodeclaração, categorias do IBGE. Você pode escolher "Prefiro não informar".',
        helperMaxLines: 2,
      ),
      items: [
        for (final e in ethnicities.entries) DropdownMenuItem(value: e.key, child: Text(e.value)),
      ],
      onChanged: onChanged,
      validator: (v) => v == null ? 'Escolha uma opção' : null,
    );
  }
}

/// Aviso de que participar do evento implica compartilhar os dados com as
/// empresas (Termo de Aceite). Usado no cadastro e no perfil.
class DataSharingNotice extends StatelessWidget {
  const DataSharingNotice({super.key});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Card(
      color: scheme.secondaryContainer,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(Icons.handshake_outlined, color: scheme.onSecondaryContainer),
          const SizedBox(width: 12),
          Expanded(
            child: Text(
              'Ao participar do evento, seus dados (nome, etnia se informada, curso, e-mail, CPF, telefone, '
              'universidade e LinkedIn) são compartilhados obrigatoriamente com as empresas: quem ler seu QR no '
              'estande e as empresas autorizadas pela organização a receber o mailing. Sem aceitar, não é possível participar.',
              style: TextStyle(color: scheme.onSecondaryContainer),
            ),
          ),
        ]),
      ),
    );
  }
}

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
  String? _ethnicity;
  // Termo de Aceite: obrigatório para criar a conta. Inclui o compartilhamento
  // dos dados com as empresas (condição para participar do evento).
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
        'ethnicity': _ethnicity,
        'course': _course.text.trim(),
        'cpf': _cpf.text.replaceAll(RegExp(r'\D'), ''),
        'phone': _phone.text.trim(),
        'university': _opt(_university),
        'acceptTerms': _terms,
      });
      if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);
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
          EthnicityField(value: _ethnicity, onChanged: (v) => setState(() => _ethnicity = v)),
          const SizedBox(height: 12),
          TextFormField(
            controller: _course,
            decoration: const InputDecoration(labelText: 'Curso *'),
            validator: (v) => (v == null || v.trim().length < 2) ? 'Informe seu curso' : null,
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
          TextFormField(
            controller: _phone,
            keyboardType: TextInputType.phone,
            decoration: const InputDecoration(labelText: 'Telefone / WhatsApp *'),
            validator: (v) => (v == null || v.replaceAll(RegExp(r'\D'), '').length < 8) ? 'Telefone inválido' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: _password,
            obscureText: true,
            decoration: const InputDecoration(labelText: 'Senha * (mínimo 8 caracteres)'),
            validator: (v) => (v == null || v.length < 8) ? 'Mínimo de 8 caracteres' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(controller: _university, decoration: const InputDecoration(labelText: 'Universidade')),
          const SizedBox(height: 12),
          const SizedBox(height: 4),
          const DataSharingNotice(),
          const SizedBox(height: 4),
          TermsCheckboxField(
            label:
                'Li e aceito o Termo de Aceite, incluindo o compartilhamento obrigatório dos meus dados com as empresas do evento',
            onChanged: (v) => _terms = v,
          ),
          const SizedBox(height: 12),
          BusyButton(label: 'Criar conta', onPressed: _submit),
        ]),
      ),
    );
  }
}
