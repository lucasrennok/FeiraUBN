import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../api/models.dart';
import '../../state/scan_queue.dart';
import '../../state/session.dart';
import '../shared/companies_screen.dart';
import '../shared/qr_scanner.dart';
import '../shared/widgets.dart';
import 'company_form_screen.dart';
import 'dashboard_tab.dart';
import 'mailing_access_screen.dart';
import 'missions_admin.dart';

class StaffHome extends StatefulWidget {
  const StaffHome({super.key});

  @override
  State<StaffHome> createState() => _StaffHomeState();
}

class _StaffHomeState extends State<StaffHome> {
  int _tab = 0;

  @override
  Widget build(BuildContext context) {
    final queue = context.watch<ScanQueue>();
    final session = context.read<Session>();
    const titles = ['Entrada', 'Empresas', 'Missões', 'Painel'];
    const pages = [_GateTab(), _RequestsTab(), MissionsAdminTab(), DashboardTab()];
    return Scaffold(
      appBar: AppBar(
        title: Text(titles[_tab]),
        actions: [
          if (queue.pending > 0)
            TextButton.icon(
              onPressed: queue.flush,
              icon: const Icon(Icons.cloud_upload_outlined),
              label: Text('${queue.pending} pendente(s)'),
            ),
          IconButton(tooltip: 'Sair', onPressed: session.logout, icon: const Icon(Icons.logout)),
        ],
      ),
      body: pages[_tab],
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.qr_code_scanner), label: 'Entrada'),
          NavigationDestination(icon: Icon(Icons.how_to_reg_outlined), label: 'Empresas'),
          NavigationDestination(icon: Icon(Icons.emoji_events_outlined), label: 'Missões'),
          NavigationDestination(icon: Icon(Icons.insights_outlined), label: 'Painel'),
        ],
      ),
    );
  }
}

/// Portaria: leitura do QR de entrada (funcionalidade 1).
class _GateTab extends StatefulWidget {
  const _GateTab();

  @override
  State<_GateTab> createState() => _GateTabState();
}

class _GateTabState extends State<_GateTab> {
  String _gate = 'Portão 1';

  @override
  Widget build(BuildContext context) {
    final queue = context.read<ScanQueue>();
    return QrScannerPanel(
      newLabel: 'Entrada liberada',
      repeatLabel: 'Já entrou hoje',
      header: Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
        child: Row(children: [
          const Text('Local: '),
          const SizedBox(width: 8),
          DropdownButton<String>(
            value: _gate,
            items: const ['Portão 1', 'Portão 2', 'Portão 3', 'Credenciamento']
                .map((g) => DropdownMenuItem(value: g, child: Text(g)))
                .toList(),
            onChanged: (v) => setState(() => _gate = v ?? _gate),
          ),
        ]),
      ),
      onScan: (code) => queue.submit('checkin', {'qr': code, 'gate': _gate}),
    );
  }
}

/// Solicitações de empresas (funcionalidade 2).
class _RequestsTab extends StatefulWidget {
  const _RequestsTab();

  @override
  State<_RequestsTab> createState() => _RequestsTabState();
}

class _RequestsTabState extends State<_RequestsTab> {
  String _status = 'pending';
  int _version = 0; // força recarregar a lista após aprovar/recusar

