import 'package:flutter/material.dart';
import 'core/theme.dart';
import 'pages/home_shell.dart';
import 'pages/server_login_page.dart';
import 'state/app_store.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const WxReadAutoApp());
}

class WxReadAutoApp extends StatefulWidget {
  final AppStore? store;

  const WxReadAutoApp({super.key, this.store});

  @override
  State<WxReadAutoApp> createState() => _WxReadAutoAppState();
}

class _WxReadAutoAppState extends State<WxReadAutoApp> {
  late final AppStore _store;
  late final bool _ownsStore;

  @override
  void initState() {
    super.initState();
    _ownsStore = widget.store == null;
    _store = widget.store ?? AppStore();
    if (!_store.initialized) {
      _store.init();
    }
  }

  @override
  void dispose() {
    if (_ownsStore) _store.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _store,
      builder: (context, _) => MaterialApp(
        title: 'wxread-auto',
        debugShowCheckedModeBanner: false,
        theme: AppTheme.light(),
        darkTheme: AppTheme.dark(),
        themeMode: _store.themeMode,
        home: !_store.initialized
            ? const Scaffold(body: Center(child: CircularProgressIndicator()))
            : (_store.isLoggedIn ? HomeShell(store: _store) : ServerLoginPage(store: _store)),
      ),
    );
  }
}
