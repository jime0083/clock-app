import UIKit
import React

// Problem 64: apps built with the iOS 27 SDK (Xcode 27+) require adopting the
// UIKit scene lifecycle (an UIApplicationSceneManifest entry in Info.plist +
// a UIWindowSceneDelegate). Without it, launch fails with "UIScene life
// cycle is required for apps built with this SDK."
// Expo SDK 55's template does not add scene support (that only shipped in
// expo-build-properties 57.0.23+, which requires React Native 0.86), so it
// is added by hand here. plugins/withSceneLifecycle.js copies this file into
// ios/app/, registers it in Info.plist, and removes the window/
// startReactNative calls from AppDelegate.didFinishLaunchingWithOptions so
// `expo prebuild` keeps this working after regenerating ios/.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else { return }

    let window = UIWindow(windowScene: windowScene)
    self.window = window

    guard let appDelegate = UIApplication.shared.delegate as? AppDelegate else { return }
    // Other libraries may read AppDelegate.window, so keep it pointed at the
    // scene's window even though the window is now owned by SceneDelegate.
    appDelegate.window = window

    appDelegate.reactNativeFactory?.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: nil)

    window.makeKeyAndVisible()

    // Cold start via URL (e.g. returning from Google Sign-In / X OAuth) or a
    // universal link: forward to AppDelegate's own handlers instead of
    // calling RCTLinkingManager directly, since e.g. Google Sign-In is wired
    // up through an ExpoAppDelegateSubscriber that only hooks
    // AppDelegate.application(_:open:options:).
    if let urlContext = connectionOptions.urlContexts.first {
      _ = appDelegate.application(
        UIApplication.shared,
        open: urlContext.url,
        options: Self.openURLOptions(from: urlContext.options))
    }

    if let userActivity = connectionOptions.userActivities.first {
      _ = appDelegate.application(
        UIApplication.shared,
        continue: userActivity,
        restorationHandler: { _ in })
    }
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    guard let urlContext = URLContexts.first,
      let appDelegate = UIApplication.shared.delegate as? AppDelegate
    else { return }

    _ = appDelegate.application(
      UIApplication.shared,
      open: urlContext.url,
      options: Self.openURLOptions(from: urlContext.options))
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    guard let appDelegate = UIApplication.shared.delegate as? AppDelegate else { return }

    _ = appDelegate.application(
      UIApplication.shared,
      continue: userActivity,
      restorationHandler: { _ in })
  }

  private static func openURLOptions(
    from options: UIScene.OpenURLOptions
  ) -> [UIApplication.OpenURLOptionsKey: Any] {
    var result: [UIApplication.OpenURLOptionsKey: Any] = [
      .openInPlace: options.openInPlace
    ]
    if let sourceApplication = options.sourceApplication {
      result[.sourceApplication] = sourceApplication
    }
    if let annotation = options.annotation {
      result[.annotation] = annotation
    }
    return result
  }
}
