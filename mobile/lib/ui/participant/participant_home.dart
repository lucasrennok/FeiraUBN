import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../api/api_client.dart';
import '../../api/models.dart';
import '../../state/session.dart';
import '../auth/register_participant_screen.dart' show DataSharingNotice, EthnicityField, cpfValid;
import '../shared/companies_screen.dart';
import '../shared/export_sheet.dart' show saveFile;
import '../shared/terms_screen.dart' show TermsReaderScreen;
import '../shared/widgets.dart';
import 'map_tab.dart';
import 'missions_tab.dart';

class ParticipantHome extends StatefulWidget {
  const ParticipantHome({super.key});

  @override
  State<ParticipantHome> createState() => _ParticipantHomeState();
}

class _ParticipantHomeState extends State<ParticipantHome> {
  int _tab = 0;

  @override
  Widget build(BuildContext context) {
    const titles = ['Meu ingresso', 'Mapa do evento', 'Missões', 'Empresas', 'Meu perfil'];
    const pages = [MyQrTab(), EventMapTab(), MissionsTab(), CompaniesScreen(), ProfileTab()];
    return Scaffold(
      appBar: AppBar(title: Text(titles[_tab])),
      body: pages[_tab],
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.qr_code_2), label: 'QR Code'),
          NavigationDestination(icon: Icon(Icons.map_outlined), label: 'Mapa'),
          NavigationDestination(icon: Icon(Icons.emoji_events_outlined), label: 'Missões'),
          NavigationDestination(icon: Icon(Icons.business_outlined), label: 'Empresas'),
          NavigationDestination(icon: Icon(Icons.person_outline), label: 'Perfil'),
        ],
      ),
    );
  }
}

/// O QR de entrada (funcionalidade 1). Funciona offline com a última cópia.
class MyQrTab extends StatefulWidget {
  const MyQrTab({super.key});

  @override
  State<MyQrTab> createState() => _MyQrTabState();
}

class _MyQrTabState extends State<MyQrTab> {
  String? _qr;
  bool _offline = false;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final session = context.read<Session>();
    // Na primeira carga (_loading já é true) não chama setState dentro do initState.
    if (!_loading) setState(() => _loading = true);
    try {
      final qr = await session.api.myQr();
      await session.cacheQr(qr);
      _qr = qr;
      _offline = false;
    } on OfflineException {
      _qr = await session.cachedQr();
      _offline = true;
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _rotate() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Gerar novo QR Code?'),
        content: const Text('O QR atual deixa de funcionar, inclusive o que foi enviado ao seu e-mail no cadastro. '
            'Use se você perdeu o celular ou compartilhou uma foto do QR.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancelar')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Gerar novo')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final session = context.read<Session>();
    try {
      final qr = await session.api.rotateQr();
      await session.cacheQr(qr);
      setState(() => _qr = qr);
      if (mounted) showSnack(context, 'Novo QR Code gerado. Salve em imagem ou PDF se quiser uma cópia.');
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  Future<void> _download(String format) async {
    final api = context.read<Session>().api;
    try {
      final f = await api.qrFile(format);
      if (!mounted) return;
      await saveFile(context, bytes: f.bytes, fileName: f.fileName, mimeType: f.mimeType);
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.watch<Session>().account?.participant;
    final theme = Theme.of(context);
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_qr == null) {
      return EmptyState(
        icon: Icons.cloud_off,
        text: 'Não foi possível carregar seu QR Code.',
        action: OutlinedButton(onPressed: _load, child: const Text('Tentar de novo')),
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(padding: const EdgeInsets.all(24), children: [
        Text(p?.name ?? '', textAlign: TextAlign.center, style: theme.textTheme.titleLarge),
        if (p?.badgeId != null)
          Text('Inscrição nº ${p!.badgeId}', textAlign: TextAlign.center, style: theme.textTheme.bodyMedium),
        const SizedBox(height: 20),
        Center(
          child: Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)),
            child: QrImageView(
              data: _qr!,
              version: QrVersions.auto,
              size: 260,
              backgroundColor: Colors.white,
            ),
          ),
        ),
        const SizedBox(height: 16),
        Text(
          'Mostre este QR Code na entrada do evento e nos estandes das empresas que te interessarem.',
          textAlign: TextAlign.center,
          style: theme.textTheme.bodyMedium,
        ),
        if (_offline)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text('Sem internet — mostrando a última cópia salva (continua válida).',
                textAlign: TextAlign.center, style: TextStyle(color: theme.colorScheme.tertiary)),
          ),
        const SizedBox(height: 16),
        // Guardar uma cópia fora do app: imagem ou PDF (para imprimir). Gerado
        // pela API na hora; e-mail só no cadastro.
        Wrap(alignment: WrapAlignment.center, spacing: 8, runSpacing: 8, children: [
          OutlinedButton.icon(
            onPressed: () => _download('png'),
            icon: const Icon(Icons.image_outlined),
            label: const Text('Salvar imagem'),
          ),
          OutlinedButton.icon(
            onPressed: () => _download('pdf'),
            icon: const Icon(Icons.picture_as_pdf_outlined),
            label: const Text('Salvar PDF'),
          ),
        ]),
        const SizedBox(height: 8),
        Text(
          'Seu QR também foi enviado ao seu e-mail no cadastro. Se gerar um novo, o do e-mail e os arquivos antigos deixam de valer.',
          textAlign: TextAlign.center,
          style: theme.textTheme.bodySmall,
        ),
        const SizedBox(height: 16),
        TextButton.icon(onPressed: _rotate, icon: const Icon(Icons.autorenew), label: const Text('Gerar novo QR Code')),
        const SizedBox(height: 8),
        const _ActivityCard(),
      ]),
    );
  }
}

