import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../api/models.dart';
import '../../state/session.dart';
import '../shared/widgets.dart';

/// Missões da feira (gamificação). O progresso conta quando a empresa lê o
/// QR Code no estande ou quando a entrada é registrada na portaria.
class MissionsTab extends StatelessWidget {
  const MissionsTab({super.key});

  @override
  Widget build(BuildContext context) {
    final api = context.read<Session>().api;
    return AsyncView<List<Mission>>(
      load: api.myMissions,
      builder: (context, missions, reload) {
        if (missions.isEmpty) {
          return EmptyState(
            icon: Icons.emoji_events_outlined,
            text: 'Nenhuma missão disponível ainda.\nVolte durante o evento!',
            action: OutlinedButton(onPressed: reload, child: const Text('Atualizar')),
          );
        }
        final done = missions.where((m) => m.completed).length;
        return RefreshIndicator(
          onRefresh: reload,
          child: ListView(padding: const EdgeInsets.fromLTRB(12, 12, 12, 24), children: [
            Card(
              child: ListTile(
                leading: const Icon(Icons.emoji_events, color: Colors.amber, size: 36),
                title: Text('$done de ${missions.length} missões concluídas'),
                subtitle: const Text('Peça para as empresas lerem seu QR Code nos estandes. '
                    'Ao concluir uma missão, retire o prêmio no balcão da organização mostrando seu QR Code.'),
              ),
            ),
            const SizedBox(height: 4),
            for (final m in missions) _MissionCard(mission: m),
          ]),
        );
      },
    );
  }
}

class _MissionCard extends StatelessWidget {
  const _MissionCard({required this.mission});
  final Mission mission;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final m = mission;
    final color = m.redeemedAt != null
        ? Colors.grey
        : m.completed
            ? const Color(0xFF2E7D32)
            : theme.colorScheme.primary;
    final status = m.redeemedAt != null
        ? 'Prêmio retirado em ${formatDateTime(m.redeemedAt)}'
        : m.completed
            ? 'Concluída! Retire o prêmio no balcão da organização'
            : '${m.current} de ${m.target}';
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Icon(m.completed ? Icons.check_circle : Icons.flag_outlined, color: color),
            const SizedBox(width: 8),
            Expanded(child: Text(m.title, style: theme.textTheme.titleMedium)),
          ]),
          if (m.description != null && m.description!.isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(m.description!),
          ],
          if (m.reward != null && m.reward!.isNotEmpty) ...[
            const SizedBox(height: 6),
            Row(children: [
              const Icon(Icons.card_giftcard, size: 18),
              const SizedBox(width: 6),
              Expanded(child: Text('Prêmio: ${m.reward}')),
            ]),
          ],
          const SizedBox(height: 10),
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: LinearProgressIndicator(value: m.progress, minHeight: 8, color: color),
          ),
          const SizedBox(height: 6),
          Text(status, style: theme.textTheme.bodySmall?.copyWith(color: color, fontWeight: FontWeight.w600)),
        ]),
      ),
    );
  }
}
