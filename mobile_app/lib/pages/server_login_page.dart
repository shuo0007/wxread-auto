import 'package:flutter/material.dart';
import '../state/app_store.dart';

class ServerLoginPage extends StatefulWidget {
  final AppStore store;

  const ServerLoginPage({super.key, required this.store});

  @override
  State<ServerLoginPage> createState() => _ServerLoginPageState();
}

class _ServerLoginPageState extends State<ServerLoginPage> {
  late TextEditingController _urlCtrl;
  final _pwdCtrl = TextEditingController();
  String? _err;

  @override
  void initState() {
    super.initState();
    _urlCtrl = TextEditingController(
      text: widget.store.api.baseUrl.isNotEmpty ? widget.store.api.baseUrl : 'http://103.236.89.43:64505',
    );
  }

  @override
  void dispose() {
    _urlCtrl.dispose();
    _pwdCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() => _err = null);
    try {
      await widget.store.login(_urlCtrl.text.trim(), _pwdCtrl.text);
    } catch (e) {
      if (mounted) setState(() => _err = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Card(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Center(
                        child: Container(
                          width: 58,
                          height: 58,
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(16),
                            gradient: const LinearGradient(colors: [Color(0xFF1664FF), Color(0xFF4F46E5)]),
                          ),
                          alignment: Alignment.center,
                          child: const Text('书', style: TextStyle(color: Colors.white, fontSize: 26, fontWeight: FontWeight.w700)),
                        ),
                      ),
                      const SizedBox(height: 14),
                      const Text('wxread-auto', textAlign: TextAlign.center, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
                      const SizedBox(height: 4),
                      const Text('Android 原生控制端 · 零冲突在读守卫', textAlign: TextAlign.center, style: TextStyle(color: Colors.grey, fontSize: 13)),
                      const SizedBox(height: 22),
                      if (widget.store.profiles.isNotEmpty) ...[
                        Wrap(
                          spacing: 8,
                          runSpacing: 6,
                          children: widget.store.profiles
                              .map((p) => ActionChip(
                                    label: Text(p.name, style: const TextStyle(fontSize: 12)),
                                    onPressed: () => setState(() => _urlCtrl.text = p.url),
                                  ))
                              .toList(),
                        ),
                        const SizedBox(height: 12),
                      ],
                      TextField(
                        controller: _urlCtrl,
                        keyboardType: TextInputType.url,
                        decoration: const InputDecoration(
                          labelText: '服务器地址',
                          hintText: 'http://103.236.89.43:64505',
                        ),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _pwdCtrl,
                        obscureText: true,
                        decoration: const InputDecoration(
                          labelText: '管理密码',
                          hintText: '输入面板管理密码',
                        ),
                        onSubmitted: (_) => _submit(),
                      ),
                      if (_err != null) ...[
                        const SizedBox(height: 10),
                        Text(_err!, style: TextStyle(color: cs.error, fontSize: 13)),
                      ],
                      const SizedBox(height: 18),
                      FilledButton(
                        style: FilledButton.styleFrom(padding: const EdgeInsets.symmetric(vertical: 14)),
                        onPressed: widget.store.loading ? null : _submit,
                        child: Text(widget.store.loading ? '连接中...' : '登录服务器'),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
