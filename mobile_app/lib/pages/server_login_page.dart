import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../state/app_store.dart';
import '../widgets/motion.dart';

class ServerLoginPage extends StatefulWidget {
  final AppStore store;

  const ServerLoginPage({super.key, required this.store});

  @override
  State<ServerLoginPage> createState() => _ServerLoginPageState();
}

class _ServerLoginPageState extends State<ServerLoginPage> {
  late TextEditingController _urlCtrl;
  late TextEditingController _pwdCtrl;
  late bool _remember;
  bool _obscure = true;
  String? _err;

  @override
  void initState() {
    super.initState();
    _urlCtrl = TextEditingController(
      text: widget.store.api.baseUrl.isNotEmpty
          ? widget.store.api.baseUrl
          : 'http://103.236.89.43:64505',
    );
    _remember = widget.store.rememberPassword;
    _pwdCtrl = TextEditingController(
      text: _remember ? widget.store.savedPassword : '',
    );
  }

  @override
  void dispose() {
    _urlCtrl.dispose();
    _pwdCtrl.dispose();
    super.dispose();
  }

  String _friendlyError(Object e) {
    final raw = e.toString().replaceFirst('Exception: ', '');
    if (raw.contains('SocketException') || raw.contains('Failed host lookup')) {
      return '无法连接到服务器，请检查地址或网络是否畅通';
    }
    if (raw.contains('401') || raw.contains('密码')) {
      return '管理密码不正确，请重试';
    }
    return raw;
  }

  Future<void> _submit() async {
    HapticFeedback.lightImpact();
    setState(() => _err = null);
    try {
      await widget.store.login(
        _urlCtrl.text.trim(),
        _pwdCtrl.text,
        remember: _remember,
      );
    } catch (e) {
      if (mounted) setState(() => _err = _friendlyError(e));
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
              child: FadeSlideIn(
                index: 0,
                child: Card(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const Center(child: BrandLogoBadge(size: 62, radius: 18)),
                        const SizedBox(height: 14),
                        const Text(
                          'wxread-auto',
                          textAlign: TextAlign.center,
                          style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(height: 4),
                        const Text(
                          '云端自动阅读 · 手机阅读自动检测',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: Colors.grey, fontSize: 13),
                        ),
                        const SizedBox(height: 22),
                        if (widget.store.profiles.isNotEmpty) ...[
                          Wrap(
                            spacing: 8,
                            runSpacing: 6,
                            children: widget.store.profiles
                                .map((p) => ActionChip(
                                      label: Text(p.name, style: const TextStyle(fontSize: 12)),
                                      onPressed: () {
                                        HapticFeedback.selectionClick();
                                        setState(() => _urlCtrl.text = p.url);
                                      },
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
                          obscureText: _obscure,
                          decoration: InputDecoration(
                            labelText: '管理密码',
                            hintText: '输入面板管理密码',
                            suffixIcon: IconButton(
                              tooltip: _obscure ? '显示密码' : '隐藏密码',
                              icon: Icon(_obscure ? Icons.visibility_off_outlined : Icons.visibility_outlined, size: 20),
                              onPressed: () => setState(() => _obscure = !_obscure),
                            ),
                          ),
                          onSubmitted: (_) => _submit(),
                        ),
                        const SizedBox(height: 6),
                        CheckboxListTile(
                          value: _remember,
                          onChanged: (v) => setState(() => _remember = v ?? true),
                          contentPadding: EdgeInsets.zero,
                          dense: true,
                          controlAffinity: ListTileControlAffinity.leading,
                          title: const Text('记住管理密码，下次自动填充', style: TextStyle(fontSize: 13)),
                        ),
                        if (_err != null) ...[
                          const SizedBox(height: 6),
                          Text(_err!, style: TextStyle(color: cs.error, fontSize: 13)),
                        ],
                        const SizedBox(height: 14),
                        PressableScale(
                          onTap: widget.store.loading ? null : _submit,
                          child: FilledButton(
                            style: FilledButton.styleFrom(padding: const EdgeInsets.symmetric(vertical: 14)),
                            onPressed: widget.store.loading ? null : _submit,
                            child: Text(widget.store.loading ? '连接中...' : '登录服务器'),
                          ),
                        ),
                      ],
                    ),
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
