import 'dart:io';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import '../core/native_guard.dart';

class _CoverDiskCache {
  static const int _maxMemEntries = 120;
  static final Map<String, Uint8List> _mem = {};
  static final Map<String, Future<Uint8List?>> _inflight = {};
  static String? _dirPath;

  static String _keyFor(String url) {
    int h = 2166136261;
    for (final cu in url.codeUnits) {
      h ^= cu;
      h = (h * 16777619) & 0x7FFFFFFF;
    }
    return 'c_${h.toRadixString(16)}_${url.length}';
  }

  static Future<Directory?> _resolveDir() async {
    try {
      if (_dirPath == null) {
        final nativeDir = await NativeGuardBridge.getCacheDir();
        _dirPath = (nativeDir != null && nativeDir.isNotEmpty) ? nativeDir : Directory.systemTemp.path;
      }
      final dir = Directory('$_dirPath${Platform.pathSeparator}wxread_covers');
      if (!await dir.exists()) {
        await dir.create(recursive: true);
      }
      return dir;
    } catch (_) {
      return null;
    }
  }

  static Uint8List? getMemory(String url) {
    final hit = _mem.remove(url);
    if (hit != null) {
      _mem[url] = hit; // refresh LRU order
    }
    return hit;
  }

  static void _putMemory(String url, Uint8List bytes) {
    _mem.remove(url);
    _mem[url] = bytes;
    while (_mem.length > _maxMemEntries) {
      _mem.remove(_mem.keys.first);
    }
  }

  static Future<Uint8List?> load(String url) {
    final memHit = getMemory(url);
    if (memHit != null) return Future.value(memHit);
    return _inflight.putIfAbsent(url, () async {
      try {
        final dir = await _resolveDir();
        File? file;
        if (dir != null) {
          file = File('${dir.path}${Platform.pathSeparator}${_keyFor(url)}.img');
          if (await file.exists()) {
            final diskBytes = await file.readAsBytes();
            if (diskBytes.length > 64) {
              _putMemory(url, diskBytes);
              return diskBytes;
            }
          }
        }
        final resp = await http.get(Uri.parse(url)).timeout(const Duration(seconds: 8));
        if (resp.statusCode == 200 && resp.bodyBytes.length > 64) {
          final bytes = resp.bodyBytes;
          _putMemory(url, bytes);
          if (file != null) {
            try {
              await file.writeAsBytes(bytes, flush: false);
            } catch (_) {}
          }
          return bytes;
        }
      } catch (_) {}
      return null;
    }).whenComplete(() => _inflight.remove(url));
  }
}

class BookCoverTile extends StatefulWidget {
  final String bookId;
  final String title;
  final String coverUrl;
  final double width;
  final double height;
  final double radius;

  const BookCoverTile({
    super.key,
    required this.bookId,
    required this.title,
    required this.coverUrl,
    this.width = 40,
    this.height = 56,
    this.radius = 6,
  });

  @override
  State<BookCoverTile> createState() => _BookCoverTileState();
}

class _BookCoverTileState extends State<BookCoverTile> {
  static const _palettes = [
    [Color(0xFF1D4ED8), Color(0xFF0D9488)],
    [Color(0xFF0F766E), Color(0xFF047857)],
    [Color(0xFF4338CA), Color(0xFF2563EB)],
    [Color(0xFFB45309), Color(0xFFD97706)],
    [Color(0xFF7C3AED), Color(0xFF4F46E5)],
    [Color(0xFF334155), Color(0xFF0F172A)],
  ];

  Uint8List? _bytes;

  @override
  void initState() {
    super.initState();
    _kickLoad();
  }

  @override
  void didUpdateWidget(covariant BookCoverTile oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.coverUrl != widget.coverUrl) {
      _bytes = null;
      _kickLoad();
    }
  }

  void _kickLoad() {
    final url = widget.coverUrl.trim();
    if (url.isEmpty || (!url.startsWith('http://') && !url.startsWith('https://'))) return;
    final hit = _CoverDiskCache.getMemory(url);
    if (hit != null) {
      _bytes = hit;
      return;
    }
    _CoverDiskCache.load(url).then((data) {
      if (mounted && data != null && widget.coverUrl.trim() == url) {
        setState(() => _bytes = data);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final seed = (widget.bookId.isNotEmpty ? widget.bookId : widget.title).codeUnits.fold<int>(0, (a, b) => a + b);
    final pair = _palettes[seed % _palettes.length];
    final letter = widget.title.isNotEmpty ? widget.title.substring(0, 1) : '书';
    final fontSize = (widget.width * 0.36).clamp(12.0, 19.0);

    return ClipRRect(
      borderRadius: BorderRadius.circular(widget.radius),
      child: SizedBox(
        width: widget.width,
        height: widget.height,
        child: Stack(
          fit: StackFit.expand,
          children: [
            DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  colors: pair,
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
              ),
              child: Center(
                child: Text(
                  letter,
                  style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: fontSize),
                ),
              ),
            ),
            if (_bytes != null)
              AnimatedOpacity(
                opacity: 1.0,
                duration: const Duration(milliseconds: 160),
                child: Image.memory(
                  _bytes!,
                  fit: BoxFit.cover,
                  gaplessPlayback: true,
                  errorBuilder: (_, __, ___) => const SizedBox.shrink(),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
