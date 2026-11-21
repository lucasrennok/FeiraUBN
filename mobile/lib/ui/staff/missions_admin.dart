import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../api/api_client.dart';
import '../../api/models.dart';
import '../../state/session.dart';
import '../shared/qr_capture_page.dart';
import '../shared/widgets.dart';

const missionTypes = [
  ('stands_visited', 'Quantidade de estandes visitados'),
  ('specific_stands', 'Visitar estandes específicos'),
  ('checkin_days', 'Dias de presença no evento'),
];

/// Missões (staff): cadastro, quem concluiu e o balcão de prêmios.
class MissionsAdminTab extends StatefulWidget {
  const MissionsAdminTab({super.key});

  @override
  State<MissionsAdminTab> createState() => _MissionsAdminTabState();
}

class _MissionsAdminTabState extends State<MissionsAdminTab> {
  int _version = 0;

  Future<void> _edit([Mission? m]) async {
    final saved = await Navigator.push<bool>(context, MaterialPageRoute(builder: (_) => MissionFormScreen(mission: m)));
    if (saved == true && mounted) setState(() => _version++);
  }

  @override
  Widget build(BuildContext context) {
    final api = context.read<Session>().api;
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        heroTag: 'new-mission',
        onPressed: () => _edit(),
        icon: const Icon(Icons.add),
        label: const Text('Nova missão'),
      ),
      body: AsyncView<List<Mission>>(
        key: ValueKey(_version),
        load: api.staffMissions,
        builder: (context, list, reload) => RefreshIndicator(
          onRefresh: reload,
          child: ListView(padding: const EdgeInsets.fromLTRB(12, 12, 12, 96), children: [
            Card(
              color: Theme.of(context).colorScheme.primaryContainer,
              child: ListTile(
                leading: const Icon(Icons.qr_code_scanner),
                title: const Text('Balcão de prêmios'),
                subtitle: const Text('Leia o QR do participante para ver as missões concluídas e entregar o prêmio'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const RewardDeskScreen())),
              ),
            ),
            if (list.isEmpty)
              const Padding(
                padding: EdgeInsets.all(24),
                child: Text('Nenhuma missão cadastrada. Crie a missão geral, por exemplo "Visite 5 estandes".',
                    textAlign: TextAlign.center),
              ),
            for (final m in list)
              Card(
                child: ListTile(
                  leading: Icon(m.active ? Icons.flag : Icons.flag_outlined, color: m.active ? null : Colors.grey),
                  title: Text(m.title + (m.active ? '' : ' (desativada)')),
                  subtitle: Text([
                    '${m.typeLabel} · meta ${m.target}',
                    if (m.reward != null) 'Prêmio: ${m.reward}',
                    '${m.completedCount} concluíram · ${m.redeemedCount} retiraram o prêmio',
                  ].join('\n')),
                  isThreeLine: true,
                  onTap: () =>
                      Navigator.push(context, MaterialPageRoute(builder: (_) => MissionCompletionsScreen(mission: m))),
                  trailing: IconButton(icon: const Icon(Icons.edit_outlined), onPressed: () => _edit(m)),
                ),
              ),
          ]),
        ),
      ),
    );
  }
}

class MissionFormScreen extends StatefulWidget {
  const MissionFormScreen({super.key, this.mission});
  final Mission? mission;

  @override
  State<MissionFormScreen> createState() => _MissionFormScreenState();
}

class _MissionFormScreenState extends State<MissionFormScreen> {
  final _form = GlobalKey<FormState>();
  late final TextEditingController _title;
  late final TextEditingController _description;
  late final TextEditingController _reward;
  late final TextEditingController _target;
  late String _type;
  late Set<int> _companies;
  late bool _active;
  late final Future<List<Company>> _approved;

  @override
  void initState() {
    super.initState();
    final m = widget.mission;
    _title = TextEditingController(text: m?.title ?? '');
    _description = TextEditingController(text: m?.description ?? '');
    _reward = TextEditingController(text: m?.reward ?? '');
    _target = TextEditingController(text: m == null ? '5' : '${m.target}');
    _type = m?.type ?? 'stands_visited';
    _companies = {...?m?.companyIds};
    _active = m?.active ?? true;
    _approved = context.read<Session>().api.companies();
  }

