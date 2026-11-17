import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../api/models.dart';
import '../../state/scan_queue.dart';
import '../../state/session.dart';
import '../shared/event_map.dart';
import '../shared/export_sheet.dart';
import '../shared/qr_scanner.dart';
import '../shared/widgets.dart';
import 'members_screen.dart';
import 'raffles_tab.dart';

/// Empresa ainda não aprovada (ou recusada) pela organização.
class CompanyPendingScreen extends StatelessWidget {
  const CompanyPendingScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    final c = session.account!.company!;
    final rejected = c.status == 'rejected';
    return Scaffold(
      appBar: AppBar(title: Text(c.name)),
      body: EmptyState(
        icon: rejected ? Icons.cancel_outlined : Icons.hourglass_top,
        text: rejected
            ? 'Sua solicitação foi recusada.${c.reviewNote != null ? '\nMotivo: ${c.reviewNote}' : ''}'
            : 'Solicitação enviada!\nA organização da feira vai analisar os dados da empresa. '
                'Você receberá acesso à leitura de QR Codes assim que for aprovada.',
        action: Column(mainAxisSize: MainAxisSize.min, children: [
          FilledButton.icon(
            onPressed: () async {
              try {
                await session.refresh();
              } catch (e) {
                if (context.mounted) showSnack(context, errorText(e), error: true);
              }
            },
            icon: const Icon(Icons.refresh),
            label: const Text('Verificar aprovação'),
          ),
          const SizedBox(height: 8),
          TextButton(onPressed: session.logout, child: const Text('Sair')),
        ]),
      ),
    );
  }
}

class CompanyHome extends StatefulWidget {
  const CompanyHome({super.key});

  @override
  State<CompanyHome> createState() => _CompanyHomeState();
}

class _CompanyHomeState extends State<CompanyHome> {
  int _tab = 0;

  @override
  Widget build(BuildContext context) {
    final company = context.watch<Session>().account!.company!;
    final queue = context.watch<ScanQueue>();
    const pages = [_ScanTab(), InterestListTab(), RafflesTab(), _CompanyProfileTab()];
    return Scaffold(
      appBar: AppBar(
        title: Text(company.name),
        actions: [
          if (queue.pending > 0)
            TextButton.icon(
              onPressed: queue.flush,
              icon: const Icon(Icons.cloud_upload_outlined),
              label: Text('${queue.pending} pendente(s)'),
            ),
        ],
      ),
      body: pages[_tab],
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.qr_code_scanner), label: 'Ler QR'),
          NavigationDestination(icon: Icon(Icons.list_alt), label: 'Interessados'),
          NavigationDestination(icon: Icon(Icons.casino_outlined), label: 'Sorteios'),
          NavigationDestination(icon: Icon(Icons.storefront_outlined), label: 'Empresa'),
        ],
      ),
    );
  }
}

/// Leitura no estande → lista de interesse (funcionalidade 4).
class _ScanTab extends StatelessWidget {
  const _ScanTab();

  @override
  Widget build(BuildContext context) {
    final queue = context.read<ScanQueue>();
    return QrScannerPanel(
      newLabel: 'Adicionado à lista de interesse',
      repeatLabel: 'Já estava na sua lista',
      onScan: (code) => queue.submit('interest', {'qr': code}),
      resultExtra: (r) {
        final p = r.participant;
        if (p == null) return const SizedBox.shrink();
        if (!p.shareContact) {
          return const Padding(
            padding: EdgeInsets.only(top: 6),
            child: Text('Esta pessoa optou por não compartilhar o contato.'),
          );
        }
        return Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Text([p.email, p.phone, p.linkedinUrl].whereType<String>().join('\n')),
        );
      },
    );
  }
}

class InterestListTab extends StatelessWidget {
  const InterestListTab({super.key});

  String _asText(List<InterestEntry> list) => list
      .map((i) => [i.participant.name, i.participant.email, i.participant.phone, i.participant.linkedinUrl]
          .whereType<String>()
          .join(' | '))
      .join('\n');

