import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'api/api_client.dart';
import 'state/scan_queue.dart';
import 'state/session.dart';
import 'ui/auth/complete_profile_screen.dart';
import 'ui/auth/login_screen.dart';
import 'ui/company/company_home.dart';
import 'ui/participant/participant_home.dart';
import 'ui/shared/terms_screen.dart';
import 'ui/shared/theme.dart';
import 'ui/staff/staff_home.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  final api = ApiClient();
  runApp(
    MultiProvider(
      providers: [
        ChangeNotifierProvider(create: (_) => Session(api)..restore()),
        ChangeNotifierProvider(create: (_) => ScanQueue(api)..load()),
      ],
      child: const UbnApp(),
    ),
  );
}

class UbnApp extends StatelessWidget {
  const UbnApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Feira UBN',
      debugShowCheckedModeBanner: false,
      theme: UbnTheme.light(),
      home: const RootRouter(),
    );
  }
}

/// Decide a tela inicial pelo papel da conta logada.
class RootRouter extends StatelessWidget {
  const RootRouter({super.key});

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    if (session.loading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    final acc = session.account;
    if (acc == null) return const LoginScreen();
    // Primeiro acesso: 1) participante completa os dados obrigatórios que
    // faltam (conta antiga ou importação incompleta); 2) Termo de Aceite
    // (também quando o texto muda). Sem os dois, nenhuma outra tela abre.
    if (acc.isParticipant && !acc.profileComplete) return const CompleteProfileScreen();
    if (!acc.termsAccepted) return const TermsGateScreen();
    if (acc.isStaff) return const StaffHome();
    if (acc.isCompany) return acc.companyApproved ? const CompanyHome() : const CompanyPendingScreen();
    return const ParticipantHome();
  }
}
