import SwiftUI

@main
struct LowDataApp: App {
    var body: some Scene {
        WindowGroup {
            Text(howToTurnOn)
                .multilineTextAlignment(.center)
                .padding()
        }
    }
}

#if os(macOS)
private let howToTurnOn = "Turn on Low Data in Safari › Settings › Extensions, and allow it on all websites."
#else
private let howToTurnOn = "Turn on Low Data in Settings › Apps › Safari › Extensions, and allow it on all websites."
#endif
