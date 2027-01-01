package com.kwicklymobile

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          add(NativeUpiPaymentPackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
    // The server sends every push to this channel; HIGH makes it ring and pop up on the screen
    getSystemService(NotificationManager::class.java).createNotificationChannel(
      NotificationChannel("kwickly_notifications", "Jobs and orders", NotificationManager.IMPORTANCE_HIGH)
    )
  }
}
