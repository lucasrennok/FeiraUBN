import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../api/models.dart';
import '../../state/session.dart';
import '../shared/widgets.dart';

/// Sorteios da empresa entre quem passou no estande (lista de interesse).
/// Quem já foi sorteado fica como "já premiado" e não entra de novo.
class RafflesTab extends StatefulWidget {
  const RafflesTab({super.key});

  @override
  State<RafflesTab> createState() => _RafflesTabState();
}

class _RafflesTabState extends State<RafflesTab> {
  int _version = 0;

  Future<void> _draw(RaffleBoard board) async {
    final api = context.read<Session>().api;
    final title = TextEditingController();
    final prize = TextEditingController();
    var count = 1;
    final form = GlobalKey<FormState>();
    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('Novo sorteio'),
          content: Form(
            key: form,
            child: SingleChildScrollView(
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                TextFormField(
                  controller: title,
                  decoration: const InputDecoration(labelText: 'Nome do sorteio *', hintText: 'Ex.: Sorteio da manhã'),
                  validator: (v) => (v == null || v.trim().length < 2) ? 'Obrigatório' : null,
                ),
                const SizedBox(height: 12),
                TextFormField(
                    controller: prize,
                    decoration: const InputDecoration(labelText: 'Prêmio', hintText: 'Ex.: Fone de ouvido')),
                const SizedBox(height: 16),
                Row(children: [
                  const Expanded(child: Text('Quantas pessoas sortear?')),
                  IconButton(
                    onPressed: count > 1 ? () => setLocal(() => count--) : null,
                    icon: const Icon(Icons.remove_circle_outline),
                  ),
                  Text('$count', style: Theme.of(ctx).textTheme.titleLarge),
                  IconButton(
                    onPressed:
                        count < board.eligible && count < board.maxPerDraw ? () => setLocal(() => count++) : null,
                    icon: const Icon(Icons.add_circle_outline),
                  ),
                ]),
                Text('${board.eligible} pessoa(s) concorrendo', style: Theme.of(ctx).textTheme.bodySmall),
              ]),
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancelar')),
            FilledButton(
              onPressed: () {
                if (form.currentState!.validate()) Navigator.pop(ctx, true);
              },
              child: const Text('Sortear'),
            ),
          ],
        ),
      ),
    );
    if (go != true || !mounted) return;
    try {
      final raffle = await api.drawRaffle(
        title: title.text.trim(),
        prize: prize.text.trim().isEmpty ? null : prize.text.trim(),
        count: count,
      );
      if (!mounted) return;
      await showDialog<void>(context: context, builder: (_) => _WinnersDialog(raffle: raffle));
      if (mounted) setState(() => _version++);
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final api = context.read<Session>().api;
    return AsyncView<RaffleBoard>(
      key: ValueKey(_version),
      load: api.raffles,
      builder: (context, board, reload) => RefreshIndicator(
        onRefresh: reload,
        child: ListView(padding: const EdgeInsets.fromLTRB(12, 12, 12, 24), children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  _Count(label: 'Interessados', value: board.interested),
                  _Count(label: 'Já premiados', value: board.awarded),
                  _Count(label: 'Concorrendo', value: board.eligible),
                ]),
                const SizedBox(height: 12),
                const Text('O sorteio é feito entre quem passou no seu estande (QR lido). '
                    'Cada pessoa só pode ser premiada uma vez pela sua empresa.'),
                const SizedBox(height: 12),
                BusyButton(
                  label: board.eligible == 0 ? 'Ninguém para sortear' : 'Fazer sorteio',
                  icon: Icons.casino_outlined,
                  onPressed: board.eligible == 0 ? null : () => _draw(board),
                ),
              ]),
            ),
          ),
          if (board.raffles.isNotEmpty) const SectionTitle('Sorteios realizados'),
          for (final r in board.raffles)
            Card(
              child: ExpansionTile(
                leading: const Icon(Icons.emoji_events_outlined),
                title: Text(r.title),
                subtitle: Text([
                  if (r.prize != null) 'Prêmio: ${r.prize}',
                  '${formatDateTime(r.drawnAt)} · ${r.winners.length} ganhador(es) entre ${r.eligibleCount}',
                  if (r.drawnBy != null) 'por ${r.drawnBy}',
                ].join('\n')),
                children: [for (final w in r.winners) _WinnerTile(p: w)],
              ),
            ),
        ]),
      ),
    );
  }
}

class _Count extends StatelessWidget {
  const _Count({required this.label, required this.value});
  final String label;
  final int value;

  @override
  Widget build(BuildContext context) => Expanded(
        child: Column(children: [
          Text('$value', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.bold)),
          Text(label, style: Theme.of(context).textTheme.bodySmall, textAlign: TextAlign.center),
        ]),
      );
}

class _WinnerTile extends StatelessWidget {
  const _WinnerTile({required this.p});
  final Participant p;

  @override
  Widget build(BuildContext context) {
    final contact = [p.email, p.phone].whereType<String>().join(' · ');
    return ListTile(
      leading: const Icon(Icons.person),
      title: Text(p.name),
      subtitle: Text([p.subtitle, contact].where((s) => s.isNotEmpty).join('\n')),
      trailing: p.linkedinUrl == null
          ? null
          : IconButton(icon: const Icon(Icons.open_in_new), onPressed: () => openLink(context, p.linkedinUrl)),
    );
  }
}

class _WinnersDialog extends StatelessWidget {
  const _WinnersDialog({required this.raffle});
  final Raffle raffle;

  @override
  Widget build(BuildContext context) {
    final partial = raffle.winners.length < raffle.requested;
    return AlertDialog(
      title: const Text('🎉 Resultado do sorteio'),
      content: SizedBox(
        width: double.maxFinite,
        child: ListView(shrinkWrap: true, children: [
          Text(raffle.title, style: Theme.of(context).textTheme.titleMedium),
          if (raffle.prize != null) Text('Prêmio: ${raffle.prize}'),
          if (partial)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(
                  'Foram pedidas ${raffle.requested} pessoas, mas só ${raffle.winners.length} ainda não tinham sido premiadas.'),
            ),
          const Divider(),
          for (final w in raffle.winners) _WinnerTile(p: w),
        ]),
      ),
      actions: [FilledButton(onPressed: () => Navigator.pop(context), child: const Text('Fechar'))],
    );
  }
}
