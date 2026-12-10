import SafariServices
import Network

class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        let monitor = NWPathMonitor()
        monitor.pathUpdateHandler = { path in
            monitor.pathUpdateHandler = nil
            monitor.cancel()
            let response = NSExtensionItem()
            response.userInfo = [SFExtensionMessageKey: [
                "cellular": path.usesInterfaceType(.cellular),
                "expensive": path.isExpensive,
                "constrained": path.isConstrained
            ]]
            context.completeRequest(returningItems: [response])
        }
        monitor.start(queue: DispatchQueue(label: "path"))
    }
}