  @override
  Widget build(BuildContext context) {
    final api = context.read<Session>().api;
    return AsyncView<List<InterestEntry>>(
      load: api.interests,
      builder: (context, list, reload) {
        if (list.isEmpty) {
          return EmptyState(
            icon: Icons.people_outline,
            text: 'Ninguém na lista ainda.\nLeia o QR Code dos participantes no estande.',
            action: OutlinedButton(onPressed: reload, child: const Text('Atualizar')),
          );
        }
        return RefreshIndicator(
          onRefresh: reload,
          child: ListView.separated(
            itemCount: list.length + 1,
            separatorBuilder: (_, __) => const Divider(height: 1),
            itemBuilder: (context, i) {
              if (i == 0) {
                return ListTile(
                  title: Text('${list.length} interessado(s)'),
                  subtitle: Text('${list.where((e) => e.awarded).length} já premiado(s) em sorteio'),
                  trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                    IconButton(
                      tooltip: 'Copiar contatos',
                      icon: const Icon(Icons.copy),
                      onPressed: () async {
                        await Clipboard.setData(ClipboardData(text: _asText(list)));
                        if (context.mounted) showSnack(context, 'Contatos copiados');
                      },
                    ),
                    IconButton(
                      tooltip: 'Exportar (CSV/Excel com senha)',
                      icon: const Icon(Icons.file_download_outlined),
                      onPressed: () => runProtectedExport(
                        context,
                        title: 'Exportar interessados',
                        fetch: api.exportCompanyInterests,
                      ),
                    ),
                  ]),
                );
              }
              final e = list[i - 1];
              return _InterestTile(entry: e, onChanged: reload);
            },
          ),
        );
      },
    );
  }
}

class _InterestTile extends StatelessWidget {
  const _InterestTile({required this.entry, required this.onChanged});
  final InterestEntry entry;
  final Future<void> Function() onChanged;

  Future<void> _edit(BuildContext context) async {
    final api = context.read<Session>().api;
    final note = TextEditingController(text: entry.note ?? '');
    int? rating = entry.rating;
    final save = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: Text(entry.participant.name),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            Row(mainAxisAlignment: MainAxisAlignment.center, children: [
              for (var s = 1; s <= 5; s++)
                IconButton(
                  onPressed: () => setLocal(() => rating = s),
                  icon: Icon((rating ?? 0) >= s ? Icons.star : Icons.star_border, color: Colors.amber),
                ),
            ]),
            TextField(controller: note, maxLines: 3, decoration: const InputDecoration(labelText: 'Anotação')),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancelar')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Salvar')),
          ],
        ),
      ),
    );
    if (save != true) return;
    try {
      await api.updateInterest(entry.id, note: note.text.trim().isEmpty ? null : note.text.trim(), rating: rating);
      await onChanged();
    } catch (e) {
      if (context.mounted) showSnack(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = entry.participant;
    final lines = [p.subtitle, p.email, p.phone].whereType<String>().where((s) => s.isNotEmpty).join('\n');
    final meta = [
      if (entry.capturedAt != null) formatDateTime(entry.capturedAt),
      if (entry.scannedBy != null) 'lido por ${entry.scannedBy}',
    ].join(' · ');
    return ListTile(
      isThreeLine: true,
      title: Row(children: [
        Expanded(child: Text(p.name)),
        if (entry.awarded)
          const Padding(
            padding: EdgeInsets.only(right: 6),
            child: Chip(
              label: Text('Já premiado', style: TextStyle(fontSize: 11)),
              visualDensity: VisualDensity.compact,
              padding: EdgeInsets.zero,
            ),
          ),
        if (entry.rating != null) Text('★' * entry.rating!, style: const TextStyle(color: Colors.amber)),
      ]),
      subtitle: Text([lines, meta, if (entry.note != null) '📝 ${entry.note}'].where((s) => s.isNotEmpty).join('\n')),
      onTap: () => _edit(context),
      trailing: p.linkedinUrl == null
          ? null
          : IconButton(
              tooltip: 'Abrir LinkedIn',
              icon: const Icon(Icons.open_in_new),
              onPressed: () => openLink(context, p.linkedinUrl),
            ),
    );
  }
}

class _CompanyProfileTab extends StatefulWidget {
  const _CompanyProfileTab();

  @override
  State<_CompanyProfileTab> createState() => _CompanyProfileTabState();
}

class _CompanyProfileTabState extends State<_CompanyProfileTab> {
  late final TextEditingController _description;
  late final TextEditingController _website;
  late final TextEditingController _phone;

  @override
  void initState() {
    super.initState();
    final c = context.read<Session>().account!.company!;
    _description = TextEditingController(text: c.description ?? '');
    _website = TextEditingController(text: c.website ?? '');
    _phone = TextEditingController(text: c.contactPhone ?? '');
    // Atualiza a conta ao abrir: a permissão de mailing pode ter sido dada
    // (ou retirada) pela organização depois do login.
    context.read<Session>().refresh().catchError((_) {});
  }

