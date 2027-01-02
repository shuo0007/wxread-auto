package com.wxreadauto.app

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent

class WeReadAccessibilityService : AccessibilityService() {
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null) return
        if (event.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            val pkg = event.packageName?.toString()
            WeReadDetectorHub.onAccessibilityPackage(this, pkg)
        }
    }

    override fun onInterrupt() {
    }
}
