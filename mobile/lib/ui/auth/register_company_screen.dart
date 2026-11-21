import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../state/session.dart';
import '../shared/terms_screen.dart';
import '../shared/widgets.dart';

/// Validação de CNPJ (dígitos verificadores) — a API valida de novo.
bool cnpjValid(String raw) {
  final d = raw.replaceAll(RegExp(r'\D'), '');
  if (d.length != 14 || RegExp(r'^(\d)\1{13}$').hasMatch(d)) return false;
  int calc(List<int> w) {
    var sum = 0;
    for (var i = 0; i < w.length; i++) {
      sum += int.parse(d[i]) * w[i];
    }
    final r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  }

  return calc([5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) == int.parse(d[12]) &&
      calc([6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) == int.parse(d[13]);
}

class RegisterCompanyScreen extends StatefulWidget {
  const RegisterCompanyScreen({super.key});

  @override
  State<RegisterCompanyScreen> createState() => _RegisterCompanyScreenState();
}

class _RegisterCompanyScreenState extends State<RegisterCompanyScreen> {
  final _form = GlobalKey<FormState>();
  final _company = TextEditingController();
  final _cnpj = TextEditingController();
  final _contact = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _phone = TextEditingController();
  final _website = TextEditingController();
  final _description = TextEditingController();
  bool _terms = false;

  @override
  void dispose() {
    for (final c in [_company, _cnpj, _contact, _email, _password, _phone, _website, _description]) {
      c.dispose();
    }
    super.dispose();
  }

  String? _opt(TextEditingController c) => c.text.trim().isEmpty ? null : c.text.trim();

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    try {
      await context.read<Session>().registerCompany({
        'companyName': _company.text.trim(),
        'cnpj': _cnpj.text.trim(),
        'contactName': _contact.text.trim(),
        'email': _email.text.trim(),
        'password': _password.text,
        'contactPhone': _opt(_phone),
        'website': _opt(_website),
        'description': _opt(_description),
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
      appBar: AppBar(title: const Text('Solicitar participação')),
      body: Form(
        key: _form,
        child: ListView(padding: const EdgeInsets.all(20), children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Row(children: [
                const Icon(Icons.verified_user_outlined),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    'Sua solicitação será analisada pela organização da feira. '
                    'Você poderá ler QR Codes e montar sua lista de interesse depois da aprovação.',
                    style: Theme.of(context).textTheme.bodyMedium,
                  ),
                ),
              ]),
            ),
          ),
          const SizedBox(height: 16),
          TextFormField(
            controller: _company,
            decoration: const InputDecoration(labelText: 'Nome da empresa *'),
            validator: (v) => (v == null || v.trim().length < 2) ? 'Obrigatório' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: _cnpj,
            keyboardType: TextInputType.number,
            decoration: const InputDecoration(labelText: 'CNPJ *', hintText: '00.000.000/0000-00'),
            validator: (v) => cnpjValid(v ?? '') ? null : 'CNPJ inválido',
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: _contact,
            decoration: const InputDecoration(labelText: 'Nome do responsável *'),
            validator: (v) => (v == null || v.trim().length < 2) ? 'Obrigatório' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: _email,
            keyboardType: TextInputType.emailAddress,
            decoration: const InputDecoration(labelText: 'E-mail corporativo (login) *'),
            validator: (v) => (v == null || !v.contains('@')) ? 'E-mail inválido' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: _password,
            obscureText: true,
            decoration: const InputDecoration(labelText: 'Senha * (mínimo 8 caracteres)'),
            validator: (v) => (v == null || v.length < 8) ? 'Mínimo de 8 caracteres' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
              controller: _phone,
              keyboardType: TextInputType.phone,
              decoration: const InputDecoration(labelText: 'Telefone')),
          const SizedBox(height: 12),
          TextFormField(
            controller: _website,
            keyboardType: TextInputType.url,
            decoration: const InputDecoration(labelText: 'Site', hintText: 'https://'),
            validator: (v) => (v == null || v.isEmpty || v.startsWith('http')) ? null : 'Comece com https://',
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: _description,
            maxLines: 4,
            maxLength: 2000,
            decoration:
                const InputDecoration(labelText: 'Descrição (aparece para os participantes)', alignLabelWithHint: true),
          ),
          TermsCheckboxField(onChanged: (v) => _terms = v),
          const SizedBox(height: 12),
          BusyButton(label: 'Enviar solicitação', onPressed: _submit),
        ]),
      ),
    );
  }
}
