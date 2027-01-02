import 'dart:async';
import 'dart:convert';
import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_svg/flutter_svg.dart';
import '../core/native_guard.dart';
import '../state/app_store.dart';

class QrLoginDialog extends StatefulWidget {
  final AppStore store;
  final bool reauth;

  const QrLoginDialog({super.key, required this.store, this.reauth = false});

  @override
  State<QrLoginDialog> createState() => _QrLoginDialogState();
}

class _QrLoginDialogState extends State<QrLoginDialog> {
  final GlobalKey _qrKey = GlobalKey();
  String? _svgString;
  String _uid = '';
  String _status = '正在生成微信扫码二维码...';
  bool _needOtp = false;
  bool _closed = false;
  bool _savingQr = false;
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
        _status = '请使用微信扫一扫，或点击下方存相册识别';
      });
      _pollLoop();
    } catch (e) {
      if (!_closed) setState(() => _status = '获取二维码失败: $e');
    }
  }

  Future<void> _saveAndOpenWeChat() async {
    if (_savingQr) return;
    HapticFeedback.lightImpact();
    setState(() => _savingQr = true);
    try {
      final boundary = _qrKey.currentContext?.findRenderObject() as RenderRepaintBoundary?;
      if (boundary == null) {
        if (mounted) setState(() => _status = '二维码尚未渲染完成，请稍候再试');
        return;
      }
      final img = await boundary.toImage(pixelRatio: 3.0);
      final byteData = await img.toByteData(format: ui.ImageByteFormat.png);
      if (byteData == null) return;
      final bytes = byteData.buffer.asUint8List();
      final res = await NativeGuardBridge.saveQrAndOpenWeChat(bytes);
      final saved = res['saved'] == true;
      final opened = res['openedWeChat'] == true;
      if (mounted) {
        setState(() {
          if (saved && opened) {
            _status = '二维码已存入相册，请在微信「扫一扫 -> 相册」选择识别';
          } else if (saved) {
            _status = '二维码已存入相册（Pictures/wxread-auto），请打开微信相册扫码';
          } else {
            _status = '保存失败，请尝试截图后在微信相册识别';
          }
        });
      }
    } catch (e) {
      if (mounted) setState(() => _status = '保存二维码出错: $e');
    } finally {
      if (mounted) setState(() => _savingQr = false);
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
    final hasQr = _svgString != null && _svgString!.isNotEmpty;
    return AlertDialog(
      title: const Text('微信扫码登录 / 续期', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (hasQr)
            RepaintBoundary(
              key: _qrKey,
              child: Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                child: SvgPicture.string(_svgString!, width: 200, height: 200),
              ),
            )
          else
            const SizedBox(height: 140, child: Center(child: CircularProgressIndicator())),
          const SizedBox(height: 12),
          Text(_status, textAlign: TextAlign.center, style: const TextStyle(fontSize: 12.5)),
          if (hasQr && !_needOtp) ...[
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              height: 38,
              child: FilledButton.icon(
                onPressed: _savingQr ? null : _saveAndOpenWeChat,
                icon: const Icon(Icons.photo_library_outlined, size: 16),
                label: Text(_savingQr ? '正在保存...' : '保存二维码并打开微信', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600)),
              ),
            ),
          ],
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
