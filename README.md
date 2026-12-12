# safari-lowdata

> Built with the assistance of [Claude](https://claude.ai). The design
> decisions and testing are mine; much of the code was written in
> collaboration with Claude Code.

A Safari extension for iPhone and Mac that cuts mobile data use. On an
expensive network (cellular, a phone hotspot, or Low Data Mode) it blocks
images, video and web fonts. On Wi-Fi it gets out of the way. Any blocked image
can be loaded with a tap.

![Wikipedia's Yosemite National Park page on iPhone, without and with Low Data](docs/before-after.png)

_Wikipedia's "Yosemite National Park" on iPhone: without Low Data (left two) and
with it (right two). First load with an empty cache: 1.56 MB without, 0.52 MB
with, 66% less._

## Layout

```
App/                 container app (SwiftUI) and app icons
Extension/           Safari web extension: native handler and Resources/ (JS, rules, popup)
Design/icon.svg      icon source
docs/                README images
scripts/             install-mac.sh: build and install the Mac app to ~/Applications
project.yml          XcodeGen spec for the iOS and macOS targets
```

## Building

Requires Xcode, [XcodeGen](https://github.com/yonaskolb/XcodeGen), iOS 17 or
macOS 14.

1. Copy `Signing.example.xcconfig` to `Signing.xcconfig` and fill in your team
   and iOS provisioning profile. Signing is manual.
2. Run `xcodegen generate`, then build the `LowData` (iOS) or `LowDataMac`
   scheme. On a Mac, `scripts/install-mac.sh` does both and installs the app.
3. Turn on Low Data in Safari's extension settings and allow it on all websites.

## License

AGPL-3.0 — see [LICENSE](LICENSE).
