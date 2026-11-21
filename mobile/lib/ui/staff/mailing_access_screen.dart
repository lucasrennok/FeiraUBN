import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../api/models.dart';
import '../../state/session.dart';
import '../shared/widgets.dart';

/// Permissões de mailing: a organização escolhe quais empresas podem exportar
/// (CSV/Excel com senha) o mailing do evento.
///
/// Toda empresa começa SEM permissão. Aqui aparecem as aprovadas, cada uma com
/// um checkbox; ao salvar, a lista marcada vira a lista final (quem foi
/// desmarcado perde o acesso).
class MailingAccessScreen extends StatefulWidget {
  const MailingAccessScreen({super.key});

  @override
  State<MailingAccessScreen> createState() => _MailingAccessScreenState();
}

class _MailingAccessScreenState extends State<MailingAccessScreen> {
  List<Company>? _companies;
  Object? _error;
  Set<int> _saved = {};
  Set<int> _checked = {};
  String _filter = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final list = await context.read<Session>().api.staffCompanies('approved');
      list.sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
      _apply(list);
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  void _apply(List<Company> list) {
    if (!mounted) return;
    final allowed = {
      for (final c in list)
        if (c.mailingAccess) c.id
    };
    setState(() {
      _companies = list;
      _saved = allowed;
      _checked = {...allowed};
    });
  }

  bool get _dirty => _saved.length != _checked.length || !_saved.containsAll(_checked);

  Future<void> _save() async {
    final api = context.read<Session>().api;
    try {
      final list = await api.setMailingAccess(_checked.toList()..sort());
      list.sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
      _apply(list);
      if (mounted) showSnack(context, 'Permissões salvas: ${_saved.length} empresa(s) com acesso ao mailing');
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  Future<bool> _confirmDiscard() async {
    if (!_dirty) return true;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Descartar alterações?'),
        content: const Text('As permissões marcadas ainda não foram salvas.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Continuar editando')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Descartar')),
        ],
      ),
    );
    return ok ?? false;
  }

  @override
  Widget build(BuildContext context) {
    final companies = _companies;
    final shown = companies == null
        ? const <Company>[]
        : companies.where((c) => _filter.isEmpty || c.name.toLowerCase().contains(_filter)).toList();
    return PopScope(
      canPop: !_dirty,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        final nav = Navigator.of(context);
        if (await _confirmDiscard()) nav.pop();
      },
      child: Scaffold(
        appBar: AppBar(title: const Text('Permissões de mailing')),
        body: _error != null
            ? EmptyState(
                icon: Icons.cloud_off,
                text: errorText(_error!),
                action: OutlinedButton(onPressed: _load, child: const Text('Tentar de novo')),
              )
            : companies == null
                ? const Center(child: CircularProgressIndicator())
                : Column(children: [
                    const Card(
                      margin: EdgeInsets.fromLTRB(12, 12, 12, 0),
                      child: ListTile(
                        leading: Icon(Icons.lock_person_outlined),
                        title: Text('Quem pode exportar o mailing do evento'),
                        subtitle:
                            Text('Empresas marcadas baixam CSV/Excel com senha contendo nome, etnia, curso, e-mail, '
                                'CPF e telefone de todos os participantes que aceitaram o Termo de Aceite. '
                                'Toda empresa nova começa sem permissão.'),
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(12, 12, 12, 4),
                      child: TextField(
                        decoration: const InputDecoration(
                            prefixIcon: Icon(Icons.search), hintText: 'Buscar empresa', isDense: true),
                        onChanged: (v) => setState(() => _filter = v.trim().toLowerCase()),
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      child: Row(children: [
                        Expanded(child: Text('${_checked.length} de ${companies.length} com permissão')),
                        TextButton(
                          onPressed: _checked.isEmpty ? null : () => setState(() => _checked.clear()),
                          child: const Text('Desmarcar todas'),
                        ),
                      ]),
                    ),
                    Expanded(
                      child: companies.isEmpty
                          ? const EmptyState(icon: Icons.business_outlined, text: 'Nenhuma empresa aprovada ainda.')
                          : RefreshIndicator(
                              onRefresh: _load,
                              child: ListView.builder(
                                itemCount: shown.length,
                                itemBuilder: (_, i) {
                                  final c = shown[i];
                                  final changed = _checked.contains(c.id) != _saved.contains(c.id);
                                  return CheckboxListTile(
                                    controlAffinity: ListTileControlAffinity.leading,
                                    value: _checked.contains(c.id),
                                    onChanged: (v) =>
                                        setState(() => v == true ? _checked.add(c.id) : _checked.remove(c.id)),
                                    title: Text(c.name),
                                    subtitle: Text([
                                      if (c.tierLabel.isNotEmpty) 'Cota ${c.tierLabel}',
                                      if (changed) 'alteração não salva',
                                    ].join(' · ')),
                                  );
                                },
                              ),
                            ),
                    ),
                    SafeArea(
                      top: false,
                      child: Padding(
                        padding: const EdgeInsets.all(12),
                        child: SizedBox(
                          width: double.infinity,
                          child: BusyButton(
                              label: 'Salvar permissões', icon: Icons.save_outlined, onPressed: _dirty ? _save : null),
                        ),
                      ),
                    ),
                  ]),
      ),
    );
  }
}