  @override
  void dispose() {
    _description.dispose();
    _website.dispose();
    _phone.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final session = context.read<Session>();
    try {
      await session.api.updateCompanyProfile({
        'description': _description.text.trim(),
        'website': _website.text.trim(),
        'contactPhone': _phone.text.trim(),
      });
      await session.refresh();
      if (mounted) showSnack(context, 'Dados salvos');
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    final acc = session.account!;
    final c = acc.company!;
    return ListView(padding: const EdgeInsets.all(20), children: [
      Text(c.name, style: Theme.of(context).textTheme.titleLarge),
      Text([c.tierLabel, c.location, c.cnpjFormatted].whereType<String>().where((s) => s.isNotEmpty).join(' · ')),
      const SizedBox(height: 8),
      ListTile(
        contentPadding: EdgeInsets.zero,
        leading: Icon(acc.isCompanyOwner ? Icons.star : Icons.badge_outlined),
        title: Text(acc.name ?? acc.email),
        subtitle: Text(acc.isCompanyOwner ? 'Conta principal da empresa' : (acc.jobTitle ?? 'Funcionário')),
      ),
      if (acc.isCompanyOwner)
        Card(
          child: ListTile(
            leading: const Icon(Icons.groups_outlined),
            title: const Text('Funcionários da empresa'),
            subtitle: const Text('Cadastre quem vai trabalhar no estande'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const MembersScreen())),
          ),
        ),
      Card(
        child: ListTile(
          leading: const Icon(Icons.map_outlined),
          title: const Text('Mapa do evento'),
          subtitle: const Text('Veja onde fica o seu estande'),
          trailing: const Icon(Icons.chevron_right),
          onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => CompanyMapScreen(companyId: c.id))),
        ),
      ),
      Card(
        child: ListTile(
          leading: const Icon(Icons.file_download_outlined),
          title: const Text('Exportar interessados'),
          subtitle: const Text('CSV ou Excel protegido por senha'),
          trailing: const Icon(Icons.chevron_right),
          onTap: () => runProtectedExport(context, title: 'Exportar interessados', fetch: session.api.exportCompanyInterests),
        ),
      ),
      if (c.mailingAccess)
        Card(
          child: ListTile(
            leading: const Icon(Icons.contact_mail_outlined),
            title: const Text('Exportar mailing do evento'),
            subtitle: const Text('Liberado pela organização. Participantes que autorizaram o compartilhamento: '
                'nome, etnia, curso, e-mail, CPF e telefone. CSV ou Excel com senha.'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => runProtectedExport(context, title: 'Exportar mailing do evento', fetch: session.api.exportCompanyMailing),
          ),
        ),
      const SizedBox(height: 16),
      TextField(
        controller: _description,
        maxLines: 5,
        maxLength: 2000,
        decoration: const InputDecoration(labelText: 'Descrição na vitrine', alignLabelWithHint: true),
      ),
      const SizedBox(height: 12),
      TextField(controller: _website, keyboardType: TextInputType.url, decoration: const InputDecoration(labelText: 'Site')),
      const SizedBox(height: 12),
      TextField(controller: _phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Telefone')),
      const SizedBox(height: 16),
      BusyButton(label: 'Salvar', onPressed: _save),
      const SizedBox(height: 24),
      OutlinedButton.icon(
        onPressed: () => showChangePasswordDialog(context),
        icon: const Icon(Icons.password),
        label: const Text('Trocar minha senha'),
      ),
      const SizedBox(height: 8),
      OutlinedButton.icon(onPressed: session.logout, icon: const Icon(Icons.logout), label: const Text('Sair')),
    ]);
  }
}

/// Planta do evento vista pela empresa, com o próprio estande destacado.
class CompanyMapScreen extends StatelessWidget {
  const CompanyMapScreen({super.key, required this.companyId});
  final int companyId;

  @override
  Widget build(BuildContext context) {
    final api = context.read<Session>().api;
    final scheme = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(title: const Text('Mapa do evento')),
      body: AsyncView<EventMapData>(
        load: api.eventMap,
        builder: (context, data, reload) => ListView(padding: const EdgeInsets.all(12), children: [
          EventMapView(
            imageUrl: data.imageUrl,
            stands: data.stands,
            selectedCompanyId: companyId,
            colorFor: (s) => s.company.id == companyId ? scheme.error : scheme.primary,
          ),
          const SizedBox(height: 8),
          if (!data.stands.any((s) => s.company.id == companyId && s.company.onMap))
            const Text('Seu estande ainda não foi posicionado no mapa pela organização.'),
        ]),
      ),
    );
  }
}
