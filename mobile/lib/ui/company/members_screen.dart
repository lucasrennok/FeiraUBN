import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../api/api_client.dart';
import '../../api/models.dart';
import '../../state/session.dart';
import '../shared/terms_screen.dart';
import '../shared/widgets.dart';

/// Funcionários da empresa (só a conta principal acessa).
///
/// Cada funcionário tem login próprio (e-mail ou usuário) e as mesmas
/// funcionalidades da conta da empresa: ler QR, lista de interesse, sorteios e
/// exportação. Só a conta principal cadastra, desativa e troca senhas.
class MembersScreen extends StatefulWidget {
  const MembersScreen({super.key});

  @override
  State<MembersScreen> createState() => _MembersScreenState();
}

class _MembersScreenState extends State<MembersScreen> {
  int _version = 0;

  void _reload() => setState(() => _version++);

  Future<void> _add() async {
    final created = await Navigator.push<bool>(context, MaterialPageRoute(builder: (_) => const _MemberFormScreen()));
    if (created == true) _reload();
  }

  Future<void> _toggle(Member m) async {
    final api = context.read<Session>().api;
    final disabling = m.active;
    if (disabling) {
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text('Desativar ${m.name ?? m.email}?'),
          content:
              const Text('O funcionário é desconectado na hora e não consegue mais entrar. Você pode reativar depois.'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancelar')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Desativar')),
          ],
        ),
      );
      if (ok != true) return;
    }
    try {
      await api.updateMember(m.id, {'status': disabling ? 'disabled' : 'active'});
      _reload();
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  Future<void> _resetPassword(Member m) async {
    final api = context.read<Session>().api;
    final ctrl = TextEditingController();
    final pw = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Nova senha para ${m.name ?? m.email}'),
        content: TextField(
          controller: ctrl,
          obscureText: true,
          decoration: const InputDecoration(labelText: 'Nova senha (mínimo 8 caracteres)'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancelar')),
          FilledButton(onPressed: () => Navigator.pop(ctx, ctrl.text), child: const Text('Salvar')),
        ],
      ),
    );
    if (pw == null) return;
    if (pw.length < 8) {
      if (mounted) showSnack(context, 'A senha precisa de pelo menos 8 caracteres', error: true);
      return;
    }
    try {
      await api.resetMemberPassword(m.id, pw);
      if (mounted) showSnack(context, 'Senha alterada. Informe o funcionário por um canal seguro.');
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final api = context.read<Session>().api;
    return Scaffold(
      appBar: AppBar(title: const Text('Funcionários da empresa')),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _add,
        icon: const Icon(Icons.person_add_alt),
        label: const Text('Cadastrar'),
      ),
      body: AsyncView<List<Member>>(
        key: ValueKey(_version),
        load: api.members,
        builder: (context, list, reload) => RefreshIndicator(
          onRefresh: reload,
          child: ListView(padding: const EdgeInsets.only(bottom: 96), children: [
            const Padding(
              padding: EdgeInsets.all(16),
              child: Text('Cadastre quem vai trabalhar no estande. Cada pessoa entra com o próprio usuário e senha '
                  'e pode ler QR Codes, ver os interessados, fazer sorteios e exportar a lista.'),
            ),
            for (final m in list)
              ListTile(
                leading: CircleAvatar(child: Icon(m.isOwner ? Icons.star : Icons.badge_outlined)),
                title: Text(m.name ?? m.email),
                subtitle: Text([
                  m.isOwner ? 'Conta principal' : (m.jobTitle ?? 'Funcionário'),
                  if (m.username != null) 'usuário: ${m.username}',
                  m.email,
                  if (!m.active) 'DESATIVADO',
                  if (!m.isOwner && !m.termsAccepted) 'ainda não aceitou o termo (aceita no 1º login)',
                ].join('\n')),
                isThreeLine: true,
                trailing: m.isOwner
                    ? null
                    : PopupMenuButton<String>(
                        onSelected: (v) => v == 'toggle' ? _toggle(m) : _resetPassword(m),
                        itemBuilder: (_) => [
                          PopupMenuItem(value: 'toggle', child: Text(m.active ? 'Desativar' : 'Reativar')),
                          const PopupMenuItem(value: 'password', child: Text('Definir nova senha')),
                        ],
                      ),
              ),
          ]),
        ),
      ),
    );
  }
}

class _MemberFormScreen extends StatefulWidget {
  const _MemberFormScreen();

  @override
  State<_MemberFormScreen> createState() => _MemberFormScreenState();
}

class _MemberFormScreenState extends State<_MemberFormScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _title = TextEditingController();
  final _email = TextEditingController();
  final _username = TextEditingController();
  final _password = TextEditingController();
  bool _terms = false;

  static final _userRe = RegExp(r'^[a-z0-9][a-z0-9._-]{2,39}$');

  @override
  void dispose() {
    for (final c in [_name, _title, _email, _username, _password]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    final api = context.read<Session>().api;
    try {
      await api.createMember({
        'name': _name.text.trim(),
        'jobTitle': _title.text.trim(),
        'email': _email.text.trim(),
        'username': _username.text.trim().toLowerCase(),
        'password': _password.text,
        'acceptTerms': _terms,
      });
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Cadastrar funcionário')),
      body: Form(
        key: _form,
        child: ListView(padding: const EdgeInsets.all(20), children: [
          TextFormField(
            controller: _name,
            textCapitalization: TextCapitalization.words,
            decoration: const InputDecoration(labelText: 'Nome *'),
            validator: (v) => (v == null || v.trim().length < 2) ? 'Obrigatório' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: _title,
            decoration: const InputDecoration(labelText: 'Cargo *', hintText: 'Ex.: Analista de RH'),
            validator: (v) => (v == null || v.trim().length < 2) ? 'Obrigatório' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: _email,
            keyboardType: TextInputType.emailAddress,
            decoration: const InputDecoration(labelText: 'E-mail *'),
            validator: (v) => (v == null || !v.contains('@')) ? 'E-mail inválido' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: _username,
            autocorrect: false,
            decoration: const InputDecoration(labelText: 'Usuário de login *', hintText: 'Ex.: maria.rh'),
            validator: (v) => _userRe.hasMatch((v ?? '').trim().toLowerCase())
                ? null
                : '3 a 40 caracteres: letras minúsculas, números, ponto, - ou _',
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: _password,
            obscureText: true,
            decoration: const InputDecoration(
              labelText: 'Senha inicial * (mínimo 8 caracteres)',
              helperText: 'Passe a senha ao funcionário por um canal seguro; ele pode trocá-la no app.',
            ),
            validator: (v) => (v == null || v.length < 8) ? 'Mínimo de 8 caracteres' : null,
          ),
          const SizedBox(height: 12),
          TermsCheckboxField(
            label: 'O funcionário foi informado do Termo de Aceite (ele também vai aceitá-lo no primeiro acesso)',
            onChanged: (v) => _terms = v,
          ),
          const SizedBox(height: 12),
          BusyButton(label: 'Cadastrar', onPressed: _submit),
        ]),
      ),
    );
  }
}
