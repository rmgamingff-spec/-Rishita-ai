package com.rishita.ai

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent

class RishitaAccessibilityService : AccessibilityService() {
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Explicit opt-in bridge: acts only when Papa triggers an approved command.
    }

    override fun onInterrupt() {}

    fun goHome() = performGlobalAction(GLOBAL_ACTION_HOME)
    fun goBack() = performGlobalAction(GLOBAL_ACTION_BACK)
    fun openRecents() = performGlobalAction(GLOBAL_ACTION_RECENTS)
}
