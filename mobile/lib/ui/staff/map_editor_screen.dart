import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../api/models.dart';
import '../../state/session.dart';
import '../shared/event_map.dart';
import '../shared/widgets.dart';

/// Staff: define a imagem da planta e posiciona cada estande no mapa.
/// Escolha o estande na lista e toque no mapa onde ele fica.
class MapEditorScreen extends StatefulWidget {
  const MapEditorScreen({super.key});

  @override
  State<MapEditorScreen> createState() => _MapEditorScreenState();
}

class _MapEditorScreenState extends State<MapEditorScreen> {
  EventMapData? _data;
  int? _selected;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final api = context.read<Session>().api;
    try {
      final d = await api.eventMap();
      if (mounted) setState(() => _data = d);
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _place(Offset f) async {
    final id = _selected;
    if (id == null) {
      showSnack(context, 'Escolha primeiro o estande na lista abaixo');
      return;
    }
    final api = context.read<Session>().api;
    try {
      await api.setStandPosition(id, double.parse(f.dx.toStringAsFixed(4)), double.parse(f.dy.toStringAsFixed(4)));
      await _load();
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  Future<void> _remove(int id) async {
    try {
      await context.read<Session>().api.setStandPosition(id, null, null);
      await _load();
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  Future<void> _editImage() async {
    final ctrl = TextEditingController(text: _data?.imageUrl ?? '');
    final url = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Imagem da planta'),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          TextField(
            controller: ctrl,
            keyboardType: TextInputType.url,
            decoration: const InputDecoration(labelText: 'Link da imagem (https://)', hintText: 'https://…/planta.png'),
          ),
          const SizedBox(height: 8),
          const Text('Use uma imagem na proporção 4:3 (ex.: 1600×1200). Deixe vazio para usar a grade.'),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancelar')),
          FilledButton(onPressed: () => Navigator.pop(ctx, ctrl.text.trim()), child: const Text('Salvar')),
        ],
      ),
    );
    if (url == null || !mounted) return;
    try {
      await context.read<Session>().api.setEventMapImage(url.isEmpty ? null : url);
      await _load();
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = _data;
    final scheme = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Mapa do evento'),
        actions: [
          IconButton(tooltip: 'Imagem da planta', onPressed: _editImage, icon: const Icon(Icons.image_outlined))
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : d == null
              ? EmptyState(
                  icon: Icons.cloud_off,
                  text: 'Não foi possível carregar o mapa',
                  action: OutlinedButton(onPressed: _load, child: const Text('Tentar de novo')))
              : ListView(padding: const EdgeInsets.all(12), children: [
                  Text(
                    _selected == null
                        ? 'Escolha um estande na lista e toque no mapa para posicioná-lo.'
                        : 'Toque no mapa onde fica: ${d.stands.firstWhere((s) => s.company.id == _selected).company.name}',
                    style: Theme.of(context).textTheme.bodyMedium,
                  ),
                  const SizedBox(height: 8),
                  EventMapView(
                    imageUrl: d.imageUrl,
                    stands: d.stands,
                    selectedCompanyId: _selected,
                    colorFor: (s) => s.company.id == _selected ? scheme.error : scheme.primary,
                    onTapMap: _place,
                    onTapStand: (s) => setState(() => _selected = s.company.id),
                  ),
                  const SizedBox(height: 8),
                  for (final s in d.stands)
                    ListTile(
                      selected: s.company.id == _selected,
                      leading: Icon(s.company.onMap ? Icons.location_on : Icons.location_off_outlined),
                      title: Text(s.company.name),
                      subtitle:
                          Text(s.company.onMap ? (s.company.location ?? 'Posicionado') : 'Ainda não está no mapa'),
                      onTap: () => setState(() => _selected = s.company.id),
                      trailing: s.company.onMap
                          ? IconButton(
                              tooltip: 'Tirar do mapa',
                              icon: const Icon(Icons.clear),
                              onPressed: () => _remove(s.company.id))
                          : null,
                    ),
                ]),
    );
  }
}
