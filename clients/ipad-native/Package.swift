// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "PadBridgeClient",
    platforms: [
        .iOS(.v17)
    ],
    products: [
        .library(name: "PadBridgeClient", targets: ["PadBridgeClient"])
    ],
    targets: [
        .target(
            name: "PadBridgeClient",
            path: "Sources/PadBridgeClient"
        )
    ]
)
