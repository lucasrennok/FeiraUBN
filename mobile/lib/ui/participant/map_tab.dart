import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../api/models.dart';
import '../../state/session.dart';
import '../shared/event_map.dart';
import '../shared/widgets.dart';

/// Mapa do evento (participante): onde fica cada estande, por onde a pessoa já
/// passou (QR lido pela empresa) e anotações pessoais por estande.
class EventMapTab extends StatefulWidget {
  const EventMapTab({super.key});

  @override
  State<EventMapTab> createState() => _EventMapTabState();
}

class _EventMapTabState extends State<EventMapTab> {
  int _version = 0;
  String _filter = 'all'; // all | todo | visited | want

  static const _scanned = Color(0xFF2E7D32);
  static const _marked = Color(0xFF00838F);
  static const _want = Color(0xFFEF6C00);

  Color _colorFor(StandInfo s, Color fallback) {
    if (s.scannedAt != null) return _scanned;
    if (s.markedVisited) return _marked;
    if (s.wantToVisit) return _want;
    return fallback;
  }

  bool _matches(StandInfo s) => switch (_filter) {
        'todo' => !s.visited,
        'visited' => s.visited,
        'want' => s.wantToVisit,
        _ => true,
      };

  Future<void> _open(StandInfo stand) async {
    final changed = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _StandSheet(stand: stand),
    );
    if (changed == true && mounted) setState(() => _version++);
  }

  @override
  Widget build(BuildContext context) {
    final api = context.read<Session>().api;
    final primary = Theme.of(context).colorScheme.primary;
    return AsyncView<EventMapData>(
      key: ValueKey(_version),
      load: api.myStands,
      builder: (context, data, reload) {
        final visited = data.stands.where((s) => s.visited).length;
        final list = data.stands.where(_matches).toList();
        return RefreshIndicator(
          onRefresh: reload,
          child: ListView(padding: const EdgeInsets.only(bottom: 24), children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
              child: Text('Você passou por $visited de ${data.stands.length} estandes',
                  style: Theme.of(context).textTheme.titleMedium),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: EventMapView(
                imageUrl: data.imageUrl,
                stands: data.stands,
                colorFor: (s) => _colorFor(s, primary),
                onTapStand: _open,
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
              child: MapLegend(items: [
                (_scanned, 'QR lido no estande'),
                (_marked, 'Marquei como visitado'),
                (_want, 'Quero visitar'),
                (primary, 'Ainda não fui'),
              ]),
            ),
            if (data.stands.any((s) => !s.company.onMap))
              const Padding(
                padding: EdgeInsets.fromLTRB(16, 8, 16, 0),
                child: Text('Alguns estandes ainda não foram posicionados no mapa: veja a lista abaixo.'),
              ),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.fromLTRB(12, 12, 12, 4),
              child: Row(children: [
                for (final f in const [('all', 'Todos'), ('todo', 'Faltam'), ('visited', 'Visitados'), ('want', 'Quero visitar')])
                  Padding(
                    padding: const EdgeInsets.all(4),
                    child: ChoiceChip(
                      label: Text(f.$2),
                      selected: _filter == f.$1,
                      onSelected: (_) => setState(() => _filter = f.$1),
                    ),
                  ),
              ]),
            ),
            if (list.isEmpty)
              const Padding(padding: EdgeInsets.all(24), child: Text('Nenhum estande neste filtro.', textAlign: TextAlign.center)),
            for (final s in list)
              ListTile(
                leading: Icon(s.visited ? Icons.check_circle : Icons.storefront_outlined, color: _colorFor(s, primary)),
                title: Text(s.company.name),
                subtitle: Text(
                  [
                    s.company.location,
                    if (s.scannedAt != null) 'QR lido em ${formatDateTime(s.scannedAt)}',
                    if (s.note != null && s.note!.isNotEmpty) '📝 ${s.note}',
                  ].whereType<String>().where((x) => x.isNotEmpty).join('\n'),
                ),
                isThreeLine: s.note != null && s.note!.isNotEmpty,
                trailing: s.wantToVisit ? const Icon(Icons.flag, color: _want) : null,
                onTap: () => _open(s),
              ),
          ]),
        );
      },
    );
  }
}

class _StandSheet extends StatefulWidget {
  const _StandSheet({required this.stand});
  final StandInfo stand;

  @override
  State<_StandSheet> createState() => _StandSheetState();
}

class _StandSheetState extends State<_StandSheet> {
  late final TextEditingController _note;
  late bool _visited;
  late bool _want;

  @override
  void initState() {
    super.initState();
    _note = TextEditingController(text: widget.stand.note ?? '');
    _visited = widget.stand.markedVisited;
    _want = widget.stand.wantToVisit;
  }

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final api = context.read<Session>().api;
    try {
      await api.saveStandNote(widget.stand.company.id, note: _note.text.trim(), visited: _visited, wantToVisit: _want);
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.stand;
    final theme = Theme.of(context);
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(s.company.name, style: theme.textTheme.titleLarge),
          if (s.company.location != null) Text(s.company.location!, style: theme.textTheme.bodyMedium),
          const SizedBox(height: 8),
          if (s.scannedAt != null)
            Chip(
              avatar: const Icon(Icons.verified, size: 18),
              label: Text('Visita confirmada: QR lido em ${formatDateTime(s.scannedAt)}'),
            )
          else
            const Text('A visita é confirmada quando a empresa lê o seu QR Code no estande.'),
          if (s.company.description != null && s.company.description!.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(s.company.description!, maxLines: 4, overflow: TextOverflow.ellipsis),
          ],
          const SizedBox(height: 8),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            value: _visited,
            onChanged: (v) => setState(() => _visited = v),
            title: const Text('Marquei como visitado'),
            subtitle: const Text('Anotação só sua; não conta para as missões.'),
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            value: _want,
            onChanged: (v) => setState(() => _want = v),
            title: const Text('Quero visitar'),
          ),
          TextField(
            controller: _note,
            maxLines: 3,
            maxLength: 1000,
            decoration: const InputDecoration(labelText: 'Minhas anotações', hintText: 'Ex.: perguntar sobre o programa de estágio'),
          ),
          const SizedBox(height: 8),
          BusyButton(label: 'Salvar', onPressed: _save),
        ]),
      ),
    );
  }
}