  Future<void> _approve(Company c) async {
    final api = context.read<Session>().api;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Aprovar ${c.name}?'),
        content: Text('CNPJ ${c.cnpjFormatted}\nResponsável: ${c.contactName ?? '—'}\n${c.contactEmail ?? ''}'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancelar')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Aprovar')),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await api.approveCompany(c.id);
      if (mounted) {
        showSnack(context, '${c.name} aprovada');
        setState(() => _version++);
      }
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  Future<void> _reject(Company c) async {
    final api = context.read<Session>().api;
    final note = TextEditingController();
    final reason = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Recusar ${c.name}?'),
        content: TextField(controller: note, decoration: const InputDecoration(labelText: 'Motivo (a empresa verá)')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancelar')),
          FilledButton(onPressed: () => Navigator.pop(ctx, note.text.trim()), child: const Text('Recusar')),
        ],
      ),
    );
    if (reason == null) return;
    if (reason.length < 3) {
      if (mounted) showSnack(context, 'Informe o motivo da recusa', error: true);
      return;
    }
    try {
      await api.rejectCompany(c.id, reason);
      if (mounted) {
        showSnack(context, '${c.name} recusada');
        setState(() => _version++);
      }
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  Future<void> _create() async {
    final created =
        await Navigator.push<bool>(context, MaterialPageRoute(builder: (_) => const StaffCompanyFormScreen()));
    // Empresa cadastrada pelo staff já entra aprovada: mostra a lista de aprovadas.
    if (created == true && mounted) {
      setState(() {
        _status = 'approved';
        _version++;
      });
    }
  }

  Future<void> _mailing() async {
    await Navigator.push<void>(context, MaterialPageRoute(builder: (_) => const MailingAccessScreen()));
    if (mounted) setState(() => _version++);
  }

  @override
  Widget build(BuildContext context) {
    final api = context.read<Session>().api;
    return Column(children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(12, 12, 12, 0),
        child: Wrap(spacing: 8, runSpacing: 8, children: [
          FilledButton.tonalIcon(
            onPressed: _create,
            icon: const Icon(Icons.add_business_outlined),
            label: const Text('Cadastrar empresa (já aprovada)'),
          ),
          OutlinedButton.icon(
            onPressed: _mailing,
            icon: const Icon(Icons.lock_person_outlined),
            label: const Text('Permissões de mailing'),
          ),
        ]),
      ),
      Padding(
        padding: const EdgeInsets.all(12),
        child: SegmentedButton<String>(
          segments: const [
            ButtonSegment(value: 'pending', label: Text('Pendentes')),
            ButtonSegment(value: 'approved', label: Text('Aprovadas')),
            ButtonSegment(value: 'rejected', label: Text('Recusadas')),
          ],
          selected: {_status},
          onSelectionChanged: (s) => setState(() => _status = s.first),
        ),
      ),
      Expanded(
        child: AsyncView<List<Company>>(
          key: ValueKey('$_status-$_version'),
          load: () => api.staffCompanies(_status),
          builder: (context, list, reload) {
            if (list.isEmpty) {
              return EmptyState(
                icon: Icons.inbox_outlined,
                text: _status == 'pending' ? 'Nenhuma solicitação pendente' : 'Nada por aqui',
                action: OutlinedButton(onPressed: reload, child: const Text('Atualizar')),
              );
            }
            return RefreshIndicator(
              onRefresh: reload,
              child: ListView.builder(
                itemCount: list.length,
                itemBuilder: (context, i) {
                  final c = list[i];
                  return Card(
                    margin: const EdgeInsets.fromLTRB(12, 0, 12, 10),
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          CompanyLogo(company: c, size: 40),
                          const SizedBox(width: 12),
                          Expanded(child: Text(c.name, style: Theme.of(context).textTheme.titleMedium)),
                        ]),
                        const SizedBox(height: 8),
                        if (c.cnpj != null) Text('CNPJ: ${c.cnpjFormatted}'),
                        if (c.contactName != null) Text('Responsável: ${c.contactName}'),
                        if (c.contactEmail != null) Text(c.contactEmail!),
                        if (c.website != null) Text(c.website!),
                        if (c.description != null) ...[
                          const SizedBox(height: 6),
                          Text(c.description!, maxLines: 3, overflow: TextOverflow.ellipsis),
                        ],
                        if (c.reviewNote != null && _status == 'rejected') Text('Motivo: ${c.reviewNote}'),
                        if (_status == 'pending')
                          Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                            TextButton(onPressed: () => _reject(c), child: const Text('Recusar')),
                            const SizedBox(width: 8),
                            FilledButton(onPressed: () => _approve(c), child: const Text('Aprovar')),
                          ]),
                      ]),
                    ),
                  );
                },
              ),
            );
          },
        ),
      ),
    ]);
  }
}
