import 'package:flutter/material.dart';

import '../../api/models.dart';

/// Planta do evento com um marcador por estande.
///
/// A posição de cada estande é guardada como fração da planta (0 a 1), então o
/// mapa funciona em qualquer tamanho de tela. A imagem da planta é opcional
/// (definida pelo staff); sem ela, aparece uma grade neutra. Use imagens na
/// proporção 4:3 para os marcadores caírem no lugar certo.
class EventMapView extends StatelessWidget {
  const EventMapView({
    super.key,
    required this.imageUrl,
    required this.stands,
    this.onTapStand,
    this.onTapMap,
    this.selectedCompanyId,
    this.colorFor,
  });

  final String? imageUrl;
  final List<StandInfo> stands;
  final void Function(StandInfo stand)? onTapStand;

  /// Toque num ponto vazio do mapa, em fração (x, y). Usado pelo staff para
  /// posicionar estandes.
  final void Function(Offset fraction)? onTapMap;
  final int? selectedCompanyId;
  final Color Function(StandInfo stand)? colorFor;

  static const double aspectRatio = 4 / 3;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return AspectRatio(
      aspectRatio: aspectRatio,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(12),
        child: InteractiveViewer(
          maxScale: 4,
          child: LayoutBuilder(builder: (context, box) {
            final w = box.maxWidth;
            final h = box.maxHeight;
            final maxLeft = w > 90 ? w - 90 : 0.0;
            final maxTop = h > 46 ? h - 46 : 0.0;
            return GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTapUp: onTapMap == null
                  ? null
                  : (d) => onTapMap!(Offset(
                        (d.localPosition.dx / w).clamp(0.0, 1.0),
                        (d.localPosition.dy / h).clamp(0.0, 1.0),
                      )),
              child: Stack(children: [
                Positioned.fill(child: _Background(imageUrl: imageUrl)),
                for (final s in stands.where((s) => s.company.onMap))
                  Positioned(
                    left: (s.company.mapX! * w - 45).clamp(0.0, maxLeft),
                    top: (s.company.mapY! * h - 30).clamp(0.0, maxTop),
                    width: 90,
                    child: _Pin(
                      stand: s,
                      color: colorFor?.call(s) ?? scheme.primary,
                      selected: s.company.id == selectedCompanyId,
                      onTap: onTapStand == null ? null : () => onTapStand!(s),
                    ),
                  ),
              ]),
            );
          }),
        ),
      ),
    );
  }
}

class _Background extends StatelessWidget {
  const _Background({required this.imageUrl});
  final String? imageUrl;

  @override
  Widget build(BuildContext context) {
    final grid = CustomPaint(painter: _GridPainter(Theme.of(context).colorScheme.outlineVariant));
    final url = imageUrl;
    if (url == null || !url.startsWith('https://')) return grid;
    return Image.network(url, fit: BoxFit.fill, errorBuilder: (_, __, ___) => grid);
  }
}

class _GridPainter extends CustomPainter {
  _GridPainter(this.color);
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = color.withValues(alpha: 0.12));
    final line = Paint()
      ..color = color.withValues(alpha: 0.6)
      ..strokeWidth = 1;
    for (var i = 1; i < 8; i++) {
      final x = size.width * i / 8;
      final y = size.height * i / 8;
      canvas.drawLine(Offset(x, 0), Offset(x, size.height), line);
      canvas.drawLine(Offset(0, y), Offset(size.width, y), line);
    }
  }

  @override
  bool shouldRepaint(_GridPainter oldDelegate) => oldDelegate.color != color;
}

class _Pin extends StatelessWidget {
  const _Pin({required this.stand, required this.color, required this.selected, this.onTap});
  final StandInfo stand;
  final Color color;
  final bool selected;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        Icon(stand.visited ? Icons.check_circle : Icons.location_on, color: color, size: selected ? 34 : 28),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
          decoration: BoxDecoration(
            color: Colors.white.withValues(alpha: 0.9),
            borderRadius: BorderRadius.circular(4),
            border: selected ? Border.all(color: color, width: 2) : null,
          ),
          child: Text(
            stand.company.name,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w600, color: Colors.black87),
          ),
        ),
      ]),
    );
  }
}

/// Legenda de cores do mapa do participante.
class MapLegend extends StatelessWidget {
  const MapLegend({super.key, required this.items});
  final List<(Color, String)> items;

  @override
  Widget build(BuildContext context) {
    return Wrap(spacing: 12, runSpacing: 4, children: [
      for (final (color, label) in items)
        Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(Icons.circle, size: 12, color: color),
          const SizedBox(width: 4),
          Text(label, style: Theme.of(context).textTheme.bodySmall),
        ]),
    ]);
  }
}
