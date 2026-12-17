import AppKit
import Darwin
import OSLog
import ServiceManagement

private let desktopLog = Logger(subsystem: "com.gravmate.desktop", category: "operations")

private enum PatchOperation: String {
    case status, apply, restore
}

private struct PatchStatus: Decodable {
    let appPath: String
    let asarPath: String
    let version: String
    let isPatched: Bool
    let hasBackup: Bool
    let appUpdatedSincePatch: Bool
    let appliedPatchVersion: String?
    let bundledPatchVersion: String?
    let loaderVersion: Int?
    let pendingPayloadVersion: String?
    let canRollback: Bool?
}

private enum PrimaryAction {
    case install
    case updatePatch
    case restartToApply
}

private enum FeedbackTone {
    case info, warning, error
}

private struct PatchError: Decodable, LocalizedError {
    let error: String
    let detail: String?
    var needsAppManagement: Bool?
    var errorDescription: String? { error }
}

private struct DesktopUpdate: Decodable {
    let latestVersion: String
    let updateAvailable: Bool
    let releaseUrl: URL
}

private struct PayloadOperationResult: Decodable {
    let updated: Bool?
    let requiresRestart: Bool?
    let reason: String?
    let message: String
}

private struct WriteCheck: Decodable { let writable: Bool }

private final class PermissionRequest {
    enum Action: String {
        case apply, restore
        var label: String { self == .restore ? "卸载" : "安装" }
    }
    let action: Action
    enum Phase { case checking, guide, waiting, expired }
    let target: String
    let originalApps: [NSRunningApplication]
    let openIfClosed: Bool
    var phase: Phase = .checking
    var checking = false
    var manualCheck = false
    var background = false
    var deadline: Date?
    var message = ""

    init(action: Action, target: String, apps: [NSRunningApplication], openIfClosed: Bool = false) {
        self.action = action
        self.target = target
        self.originalApps = apps
        self.openIfClosed = openIfClosed
    }
}

private final class PatchHelper {
    private let queue = DispatchQueue(label: "com.gravmate.patch", qos: .utility)
    private let contents = Bundle.main.bundleURL.appendingPathComponent("Contents")

    func run(
        _ operation: PatchOperation,
        target: String?,
        completion: @escaping (Result<PatchStatus, Error>) -> Void
    ) {
        run(operation.rawValue, args: target.map { [$0] } ?? [], on: queue, completion: completion)
    }

    func checkWrite(_ target: String, completion: @escaping (Result<WriteCheck, Error>) -> Void) {
        run("check-write", args: [target], on: queue, completion: completion)
    }

    func checkUpdate(completion: @escaping (Result<DesktopUpdate, Error>) -> Void) {
        run("check-update", args: [], on: .global(qos: .utility), completion: completion)
    }

    func changePayload(_ operation: String, target: String?,
                       onProgress: ((String) -> Void)? = nil,
                       completion: @escaping (Result<PayloadOperationResult, Error>) -> Void) {
        let extraArgs = onProgress != nil ? ["--progress"] : []
        run(operation, args: (target.map { [$0] } ?? []) + extraArgs, on: queue,
            onProgress: onProgress, completion: completion)
    }

    private func run<Response: Decodable>(
        _ operation: String, args: [String], on queue: DispatchQueue,
        onProgress: ((String) -> Void)? = nil,
        completion: @escaping (Result<Response, Error>) -> Void
    ) {
        queue.async { [contents] in
            let result = Result {
                let process = Process()
                process.executableURL = contents.appendingPathComponent("Helpers/node")
                let script = contents.appendingPathComponent("Resources/patch-helper.cjs")
                process.arguments = [script.path, operation] + args
                var environment = ProcessInfo.processInfo.environment
                environment.removeValue(forKey: "NODE_OPTIONS")
                environment.removeValue(forKey: "NODE_PATH")
                process.environment = environment

                let stdoutPipe = Pipe()
                process.standardOutput = stdoutPipe

                var stderrPipe: Pipe?
                let lock = NSLock()
                var stderrLineBuf = ""
                var nonProgressStderr = ""
                let consumeStderr: (Data) -> Void = { chunk in
                    guard !chunk.isEmpty, let text = String(data: chunk, encoding: .utf8) else { return }
                    lock.lock()
                    stderrLineBuf += text
                    var progressLines: [String] = []
                    while let nl = stderrLineBuf.firstIndex(of: "\n") {
                        var line = String(stderrLineBuf[..<nl])
                        stderrLineBuf = String(stderrLineBuf[stderrLineBuf.index(after: nl)...])
                        if line.hasSuffix("\r") { line.removeLast() }
                        if line.hasPrefix("GRAVMATE_PROGRESS:") {
                            progressLines.append(String(line.dropFirst("GRAVMATE_PROGRESS:".count)))
                        } else {
                            nonProgressStderr += line + "\n"
                        }
                    }
                    lock.unlock()
                    if let onProgress {
                        for label in progressLines {
                            DispatchQueue.main.async { onProgress(label) }
                        }
                    }
                }

                if onProgress != nil {
                    let errPipe = Pipe()
                    stderrPipe = errPipe
                    process.standardError = errPipe
                    errPipe.fileHandleForReading.readabilityHandler = { handle in
                        consumeStderr(handle.availableData)
                    }
                } else {
                    process.standardError = stdoutPipe
                }

                try process.run()
                let data = stdoutPipe.fileHandleForReading.readDataToEndOfFile()
                process.waitUntilExit()

                if let errPipe = stderrPipe {
                    errPipe.fileHandleForReading.readabilityHandler = nil
                    let tail = errPipe.fileHandleForReading.readDataToEndOfFile()
                    consumeStderr(tail)
                    lock.lock()
                    let leftover = stderrLineBuf.trimmingCharacters(in: .whitespacesAndNewlines)
                    stderrLineBuf = ""
                    if !leftover.isEmpty {
                        if leftover.hasPrefix("GRAVMATE_PROGRESS:"), let onProgress {
                            let label = String(leftover.dropFirst("GRAVMATE_PROGRESS:".count))
                            DispatchQueue.main.async { onProgress(label) }
                        } else {
                            nonProgressStderr += leftover
                        }
                    }
                    lock.unlock()
                }

                let decoder = JSONDecoder()
                if process.terminationStatus == 0 {
                    return try decoder.decode(Response.self, from: data)
                }
                if let failure = try? decoder.decode(PatchError.self, from: data) {
                    throw failure
                }
                let outDetails = String(decoding: data, as: UTF8.self)
                let details = outDetails.isEmpty ? nonProgressStderr : outDetails
                throw PatchError(error: "补丁进程已退出（\(process.terminationStatus)）。",
                    detail: details.isEmpty ? nil : details)
            }
            DispatchQueue.main.async { completion(result) }
        }
    }
}

@MainActor
private final class PanelIconView: NSImageView {
    private let lightIcon = Bundle.main.url(forResource: "AppIconLight", withExtension: "png").flatMap { NSImage(contentsOf: $0) }
    private let darkIcon = Bundle.main.url(forResource: "AppIconDark", withExtension: "png").flatMap { NSImage(contentsOf: $0) }

    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        updateIcon()
    }

    func updateIcon() {
        let dark = effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
        image = (dark ? darkIcon : lightIcon) ?? NSApp.applicationIconImage
    }
}

@MainActor
private final class CardView: NSView {
    override var wantsUpdateLayer: Bool { true }

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        wantsLayer = true
        layer?.cornerRadius = 10
        layer?.borderWidth = 0
    }

    required init?(coder: NSCoder) { nil }

    override func updateLayer() {
        effectiveAppearance.performAsCurrentDrawingAppearance {
            let isDark = effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            // Match macOS native GroupBox palette (soft tinted fill, no heavy outline)
            layer?.backgroundColor = (isDark
                ? NSColor.white.withAlphaComponent(0.055)
                : NSColor.black.withAlphaComponent(0.035)).cgColor
        }
    }
}

@MainActor
private final class HairlineView: NSView {
    override var wantsUpdateLayer: Bool { true }

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        wantsLayer = true
        translatesAutoresizingMaskIntoConstraints = false
        heightAnchor.constraint(equalToConstant: 0.5).isActive = true
    }

    required init?(coder: NSCoder) { nil }

    override func updateLayer() {
        effectiveAppearance.performAsCurrentDrawingAppearance {
            let isDark = effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            layer?.backgroundColor = (isDark
                ? NSColor.white.withAlphaComponent(0.08)
                : NSColor.black.withAlphaComponent(0.06)).cgColor
        }
    }
}

@MainActor
private final class StatusPillView: NSView {
    private let dot = NSView()
    private let label = NSTextField(labelWithString: "")
    private var isActive = false

    override var wantsUpdateLayer: Bool { true }

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        wantsLayer = true
        layer?.cornerRadius = 10

        dot.wantsLayer = true
        dot.layer?.cornerRadius = 3
        dot.translatesAutoresizingMaskIntoConstraints = false

        label.font = .systemFont(ofSize: 10.5, weight: .medium)
        label.lineBreakMode = .byClipping

        let stack = NSStackView(views: [dot, label])
        stack.orientation = .horizontal
        stack.alignment = .centerY
        stack.spacing = 5
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)

        NSLayoutConstraint.activate([
            heightAnchor.constraint(equalToConstant: 20),
            dot.widthAnchor.constraint(equalToConstant: 6),
            dot.heightAnchor.constraint(equalToConstant: 6),
            stack.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 8),
            stack.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -8),
            stack.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    required init?(coder: NSCoder) { nil }

    func update(running: Bool, visible: Bool) {
        isHidden = !visible
        isActive = running
        label.stringValue = running ? "运行中" : "未运行"
        needsDisplay = true
    }

    override func updateLayer() {
        effectiveAppearance.performAsCurrentDrawingAppearance {
            if isActive {
                dot.layer?.backgroundColor = NSColor.systemGreen.cgColor
                label.textColor = NSColor.systemGreen
                layer?.backgroundColor = NSColor.systemGreen.withAlphaComponent(0.12).cgColor
            } else {
                dot.layer?.backgroundColor = NSColor.tertiaryLabelColor.cgColor
                label.textColor = NSColor.secondaryLabelColor
                layer?.backgroundColor = NSColor.quaternaryLabelColor.withAlphaComponent(0.18).cgColor
            }
        }
    }
}

@MainActor
private final class PanelWindow: NSWindow {
    override func cancelOperation(_ sender: Any?) {
        orderOut(nil)
    }
}

