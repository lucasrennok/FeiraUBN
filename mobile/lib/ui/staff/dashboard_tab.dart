import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../api/models.dart';
import '../../state/session.dart';
import '../shared/export_sheet.dart';
import '../shared/widgets.dart';
import 'mailing_access_screen.dart';
import 'map_editor_screen.dart';

/// Painel da organização (funcionalidade 6): empresas, participantes, faltas
/// e movimento de cada dia.
class DashboardTab extends StatelessWidget {
  const DashboardTab({super.key});

  @override
  Widget build(BuildContext context) {
    final api = context.read<Session>().api;
    return AsyncView<Dashboard>(
      load: api.dashboard,
      builder: (context, d, reload) {
        final maxDay = d.days.fold<int>(1, (m, x) => [m, x.checkins, x.interests].reduce((a, b) => a > b ? a : b));
        final maxTop = d.topCompanies.isEmpty ? 1 : d.topCompanies.first.value;
        return RefreshIndicator(
          onRefresh: reload,
          child: ListView(padding: const EdgeInsets.only(bottom: 24), children: [
            const SectionTitle('Visão geral'),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Wrap(spacing: 8, runSpacing: 8, children: [
                _Stat(label: 'Empresas aprovadas', value: d.companiesApproved, icon: Icons.business),
                _Stat(label: 'Solicitações pendentes', value: d.companiesPending, icon: Icons.hourglass_top),
                _Stat(label: 'Participantes inscritos', value: d.participantsRegistered, icon: Icons.groups),
                _Stat(label: 'Com conta no app', value: d.participantsWithApp, icon: Icons.phone_iphone),
                _Stat(label: 'Compareceram', value: d.attendedAnyDay, icon: Icons.how_to_reg),
                _Stat(
                  label: 'Faltaram (sem leitura)',
                  value: d.absentAllDays,
                  icon: Icons.person_off_outlined,
                  onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const AbsentScreen())),
                ),
              ]),
            ),
            const SectionTitle('Movimento por dia'),
            if (d.days.isEmpty)
              const Padding(
                  padding: EdgeInsets.all(16), child: Text('Ainda não há leituras nem dias do evento cadastrados.')),
            for (final day in d.days)
              Card(
                margin: const EdgeInsets.fromLTRB(12, 0, 12, 10),
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      Expanded(child: Text(day.title, style: Theme.of(context).textTheme.titleMedium)),
                      TextButton(
                        onPressed: () =>
                            Navigator.push(context, MaterialPageRoute(builder: (_) => AbsentScreen(day: day.day))),
                        child: Text('${day.absent} faltas'),
                      ),
                    ]),
                    _Bar(label: 'Entradas', value: day.checkins, max: maxDay, color: Colors.green.shade600),
                    _Bar(
                        label: 'Leituras nos estandes',
                        value: day.interests,
                        max: maxDay,
                        color: Colors.indigo.shade400),
                    _Bar(
                        label: 'Visitantes únicos nos estandes',
                        value: day.uniqueVisitorsAtStands,
                        max: maxDay,
                        color: Colors.orange.shade600),
                  ]),
                ),
              ),
            const SectionTitle('Ferramentas'),
            Card(
              margin: const EdgeInsets.fromLTRB(12, 0, 12, 10),
              child: Column(children: [
                ListTile(
                  leading: const Icon(Icons.map_outlined),
                  title: const Text('Mapa do evento'),
                  subtitle: const Text('Imagem da planta e posição dos estandes'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const MapEditorScreen())),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.lock_person_outlined),
                  title: const Text('Permissões de mailing'),
                  subtitle: const Text('Quais empresas podem exportar o mailing do evento'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const MailingAccessScreen())),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.file_download_outlined),
                  title: const Text('Exportar participantes (mailing completo)'),
                  subtitle: const Text('Nome, etnia, curso, e-mail, CPF e telefone; CSV ou Excel com senha'),
                  onTap: () => runProtectedExport(
                    context,
                    title: 'Exportar participantes (mailing completo)',
                    fetch: (format) => api.exportStaff('participants', format),
                  ),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.file_download_outlined),
                  title: const Text('Exportar leituras nos estandes'),
                  subtitle: const Text('Quem passou em qual empresa, com senha'),
                  onTap: () => runProtectedExport(
                    context,
                    title: 'Exportar leituras nos estandes',
                    fetch: (format) => api.exportStaff('interests', format),
                  ),
                ),
              ]),
            ),
            const SectionTitle('Empresas com mais interessados'),
            if (d.topCompanies.isEmpty)
              const Padding(padding: EdgeInsets.all(16), child: Text('Nenhuma leitura ainda.')),
            for (final t in d.topCompanies)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: _Bar(label: t.key, value: t.value, max: maxTop, color: Theme.of(context).colorScheme.primary),
              ),
          ]),
        );
      },
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat({required this.label, required this.value, required this.icon, this.onTap});
  final String label;
  final int value;
  final IconData icon;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final width = (MediaQuery.sizeOf(context).width - 24 - 8) / 2;
    return SizedBox(
      width: width,
      child: Card(
        margin: EdgeInsets.zero,
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(12),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Icon(icon, size: 20, color: Theme.of(context).colorScheme.primary),
              const SizedBox(height: 6),
              Text('$value', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.bold)),
              Text(label, style: Theme.of(context).textTheme.bodySmall),
            ]),
          ),
        ),
      ),
    );
  }
}

class _Bar extends StatelessWidget {
  const _Bar({required this.label, required this.value, required this.max, required this.color});
  final String label;
  final int value;
  final int max;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Text(label, style: Theme.of(context).textTheme.bodySmall)),
          Text('$value', style: const TextStyle(fontWeight: FontWeight.w600)),
        ]),
        const SizedBox(height: 2),
        ClipRRect(
          borderRadius: BorderRadius.circular(4),
          child: LinearProgressIndicator(
            value: max <= 0 ? 0 : value / max,
            minHeight: 8,
            color: color,
            backgroundColor: Theme.of(context).colorScheme.surfaceContainerHighest,
          ),
        ),
      ]),
    );
  }
}

/// Lista de quem faltou (sem leitura de QR na entrada) — num dia ou no total.
class AbsentScreen extends StatelessWidget {
  const AbsentScreen({super.key, this.day});
  final String? day;

  @override
  Widget build(BuildContext context) {
    final api = context.read<Session>().api;
    return Scaffold(
      appBar: AppBar(title: Text(day == null ? 'Faltaram em todos os dias' : 'Faltaram em $day')),
      body: AsyncView<List<Participant>>(
        load: () => api.absent(day: day),
        builder: (context, list, reload) => list.isEmpty
            ? const EmptyState(icon: Icons.celebration_outlined, text: 'Ninguém faltou!')
            : ListView.builder(
                itemCount: list.length,
                itemBuilder: (context, i) {
                  final p = list[i];
                  return ListTile(
                    title: Text(p.name),
                    subtitle: Text([p.email, p.subtitle].whereType<String>().where((s) => s.isNotEmpty).join(' · ')),
                  );
                },
              ),
      ),
    );
  }
}