class _ActivityCard extends StatelessWidget {
  const _ActivityCard();

  @override
  Widget build(BuildContext context) {
    final api = context.read<Session>().api;
    return FutureBuilder<Map<String, dynamic>>(
      future: api.myActivity(),
      builder: (context, snap) {
        if (!snap.hasData) return const SizedBox.shrink();
        final checkins = (snap.data!['checkins'] as List);
        final companies = (snap.data!['companies'] as List);
        return Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Sua feira', style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 8),
              Text('Entradas registradas: ${checkins.length}'),
              Text('Estandes que leram seu QR: ${companies.length}'),
              for (final c in companies.take(10))
                Text('• ${c['company']?['name'] ?? '—'}', style: Theme.of(context).textTheme.bodySmall),
            ]),
          ),
        );
      },
    );
  }
}

/// Perfil: dados do cadastro (etnia, curso, CPF, telefone) e LinkedIn opcional.
/// O compartilhamento com as empresas é condição do Termo de Aceite.
class ProfileTab extends StatefulWidget {
  const ProfileTab({super.key});

  @override
  State<ProfileTab> createState() => _ProfileTabState();
}

class _ProfileTabState extends State<ProfileTab> {
  final _form = GlobalKey<FormState>();
  late final TextEditingController _linkedin;
  late final TextEditingController _phone;
  late final TextEditingController _university;
  late final TextEditingController _course;
  final _cpf = TextEditingController();
  String? _ethnicity;

  static final _linkedinRe =
      RegExp(r'^https://([a-z]{2,3}\.)?(www\.)?linkedin\.com/(in|pub)/[A-Za-z0-9_\-%.]+/?$', caseSensitive: false);

  @override
  void initState() {
    super.initState();
    final p = context.read<Session>().account!.participant!;
    _linkedin = TextEditingController(text: p.linkedinUrl ?? '');
    _phone = TextEditingController(text: p.phone ?? '');
    _university = TextEditingController(text: p.university ?? '');
    _course = TextEditingController(text: p.course ?? '');
    _ethnicity = ethnicities.containsKey(p.ethnicity) ? p.ethnicity : null;
  }