  @override
  void dispose() {
    for (final c in [_title, _description, _reward, _target]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    if (_type == 'specific_stands' && _companies.isEmpty) {
      showSnack(context, 'Escolha pelo menos um estande', error: true);
      return;
    }
    final api = context.read<Session>().api;
    try {
      await api.saveMission(widget.mission?.id, {
        'title': _title.text.trim(),
        'description': _description.text.trim(),
        'reward': _reward.text.trim(),
        'type': _type,
        'active': _active,
        if (_type == 'specific_stands') 'companyIds': _companies.toList() else 'target': int.parse(_target.text.trim()),
      });
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  Future<void> _delete() async {
    final m = widget.mission!;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Excluir "${m.title}"?'),
        content: const Text('Se algum prêmio já foi entregue, a missão é só desativada (o histórico é mantido).'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancelar')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Excluir')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await context.read<Session>().api.deleteMission(m.id);
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final editing = widget.mission != null;
    return Scaffold(
      appBar: AppBar(
        title: Text(editing ? 'Editar missão' : 'Nova missão'),
        actions: [
          if (editing) IconButton(tooltip: 'Excluir', onPressed: _delete, icon: const Icon(Icons.delete_outline))
        ],
      ),
      body: Form(
        key: _form,
        child: ListView(padding: const EdgeInsets.all(20), children: [
          TextFormField(
            controller: _title,
            decoration: const InputDecoration(labelText: 'Título *', hintText: 'Ex.: Explorador da feira'),
            validator: (v) => (v == null || v.trim().length < 2) ? 'Obrigatório' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: _description,
            maxLines: 3,
            decoration: const InputDecoration(labelText: 'Descrição', alignLabelWithHint: true),
          ),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            initialValue: _type,
            decoration: const InputDecoration(labelText: 'Tipo de missão'),
            items: [for (final t in missionTypes) DropdownMenuItem(value: t.$1, child: Text(t.$2))],
            onChanged: (v) => setState(() => _type = v ?? _type),
          ),
          const SizedBox(height: 12),
          if (_type != 'specific_stands')
            TextFormField(
              controller: _target,
              keyboardType: TextInputType.number,
              decoration: InputDecoration(
                labelText: _type == 'checkin_days' ? 'Quantos dias de presença? *' : 'Quantos estandes diferentes? *',
              ),
              validator: (v) {
                final n = int.tryParse((v ?? '').trim());
                return (n == null || n < 1 || n > 500) ? 'Número de 1 a 500' : null;
              },
            )
          else
            FutureBuilder<List<Company>>(
              future: _approved,
              builder: (context, snap) {
                if (!snap.hasData) return const LinearProgressIndicator();
                return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('Estandes da missão (${_companies.length})', style: Theme.of(context).textTheme.titleSmall),
                  for (final c in snap.data!)
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      value: _companies.contains(c.id),
                      title: Text(c.name),
                      onChanged: (v) => setState(() {
                        if (v == true) {
                          _companies.add(c.id);
                        } else {
                          _companies.remove(c.id);
                        }
                      }),
                    ),
                ]);
              },
            ),
          const SizedBox(height: 12),
          TextFormField(
              controller: _reward, decoration: const InputDecoration(labelText: 'Prêmio', hintText: 'Ex.: Caneca UBN')),
          const SizedBox(height: 12),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            value: _active,
            onChanged: (v) => setState(() => _active = v),
            title: const Text('Ativa (aparece para os participantes)'),
          ),
          const SizedBox(height: 16),
          BusyButton(label: 'Salvar', onPressed: _save),
        ]),
      ),
    );
  }
}

class MissionCompletionsScreen extends StatelessWidget {
  const MissionCompletionsScreen({super.key, required this.mission});
  final Mission mission;

