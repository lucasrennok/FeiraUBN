import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../state/session.dart';
import '../auth/register_company_screen.dart' show cnpjValid;
import '../shared/widgets.dart';

/// Cadastro de empresa pela organização (staff/admin).
///
/// A empresa já nasce APROVADA: não passa pela lista de pendentes, porque quem
/// cadastrou foi a própria organização. Opcionalmente cria o login da conta
/// principal da empresa, que aceita o Termo de Aceite no primeiro acesso.
class StaffCompanyFormScreen extends StatefulWidget {
  const StaffCompanyFormScreen({super.key});

  @override
  State<StaffCompanyFormScreen> createState() => _StaffCompanyFormScreenState();
}

class _StaffCompanyFormScreenState extends State<StaffCompanyFormScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _cnpj = TextEditingController();
  final _location = TextEditingController();
  final _website = TextEditingController();
  final _description = TextEditingController();
  final _contact = TextEditingController();
  final _contactEmail = TextEditingController();
  final _phone = TextEditingController();
  final _loginEmail = TextEditingController();
  final _password = TextEditingController();
  String? _tier;
  bool _createLogin = true;

  @override
  void dispose() {
    for (final c in [
      _name,
      _cnpj,
      _location,
      _website,
      _description,
      _contact,
      _contactEmail,
      _phone,
      _loginEmail,
      _password
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  String? _opt(TextEditingController c) => c.text.trim().isEmpty ? null : c.text.trim();

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    final api = context.read<Session>().api;
    final cnpj = _cnpj.text.replaceAll(RegExp(r'\D'), '');
    try {
      await api.staffCreateCompany({
        'name': _name.text.trim(),
        if (cnpj.isNotEmpty) 'cnpj': cnpj,
        if (_tier != null) 'tier': _tier,
        'location': _opt(_location),
        'website': _opt(_website) ?? '',
        'description': _opt(_description),
        'contactName': _opt(_contact),
        'contactEmail': _opt(_contactEmail),
        'contactPhone': _opt(_phone),
        if (_createLogin)
          'account': {
            'email': _loginEmail.text.trim().toLowerCase(),
            'password': _password.text,
            'name': _opt(_contact),
          },
      });
      if (!mounted) return;
      showSnack(context, '${_name.text.trim()} cadastrada e aprovada');
      Navigator.pop(context, true);
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Cadastrar empresa')),
      body: Form(
        key: _form,
        child: ListView(padding: const EdgeInsets.all(20), children: [
          const Card(
            child: ListTile(
              leading: Icon(Icons.verified_outlined),
              title: Text('A empresa já entra aprovada'),
              subtitle: Text('Cadastros feitos pela organização não passam pela lista de pendentes.'),
            ),
          ),
          const SizedBox(height: 16),
          TextFormField(
            controller: _name,
            decoration: const InputDecoration(labelText: 'Nome da empresa *'),
            validator: (v) => (v == null || v.trim().length < 2) ? 'Obrigatório' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: _cnpj,
            keyboardType: TextInputType.number,
            decoration: const InputDecoration(labelText: 'CNPJ', hintText: '00.000.000/0000-00'),
            validator: (v) => (v == null || v.trim().isEmpty || cnpjValid(v)) ? null : 'CNPJ inválido',
          ),
          const SizedBox(height: 12),
          DropdownButtonFormField<String?>(
            initialValue: _tier,
            decoration: const InputDecoration(labelText: 'Cota'),
            items: const [
              DropdownMenuItem(value: null, child: Text('Sem cota')),
              DropdownMenuItem(value: 'master', child: Text('Master')),
              DropdownMenuItem(value: 'jornada', child: Text('Jornada')),
              DropdownMenuItem(value: 'encontro', child: Text('Encontro')),
            ],
            onChanged: (v) => setState(() => _tier = v),
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: _location,
            decoration: const InputDecoration(labelText: 'Local do estande', hintText: 'Ex.: Pavilhão A, estande 12'),
          ),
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
            decoration: const InputDecoration(labelText: 'Descrição (aparece na vitrine)', alignLabelWithHint: true),
          ),
          const SectionTitle('Responsável'),
          TextFormField(controller: _contact, decoration: const InputDecoration(labelText: 'Nome do responsável')),
          const SizedBox(height: 12),
          TextFormField(
            controller: _contactEmail,
            keyboardType: TextInputType.emailAddress,
            decoration: const InputDecoration(labelText: 'E-mail de contato'),
            validator: (v) => (v == null || v.trim().isEmpty || v.contains('@')) ? null : 'E-mail inválido',
          ),
          const SizedBox(height: 12),
          TextFormField(
              controller: _phone,
              keyboardType: TextInputType.phone,
              decoration: const InputDecoration(labelText: 'Telefone')),
          const SizedBox(height: 8),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            value: _createLogin,
            onChanged: (v) => setState(() => _createLogin = v),
            title: const Text('Criar login da conta principal da empresa'),
            subtitle: const Text('A empresa usa este login para ler QR Codes e cadastrar os funcionários.'),
          ),
          if (_createLogin) ...[
            TextFormField(
              controller: _loginEmail,
              keyboardType: TextInputType.emailAddress,
              decoration: const InputDecoration(labelText: 'E-mail de login *'),
              validator: (v) => (v == null || !v.contains('@')) ? 'E-mail inválido' : null,
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _password,
              obscureText: true,
              decoration: const InputDecoration(
                labelText: 'Senha inicial * (mínimo 8 caracteres)',
                helperText: 'Passe a senha à empresa por um canal seguro; ela pode trocá-la no app.',
              ),
              validator: (v) => (v == null || v.length < 8) ? 'Mínimo de 8 caracteres' : null,
            ),
          ],
          const SizedBox(height: 20),
          BusyButton(label: 'Cadastrar e aprovar', onPressed: _submit),
        ]),
      ),
    );
  }
}
