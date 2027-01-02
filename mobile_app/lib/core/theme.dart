import 'package:flutter/material.dart';

class AppColors {
  static const lightBg = Color(0xFFF7F5F0);
  static const lightSurface = Color(0xFFFFFFFF);
  static const lightSoft = Color(0xFFF1EFE8);
  static const lightInk = Color(0xFF141923);
  static const lightMuted = Color(0xFF647082);
  static const lightPrimary = Color(0xFF1664FF);
  static const lightTeal = Color(0xFF0D9488);
  static const lightWarn = Color(0xFFD97706);
  static const lightDanger = Color(0xFFDC2626);
  static const lightOk = Color(0xFF0F9D58);

  static const darkBg = Color(0xFF0F1115);
  static const darkSurface = Color(0xFF161A22);
  static const darkSoft = Color(0xFF1E2430);
  static const darkInk = Color(0xFFF3F4F6);
  static const darkMuted = Color(0xFF94A3B8);
  static const darkPrimary = Color(0xFF4F8BFF);
  static const darkTeal = Color(0xFF2DD4BF);
  static const darkWarn = Color(0xFFF59E0B);
  static const darkDanger = Color(0xFFF87171);
  static const darkOk = Color(0xFF34D399);
}

class AppTheme {
  static ThemeData light() {
    final scheme = ColorScheme.fromSeed(
      seedColor: AppColors.lightPrimary,
      brightness: Brightness.light,
      surface: AppColors.lightSurface,
      primary: AppColors.lightPrimary,
      secondary: AppColors.lightTeal,
      error: AppColors.lightDanger,
    );
    return ThemeData(
      useMaterial3: true,
      brightness: Brightness.light,
      colorScheme: scheme,
      scaffoldBackgroundColor: AppColors.lightBg,
      cardTheme: CardThemeData(
        color: AppColors.lightSurface,
        elevation: 0,
        margin: const EdgeInsets.only(bottom: 12),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: BorderSide(color: AppColors.lightInk.withValues(alpha: 0.08)),
        ),
      ),
      appBarTheme: const AppBarTheme(
        backgroundColor: AppColors.lightBg,
        foregroundColor: AppColors.lightInk,
        elevation: 0,
        scrolledUnderElevation: 0,
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: AppColors.lightSurface,
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: AppColors.lightInk.withValues(alpha: 0.12)),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: AppColors.lightInk.withValues(alpha: 0.12)),
        ),
      ),
    );
  }

  static ThemeData dark() {
    final scheme = ColorScheme.fromSeed(
      seedColor: AppColors.darkPrimary,
      brightness: Brightness.dark,
      surface: AppColors.darkSurface,
      primary: AppColors.darkPrimary,
      secondary: AppColors.darkTeal,
      error: AppColors.darkDanger,
    );
    return ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      colorScheme: scheme,
      scaffoldBackgroundColor: AppColors.darkBg,
      cardTheme: CardThemeData(
        color: AppColors.darkSurface,
        elevation: 0,
        margin: const EdgeInsets.only(bottom: 12),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: BorderSide(color: Colors.white.withValues(alpha: 0.085)),
        ),
      ),
      appBarTheme: const AppBarTheme(
        backgroundColor: AppColors.darkBg,
        foregroundColor: AppColors.darkInk,
        elevation: 0,
        scrolledUnderElevation: 0,
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: AppColors.darkSoft,
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: Colors.white.withValues(alpha: 0.12)),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: Colors.white.withValues(alpha: 0.12)),
        ),
      ),
    );
  }
}

const TextStyle tabularText = TextStyle(fontFeatures: [FontFeature.tabularFigures()]);
