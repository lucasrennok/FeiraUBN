import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../api/models.dart';
import '../../state/session.dart';
import 'widgets.dart';

/// Vitrine das empresas aprovadas (funcionalidade 3).
class CompaniesScreen extends StatefulWidget {
  const CompaniesScreen({super.key});

  @override
  State<CompaniesScreen> createState() => _CompaniesScreenState();
}

class _CompaniesScreenState extends State<CompaniesScreen> {
  String _query = '';
  String _tier = '';

  @override
  Widget build(BuildContext context) {
    final api = context.read<Session>().api;
    return AsyncView<List<Company>>(
      load: () => api.companies(),
      builder: (context, all, reload) {
        final q = _query.toLowerCase();
        final list = all.where((c) {
          final okTier = _tier.isEmpty || c.tier == _tier;
          final okText =
              q.isEmpty || c.name.toLowerCase().contains(q) || (c.description ?? '').toLowerCase().contains(q);
          return okTier && okText;
        }).toList();
        return RefreshIndicator(
          onRefresh: reload,
          child: ListView(children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
              child: TextField(
                decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Buscar empresa ou área'),
                onChanged: (v) => setState(() => _query = v),
              ),
            ),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Row(children: [
                for (final t in const [
                  ('', 'Todas'),
                  ('master', 'Master'),
                  ('jornada', 'Jornada'),
                  ('encontro', 'Encontro')
                ])
                  Padding(
                    padding: const EdgeInsets.all(4),
                    child: ChoiceChip(
                      label: Text(t.$2),
                      selected: _tier == t.$1,
                      onSelected: (_) => setState(() => _tier = t.$1),
                    ),
                  ),
              ]),
            ),
            if (list.isEmpty)
              const EmptyState(icon: Icons.business, text: 'Nenhuma empresa encontrada')
            else
              for (final c in list) _CompanyTile(company: c),
          ]),
        );
      },
    );
  }
}

class CompanyLogo extends StatelessWidget {
  const CompanyLogo({super.key, required this.company, this.size = 48});
  final Company company;
  final double size;

  @override
  Widget build(BuildContext context) {
    final fallback = CircleAvatar(
      radius: size / 2,
      child: Text(company.name.isEmpty ? '?' : company.name[0].toUpperCase()),
    );
    final url = company.logoUrl;
    if (url == null || !url.startsWith('http') || url.endsWith('.svg')) return fallback;
    return ClipRRect(
      borderRadius: BorderRadius.circular(8),
      child: Container(
        width: size,
        height: size,
        color: Colors.white,
        padding: const EdgeInsets.all(4),
        child: Image.network(url, fit: BoxFit.contain, errorBuilder: (_, __, ___) => fallback),
      ),
    );
  }
}

class _CompanyTile extends StatelessWidget {
  const _CompanyTile({required this.company});
  final Company company;

  @override
  Widget build(BuildContext context) {
    return ListTile(
      leading: CompanyLogo(company: company),
      title: Text(company.name),
      subtitle: Text(
        [company.tierLabel, company.location].whereType<String>().where((s) => s.isNotEmpty).join(' · '),
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
      ),
      trailing: const Icon(Icons.chevron_right),
      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => CompanyDetailScreen(company: company))),
    );
  }
}

class CompanyDetailScreen extends StatelessWidget {
  const CompanyDetailScreen({super.key, required this.company});
  final Company company;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(company.name)),
      body: ListView(padding: const EdgeInsets.all(20), children: [
        Row(children: [
          CompanyLogo(company: company, size: 72),
          const SizedBox(width: 16),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(company.name, style: theme.textTheme.titleLarge),
              if (company.tierLabel.isNotEmpty) Chip(label: Text('Cota ${company.tierLabel}')),
            ]),
          ),
        ]),
        if (company.location != null) ...[
          const SizedBox(height: 16),
          ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.place_outlined),
              title: Text(company.location!)),
        ],
        const SizedBox(height: 8),
        Text(
            company.description?.isNotEmpty == true
                ? company.description!
                : 'A empresa ainda não escreveu uma descrição.',
            style: theme.textTheme.bodyLarge),
        if (company.website != null) ...[
          const SizedBox(height: 16),
          OutlinedButton.icon(
            onPressed: () => openLink(context, company.website),
            icon: const Icon(Icons.open_in_new),
            label: const Text('Site da empresa'),
          ),
        ],
      ]),
    );
  }
}