@MainActor
private final class Manager: NSObject, NSApplicationDelegate, NSWindowDelegate, NSMenuDelegate {
    private static let windowWidth: CGFloat = 360
    private static let releasesFallbackURL = URL(string: "https://github.com/DDiabolous/gravmate/releases")!
    private static let clientUpdateCheckInterval: TimeInterval = 12 * 60 * 60

    private let helper = PatchHelper()
    private let workspace = NSWorkspace.shared
    private let defaults = UserDefaults.standard
    private let loginService = SMAppService.mainApp
    private let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let menu = NSMenu()

    // 1. Hero Status Card (icon + patch status/version + SF Symbol / spinner + embedded CTA)
    private let heroCard = CardView()
    private let summary = NSTextField(labelWithString: "正在检测安装…")
    private let heroSubtitle = NSTextField(wrappingLabelWithString: "正在查找 Antigravity.app")
    private let heroStatusIcon = NSImageView()
    private let heroSpinner = NSProgressIndicator()
    private let ctaSeparator = HairlineView()
    private let permissionPanel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 332, height: 316),
                                          styleMask: [.titled, .fullSizeContentView], backing: .buffered, defer: false)
    private let permissionTitle = NSTextField(labelWithString: "")
    private let permissionMessage = NSTextField(wrappingLabelWithString: "")
    private let permissionHint = NSTextField(wrappingLabelWithString: "")
    private let permissionButton = NSButton(title: "前往系统设置", target: nil, action: nil)
    private let settingsLink = NSButton(title: "重新打开设置", target: nil, action: nil)
    private let cancelPermissionButton = NSButton(title: "暂不安装", target: nil, action: nil)
    private let permissionDot = NSView()
    private let ctaContainer = NSView()
    private let ctaButton = NSButton(title: "安装补丁", target: nil, action: nil)

    // 2. Operations Card (Antigravity row + Patch management row with inline log)
    private let appVersionLabel = NSTextField(labelWithString: "")
    private let statusPill = StatusPillView()
    private let appActionButton = NSButton(title: "打开", target: nil, action: nil)
    private let manageSeparator = HairlineView()
    private let manageRow = NSView()
    private let manageLabel = NSTextField(labelWithString: "补丁管理")
    private let manageLogLabel = NSTextField(labelWithString: "")
    private let patchUpdateButton = NSButton(title: "更新", target: nil, action: nil)
    private let rollbackButton = NSButton(title: "回滚", target: nil, action: nil)
    private let uninstallButton = NSButton(title: "卸载", target: nil, action: nil)

    // 3. Settings Card
    private let autoSwitch = NSSwitch()
    private let loginSwitch = NSSwitch()

    // 4. Footer Bar (Client)
    private let managerVersion = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
    private let isDebugBuild = (Bundle.main.object(forInfoDictionaryKey: "GravMateDebugBuild") as? Bool) == true
    private let clientStatusLabel = NSTextField(labelWithString: "")
    private let clientUpdateButton = NSButton(title: "检查更新", target: nil, action: nil)

    private var primaryAction: PrimaryAction = .install
    private var patchNote: (text: String, tone: FeedbackTone)?
    private var patchNoteClearWork: DispatchWorkItem?
    private var availableClientUpdate: DesktopUpdate?
    private var clientUpdateCheckFailed = false
    private var clientStatusClearWork: DispatchWorkItem?
    private var clientUpdateInitialWork: DispatchWorkItem?
    private var clientUpdateTimer: Timer?
    private var permissionRequest: PermissionRequest?
    private var permissionTimer: Timer?
    private let resumeKey = "pendingPermissionInstall"
    private var needsAppManagement = false
    private var operationIssue: (text: String, tone: FeedbackTone)? {
        didSet { needsAppManagement = false }
    }
    private var checkingPatchUpdate = false
    private var rollingBackPayload = false
    private var checkingClientUpdate = false
    private var payloadBusy: Bool { checkingPatchUpdate || rollingBackPayload }
    private var window: NSWindow?
    private var status: PatchStatus?
    private var busy = false
    private var restarting = false
    private var waitingForExit = false
    private var restartSessionId: UInt64 = 0
    private var applying = false
    private var uninstalling = false
    private var timer: Timer?
    private var fingerprint: String?
    private var autoAttempted = false
    private var appUpdatedDetectedLive = false
    private let targetOverride = ProcessInfo.processInfo.environment["GRAVMATE_DESKTOP_APP_PATH"]
    private var autoRestore: Bool {
        get { defaults.bool(forKey: "autoRestorePatch") }
        set { defaults.set(newValue, forKey: "autoRestorePatch") }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        configureWindow()
        menu.autoenablesItems = false
        menu.delegate = self
        statusItem.menu = menu
        if let button = statusItem.button {
            button.image = makeStatusIcon()
            button.setAccessibilityLabel("GravMate")
            button.toolTip = "GravMate"
            permissionDot.wantsLayer = true
            permissionDot.layer?.backgroundColor = NSColor.systemOrange.cgColor
            permissionDot.layer?.cornerRadius = 3
            permissionDot.isHidden = true
            permissionDot.translatesAutoresizingMaskIntoConstraints = false
            button.addSubview(permissionDot)
            NSLayoutConstraint.activate([
                permissionDot.widthAnchor.constraint(equalToConstant: 6),
                permissionDot.heightAnchor.constraint(equalToConstant: 6),
                permissionDot.trailingAnchor.constraint(equalTo: button.trailingAnchor, constant: -1),
                permissionDot.topAnchor.constraint(equalTo: button.topAnchor, constant: 2),
            ])
        }

        workspace.notificationCenter.addObserver(self, selector: #selector(workspaceChanged),
            name: NSWorkspace.didLaunchApplicationNotification, object: nil)
        workspace.notificationCenter.addObserver(self, selector: #selector(workspaceChanged),
            name: NSWorkspace.didTerminateApplicationNotification, object: nil)
        let timer = Timer(timeInterval: 8, target: self, selector: #selector(tick), userInfo: nil, repeats: true)
        timer.tolerance = 2
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer

        let initialCheckWork = DispatchWorkItem { [weak self] in
            self?.checkForUpdates(manual: false)
        }
        clientUpdateInitialWork = initialCheckWork
        DispatchQueue.main.asyncAfter(deadline: .now() + 12, execute: initialCheckWork)
        let updateTimer = Timer(timeInterval: Self.clientUpdateCheckInterval, target: self,
                                selector: #selector(runScheduledClientUpdateCheck), userInfo: nil, repeats: true)
        updateTimer.tolerance = 300
        RunLoop.main.add(updateTimer, forMode: .common)
        self.clientUpdateTimer = updateTimer

        if !defaults.bool(forKey: "didLaunch") || CommandLine.arguments.contains("--show") {
            defaults.set(true, forKey: "didLaunch")
            showWindow()
        } else {
            updateControls()
            tick()
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showWindow()
        return false
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        busy || (restarting && !waitingForExit) ? .terminateCancel : .terminateNow
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        hideWindow()
        return false
    }

    func applicationDidBecomeActive(_ notification: Notification) {
        if permissionRequest?.phase == .waiting { pollPermission() }
    }

    func applicationDidResignActive(_ notification: Notification) {
        // A native confirmation still needs a response. Patch work and permission
        // polling are independent of either window's visibility.
        guard NSApp.modalWindow == nil else { return }
        hideWindow()
    }

    private func hideWindow() {
        permissionRequest?.background = true
        permissionPanel.orderOut(nil)
        window?.orderOut(nil)
        if !busy && !restarting && permissionRequest == nil { clearTransientStatuses() }
    }

    private func clearTransientStatuses() {
        var changed = false
        if !payloadBusy, patchNote != nil {
            patchNoteClearWork?.cancel()
            patchNoteClearWork = nil
            patchNote = nil
            changed = true
        }
        if !checkingClientUpdate, availableClientUpdate == nil,
           (clientUpdateCheckFailed || !clientStatusLabel.isHidden) {
            clientStatusClearWork?.cancel()
            clientStatusClearWork = nil
            clientUpdateCheckFailed = false
            setClientStatus("", tone: .info)
            changed = true
        }
        if changed {
            updateControls()
        }
    }

    private func configurePermissionPanel() {
        permissionPanel.titleVisibility = .hidden
        permissionPanel.titlebarAppearsTransparent = true
        permissionPanel.title = "GravMate 授权"
        permissionPanel.hidesOnDeactivate = true
        permissionPanel.isFloatingPanel = false
        permissionPanel.level = .normal
        permissionPanel.collectionBehavior = [.primary, .fullScreenNone]
        permissionPanel.isMovableByWindowBackground = true
        permissionPanel.center()
        permissionPanel.isReleasedWhenClosed = false
        guard let view = permissionPanel.contentView else { return }
        let icon = NSImageView(image: NSApp.applicationIconImage)
        permissionTitle.textColor = .systemOrange
        permissionTitle.font = .systemFont(ofSize: 17, weight: .semibold)
        let heading = NSStackView(views: [icon, permissionTitle])
        heading.spacing = 10
        permissionMessage.font = .systemFont(ofSize: 13)
        permissionHint.font = .systemFont(ofSize: 12)
        permissionHint.textColor = .secondaryLabelColor
        for label in [permissionMessage, permissionHint] {
            label.preferredMaxLayoutWidth = 288
            label.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        }
        let toggle = NSSwitch()
        toggle.controlSize = .mini
        toggle.state = .on
        toggle.isEnabled = false
        toggle.setAccessibilityLabel("系统设置中的开关示意")
        let label = NSTextField(labelWithString: "GravMate.app")
        label.font = .systemFont(ofSize: 13, weight: .medium)
        let instruction = NSTextField(labelWithString: "开启")
        instruction.textColor = .controlAccentColor
        let row = NSStackView(views: [label, NSView(), instruction, toggle])
        row.edgeInsets = NSEdgeInsets(top: 0, left: 12, bottom: 0, right: 12)
        row.wantsLayer = true
        row.layer?.cornerRadius = 9
        row.layer?.backgroundColor = NSColor.secondaryLabelColor.withAlphaComponent(0.08).cgColor
        configure(settingsLink, action: #selector(openAppManagement))
        configure(cancelPermissionButton, action: #selector(cancelPermission))
        cancelPermissionButton.keyEquivalent = "\u{1b}"
        for button in [settingsLink, cancelPermissionButton] {
            button.isBordered = false
            button.font = .systemFont(ofSize: 12)
        }
        permissionButton.wantsLayer = true
        permissionButton.layer?.cornerRadius = 15
        permissionButton.target = self
        permissionButton.controlSize = .large
        permissionButton.keyEquivalent = "\r"
        let actions = NSStackView(views: [settingsLink, cancelPermissionButton])
        actions.spacing = 20
        for item in [heading, permissionMessage, row, permissionHint, permissionButton, actions] {
            item.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(item)
        }
        for item in [permissionMessage, row, permissionHint, permissionButton] {
            item.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 22).isActive = true
            item.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -22).isActive = true
        }
        NSLayoutConstraint.activate([
            icon.widthAnchor.constraint(equalToConstant: 38),
            icon.heightAnchor.constraint(equalToConstant: 38),
            heading.leadingAnchor.constraint(equalTo: permissionMessage.leadingAnchor),
            heading.topAnchor.constraint(equalTo: view.topAnchor, constant: 20),
            permissionMessage.topAnchor.constraint(equalTo: heading.bottomAnchor, constant: 10),
            row.topAnchor.constraint(equalTo: permissionMessage.topAnchor, constant: 43),
            row.heightAnchor.constraint(equalToConstant: 38),
            permissionHint.topAnchor.constraint(equalTo: row.bottomAnchor, constant: 10),
            permissionButton.heightAnchor.constraint(equalToConstant: 32),
            permissionButton.bottomAnchor.constraint(equalTo: actions.topAnchor, constant: -12),
            actions.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            actions.bottomAnchor.constraint(equalTo: view.bottomAnchor, constant: -18),
        ])
    }

    @objc private func showPermissionPanel() {
        guard let request = permissionRequest, request.phase != .checking else { return }
        request.background = false
        if let window, window.isVisible {
            let frame = window.frame
            let size = permissionPanel.frame.size
            permissionPanel.setFrameOrigin(NSPoint(x: frame.midX - size.width / 2, y: frame.midY - size.height / 2))
            window.orderOut(nil)
        }
        NSApp.activate(ignoringOtherApps: true)
        permissionPanel.makeKeyAndOrderFront(nil)
    }

    private func makeStatusIcon() -> NSImage {
        let image = NSImage(size: NSSize(width: 18, height: 18), flipped: false) { rect in
            guard let context = NSGraphicsContext.current?.cgContext else { return false }
            let bounds = rect.insetBy(dx: 1.5, dy: 2.0)
            context.setFillColor(NSColor.black.cgColor)
            context.addPath(GravMateMark.templatePath(in: bounds))
            context.fillPath(using: .evenOdd)
            return true
        }
        image.isTemplate = true
        return image
    }

    private func makeSettingRow(title: String, toolTip: String? = nil, toggle: NSSwitch, action: Selector) -> NSView {
        let row = NSView()
        row.translatesAutoresizingMaskIntoConstraints = false
        row.toolTip = toolTip
        let label = NSTextField(labelWithString: title)
        label.font = .systemFont(ofSize: 13)
        label.textColor = .labelColor
        label.toolTip = toolTip
        label.translatesAutoresizingMaskIntoConstraints = false
        toggle.controlSize = .mini
        toggle.target = self
        toggle.action = action
        toggle.toolTip = toolTip
        toggle.translatesAutoresizingMaskIntoConstraints = false
        row.addSubview(label)
        row.addSubview(toggle)
        NSLayoutConstraint.activate([
            row.heightAnchor.constraint(equalToConstant: 40),
            label.leadingAnchor.constraint(equalTo: row.leadingAnchor, constant: 14),
            label.centerYAnchor.constraint(equalTo: row.centerYAnchor),
            toggle.trailingAnchor.constraint(equalTo: row.trailingAnchor, constant: -14),
            toggle.centerYAnchor.constraint(equalTo: row.centerYAnchor),
            label.trailingAnchor.constraint(lessThanOrEqualTo: toggle.leadingAnchor, constant: -8),
        ])
        return row
    }

    private func makeHairline() -> NSView {
        HairlineView()
    }

    private func configureWindow() {
        let window = PanelWindow(contentRect: NSRect(x: 0, y: 0, width: Self.windowWidth, height: 396),
            styleMask: [.titled, .closable, .fullSizeContentView], backing: .buffered, defer: false)
        window.title = "GravMate"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.isMovableByWindowBackground = true
        window.backgroundColor = .windowBackgroundColor
        window.collectionBehavior = [.primary, .fullScreenNone]
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.standardWindowButton(.miniaturizeButton)?.isHidden = true
        window.standardWindowButton(.zoomButton)?.isHidden = true
        window.center()

        // 1. Hero Status Card: icon + patch status/version + SF Symbol/spinner + embedded CTA
        let icon = PanelIconView()
        icon.updateIcon()
        icon.translatesAutoresizingMaskIntoConstraints = false
        icon.widthAnchor.constraint(equalToConstant: 40).isActive = true
        icon.heightAnchor.constraint(equalToConstant: 40).isActive = true

        summary.font = .systemFont(ofSize: 15, weight: .semibold)
        summary.lineBreakMode = .byTruncatingTail
        summary.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

        heroSubtitle.font = .monospacedDigitSystemFont(ofSize: 12, weight: .regular)
        heroSubtitle.textColor = .secondaryLabelColor
        heroSubtitle.maximumNumberOfLines = 3
        heroSubtitle.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

        let heroTextStack = NSStackView(views: [summary, heroSubtitle])
        heroTextStack.orientation = .vertical
        heroTextStack.alignment = .leading
        heroTextStack.spacing = 2
        heroTextStack.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        heroTextStack.translatesAutoresizingMaskIntoConstraints = false
        heroSubtitle.widthAnchor.constraint(equalTo: heroTextStack.widthAnchor).isActive = true

        heroStatusIcon.symbolConfiguration = NSImage.SymbolConfiguration(pointSize: 20, weight: .medium)
        heroStatusIcon.setContentHuggingPriority(.required, for: .horizontal)
        heroStatusIcon.setContentCompressionResistancePriority(.required, for: .horizontal)
        heroStatusIcon.translatesAutoresizingMaskIntoConstraints = false
        heroStatusIcon.widthAnchor.constraint(equalToConstant: 22).isActive = true
        heroStatusIcon.heightAnchor.constraint(equalToConstant: 22).isActive = true

        heroSpinner.style = .spinning
        heroSpinner.controlSize = .small
        heroSpinner.isDisplayedWhenStopped = false
        heroSpinner.translatesAutoresizingMaskIntoConstraints = false

        let heroRightBadge = NSView()
        heroRightBadge.translatesAutoresizingMaskIntoConstraints = false
        heroRightBadge.addSubview(heroStatusIcon)
        heroRightBadge.addSubview(heroSpinner)
        NSLayoutConstraint.activate([
            heroRightBadge.widthAnchor.constraint(equalToConstant: 22),
            heroRightBadge.heightAnchor.constraint(equalToConstant: 22),
            heroStatusIcon.centerXAnchor.constraint(equalTo: heroRightBadge.centerXAnchor),
            heroStatusIcon.centerYAnchor.constraint(equalTo: heroRightBadge.centerYAnchor),
            heroSpinner.centerXAnchor.constraint(equalTo: heroRightBadge.centerXAnchor),
            heroSpinner.centerYAnchor.constraint(equalTo: heroRightBadge.centerYAnchor),
        ])

        let heroHeaderContainer = NSView()
        heroHeaderContainer.translatesAutoresizingMaskIntoConstraints = false
        heroHeaderContainer.addSubview(icon)
        heroHeaderContainer.addSubview(heroTextStack)
        heroHeaderContainer.addSubview(heroRightBadge)
        let compactHeaderHeight = heroHeaderContainer.heightAnchor.constraint(equalToConstant: 66)
        compactHeaderHeight.priority = .defaultLow
        NSLayoutConstraint.activate([
            compactHeaderHeight,
            heroHeaderContainer.heightAnchor.constraint(greaterThanOrEqualToConstant: 66),
            icon.leadingAnchor.constraint(equalTo: heroHeaderContainer.leadingAnchor, constant: 14),
            icon.centerYAnchor.constraint(equalTo: heroHeaderContainer.centerYAnchor),
            heroRightBadge.trailingAnchor.constraint(equalTo: heroHeaderContainer.trailingAnchor, constant: -14),
            heroRightBadge.centerYAnchor.constraint(equalTo: heroHeaderContainer.centerYAnchor),
            heroTextStack.leadingAnchor.constraint(equalTo: icon.trailingAnchor, constant: 11),
            heroTextStack.trailingAnchor.constraint(equalTo: heroRightBadge.leadingAnchor, constant: -11),
            heroTextStack.centerYAnchor.constraint(equalTo: heroHeaderContainer.centerYAnchor),
            heroTextStack.topAnchor.constraint(greaterThanOrEqualTo: heroHeaderContainer.topAnchor, constant: 13),
            heroTextStack.bottomAnchor.constraint(lessThanOrEqualTo: heroHeaderContainer.bottomAnchor, constant: -13),
        ])

        configure(ctaButton, action: #selector(runPrimaryAction))
        ctaButton.bezelColor = .controlAccentColor
        ctaButton.controlSize = .large
        ctaButton.translatesAutoresizingMaskIntoConstraints = false
        ctaContainer.translatesAutoresizingMaskIntoConstraints = false
        ctaContainer.addSubview(ctaButton)
        NSLayoutConstraint.activate([
            ctaButton.topAnchor.constraint(equalTo: ctaContainer.topAnchor, constant: 10),
            ctaButton.bottomAnchor.constraint(equalTo: ctaContainer.bottomAnchor, constant: -11),
            ctaButton.leadingAnchor.constraint(equalTo: ctaContainer.leadingAnchor, constant: 14),
            ctaButton.trailingAnchor.constraint(equalTo: ctaContainer.trailingAnchor, constant: -14),
        ])
        ctaContainer.isHidden = true
        ctaSeparator.isHidden = true

        configurePermissionPanel()
        let heroStack = NSStackView(views: [heroHeaderContainer, ctaSeparator, ctaContainer])
        heroStack.orientation = .vertical
        heroStack.alignment = .centerX
        heroStack.spacing = 0
        heroStack.translatesAutoresizingMaskIntoConstraints = false
        heroCard.addSubview(heroStack)
        heroCard.setContentHuggingPriority(.required, for: .vertical)
        NSLayoutConstraint.activate([
            heroStack.topAnchor.constraint(equalTo: heroCard.topAnchor),
            heroStack.bottomAnchor.constraint(equalTo: heroCard.bottomAnchor),
            heroStack.leadingAnchor.constraint(equalTo: heroCard.leadingAnchor),
            heroStack.trailingAnchor.constraint(equalTo: heroCard.trailingAnchor),
            heroHeaderContainer.widthAnchor.constraint(equalTo: heroStack.widthAnchor),
            ctaSeparator.leadingAnchor.constraint(equalTo: heroStack.leadingAnchor, constant: 14),
            ctaSeparator.trailingAnchor.constraint(equalTo: heroStack.trailingAnchor, constant: -14),
            ctaContainer.widthAnchor.constraint(equalTo: heroStack.widthAnchor),
        ])

        // 2. Operations Card: Antigravity row + Patch management row (with inline log)
        let patchCard = CardView()

        // Row 1: Antigravity (version + running status pill + Restart/Open/Cancel button)
        let appTitle = NSTextField(labelWithString: "Antigravity")
        appTitle.font = .systemFont(ofSize: 13)
        appTitle.textColor = .labelColor
        appTitle.setContentHuggingPriority(.required, for: .horizontal)
        appTitle.setContentCompressionResistancePriority(.required, for: .horizontal)
        appTitle.translatesAutoresizingMaskIntoConstraints = false

        appVersionLabel.font = .monospacedDigitSystemFont(ofSize: 12, weight: .regular)
        appVersionLabel.textColor = .secondaryLabelColor
        appVersionLabel.lineBreakMode = .byTruncatingTail
        appVersionLabel.setContentHuggingPriority(.required, for: .horizontal)
        appVersionLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        appVersionLabel.translatesAutoresizingMaskIntoConstraints = false

        statusPill.setContentHuggingPriority(.required, for: .horizontal)
        statusPill.setContentCompressionResistancePriority(.required, for: .horizontal)
        statusPill.translatesAutoresizingMaskIntoConstraints = false

        configure(appActionButton, action: #selector(handleAppRowAction))
        appActionButton.controlSize = .small
        appActionButton.setContentHuggingPriority(.required, for: .horizontal)
        appActionButton.setContentCompressionResistancePriority(.required, for: .horizontal)
        appActionButton.translatesAutoresizingMaskIntoConstraints = false

        let appRow = NSView()
        appRow.translatesAutoresizingMaskIntoConstraints = false
        appRow.addSubview(appTitle)
        appRow.addSubview(appVersionLabel)
        appRow.addSubview(statusPill)
        appRow.addSubview(appActionButton)
        NSLayoutConstraint.activate([
            appRow.heightAnchor.constraint(equalToConstant: 42),
            appTitle.leadingAnchor.constraint(equalTo: appRow.leadingAnchor, constant: 14),
            appTitle.centerYAnchor.constraint(equalTo: appRow.centerYAnchor),
            appVersionLabel.leadingAnchor.constraint(equalTo: appTitle.trailingAnchor, constant: 8),
            appVersionLabel.centerYAnchor.constraint(equalTo: appRow.centerYAnchor),
            statusPill.leadingAnchor.constraint(equalTo: appVersionLabel.trailingAnchor, constant: 8),
            statusPill.centerYAnchor.constraint(equalTo: appRow.centerYAnchor),
            statusPill.trailingAnchor.constraint(lessThanOrEqualTo: appActionButton.leadingAnchor, constant: -8),
            appActionButton.trailingAnchor.constraint(equalTo: appRow.trailingAnchor, constant: -14),
            appActionButton.centerYAnchor.constraint(equalTo: appRow.centerYAnchor),
        ])

        // Row 2: Patch management (inline check log + Update / optional Rollback / Uninstall)
        manageLabel.font = .systemFont(ofSize: 13)
        manageLabel.textColor = .labelColor
        manageLabel.setContentHuggingPriority(.required, for: .horizontal)
        manageLabel.setContentCompressionResistancePriority(.required, for: .horizontal)
        manageLabel.translatesAutoresizingMaskIntoConstraints = false

        manageLogLabel.font = .systemFont(ofSize: 11.5)
        manageLogLabel.textColor = .secondaryLabelColor
        manageLogLabel.lineBreakMode = .byTruncatingTail
        manageLogLabel.isHidden = true
        manageLogLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        manageLogLabel.translatesAutoresizingMaskIntoConstraints = false

        configure(patchUpdateButton, action: #selector(checkPatchUpdate))
        patchUpdateButton.controlSize = .small
        patchUpdateButton.setContentCompressionResistancePriority(.required, for: .horizontal)
        configure(rollbackButton, action: #selector(rollbackPayload))
        rollbackButton.controlSize = .small
        rollbackButton.setContentCompressionResistancePriority(.required, for: .horizontal)
        configure(uninstallButton, action: #selector(uninstallPatch))
        uninstallButton.controlSize = .small
        uninstallButton.setContentCompressionResistancePriority(.required, for: .horizontal)

        let manageButtons = NSStackView(views: [patchUpdateButton, rollbackButton, uninstallButton])
        manageButtons.orientation = .horizontal
        manageButtons.spacing = 6
        manageButtons.setContentHuggingPriority(.required, for: .horizontal)
        manageButtons.setContentCompressionResistancePriority(.required, for: .horizontal)
        manageButtons.translatesAutoresizingMaskIntoConstraints = false

        manageRow.translatesAutoresizingMaskIntoConstraints = false
        manageRow.addSubview(manageLabel)
        manageRow.addSubview(manageLogLabel)
        manageRow.addSubview(manageButtons)
        NSLayoutConstraint.activate([
            manageRow.heightAnchor.constraint(equalToConstant: 42),
            manageLabel.leadingAnchor.constraint(equalTo: manageRow.leadingAnchor, constant: 14),
            manageLabel.centerYAnchor.constraint(equalTo: manageRow.centerYAnchor),
            manageLogLabel.leadingAnchor.constraint(equalTo: manageLabel.trailingAnchor, constant: 8),
            manageLogLabel.centerYAnchor.constraint(equalTo: manageRow.centerYAnchor),
            manageLogLabel.trailingAnchor.constraint(lessThanOrEqualTo: manageButtons.leadingAnchor, constant: -8),
            manageButtons.trailingAnchor.constraint(equalTo: manageRow.trailingAnchor, constant: -14),
            manageButtons.centerYAnchor.constraint(equalTo: manageRow.centerYAnchor),
        ])

        let patchStack = NSStackView(views: [appRow, manageSeparator, manageRow])
        patchStack.orientation = .vertical
        patchStack.alignment = .leading
        patchStack.spacing = 0
        patchStack.translatesAutoresizingMaskIntoConstraints = false
        patchCard.addSubview(patchStack)
        patchCard.setContentHuggingPriority(.required, for: .vertical)
        NSLayoutConstraint.activate([
            patchStack.topAnchor.constraint(equalTo: patchCard.topAnchor),
            patchStack.bottomAnchor.constraint(equalTo: patchCard.bottomAnchor),
            patchStack.leadingAnchor.constraint(equalTo: patchCard.leadingAnchor),
            patchStack.trailingAnchor.constraint(equalTo: patchCard.trailingAnchor),
            appRow.widthAnchor.constraint(equalTo: patchStack.widthAnchor),
            manageSeparator.leadingAnchor.constraint(equalTo: patchStack.leadingAnchor, constant: 14),
            manageSeparator.trailingAnchor.constraint(equalTo: patchStack.trailingAnchor, constant: -14),
            manageRow.widthAnchor.constraint(equalTo: patchStack.widthAnchor),
        ])

        // 3. Grouped Settings Card with NSSwitch toggles
        let settingsCard = CardView()
        let rowAuto = makeSettingRow(
            title: "自动恢复补丁",
            toolTip: "检测到 Antigravity 更新后自动重新应用补丁",
            toggle: autoSwitch,
            action: #selector(toggleAuto)
        )
        let rowLogin = makeSettingRow(
            title: "登录时启动",
            toolTip: "登录 macOS 时自动启动 GravMate",
            toggle: loginSwitch,
            action: #selector(toggleLogin)
        )
        let sep1 = makeHairline()

        let settingsStack = NSStackView(views: [rowAuto, sep1, rowLogin])
        settingsStack.orientation = .vertical
        settingsStack.alignment = .leading
        settingsStack.spacing = 0
        settingsStack.translatesAutoresizingMaskIntoConstraints = false
        settingsCard.addSubview(settingsStack)
        NSLayoutConstraint.activate([
            settingsStack.topAnchor.constraint(equalTo: settingsCard.topAnchor),
            settingsStack.bottomAnchor.constraint(equalTo: settingsCard.bottomAnchor),
            settingsStack.leadingAnchor.constraint(equalTo: settingsCard.leadingAnchor),
            settingsStack.trailingAnchor.constraint(equalTo: settingsCard.trailingAnchor),
            rowAuto.widthAnchor.constraint(equalTo: settingsStack.widthAnchor),
            rowLogin.widthAnchor.constraint(equalTo: settingsStack.widthAnchor),
            sep1.leadingAnchor.constraint(equalTo: settingsStack.leadingAnchor, constant: 14),
            sep1.trailingAnchor.constraint(equalTo: settingsStack.trailingAnchor, constant: -14),
        ])

        // 4. Footer Bar: Client version + client update status + Check updates
        let versionText = managerVersion.map {
            isDebugBuild ? "GravMate \($0) debug" : "GravMate \($0)"
        } ?? (isDebugBuild ? "GravMate debug" : "GravMate")
        let versionLabel = NSTextField(labelWithString: versionText)
        versionLabel.font = .systemFont(ofSize: 11.5, weight: .medium)
        versionLabel.textColor = .secondaryLabelColor
        versionLabel.setContentCompressionResistancePriority(.required, for: .horizontal)

        clientStatusLabel.font = .systemFont(ofSize: 11)
        clientStatusLabel.textColor = .secondaryLabelColor
        clientStatusLabel.lineBreakMode = .byTruncatingTail
        clientStatusLabel.isHidden = true
        clientStatusLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

        let clientLabels = NSStackView(views: [versionLabel, clientStatusLabel])
        clientLabels.orientation = .horizontal
        clientLabels.alignment = .firstBaseline
        clientLabels.spacing = 8
        clientLabels.translatesAutoresizingMaskIntoConstraints = false
        clientLabels.setContentHuggingPriority(.defaultLow, for: .horizontal)
        clientLabels.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

        configure(clientUpdateButton, action: #selector(handleClientUpdateButton))
        clientUpdateButton.controlSize = .small
        clientUpdateButton.setContentCompressionResistancePriority(.required, for: .horizontal)
        clientUpdateButton.translatesAutoresizingMaskIntoConstraints = false

        let content = NSStackView(views: [heroCard, patchCard, settingsCard])
        content.orientation = .vertical
        content.alignment = .leading
        content.spacing = 10
        content.translatesAutoresizingMaskIntoConstraints = false

        let footerDivider = makeHairline()
        let footerBar = NSVisualEffectView()
        footerBar.material = .headerView
        footerBar.blendingMode = .withinWindow
        footerBar.state = .active
        footerBar.translatesAutoresizingMaskIntoConstraints = false
        footerBar.addSubview(clientLabels)
        footerBar.addSubview(clientUpdateButton)

        if let view = window.contentView {
            view.addSubview(content)
            view.addSubview(footerDivider)
            view.addSubview(footerBar)
            settingsCard.setContentHuggingPriority(.required, for: .vertical)
            footerBar.setContentHuggingPriority(.required, for: .vertical)
            NSLayoutConstraint.activate([
                content.topAnchor.constraint(equalTo: view.topAnchor, constant: 32),
                content.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16),
                content.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -16),
                heroCard.widthAnchor.constraint(equalTo: content.widthAnchor),
                patchCard.widthAnchor.constraint(equalTo: content.widthAnchor),
                settingsCard.widthAnchor.constraint(equalTo: content.widthAnchor),

                footerDivider.topAnchor.constraint(equalTo: content.bottomAnchor, constant: 12),
                footerDivider.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                footerDivider.trailingAnchor.constraint(equalTo: view.trailingAnchor),

                footerBar.topAnchor.constraint(equalTo: footerDivider.bottomAnchor),
                footerBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                footerBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
                footerBar.bottomAnchor.constraint(equalTo: view.bottomAnchor),

                clientLabels.leadingAnchor.constraint(equalTo: footerBar.leadingAnchor, constant: 16),
                clientLabels.centerYAnchor.constraint(equalTo: footerBar.centerYAnchor),
                clientLabels.topAnchor.constraint(greaterThanOrEqualTo: footerBar.topAnchor, constant: 10),
                clientLabels.bottomAnchor.constraint(lessThanOrEqualTo: footerBar.bottomAnchor, constant: -12),
                clientLabels.trailingAnchor.constraint(lessThanOrEqualTo: clientUpdateButton.leadingAnchor, constant: -10),

                clientUpdateButton.trailingAnchor.constraint(equalTo: footerBar.trailingAnchor, constant: -16),
                clientUpdateButton.centerYAnchor.constraint(equalTo: footerBar.centerYAnchor),
                clientUpdateButton.topAnchor.constraint(greaterThanOrEqualTo: footerBar.topAnchor, constant: 10),
                clientUpdateButton.bottomAnchor.constraint(lessThanOrEqualTo: footerBar.bottomAnchor, constant: -12),
            ])
            view.layoutSubtreeIfNeeded()
            let fitHeight = max(320, ceil(view.fittingSize.height))
            window.setContentSize(NSSize(width: Self.windowWidth, height: fitHeight))
            window.center()
        }
        self.window = window
    }

    private func resizeWindowToFit() {
        guard let window, let view = window.contentView else { return }
        view.layoutSubtreeIfNeeded()
        let fitHeight = max(320, ceil(view.fittingSize.height))
        let currentContentHeight = window.contentRect(forFrameRect: window.frame).height
        guard abs(fitHeight - currentContentHeight) > 0.5 else { return }
        let targetFrameSize = window.frameRect(forContentRect: NSRect(x: 0, y: 0, width: Self.windowWidth, height: fitHeight)).size
        var frame = window.frame
        let topY = frame.maxY
        frame.size = targetFrameSize
        frame.origin.y = topY - targetFrameSize.height
        window.setFrame(frame, display: true, animate: false)
    }

    private func configure(_ button: NSButton, action: Selector) {
        button.target = self
        button.action = action
    }

    func menuWillOpen(_ menu: NSMenu) {
        updateControls()
    }

    @objc private func showWindow() {
        updateControls()
        if let request = permissionRequest, request.phase != .checking {
            showPermissionPanel()
            return
        }
        NSApp.activate(ignoringOtherApps: true)
        window?.makeKeyAndOrderFront(nil)
        tick()
    }

    private func runningApplications(at target: String) -> [NSRunningApplication] {
        let targetURL = URL(fileURLWithPath: target).resolvingSymlinksInPath().standardizedFileURL
        return workspace.runningApplications.filter {
            $0.bundleURL?.resolvingSymlinksInPath().standardizedFileURL.path == targetURL.path
                && processIsRunning($0.processIdentifier)
        }
    }

    private func processIsRunning(_ pid: pid_t) -> Bool {
        // Launch Services can retain a quitting app after its main process has exited.
        pid > 0 && (kill(pid, 0) == 0 || errno == EPERM)
    }

    private func toneColor(_ tone: FeedbackTone) -> NSColor {
        switch tone {
        case .info: return .secondaryLabelColor
        case .warning: return .systemOrange
        case .error: return .systemRed
        }
    }

    private func formatShortVersion(_ raw: String) -> String {
        let parts = raw.split(separator: ".")
        if parts.count == 4, parts[0].count == 4, parts[0].allSatisfy(\.isNumber) {
            return parts.dropFirst().joined(separator: ".")
        }
        return raw
    }

    private func styleDestructiveButton(_ button: NSButton, title: String, enabled: Bool) {
        let color: NSColor = enabled ? .systemRed : .tertiaryLabelColor
        let font = NSFont.systemFont(ofSize: NSFont.systemFontSize(for: button.controlSize))
        button.attributedTitle = NSAttributedString(
            string: title,
            attributes: [.foregroundColor: color, .font: font]
        )
    }

    private func setHeroIndicator(symbol: String?, color: NSColor, spinning: Bool) {
        if spinning {
            heroStatusIcon.isHidden = true
            heroSpinner.isHidden = false
            heroSpinner.startAnimation(nil)
        } else {
            heroSpinner.stopAnimation(nil)
            heroSpinner.isHidden = true
            if let symbol {
                heroStatusIcon.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)
                heroStatusIcon.contentTintColor = color
                heroStatusIcon.isHidden = false
            } else {
                heroStatusIcon.isHidden = true
            }
        }
    }

    private func updatePermissionGuide(_ request: PermissionRequest) {
        let action = request.action.label
        let expired = request.phase == .expired
        let guide = request.phase == .guide
        permissionTitle.stringValue = guide ? "\(action)补丁需要授权" : expired ? "已暂停自动检测" : "等待\(action)授权…"
        permissionMessage.stringValue = request.message
        permissionHint.stringValue = guide
            ? "打开「隐私与安全 → App 管理」，开启 GravMate 旁的开关。授权后自动继续\(action)。"
            : "若系统提示，请选择「退出并重新打开」。"
              + (expired ? "授权后请重新检测。" : "60 秒内授权后将自动继续\(action)。")
              + "\n列表中没有 GravMate？点「＋」从「应用程序」添加。"
        settingsLink.isHidden = guide
        permissionButton.isBordered = !guide
        permissionButton.layer?.backgroundColor = guide ? NSColor.systemBlue.cgColor : nil
        permissionButton.contentTintColor = guide ? .white : nil
        permissionButton.bezelColor = guide ? nil : .controlAccentColor
        cancelPermissionButton.title = (guide ? "暂不" : "取消") + action
        permissionButton.title = guide ? "前往系统设置 ↗" : request.manualCheck ? "正在检测…" : "我已开启，重新检测"
        permissionButton.action = guide ? #selector(openAppManagement) : #selector(recheckPermission)
        permissionButton.isEnabled = !request.manualCheck
    }

    private func updateControls() {
        let locked = busy || restarting || permissionRequest != nil
        let running = status.map { !runningApplications(at: $0.appPath).isEmpty } ?? false
        let hasLoader = status?.loaderVersion != nil
        let applied = status?.appliedPatchVersion
        let pendingVer = status?.pendingPayloadVersion
        let hasPendingRestart = status?.isPatched == true && hasLoader && pendingVer != nil && pendingVer != applied
        let hasApp = status != nil

        summary.textColor = .labelColor
        heroSubtitle.textColor = .secondaryLabelColor
        heroSubtitle.toolTip = nil
        var showCta = false
        var ctaTitle = "安装补丁"

        if let status {
            appVersionLabel.stringValue = status.version == "unknown" ? "" : status.version
            if applying || uninstalling || restarting {
                setHeroIndicator(symbol: nil, color: .secondaryLabelColor, spinning: true)
                if applying {
                    summary.stringValue = "正在安装补丁…"
                    heroSubtitle.stringValue = running ? "安装成功后将重启 Antigravity" : "正在写入补丁"
                } else if uninstalling {
                    summary.stringValue = "正在卸载补丁…"
                    heroSubtitle.stringValue = waitingForExit ? "等待 Antigravity 退出…" : "正在还原 Antigravity 原始文件"
                } else {
                    summary.stringValue = "正在重启 Antigravity…"
                    heroSubtitle.stringValue = waitingForExit ? "等待 Antigravity 退出…" : "正在重新启动 Antigravity"
                }
            } else if status.isPatched {
                if !hasLoader {
                    setHeroIndicator(symbol: "exclamationmark.triangle.fill", color: .systemOrange, spinning: false)
                    summary.stringValue = "需重新安装补丁"
                    summary.textColor = .systemOrange
                    heroSubtitle.stringValue = applied.map(formatShortVersion) ?? "需升级补丁加载器"
                    heroSubtitle.textColor = .systemOrange
                    heroSubtitle.toolTip = applied
                    primaryAction = .install
                    showCta = true
                    ctaTitle = "重新安装补丁"
                } else if hasPendingRestart, let nextVer = pendingVer {
                    setHeroIndicator(symbol: "arrow.triangle.2.circlepath.circle.fill", color: .systemOrange, spinning: false)
                    summary.stringValue = "新补丁待生效"
                    summary.textColor = .systemOrange
                    let diffShort = applied.map { "\(formatShortVersion($0)) → \(formatShortVersion(nextVer))" } ?? formatShortVersion(nextVer)
                    let diffFull = applied.map { "\($0) → \(nextVer)" } ?? nextVer
                    heroSubtitle.stringValue = diffShort
                    heroSubtitle.textColor = .systemOrange
                    heroSubtitle.toolTip = diffFull
                    primaryAction = .restartToApply
                    showCta = true
                    ctaTitle = "重启 Antigravity"
                } else {
                    setHeroIndicator(symbol: "checkmark.circle.fill", color: .systemGreen, spinning: false)
                    summary.stringValue = "补丁已生效"
                    primaryAction = .updatePatch
                    let rawVer = applied ?? status.bundledPatchVersion
                    heroSubtitle.stringValue = rawVer.map(formatShortVersion) ?? "—"
                    heroSubtitle.toolTip = rawVer
                }
            } else {
                if status.appUpdatedSincePatch {
                    setHeroIndicator(symbol: "exclamationmark.triangle.fill", color: .systemOrange, spinning: false)
                    summary.stringValue = "需重新安装补丁"
                    summary.textColor = .systemOrange
                    heroSubtitle.stringValue = autoRestore && running
                        ? "Antigravity 已更新（退出后自动恢复）"
                        : "Antigravity 已更新"
                } else {
                    setHeroIndicator(symbol: "minus.circle.fill", color: .tertiaryLabelColor, spinning: false)
                    summary.stringValue = "未安装补丁"
                    heroSubtitle.stringValue = "为 Antigravity 安装补丁"
                }
                primaryAction = .install
                showCta = true
                ctaTitle = status.appUpdatedSincePatch ? "重新安装补丁" : "安装补丁"
            }
        } else {
            if busy {
                setHeroIndicator(symbol: nil, color: .secondaryLabelColor, spinning: true)
                summary.stringValue = "正在检测安装…"
                heroSubtitle.stringValue = "正在查找 Antigravity.app"
                appVersionLabel.stringValue = ""
            } else {
                setHeroIndicator(symbol: "questionmark.circle.fill", color: .tertiaryLabelColor, spinning: false)
                summary.stringValue = "未检测到 Antigravity"
                heroSubtitle.stringValue = "请将 Antigravity 安装到「应用程序」"
                appVersionLabel.stringValue = "未安装"
            }
            primaryAction = .install
        }

        if !locked, let issue = operationIssue {
            heroSubtitle.stringValue = issue.text
            heroSubtitle.textColor = toneColor(issue.tone)
            heroSubtitle.toolTip = issue.text
            setHeroIndicator(symbol: "exclamationmark.triangle.fill", color: .systemOrange, spinning: false)
        }

        // Embedded CTA inside Hero card (shown when user action is needed)
        ctaButton.action = #selector(runPrimaryAction)
        ctaContainer.isHidden = !showCta
        ctaSeparator.isHidden = !showCta
        ctaButton.title = ctaTitle
        ctaButton.isEnabled = hasApp && !locked && (primaryAction == .restartToApply || !payloadBusy)

        let guiding = permissionRequest != nil && permissionRequest?.phase != .checking
        let hasClientUpdate = availableClientUpdate != nil
        permissionDot.isHidden = !(guiding || hasClientUpdate)
        permissionDot.layer?.backgroundColor = (guiding ? NSColor.systemOrange : NSColor.controlAccentColor).cgColor
        if let button = statusItem.button {
            if let update = availableClientUpdate {
                button.toolTip = "GravMate · 发现新版本 v\(update.latestVersion)"
            } else {
                button.toolTip = "GravMate"
            }
        }
        if let request = permissionRequest {
            if guiding {
                updatePermissionGuide(request)
                if request.background {
                    ctaContainer.isHidden = false
                    ctaSeparator.isHidden = false
                    ctaButton.title = "查看授权步骤"
                    ctaButton.action = #selector(showPermissionPanel)
                    ctaButton.isEnabled = true
                }
            } else {
                heroSubtitle.stringValue = "正在检查写入权限…"
                setHeroIndicator(symbol: nil, color: .secondaryLabelColor, spinning: true)
            }
        }

        let needInstall = primaryAction == .install

        // Row 1: Antigravity action button (switches to enabled "取消" while waiting for Antigravity to exit)
        if waitingForExit {
            appActionButton.title = "取消"
            appActionButton.isEnabled = true
        } else {
            appActionButton.title = restarting ? "重启中…" : (running ? "重启" : "打开")
            appActionButton.isEnabled = hasApp && !locked && !payloadBusy
        }
        let restartMenuTitle = restarting ? "正在重启…" : (running ? "重启 Antigravity" : "打开 Antigravity")

        // Row 2: Patch management (only shown when patched)
        let showManageRow = status?.isPatched == true
        manageSeparator.isHidden = !showManageRow
        manageRow.isHidden = !showManageRow

        if let note = patchNote, showManageRow {
            manageLogLabel.stringValue = note.tone == .error ? "操作失败" : note.text
            manageLogLabel.textColor = toneColor(note.tone)
            manageLogLabel.toolTip = note.text
            manageLogLabel.isHidden = false
        } else {
            manageLogLabel.stringValue = ""
            manageLogLabel.toolTip = nil
            manageLogLabel.isHidden = true
        }

        let canCheckPatch = status?.isPatched == true && hasLoader && !locked && !payloadBusy
        let hasRollback = status?.isPatched == true && hasLoader && status?.canRollback == true
        let canRollback = hasRollback && !locked && !payloadBusy
        let canUninstall = status?.isPatched == true && status?.hasBackup == true && !locked && !payloadBusy

        patchUpdateButton.isHidden = !hasLoader
        patchUpdateButton.title = "更新"
        patchUpdateButton.isEnabled = canCheckPatch

        rollbackButton.isHidden = !hasRollback
        rollbackButton.isEnabled = canRollback

        uninstallButton.isEnabled = canUninstall
        styleDestructiveButton(uninstallButton, title: "卸载", enabled: canUninstall)

        if availableClientUpdate != nil {
            clientUpdateButton.title = "前往下载"
            clientUpdateButton.bezelColor = .controlAccentColor
            clientUpdateButton.isEnabled = true
        } else if clientUpdateCheckFailed {
            clientUpdateButton.title = "前往发布页"
            clientUpdateButton.bezelColor = nil
            clientUpdateButton.isEnabled = true
        } else {
            clientUpdateButton.title = "检查更新"
            clientUpdateButton.bezelColor = nil
            clientUpdateButton.isEnabled = !checkingClientUpdate
        }

        autoSwitch.isEnabled = !locked
        autoSwitch.state = autoRestore ? .on : .off
        let loginStatus = loginService.status
        loginSwitch.state = loginStatus == .enabled ? .on : .off
        loginSwitch.toolTip = loginStatus == .requiresApproval ? "等待在系统设置中批准" : nil

        statusPill.update(running: running, visible: hasApp)
        resizeWindowToFit()

        // Minimal flat menu (common actions and toggles only, no submenus or status/update clutter)
        menu.removeAllItems()
        addMenuItem(guiding ? "查看授权步骤" : "打开主界面", action: #selector(showWindow))
        if let update = availableClientUpdate {
            addMenuItem("更新 GravMate v\(update.latestVersion) · 前往下载", action: #selector(openClientUpdateRelease))
        }
        menu.addItem(.separator())
        if guiding {
            addMenuItem(cancelPermissionButton.title, action: #selector(cancelPermission))
        } else if needInstall {
            addMenuItem(ctaTitle, action: #selector(runPatchRowAction), enabled: hasApp && !locked && !payloadBusy)
        }
        addMenuItem(restartMenuTitle, action: #selector(restart), enabled: hasApp && !locked && !payloadBusy)
        menu.addItem(.separator())
        addMenuItem("自动恢复补丁", action: #selector(toggleAuto), enabled: !locked, state: autoSwitch.state)
        addMenuItem("登录时启动", action: #selector(toggleLogin), state: loginStatus == .enabled ? .on : loginStatus == .requiresApproval ? .mixed : .off)
        menu.addItem(.separator())
        addMenuItem("退出 GravMate", action: #selector(quit), enabled: !busy && !restarting)
    }

    private func addMenuItem(
        _ title: String,
        action: Selector,
        enabled: Bool = true,
        state: NSControl.StateValue = .off
    ) {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
        item.target = self
        item.isEnabled = enabled
        item.state = state
        menu.addItem(item)
    }

    private func fileFingerprint() -> String {
        var seen = Set<String>()
        let possiblePaths = [
            targetOverride,
            status?.appPath,
            "/Applications/Antigravity.app",
            NSHomeDirectory() + "/Applications/Antigravity.app",
        ].compactMap { $0 }.filter { path in
            let normalized = URL(fileURLWithPath: path).standardizedFileURL.path
            return seen.insert(normalized).inserted
        }
        let haHome = ProcessInfo.processInfo.environment["GRAVMATE_HOME_DIR"] ?? NSHomeDirectory() + "/.gravmate"
        let files = possiblePaths.map { $0 + "/Contents/Resources/app.asar" } + [
            haHome + "/manifest.json",
            haHome + "/payload/running.json",
            haHome + "/payload/state.json",
        ]
        return files.map { path in
            guard let attributes = try? FileManager.default.attributesOfItem(atPath: path) else { return "" }
            return [.systemFileNumber, .size, .modificationDate].map { String(describing: attributes[$0]) }
                .joined(separator: ":")
        }.joined(separator: "|")
    }

    @objc private func tick() {
        guard permissionRequest == nil, !busy, !restarting, !payloadBusy else { return }
        let current = fileFingerprint()
        if current != fingerprint {
            let changed = fingerprint != nil
            perform(.status, for: targetOverride) { [weak self] success in
                guard let self else { return }
                self.fingerprint = self.fileFingerprint()
                if changed {
                    self.autoAttempted = false
                    if self.status?.appUpdatedSincePatch == true {
                        self.appUpdatedDetectedLive = true
                    }
                }
                if self.status?.appUpdatedSincePatch != true {
                    self.appUpdatedDetectedLive = false
                }
                if success && !self.resumePermissionIfNeeded() { self.autoApplyIfNeeded() }
            }
        } else {
            autoApplyIfNeeded()
        }
    }

    private func matchesTrackedApp(_ app: NSRunningApplication) -> Bool {
        if let target = status?.appPath,
           let bundleURL = app.bundleURL,
           bundleURL.resolvingSymlinksInPath().standardizedFileURL.path
            == URL(fileURLWithPath: target).resolvingSymlinksInPath().standardizedFileURL.path {
            return true
        }
        // Squirrel/ShipIt can move the old bundle before didTerminate fires.
        return app.bundleIdentifier == "com.google.antigravity"
    }

    @objc private func workspaceChanged(_ notification: Notification) {
        guard let app = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication,
              matchesTrackedApp(app) else { return }
        updateControls()
        if notification.name == NSWorkspace.didTerminateApplicationNotification {
            // Leave short windows for Squirrel/ShipIt to finish swapping the app bundle.
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in self?.tick() }
            DispatchQueue.main.asyncAfter(deadline: .now() + 4.0) { [weak self] in self?.tick() }
        } else if notification.name == NSWorkspace.didLaunchApplicationNotification {
            // ShipIt immediately relaunches the updated Antigravity right after swapping app.asar.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in self?.tick() }
        }
    }

    private func perform(_ operation: PatchOperation, for target: String?, completion: ((Bool) -> Void)? = nil) {
        busy = true
        if operation != .status { operationIssue = nil }
        updateControls()
        helper.run(operation, target: target) { [weak self] result in
            guard let self else { return }
            self.busy = false
            switch result {
            case let .success(newStatus):
                self.status = newStatus
                if operation != .status {
                    self.fingerprint = self.fileFingerprint()
                }
                self.updateControls()
                completion?(true)
            case let .failure(error):
                if operation == .status {
                    self.status = nil
                } else {
                    self.fingerprint = nil
                    self.operationIssue = (error.localizedDescription, .error)
                    self.needsAppManagement = (error as? PatchError)?.needsAppManagement == true
                }
                let details = (error as? PatchError)?.detail ?? error.localizedDescription
                desktopLog.error("Patch operation \(operation.rawValue, privacy: .public) failed: \(details, privacy: .private)")
                self.updateControls()
                completion?(false)
            }
        }
    }

    private func autoApplyIfNeeded() {
        guard let status, autoRestore, status.appUpdatedSincePatch, !autoAttempted else { return }
        // Avoid interrupting a long-running session discovered at startup.
        let apps = runningApplications(at: status.appPath)
        guard appUpdatedDetectedLive || apps.allSatisfy({ app in
            guard let launchDate = app.launchDate else { return false }
            return Date().timeIntervalSince(launchDate) < 90
        }) else { return }
        applyPatch(to: status.appPath, background: true)
    }

    private func applyPatch(to target: String, openIfClosed: Bool = false, background: Bool = false) {
        guard permissionRequest == nil, !busy, !restarting, !payloadBusy else { return }
        autoAttempted = true
        appUpdatedDetectedLive = false
        operationIssue = nil
        permissionRequest = PermissionRequest(action: .apply, target: target, apps: runningApplications(at: target), openIfClosed: openIfClosed)
        permissionRequest?.background = background
        checkPermission()
    }

    @objc private func recheckPermission() {
        checkPermission(manual: true)
    }

    private func checkPermission(manual: Bool = false, resuming: Bool = false) {
        guard let request = permissionRequest, !request.checking else { return }
        let polling = request.phase == .waiting && !manual
        request.checking = true
        request.manualCheck = manual
        // Background probes must not rebuild the menu, relayout the card or toggle the CTA.
        if request.phase == .checking || manual { updateControls() }
        helper.checkWrite(request.target) { [weak self] result in
            guard let self, self.permissionRequest === request else { return }
            request.checking = false
            request.manualCheck = false
            if polling && (request.deadline ?? .distantPast) <= Date() {
                if request.phase != .expired { self.expirePermission(request) }
                return
            }
            switch result {
            case .success(let check) where check.writable:
                self.clearPermission()
                switch request.action {
                case .apply: self.installVerified(request)
                case .restore: self.uninstallVerified(request)
                }
                return
            case .failure(let error) where (error as? PatchError)?.needsAppManagement == true:
                if polling && !resuming { return }
                if request.phase == .checking { request.phase = .guide }
                request.message = error.localizedDescription
            case .failure(let error):
                self.clearPermission()
                self.operationIssue = (error.localizedDescription, .error)
            default:
                self.clearPermission()
                self.operationIssue = ("无法确认安装目录可写，请重试。", .error)
            }
            self.updateControls()
            if !request.background { self.showPermissionPanel() }
        }
    }

    private func installVerified(_ request: PermissionRequest) {
        let target = request.target
        let originalApps = request.originalApps
        applying = true
        perform(.apply, for: target) { [weak self] success in
            guard let self else { return }
            self.applying = false
            guard success, self.status?.isPatched == true else {
                if success {
                    self.operationIssue = ("未能确认补丁已安装，请重试。", .error)
                } else if self.needsAppManagement {
                    // A successful create probe does not guarantee replacement permission.
                    request.phase = .guide
                    request.message = self.operationIssue?.text ?? "请检查 GravMate 的 App 管理权限。"
                    self.permissionRequest = request
                }
                self.updateControls()
                if self.window?.isVisible == true && !request.background { self.showPermissionPanel() }
                return
            }
            // Don't reopen a session the user closed or restart a newly launched instance.
            let current = self.runningApplications(at: target)
            if !current.isEmpty && current.allSatisfy({ originalApps.contains($0) }) {
                self.terminateAndRun(target: target, reopen: true)
            } else if request.openIfClosed && originalApps.isEmpty && current.isEmpty {
                self.restarting = true
                self.openTarget(target)
            }
            self.updateControls()
        }
    }

    private func clearPermission() {
        let returnToManager = permissionPanel.isVisible && NSApp.isActive
        permissionPanel.orderOut(nil)
        if returnToManager { window?.makeKeyAndOrderFront(nil) }
        permissionTimer?.invalidate()
        permissionTimer = nil
        defaults.removeObject(forKey: resumeKey)
        permissionRequest = nil
        operationIssue = nil
    }

    @objc private func cancelPermission() {
        clearPermission()
        fingerprint = nil
        updateControls()
    }

    private func startWaiting(_ request: PermissionRequest, until deadline: Date) {
        request.phase = .waiting
        request.deadline = deadline
        defaults.set(["action": request.action.rawValue, "target": request.target, "version": status?.version ?? "", "deadline": deadline,
                      "pids": request.originalApps.map { Int($0.processIdentifier) },
                      "openIfClosed": request.openIfClosed && request.originalApps.isEmpty], forKey: resumeKey)
        permissionTimer?.invalidate()
        permissionTimer = Timer.scheduledTimer(timeInterval: 3, target: self, selector: #selector(pollPermission), userInfo: nil, repeats: true)
        updateControls()
    }

    private func resumePermissionIfNeeded() -> Bool {
        guard let saved = defaults.dictionary(forKey: resumeKey) else { return false }
        defaults.removeObject(forKey: resumeKey)
        guard let status, saved["target"] as? String == status.appPath,
              saved["version"] as? String == status.version,
              let deadline = saved["deadline"] as? Date, deadline > Date(),
              let action = PermissionRequest.Action(rawValue: saved["action"] as? String ?? "apply")
        else { return false }
        switch action {
        case .apply: guard !status.isPatched || status.loaderVersion == nil else { return false }
        case .restore: guard status.isPatched && status.hasBackup else { return false }
        }
        let pids = saved["pids"] as? [Int] ?? []
        let original = runningApplications(at: status.appPath).filter { pids.contains(Int($0.processIdentifier)) }
        let request = PermissionRequest(action: action, target: status.appPath, apps: original,
                                     openIfClosed: saved["openIfClosed"] as? Bool == true)
        request.background = window?.isVisible != true
        request.message = "请在「App 管理」中开启 GravMate。"
        permissionRequest = request
        autoAttempted = true
        startWaiting(request, until: deadline)
        checkPermission(resuming: true)
        return true
    }

    private func expirePermission(_ request: PermissionRequest) {
        permissionTimer?.invalidate()
        permissionTimer = nil
        defaults.removeObject(forKey: resumeKey)
        request.phase = .expired
        updateControls()
    }

    @objc private func pollPermission() {
        guard let request = permissionRequest, request.phase == .waiting, let deadline = request.deadline else { return }
        if Date() >= deadline {
            expirePermission(request)
            return
        }
        checkPermission()
    }

    @objc private func openAppManagement() {
        guard let request = permissionRequest else { return }
        let panes = ["com.apple.settings.PrivacySecurity.extension?Privacy_AppBundles",
                     "com.apple.preference.security?Privacy_AppBundles",
                     "com.apple.settings.PrivacySecurity.extension"]
        let opened = panes.contains { pane in
            guard let url = URL(string: "x-apple.systempreferences:" + pane) else { return false }
            return workspace.open(url)
        }
        if opened {
            hideWindow()
        } else {
            request.message = "请手动打开「系统设置 → 隐私与安全 → App 管理」。"
        }
        startWaiting(request, until: Date().addingTimeInterval(60))
    }

    @objc private func runPrimaryAction() {
        switch primaryAction {
        case .install: installOrUpgradePatch()
        case .updatePatch: checkPatchUpdate()
        case .restartToApply: restart()
        }
    }

    @objc private func runPatchRowAction() {
        if primaryAction == .install {
            installOrUpgradePatch()
        } else {
            checkPatchUpdate()
        }
    }

    private func installOrUpgradePatch() {
        guard let status, !busy, !restarting, !payloadBusy else { return }
        operationIssue = nil
        applyPatch(to: status.appPath)
    }

    @objc private func uninstallPatch() {
        guard permissionRequest == nil, let status, status.isPatched, status.hasBackup, !busy, !restarting, !payloadBusy else { return }
        let apps = runningApplications(at: status.appPath)
        let running = !apps.isEmpty
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = "卸载补丁并还原原版？"
        alert.informativeText = running
            ? "将退出 Antigravity、还原为原始文件，并关闭自动恢复补丁。"
            : "将还原为 Antigravity 原始文件，并关闭自动恢复补丁。"
        alert.addButton(withTitle: "取消").keyEquivalent = "\u{1b}"
        alert.addButton(withTitle: running ? "退出并卸载" : "卸载").hasDestructiveAction = true
        guard alert.runModal() == .alertSecondButtonReturn else { return }
        operationIssue = nil
        permissionRequest = PermissionRequest(action: .restore, target: status.appPath, apps: apps)
        checkPermission()
    }

    private func uninstallVerified(_ request: PermissionRequest) {
        let current = runningApplications(at: request.target)
        guard current.allSatisfy({ request.originalApps.contains($0) }) else {
            operationIssue = ("Antigravity 已重新打开，请重新确认卸载。", .warning)
            updateControls()
            return
        }
        uninstalling = true
        if current.isEmpty {
            restoreOriginal(at: request.target)
        } else {
            terminateAndRun(target: request.target, reopen: false)
        }
    }

    private func restoreOriginal(at target: String) {
        perform(.restore, for: target) { [weak self] success in
            guard let self else { return }
            self.uninstalling = false
            self.restarting = false
            if success && self.status?.isPatched == false {
                self.autoRestore = false
            } else if self.needsAppManagement {
                let request = PermissionRequest(action: .restore, target: target, apps: [])
                request.phase = .guide
                request.message = self.operationIssue?.text ?? "请检查 GravMate 的 App 管理权限。"
                self.permissionRequest = request
            } else if success {
                self.operationIssue = ("未能确认补丁已卸载，请重试。", .error)
            }
            self.updateControls()
            if self.window?.isVisible == true { self.showPermissionPanel() }
        }
    }

    @objc private func toggleAuto() {
        autoRestore.toggle()
        autoAttempted = false
        updateControls()
        tick()
    }

    @objc private func toggleLogin() {
        do {
            switch loginService.status {
            case .enabled:
                try loginService.unregister()
            case .requiresApproval:
                SMAppService.openSystemSettingsLoginItems()
            default:
                try loginService.register()
                if loginService.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
            }
            updateControls()
        } catch {
            desktopLog.error("Could not change login item: \(error.localizedDescription, privacy: .private)")
            updateControls()
        }
    }

    @objc private func handleAppRowAction() {
        if waitingForExit {
            cancelWaitingForExit()
        } else {
            restart()
        }
    }

    @objc private func cancelWaitingForExit() {
        guard waitingForExit else { return }
        restartSessionId &+= 1
        waitingForExit = false
        restarting = false
        uninstalling = false
        updateControls()
    }

    @objc private func restart() {
        guard let status, !busy, !restarting, !payloadBusy else { return }
        operationIssue = nil
        if autoRestore && status.appUpdatedSincePatch && !autoAttempted {
            applyPatch(to: status.appPath, openIfClosed: true)
        } else {
            terminateAndRun(target: status.appPath, reopen: true)
        }
    }

    private func terminateAndRun(target: String, reopen: Bool) {
        restartSessionId &+= 1
        let sessionId = restartSessionId
        restarting = true
        waitingForExit = true
        updateControls()
        let apps = runningApplications(at: target)
        for app in apps where !app.terminate() && processIsRunning(app.processIdentifier) {
            waitingForExit = false
            restarting = false
            uninstalling = false
            operationIssue = ("请手动退出 Antigravity 后重试。", .error)
            desktopLog.error("macOS could not request Antigravity to quit.")
            updateControls()
            return
        }
        waitForExit(
            apps.map(\.processIdentifier),
            target: target,
            reopen: reopen,
            deadline: DispatchTime.now() + .seconds(45),
            sessionId: sessionId
        )
    }

    private func waitForExit(_ pids: [pid_t], target: String, reopen: Bool, deadline: DispatchTime, sessionId: UInt64) {
        guard sessionId == restartSessionId, waitingForExit else { return }
        if !pids.contains(where: processIsRunning) && runningApplications(at: target).isEmpty {
            waitingForExit = false
            updateControls()
            // Give Electron helper processes and SingletonLock a brief moment to finish tearing down.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in
                guard let self, sessionId == self.restartSessionId else { return }
                if reopen {
                    self.fingerprint = nil
                    self.openTarget(target)
                } else if self.runningApplications(at: target).isEmpty {
                    self.restoreOriginal(at: target)
                } else {
                    self.uninstalling = false
                    self.restarting = false
                    self.operationIssue = ("Antigravity 已重新打开，请重试卸载。", .warning)
                    self.updateControls()
                }
            }
        } else if DispatchTime.now() >= deadline {
            waitingForExit = false
            restarting = false
            uninstalling = false
            operationIssue = ("等待退出超时，请手动退出 Antigravity 后重试。", .warning)
            desktopLog.error("Antigravity did not exit within 45 seconds.")
            updateControls()
        } else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
                self?.waitForExit(pids, target: target, reopen: reopen, deadline: deadline, sessionId: sessionId)
            }
        }
    }

    private func openTarget(_ target: String, attempt: Int = 1) {
        let config = NSWorkspace.OpenConfiguration()
        config.activates = true
        // Avoid handing the launch request back to the exited process's Launch Services entry.
        config.createsNewApplicationInstance = runningApplications(at: target).isEmpty
        workspace.openApplication(at: URL(fileURLWithPath: target), configuration: config) { [weak self] _, error in
            DispatchQueue.main.async {
                guard let self else { return }
                if let error {
                    if attempt < 3 {
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in
                            self?.openTarget(target, attempt: attempt + 1)
                        }
                        return
                    }
                    self.restarting = false
                    desktopLog.error("Could not open Antigravity: \(error.localizedDescription, privacy: .private)")
                    self.updateControls()
                    return
                }
                // Verify the Electron app stayed running (did not immediately exit due to a lingering SingletonLock).
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in
                    guard let self else { return }
                    if self.runningApplications(at: target).isEmpty {
                        if attempt < 3 {
                            self.openTarget(target, attempt: attempt + 1)
                        } else {
                            self.restarting = false
                            desktopLog.error("Antigravity was not running after three launch attempts.")
                            self.updateControls()
                        }
                        return
                    }
                    self.restarting = false
                    self.updateControls()
                }
            }
        }
    }

    @objc private func checkPatchUpdate() {
        changePayload("patch-update")
    }

    @objc private func rollbackPayload() {
        guard status?.canRollback == true, !busy, !restarting, !payloadBusy else { return }
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = "回滚补丁到上一版本？"
        alert.informativeText = "将切回上一可用云端版本或内置基线，重启 Antigravity 后生效。"
        alert.addButton(withTitle: "取消").keyEquivalent = "\u{1b}"
        alert.addButton(withTitle: "回滚")
        guard alert.runModal() == .alertSecondButtonReturn else { return }
        changePayload("patch-rollback")
    }

    private func setPatchNote(_ note: (text: String, tone: FeedbackTone)?, autoClearAfter seconds: TimeInterval? = nil) {
        patchNoteClearWork?.cancel()
        patchNoteClearWork = nil
        patchNote = note
        if let seconds, note != nil {
            let work = DispatchWorkItem { [weak self] in
                guard let self, !self.payloadBusy else { return }
                self.patchNote = nil
                self.patchNoteClearWork = nil
                self.updateControls()
            }
            patchNoteClearWork = work
            DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
        }
    }

    private func scheduleClientStatusClear(after seconds: TimeInterval) {
        clientStatusClearWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, !self.checkingClientUpdate, self.availableClientUpdate == nil else { return }
            self.clientUpdateCheckFailed = false
            self.clientStatusClearWork = nil
            self.setClientStatus("", tone: .info)
            self.updateControls()
        }
        clientStatusClearWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
    }

    private func changePayload(_ operation: String) {
        guard !payloadBusy else { return }
        operationIssue = nil
        let isUpdate = operation == "patch-update"
        if isUpdate {
            checkingPatchUpdate = true
            setPatchNote(("检查更新中…", .info))
        } else {
            rollingBackPayload = true
            setPatchNote(("回滚中…", .info))
        }
        updateControls()
        helper.changePayload(
            operation,
            target: targetOverride,
            onProgress: isUpdate ? { [weak self] label in
                guard let self, self.checkingPatchUpdate else { return }
                self.setPatchNote((label, .info))
            } : nil
        ) { [weak self] result in
            guard let self else { return }
            if isUpdate {
                self.checkingPatchUpdate = false
            } else {
                self.rollingBackPayload = false
            }
            switch result {
            case .success(let update):
                if isUpdate {
                    if update.updated == true || update.requiresRestart == true {
                        self.setPatchNote(nil) // Hero displays "current -> new" and restart CTA
                    } else if update.reason == "up-to-date" || update.reason == "older-than-seen" {
                        self.setPatchNote(("已是最新", .info), autoClearAfter: 6)
                    } else {
                        self.setPatchNote((update.message, .error), autoClearAfter: 10)
                    }
                } else {
                    if update.updated == true || update.requiresRestart == true {
                        self.setPatchNote(nil)
                    } else {
                        self.setPatchNote((update.message, .error), autoClearAfter: 10)
                    }
                }
                self.perform(.status, for: self.targetOverride)
            case .failure(let error):
                self.setPatchNote((error.localizedDescription, .error), autoClearAfter: 10)
                self.updateControls()
            }
        }
    }

    private func setClientStatus(_ text: String, tone: FeedbackTone = .info) {
        clientStatusLabel.stringValue = text
        clientStatusLabel.toolTip = text.isEmpty ? nil : text
        switch tone {
        case .info: clientStatusLabel.textColor = .secondaryLabelColor
        case .warning: clientStatusLabel.textColor = .systemOrange
        case .error: clientStatusLabel.textColor = .systemRed
        }
        clientStatusLabel.isHidden = text.isEmpty
    }

    @objc private func handleClientUpdateButton() {
        if let update = availableClientUpdate {
            _ = workspace.open(update.releaseUrl)
            return
        }
        if clientUpdateCheckFailed {
            _ = workspace.open(Self.releasesFallbackURL)
            clientStatusClearWork?.cancel()
            clientStatusClearWork = nil
            clientUpdateCheckFailed = false
            setClientStatus("", tone: .info)
            updateControls()
            return
        }
        checkForUpdates()
    }

    @objc private func openClientUpdateRelease() {
        if let update = availableClientUpdate {
            _ = workspace.open(update.releaseUrl)
        }
    }

    @objc private func runScheduledClientUpdateCheck() {
        checkForUpdates(manual: false)
    }

    @objc private func checkForUpdates() {
        checkForUpdates(manual: true)
    }

    private func checkForUpdates(manual: Bool) {
        guard !checkingClientUpdate else { return }
        checkingClientUpdate = true
        if manual {
            availableClientUpdate = nil
            clientUpdateCheckFailed = false
            clientStatusClearWork?.cancel()
            clientStatusClearWork = nil
            setClientStatus("正在检查…", tone: .info)
            updateControls()
        }
        helper.checkUpdate { [weak self] result in
            guard let self else { return }
            self.checkingClientUpdate = false
            switch result {
            case .success(let update) where update.updateAvailable:
                self.availableClientUpdate = update
                self.clientUpdateCheckFailed = false
                self.clientStatusClearWork?.cancel()
                self.clientStatusClearWork = nil
                self.setClientStatus("发现 \(update.latestVersion)", tone: .warning)
                self.updateControls()
                if manual {
                    let alert = NSAlert()
                    alert.messageText = "发现 GravMate 客户端 \(update.latestVersion)"
                    alert.informativeText = "是否前往下载页面获取最新客户端？"
                    alert.addButton(withTitle: "前往下载")
                    alert.addButton(withTitle: "稍后")
                    if alert.runModal() == .alertFirstButtonReturn {
                        _ = self.workspace.open(update.releaseUrl)
                    }
                }
                return
            case .success:
                if manual {
                    self.setClientStatus("已是最新", tone: .info)
                    self.scheduleClientStatusClear(after: 6)
                    self.updateControls()
                } else if self.availableClientUpdate != nil {
                    self.availableClientUpdate = nil
                    self.setClientStatus("", tone: .info)
                    self.updateControls()
                }
            case .failure(let error):
                if manual {
                    self.clientUpdateCheckFailed = true
                    self.setClientStatus("检查失败", tone: .error)
                    self.clientStatusLabel.toolTip = error.localizedDescription
                    self.scheduleClientStatusClear(after: 12)
                    self.updateControls()
                }
            }
        }
    }

    @objc private func quit() { NSApp.terminate(nil) }
}

@main
private struct DesktopEntry {
    @MainActor
    static func main() {
        let app = NSApplication.shared
        let manager = Manager()
        app.delegate = manager
        app.setActivationPolicy(.accessory)
        withExtendedLifetime(manager) { app.run() }
    }
}