  @override
  void dispose() {
    for (final c in [_linkedin, _phone, _university, _course, _cpf]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    final session = context.read<Session>();
    try {
      final acc = await session.api.updateProfile({
        'linkedinUrl': _linkedin.text.trim(),
        'phone': _phone.text.trim(),
        'university': _university.text.trim(),
        'course': _course.text.trim(),
        'ethnicity': _ethnicity,
        if (_cpf.text.trim().isNotEmpty) 'cpf': _cpf.text.replaceAll(RegExp(r'\D'), ''),
      });
      _cpf.clear();
      session.setAccount(acc);
      if (mounted) showSnack(context, 'Perfil salvo');
    } catch (e) {
      if (mounted) showSnack(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final acc = context.watch<Session>().account!;
    return Form(
      key: _form,
      child: ListView(padding: const EdgeInsets.all(20), children: [
        ListTile(
          contentPadding: EdgeInsets.zero,
          leading: const CircleAvatar(child: Icon(Icons.person)),
          title: Text(acc.participant?.name ?? ''),
          subtitle: Text(acc.email),
        ),
        const SizedBox(height: 12),
        TextFormField(
          controller: _linkedin,
          keyboardType: TextInputType.url,
          decoration: const InputDecoration(
            labelText: 'LinkedIn (opcional)',
            hintText: 'https://www.linkedin.com/in/seu-nome',
            prefixIcon: Icon(Icons.link),
          ),
          validator: (v) => (v == null || v.trim().isEmpty || _linkedinRe.hasMatch(v.trim()))
              ? null
              : 'Use o link do perfil: https://www.linkedin.com/in/…',
        ),
        const SizedBox(height: 12),
        EthnicityField(value: _ethnicity, onChanged: (v) => setState(() => _ethnicity = v)),
        const SizedBox(height: 12),
        TextFormField(
          controller: _course,
          decoration: const InputDecoration(labelText: 'Curso *'),
          validator: (v) => (v == null || v.trim().length < 2) ? 'Informe seu curso' : null,
        ),
        const SizedBox(height: 12),
        if (acc.participant?.hasCpf ?? false)
          const ListTile(
            contentPadding: EdgeInsets.zero,
            leading: Icon(Icons.badge_outlined),
            title: Text('CPF informado'),
            subtitle: Text('Guardado criptografado. Para corrigir, fale com a organização.'),
          )
        else ...[
          TextFormField(
            controller: _cpf,
            keyboardType: TextInputType.number,
            decoration: const InputDecoration(
              labelText: 'CPF *',
              hintText: '000.000.000-00',
              helperText: 'Pode ser informado uma vez; fica guardado criptografado.',
            ),
            validator: (v) => cpfValid(v) ? null : 'CPF inválido',
          ),
          const SizedBox(height: 12),
        ],
        TextFormField(
          controller: _phone,
          keyboardType: TextInputType.phone,
          decoration: const InputDecoration(labelText: 'Telefone / WhatsApp *'),
          validator: (v) => (v == null || v.replaceAll(RegExp(r'\D'), '').length < 8) ? 'Telefone inválido' : null,
        ),
        const SizedBox(height: 12),
        TextFormField(controller: _university, decoration: const InputDecoration(labelText: 'Universidade')),
        const SizedBox(height: 12),
        const DataSharingNotice(),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const TermsReaderScreen())),
            icon: const Icon(Icons.description_outlined),
            label: const Text('Ler o Termo de Aceite'),
          ),
        ),
        const SizedBox(height: 16),
        BusyButton(label: 'Salvar', onPressed: _save),
        const SizedBox(height: 24),
        OutlinedButton.icon(
          onPressed: () => showChangePasswordDialog(context),
          icon: const Icon(Icons.password),
          label: const Text('Trocar senha'),
        ),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          onPressed: () => context.read<Session>().logout(),
          icon: const Icon(Icons.logout),
          label: const Text('Sair'),
        ),
      ]),
    );
  }
}
