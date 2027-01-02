import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';
import '../state/app_store.dart';

class QrLoginDialog extends StatefulWidget {
  final AppStore store;
  final bool reauth;

  const QrLoginDialog({super.key, required this.store, this.reauth = false});

  @override
  State<QrLoginDialog> createState() => _QrLoginDialogState();
}

class _QrLoginDialogState extends State<QrLoginDialog> {
  String? _svgString;
  String _uid = '';
  String _status = '正在生成微信扫码二维码...';
  bool _needOtp = false;
  bool _closed = false;
  final _otpCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _loadQr();
  }

  @override
  void dispose() {
    _closed = true;
    _otpCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadQr() async {
    setState(() {
      _svgString = null;
      _needOtp = false;
      _status = '正在建立加密会话并生成二维码...';
    });
    try {
      final res = await widget.store.api.fetchQr(reauth: widget.reauth);
      if (_closed) return;
      final dataUri = (res['qr_image'] ?? '').toString();
      const prefix = 'data:image/svg+xml;base64,';
      final svg = dataUri.startsWith(prefix) ? utf8.decode(base64Decode(dataUri.substring(prefix.length))) : '';
      setState(() {
        _uid = (res['uid'] ?? '').toString();
        _svgString = svg;
        _status = '请使用微信扫一扫登录';
      });
      _pollLoop();
    } catch (e) {
      if (!_closed) setState(() => _status = '获取二维码失败: $e');
    }
  }

  Future<void> _pollLoop() async {
    while (!_closed && _uid.isNotEmpty) {
      try {
        final p = await widget.store.api.pollQr(_uid);
        if (_closed) return;
        final st = (p['status'] ?? '').toString();
        if (st == 'success') {
          await widget.store.refreshAll();
          if (mounted) Navigator.of(context).pop(true);
          return;
        }
        if (st == 'waiting' && p['scanned'] == true) {
          setState(() => _status = '已扫描，请在微信中点击确认登录');
        } else if (st == 'need_otp') {
          setState(() {
            _needOtp = true;
            _status = '需要输入 6 位异地登录验证码';
          });
          return;
        } else if (st == 'expired') {
          setState(() => _status = '二维码已过期，请点击刷新');
          return;
        }
      } catch (_) {}
      await Future<void>.delayed(const Duration(milliseconds: 250));
    }
  }

  Future<void> _submitOtp() async {
    final otp = _otpCtrl.text.trim();
    if (otp.isEmpty) return;
    try {
      final r = await widget.store.api.verifyQrOtp(_uid, otp);
      if (r['status'] == 'success') {
        await widget.store.refreshAll();
        if (mounted) Navigator.of(context).pop(true);
      } else {
        setState(() => _status = '验证码校验失败，请重试');
      }
    } catch (e) {
      setState(() => _status = '验证出错: $e');
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('微信扫码登录 / 续期'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (_svgString != null && _svgString!.isNotEmpty)
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
              child: SvgPicture.string(_svgString!, width: 200, height: 200),
            )
          else
            const SizedBox(height: 140, child: Center(child: CircularProgressIndicator())),
          const SizedBox(height: 12),
          Text(_status, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13)),
          if (_needOtp) ...[
            const SizedBox(height: 12),
            TextField(controller: _otpCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: '6 位验证码')),
            const SizedBox(height: 8),
            FilledButton(onPressed: _submitOtp, child: const Text('提交验证')),
          ],
        ],
      ),
      actions: [
        TextButton(onPressed: _loadQr, child: const Text('刷新')),
        TextButton(onPressed: () => Navigator.of(context).pop(false), child: const Text('关闭')),
      ],
    );
  }
}
