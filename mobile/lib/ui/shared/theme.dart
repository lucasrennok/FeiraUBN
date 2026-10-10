import 'package:flutter/material.dart';

/// Paleta neutra; troque `seed` pela cor da marca UBN.
class UbnTheme {
  static const seed = Color(0xFF1B3A6B);

  static ThemeData light() {
    final scheme = ColorScheme.fromSeed(seedColor: seed);
    return ThemeData(
      colorScheme: scheme,
      useMaterial3: true,
      inputDecorationTheme: const InputDecorationTheme(border: OutlineInputBorder()),
      appBarTheme: AppBarTheme(backgroundColor: scheme.surface, foregroundColor: scheme.onSurface, centerTitle: false),
    );
  }
}