  @override
  Widget build(BuildContext context) {
    final api = context.read<Session>().api;
    return Scaffold(
      appBar: AppBar(title: Text(mission.title)),
      body: AsyncView<List<MissionCompletion>>(
        load: () => api.missionCompletions(mission.id),
        builder: (context, list, reload) => list.isEmpty
            ? const EmptyState(icon: Icons.hourglass_empty, text: 'Ninguém concluiu esta missão ainda.')
            : RefreshIndicator(
                onRefresh: reload,
                child: ListView.builder(
                  itemCount: list.length,
                  itemBuilder: (context, i) {
                    final c = list[i];
                    return ListTile(
                      leading: Icon(c.redeemedAt != null ? Icons.card_giftcard : Icons.check_circle_outline),
                      title: Text(c.participant.name),
                      subtitle: Text([
                        c.participant.subtitle,
                        c.redeemedAt != null
                            ? 'Prêmio entregue em ${formatDateTime(c.redeemedAt)}'
                            : 'Prêmio ainda não retirado',
                      ].where((s) => s.isNotEmpty).join('\n')),
                    );
                  },
                ),
              ),
      ),
    );
  }
}

/// Balcão de prêmios: lê o QR, mostra as missões da pessoa e entrega o prêmio.
class RewardDeskScreen extends StatefulWidget {
  const RewardDeskScreen({super.key});

  @override
  State<RewardDeskScreen> createState() => _RewardDeskScreenState();
}

class _RewardDeskScreenState extends State<RewardDeskScreen> {
  String? _qr;
  RewardLookup? _lookup;
  bool _loading = false;

  Future<void> _scan() async {
    final code = await Navigator.push<String>(
      context,
      MaterialPageRoute(builder: (_) => const QrCapturePage(title: 'QR do participante')),
    );
    if (code == null || !mounted) return;
    _qr = code;
    await _load();
  }

  Future<void> _load() async {
    final api = context.read<Session>().api;
    setState(() => _loading = true);
    try {
      final r = await api.rewardLookup(_qr!);
      if (mounted) setState(() => _lookup = r);
    } catch (e) {
      if (mounted) {
        setState(() => _lookup = null);
        showSnack(context, errorText(e), error: true);
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _redeem(Mission m) async {
    final api = context.read<Session>().api;
    try {
      final result = await api.redeemMission(m.id, _qr!);
      if (!mounted) return;
      showSnack(context,
          result == 'redeemed' ? 'Prêmio "${m.reward ?? m.title}" entregue' : 'Este prêmio já tinha sido entregue');
      await _load();
    } on ApiException catch (e) {
      if (mounted) showSnack(context, e.message, error: true);
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = _lookup;
    return Scaffold(
      appBar: AppBar(title: const Text('Balcão de prêmios')),
      floatingActionButton: FloatingActionButton.extended(
        heroTag: 'reward-scan',
        onPressed: _scan,
        icon: const Icon(Icons.qr_code_scanner),
        label: Text(l == null ? 'Ler QR do participante' : 'Próximo participante'),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : l == null
              ? const EmptyState(
                  icon: Icons.card_giftcard,
                  text: 'Leia o QR Code do participante para ver as missões e entregar os prêmios.')
              : ListView(padding: const EdgeInsets.fromLTRB(12, 12, 12, 96), children: [
                  ListTile(
                    leading: const CircleAvatar(child: Icon(Icons.person)),
                    title: Text(l.participant.name, style: Theme.of(context).textTheme.titleLarge),
                    subtitle: Text(l.participant.subtitle),
                  ),
                  for (final m in l.missions)
                    Card(
                      child: ListTile(
                        leading: Icon(
                          m.redeemedAt != null
                              ? Icons.card_giftcard
                              : (m.completed ? Icons.check_circle : Icons.timelapse),
                          color: m.completed && m.redeemedAt == null ? const Color(0xFF2E7D32) : null,
                        ),
                        title: Text(m.title),
                        subtitle: Text([
                          if (m.reward != null) 'Prêmio: ${m.reward}',
                          m.redeemedAt != null
                              ? 'Entregue em ${formatDateTime(m.redeemedAt)}'
                              : m.completed
                                  ? 'Concluída'
                                  : 'Progresso: ${m.current} de ${m.target}',
                        ].join('\n')),
                        trailing: m.completed && m.redeemedAt == null
                            ? FilledButton(onPressed: () => _redeem(m), child: const Text('Entregar'))
                            : null,
                      ),
                    ),
                ]),
    );
  }
}
