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
    case info, success, warning, error
}

private struct PatchError: Decodable, LocalizedError {
    let error: String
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

    func checkUpdate(completion: @escaping (Result<DesktopUpdate, Error>) -> Void) {
        run("check-update", args: [], on: .global(qos: .utility), completion: completion)
    }

    func changePayload(_ operation: String, target: String?,
                       completion: @escaping (Result<PayloadOperationResult, Error>) -> Void) {
        run(operation, args: target.map { [$0] } ?? [], on: queue, completion: completion)
    }

    private func run<Response: Decodable>(
        _ operation: String, args: [String], on queue: DispatchQueue,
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
                let output = Pipe()
                process.standardOutput = output
                process.standardError = output
                try process.run()
                let data = output.fileHandleForReading.readDataToEndOfFile()
                process.waitUntilExit()
                let decoder = JSONDecoder()
                if process.terminationStatus == 0 {
                    return try decoder.decode(Response.self, from: data)
                }
                if let failure = try? decoder.decode(PatchError.self, from: data) {
                    throw failure
                }
                throw PatchError(error: String(decoding: data, as: UTF8.self).isEmpty
                    ? "补丁进程已退出（\(process.terminationStatus)）。"
                    : String(decoding: data, as: UTF8.self))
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
private final class PatchVersionPill: NSView {
    private let label = NSTextField(labelWithString: "")

    override var wantsUpdateLayer: Bool { true }

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        wantsLayer = true
        layer?.cornerRadius = 9
        isHidden = true

        label.font = .monospacedDigitSystemFont(ofSize: 11, weight: .medium)
        label.textColor = .labelColor
        label.lineBreakMode = .byTruncatingTail
        label.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        label.translatesAutoresizingMaskIntoConstraints = false
        addSubview(label)

        NSLayoutConstraint.activate([
            heightAnchor.constraint(equalToConstant: 18),
            label.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 7),
            label.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -7),
            label.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    required init?(coder: NSCoder) { nil }

    func update(_ text: String?) {
        label.stringValue = text ?? ""
        toolTip = text
        isHidden = text == nil
    }

    override func updateLayer() {
        effectiveAppearance.performAsCurrentDrawingAppearance {
            layer?.backgroundColor = NSColor.quaternaryLabelColor.cgColor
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
private final class Manager: NSObject, NSApplicationDelegate, NSWindowDelegate {
    private static let windowWidth: CGFloat = 380

    private let helper = PatchHelper()
    private let workspace = NSWorkspace.shared
    private let defaults = UserDefaults.standard
    private let loginService = SMAppService.mainApp
    private let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let menu = NSMenu()

    // 1. Hero Status Card (read-only status)
    private let summary = NSTextField(labelWithString: "正在检测安装…")
    private let subtitle = NSTextField(labelWithString: "Antigravity")
    private let statusPill = StatusPillView()

    // 2. Patch Operations Card
    private let primaryButton = NSButton(title: "安装补丁", target: nil, action: nil)
    private let secondaryButton = NSButton(title: "打开 Antigravity", target: nil, action: nil)
    private let manageSeparator = HairlineView()
    private let manageRow = NSView()
    private let manageLabel = NSTextField(labelWithString: "版本管理")
    private let rollbackButton = NSButton(title: "回滚", target: nil, action: nil)
    private let uninstallButton = NSButton(title: "卸载", target: nil, action: nil)

    // 3. Settings Card
    private let autoSwitch = NSSwitch()
    private let proxySwitch = NSSwitch()
    private let loginSwitch = NSSwitch()

    // 4. Footer Bar (Client)
    private let managerVersion = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
    private let clientStatusLabel = NSTextField(labelWithString: "")
    private let clientUpdateButton = NSButton(title: "检查更新", target: nil, action: nil)

    private var primaryAction: PrimaryAction = .install
    private var checkingUpdate = false
    private var window: NSWindow?
    private var status: PatchStatus?
    private var busy = false
    private var restarting = false
    private var pending: PatchOperation?
    private var timer: Timer?
    private var fingerprint: String?
    private var autoAttempted = false
    private let targetOverride = ProcessInfo.processInfo.environment["GRAVMATE_DESKTOP_APP_PATH"]
    private var autoRestore: Bool {
        get { defaults.bool(forKey: "autoRestorePatch") }
        set { defaults.set(newValue, forKey: "autoRestorePatch") }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        configureWindow()
        menu.autoenablesItems = false
        statusItem.button?.image = makeStatusIcon()
        statusItem.button?.setAccessibilityLabel("GravMate")
        statusItem.button?.toolTip = "GravMate"
        statusItem.menu = menu

        workspace.notificationCenter.addObserver(self, selector: #selector(workspaceChanged),
            name: NSWorkspace.didLaunchApplicationNotification, object: nil)
        workspace.notificationCenter.addObserver(self, selector: #selector(workspaceChanged),
            name: NSWorkspace.didTerminateApplicationNotification, object: nil)
        let timer = Timer(timeInterval: 8, target: self, selector: #selector(tick), userInfo: nil, repeats: true)
        timer.tolerance = 2
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer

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
        busy || restarting || pending != nil ? .terminateCancel : .terminateNow
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        sender.orderOut(nil)
        return false
    }

    func applicationDidResignActive(_ notification: Notification) {
        guard NSApp.modalWindow == nil, window?.attachedSheet == nil, !busy, !restarting else { return }
        window?.orderOut(nil)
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

    private func makeSettingRow(title: String, toggle: NSSwitch, action: Selector) -> NSView {
        let row = NSView()
        row.translatesAutoresizingMaskIntoConstraints = false
        let label = NSTextField(labelWithString: title)
        label.font = .systemFont(ofSize: 13)
        label.textColor = .labelColor
        label.translatesAutoresizingMaskIntoConstraints = false
        toggle.controlSize = .mini
        toggle.target = self
        toggle.action = action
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
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.center()

        // 1. Hero Status Card: pure status display (icon, status, Antigravity + patch version, live pill)
        let heroCard = CardView()
        let icon = PanelIconView()
        icon.updateIcon()
        icon.widthAnchor.constraint(equalToConstant: 40).isActive = true
        icon.heightAnchor.constraint(equalToConstant: 40).isActive = true

        summary.font = .systemFont(ofSize: 15, weight: .semibold)
        summary.lineBreakMode = .byTruncatingTail
        summary.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

        statusPill.setContentHuggingPriority(.required, for: .horizontal)
        statusPill.setContentCompressionResistancePriority(.required, for: .horizontal)

        let titleSpacer = NSView()
        titleSpacer.setContentHuggingPriority(.defaultLow, for: .horizontal)
        let titleRow = NSStackView(views: [summary, titleSpacer, statusPill])
        titleRow.orientation = .horizontal
        titleRow.alignment = .centerY
        titleRow.spacing = 6

        subtitle.font = .monospacedDigitSystemFont(ofSize: 11.5, weight: .regular)
        subtitle.textColor = .secondaryLabelColor
        subtitle.lineBreakMode = .byTruncatingTail
        subtitle.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

        let labels = NSStackView(views: [titleRow, subtitle])
        labels.orientation = .vertical
        labels.alignment = .leading
        labels.spacing = 4
        labels.setContentHuggingPriority(.defaultLow, for: .horizontal)

        let headerRow = NSStackView(views: [icon, labels])
        headerRow.orientation = .horizontal
        headerRow.spacing = 10
        headerRow.alignment = .centerY
        headerRow.translatesAutoresizingMaskIntoConstraints = false

        heroCard.addSubview(headerRow)
        heroCard.setContentHuggingPriority(.required, for: .vertical)
        NSLayoutConstraint.activate([
            headerRow.topAnchor.constraint(equalTo: heroCard.topAnchor, constant: 13),
            headerRow.bottomAnchor.constraint(equalTo: heroCard.bottomAnchor, constant: -13),
            headerRow.leadingAnchor.constraint(equalTo: heroCard.leadingAnchor, constant: 14),
            headerRow.trailingAnchor.constraint(equalTo: heroCard.trailingAnchor, constant: -14),
            titleRow.widthAnchor.constraint(equalTo: labels.widthAnchor),
            subtitle.widthAnchor.constraint(equalTo: labels.widthAnchor),
        ])

        // 2. Patch Operations Card: primary/secondary buttons, rollback/uninstall, and feedback banner
        let patchCard = CardView()
        configure(primaryButton, action: #selector(runPrimaryAction))
        primaryButton.bezelColor = .controlAccentColor
        primaryButton.controlSize = .large
        configure(secondaryButton, action: #selector(runSecondaryAction))
        secondaryButton.controlSize = .large

        let buttonsRow = NSStackView(views: [primaryButton, secondaryButton])
        buttonsRow.orientation = .horizontal
        buttonsRow.distribution = .fillEqually
        buttonsRow.spacing = 8
        buttonsRow.translatesAutoresizingMaskIntoConstraints = false

        let buttonsContainer = NSView()
        buttonsContainer.translatesAutoresizingMaskIntoConstraints = false
        buttonsContainer.addSubview(buttonsRow)
        NSLayoutConstraint.activate([
            buttonsRow.topAnchor.constraint(equalTo: buttonsContainer.topAnchor, constant: 12),
            buttonsRow.bottomAnchor.constraint(equalTo: buttonsContainer.bottomAnchor, constant: -12),
            buttonsRow.leadingAnchor.constraint(equalTo: buttonsContainer.leadingAnchor, constant: 14),
            buttonsRow.trailingAnchor.constraint(equalTo: buttonsContainer.trailingAnchor, constant: -14),
        ])

        manageLabel.font = .systemFont(ofSize: 12)
        manageLabel.textColor = .secondaryLabelColor
        manageLabel.lineBreakMode = .byTruncatingTail
        manageLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        manageLabel.translatesAutoresizingMaskIntoConstraints = false

        configure(rollbackButton, action: #selector(rollbackPayload))
        rollbackButton.controlSize = .small
        rollbackButton.setContentCompressionResistancePriority(.required, for: .horizontal)
        configure(uninstallButton, action: #selector(uninstallPatch))
        uninstallButton.controlSize = .small
        uninstallButton.setContentCompressionResistancePriority(.required, for: .horizontal)

        let manageButtons = NSStackView(views: [rollbackButton, uninstallButton])
        manageButtons.orientation = .horizontal
        manageButtons.spacing = 6
        manageButtons.setContentHuggingPriority(.required, for: .horizontal)
        manageButtons.setContentCompressionResistancePriority(.required, for: .horizontal)
        manageButtons.translatesAutoresizingMaskIntoConstraints = false

        manageRow.translatesAutoresizingMaskIntoConstraints = false
        manageRow.addSubview(manageLabel)
        manageRow.addSubview(manageButtons)
        NSLayoutConstraint.activate([
            manageRow.heightAnchor.constraint(equalToConstant: 40),
            manageLabel.leadingAnchor.constraint(equalTo: manageRow.leadingAnchor, constant: 14),
            manageLabel.centerYAnchor.constraint(equalTo: manageRow.centerYAnchor),
            manageLabel.trailingAnchor.constraint(lessThanOrEqualTo: manageButtons.leadingAnchor, constant: -8),
            manageButtons.trailingAnchor.constraint(equalTo: manageRow.trailingAnchor, constant: -14),
            manageButtons.centerYAnchor.constraint(equalTo: manageRow.centerYAnchor),
        ])

        let patchStack = NSStackView(views: [buttonsContainer, manageSeparator, manageRow])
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
            buttonsContainer.widthAnchor.constraint(equalTo: patchStack.widthAnchor),
            manageSeparator.leadingAnchor.constraint(equalTo: patchStack.leadingAnchor, constant: 14),
            manageSeparator.trailingAnchor.constraint(equalTo: patchStack.trailingAnchor, constant: -14),
            manageRow.widthAnchor.constraint(equalTo: patchStack.widthAnchor),
        ])

        // 3. Grouped Settings Card with NSSwitch toggles
        let settingsCard = CardView()
        let rowAuto = makeSettingRow(title: "自动恢复补丁", toggle: autoSwitch, action: #selector(toggleAuto))
        let rowProxy = makeSettingRow(title: "自动代理优化（免 TUN）", toggle: proxySwitch, action: #selector(toggleProxy))
        let rowLogin = makeSettingRow(title: "登录时启动", toggle: loginSwitch, action: #selector(toggleLogin))
        let sep1 = makeHairline()
        let sep2 = makeHairline()

        let settingsStack = NSStackView(views: [rowAuto, sep1, rowProxy, sep2, rowLogin])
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
            rowProxy.widthAnchor.constraint(equalTo: settingsStack.widthAnchor),
            rowLogin.widthAnchor.constraint(equalTo: settingsStack.widthAnchor),
            sep1.leadingAnchor.constraint(equalTo: settingsStack.leadingAnchor, constant: 14),
            sep1.trailingAnchor.constraint(equalTo: settingsStack.trailingAnchor, constant: -14),
            sep2.leadingAnchor.constraint(equalTo: settingsStack.leadingAnchor, constant: 14),
            sep2.trailingAnchor.constraint(equalTo: settingsStack.trailingAnchor, constant: -14),
        ])

        // 4. Footer Bar: Client version + client update status + Check updates
        let versionLabel = NSTextField(labelWithString: managerVersion.map { "GravMate \($0)" } ?? "GravMate")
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

        configure(clientUpdateButton, action: #selector(checkForUpdates))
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
                content.topAnchor.constraint(equalTo: view.topAnchor, constant: 34),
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

    @objc private func showWindow() {
        NSApp.activate(ignoringOtherApps: true)
        window?.makeKeyAndOrderFront(nil)
        updateControls()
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

    private func updateControls() {
        let locked = busy || restarting
        let running = status.map { !runningApplications(at: $0.appPath).isEmpty } ?? false
        let hasLoader = status?.loaderVersion != nil
        let applied = status?.appliedPatchVersion
        let pendingVer = status?.pendingPayloadVersion
        let hasPendingRestart = status?.isPatched == true && hasLoader && pendingVer != nil && pendingVer != applied

        summary.textColor = .labelColor
        subtitle.textColor = .secondaryLabelColor
        var menuStatusLine = "补丁：检测中…"

        if let status {
            let appText = status.version == "unknown" ? "Antigravity" : "Antigravity \(status.version)"
            if restarting {
                switch pending {
                case .apply: summary.stringValue = "正在安装补丁…"
                case .restore: summary.stringValue = "正在卸载补丁…"
                default: summary.stringValue = "正在重启 Antigravity…"
                }
                subtitle.stringValue = appText
            } else if status.isPatched {
                if !hasLoader {
                    summary.stringValue = "需重新安装补丁"
                    summary.textColor = .systemOrange
                    primaryAction = .install
                    subtitle.stringValue = applied.map { "\(appText) · 旧版 \($0)" } ?? "\(appText) · 旧版"
                    menuStatusLine = "补丁：旧版，需重新安装"
                } else if hasPendingRestart, let nextVer = pendingVer {
                    summary.stringValue = "新补丁待生效"
                    summary.textColor = .systemOrange
                    primaryAction = .restartToApply
                    let verText = applied.map { "\($0) → \(nextVer)" } ?? nextVer
                    subtitle.stringValue = "\(appText) · 补丁 \(verText)"
                    menuStatusLine = "补丁：待重启 (\(nextVer))"
                } else {
                    summary.stringValue = "补丁已生效"
                    primaryAction = .updatePatch
                    let verText = applied ?? status.bundledPatchVersion ?? "已安装"
                    subtitle.stringValue = "\(appText) · 补丁 \(verText)"
                    menuStatusLine = "补丁：已生效 (\(verText))"
                }
            } else {
                summary.stringValue = status.appUpdatedSincePatch ? "需重新安装补丁" : "未安装补丁"
                if status.appUpdatedSincePatch { summary.textColor = .systemOrange }
                primaryAction = .install
                subtitle.stringValue = appText
                menuStatusLine = status.appUpdatedSincePatch ? "补丁：需重新安装" : "补丁：未安装"
            }
            subtitle.toolTip = subtitle.stringValue
        } else {
            summary.stringValue = busy ? "正在检测安装…" : "未检测到 Antigravity"
            subtitle.stringValue = "Antigravity"
            primaryAction = .install
            menuStatusLine = busy ? "补丁：检测中…" : "未检测到 Antigravity"
        }

        let hasApp = status != nil
        let restartTitle = restarting ? "正在重启…" : running ? "重启 Antigravity" : "打开 Antigravity"
        let primaryTitle: String
        let primaryEnabled: Bool
        let secondaryTitle: String
        let secondaryEnabled: Bool

        switch primaryAction {
        case .install:
            primaryTitle = "安装补丁"
            primaryEnabled = hasApp && !locked && !checkingUpdate
            secondaryTitle = restartTitle
            secondaryEnabled = hasApp && !locked
        case .updatePatch:
            primaryTitle = checkingUpdate ? "正在更新…" : "更新补丁"
            primaryEnabled = hasApp && !locked && !checkingUpdate
            secondaryTitle = restartTitle
            secondaryEnabled = hasApp && !locked
        case .restartToApply:
            primaryTitle = restartTitle
            primaryEnabled = hasApp && !locked
            secondaryTitle = checkingUpdate ? "正在更新…" : "更新补丁"
            secondaryEnabled = hasApp && !locked && !checkingUpdate
        }

        primaryButton.title = primaryTitle
        primaryButton.isEnabled = primaryEnabled
        secondaryButton.title = secondaryTitle
        secondaryButton.isEnabled = secondaryEnabled

        let canRollback = status?.canRollback == true && !locked && !checkingUpdate
        let canUninstall = status?.isPatched == true && status?.hasBackup == true && !locked && !checkingUpdate
        rollbackButton.isEnabled = canRollback
        uninstallButton.isEnabled = canUninstall
        clientUpdateButton.isEnabled = !checkingUpdate

        autoSwitch.isEnabled = !locked
        autoSwitch.state = autoRestore ? .on : .off
        proxySwitch.isEnabled = !locked
        proxySwitch.state = readProxyEnabled() ? .on : .off
        let loginStatus = loginService.status
        loginSwitch.state = loginStatus == .enabled ? .on : .off
        loginSwitch.toolTip = loginStatus == .requiresApproval ? "等待在系统设置中批准" : nil

        statusPill.update(running: running, visible: hasApp)
        resizeWindowToFit()

        menu.removeAllItems()
        addMenuItem("打开主面板", action: #selector(showWindow))
        menu.addItem(.separator())
        addMenuItem(menuStatusLine, action: #selector(showWindow), enabled: false)
        addMenuItem(primaryTitle, action: #selector(runPrimaryAction), enabled: primaryEnabled)
        if primaryAction != .restartToApply {
            addMenuItem(restartTitle, action: #selector(restart), enabled: hasApp && !locked)
        } else {
            addMenuItem("更新补丁", action: #selector(checkPatchUpdate), enabled: secondaryEnabled)
        }
        menu.addItem(.separator())
        addMenuItem("自动恢复补丁", action: #selector(toggleAuto), enabled: !locked, state: autoSwitch.state)
        addMenuItem("自动代理优化（免 TUN）", action: #selector(toggleProxy), enabled: !locked, state: proxySwitch.state)
        addMenuItem("登录时启动", action: #selector(toggleLogin), state: loginStatus == .enabled ? .on : loginStatus == .requiresApproval ? .mixed : .off)
        menu.addItem(.separator())
        addMenuItem("回滚补丁…", action: #selector(rollbackPayload), enabled: canRollback)
        addMenuItem("卸载补丁…", action: #selector(uninstallPatch), enabled: canUninstall)
        menu.addItem(.separator())
        if let managerVersion {
            addMenuItem("GravMate \(managerVersion)", action: #selector(showWindow), enabled: false)
        }
        addMenuItem("检查更新…", action: #selector(checkForUpdates), enabled: !checkingUpdate)
        addMenuItem("退出 GravMate", action: #selector(quit), enabled: !locked)
    }

    private func addMenuItem(_ title: String, action: Selector, enabled: Bool = true, state: NSControl.StateValue = .off) {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
        item.target = self
        item.isEnabled = enabled
        item.state = state
        menu.addItem(item)
    }

    private func fileFingerprint() -> String {
        let possiblePaths = [
            targetOverride,
            status?.appPath,
            "/Applications/Antigravity.app",
            NSHomeDirectory() + "/Applications/Antigravity.app",
        ].compactMap { $0 }
        let haHome = ProcessInfo.processInfo.environment["GRAVMATE_HOME_DIR"] ?? NSHomeDirectory() + "/.gravmate"
        let files = possiblePaths.map { $0 + "/Contents/Resources/app.asar" } + [haHome + "/manifest.json"]
        return files.map { path in
            guard let attributes = try? FileManager.default.attributesOfItem(atPath: path) else { return "" }
            return [.systemFileNumber, .size, .modificationDate].map { String(describing: attributes[$0]) }
                .joined(separator: ":")
        }.joined(separator: "|")
    }

    @objc private func tick() {
        guard !busy, !restarting else { return }
        let current = fileFingerprint()
        if current != fingerprint {
            let changed = fingerprint != nil
            perform(.status, for: targetOverride) { [weak self] success in
                guard let self else { return }
                self.fingerprint = success || self.pending == nil ? current : nil
                if changed { self.autoAttempted = false }
                if success { self.performDeferredWork() }
            }
        } else {
            performDeferredWork()
        }
    }

    @objc private func workspaceChanged(_ notification: Notification) {
        guard let app = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication,
              let target = status?.appPath,
              app.bundleURL?.resolvingSymlinksInPath().standardizedFileURL.path
                == URL(fileURLWithPath: target).resolvingSymlinksInPath().standardizedFileURL.path else { return }
        updateControls()
        // Leave a short window for an upstream update to finish replacing the bundle.
        if notification.name == NSWorkspace.didTerminateApplicationNotification {
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in self?.tick() }
        }
    }

    private func perform(_ operation: PatchOperation, for target: String?, completion: ((Bool) -> Void)? = nil) {
        busy = true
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
                    self.setFeedback(error.localizedDescription, tone: .error)
                }
                desktopLog.error("Patch operation \(operation.rawValue, privacy: .public) failed: \(error.localizedDescription, privacy: .private)")
                self.updateControls()
                completion?(false)
            }
        }
    }

    private func performDeferredWork(reopen targetToOpen: String? = nil) {
        guard let status,
              let operation = pending ?? (autoRestore && status.appUpdatedSincePatch && !autoAttempted ? .apply : nil) else {
            if let targetToOpen {
                openTarget(targetToOpen)
            } else {
                restarting = false
                updateControls()
            }
            return
        }
        guard runningApplications(at: status.appPath).isEmpty else {
            if let targetToOpen { openTarget(targetToOpen) }
            return
        }
        autoAttempted = true
        pending = nil
        perform(operation, for: status.appPath) { [weak self] success in
            guard let self else { return }
            if success {
                switch operation {
                case .apply: self.setFeedback("补丁已安装就绪。", tone: .success)
                case .restore: self.setFeedback("已卸载补丁并还原 Antigravity 原始文件。", tone: .info)
                case .status: break
                }
            }
            if let targetToOpen {
                self.openTarget(targetToOpen)
            } else {
                self.restarting = false
                self.updateControls()
            }
        }
    }

    @objc private func runPrimaryAction() {
        switch primaryAction {
        case .install: installOrUpgradePatch()
        case .updatePatch: checkPatchUpdate()
        case .restartToApply: restart()
        }
    }

    @objc private func runSecondaryAction() {
        if primaryAction == .restartToApply {
            checkPatchUpdate()
        } else {
            restart()
        }
    }

    private func installOrUpgradePatch() {
        guard let status, !busy, !restarting, !checkingUpdate else { return }
        if runningApplications(at: status.appPath).isEmpty {
            pending = .apply
            performDeferredWork()
        } else {
            pending = .apply
            terminateAndRun(target: status.appPath, reopen: true)
        }
    }

    @objc private func uninstallPatch() {
        guard let status, status.isPatched, status.hasBackup, !busy, !restarting, !checkingUpdate else { return }
        let running = !runningApplications(at: status.appPath).isEmpty
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = "卸载补丁并还原原版？"
        alert.informativeText = running
            ? "将退出 Antigravity、还原为原始文件，并关闭自动恢复补丁。"
            : "将还原为 Antigravity 原始文件，并关闭自动恢复补丁。"
        alert.addButton(withTitle: "取消").keyEquivalent = "\u{1b}"
        alert.addButton(withTitle: running ? "退出并卸载" : "卸载")
        guard alert.runModal() == .alertSecondButtonReturn else { return }
        autoRestore = false
        pending = .restore
        if running {
            terminateAndRun(target: status.appPath, reopen: false)
        } else {
            performDeferredWork()
        }
    }

    private func proxyConfigURL() -> URL {
        let haHome = ProcessInfo.processInfo.environment["GRAVMATE_HOME_DIR"] ?? NSHomeDirectory() + "/.gravmate"
        return URL(fileURLWithPath: haHome, isDirectory: true).appendingPathComponent("network-proxy.json")
    }

    private func readProxyEnabled() -> Bool {
        let url = proxyConfigURL()
        guard let data = try? Data(contentsOf: url),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let mode = json["mode"] as? String else {
            return true
        }
        return mode != "off"
    }

    private func writeProxyEnabled(_ enabled: Bool) throws {
        let url = proxyConfigURL()
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        var payload: [String: Any] = ["mode": enabled ? "system" : "off", "customUrl": ""]
        if let data = try? Data(contentsOf: url),
           let existing = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let customUrl = existing["customUrl"] as? String {
            payload["customUrl"] = customUrl
        }
        let encoded = try JSONSerialization.data(withJSONObject: payload, options: [.prettyPrinted, .sortedKeys])
        try encoded.write(to: url, options: .atomic)
    }

    @objc private func toggleProxy() {
        let next = !readProxyEnabled()
        do {
            try writeProxyEnabled(next)
        } catch {
            desktopLog.error("Could not save proxy settings: \(error.localizedDescription, privacy: .private)")
        }
        updateControls()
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

    @objc private func restart() {
        guard let status, !busy, !restarting else { return }
        terminateAndRun(target: status.appPath, reopen: true)
    }

    private func terminateAndRun(target: String, reopen: Bool) {
        restarting = true
        autoAttempted = false
        updateControls()
        let apps = runningApplications(at: target)
        for app in apps where !app.terminate() && processIsRunning(app.processIdentifier) {
            restarting = false
            pending = nil
            setFeedback("无法请求 Antigravity 退出，请手动退出后重试。", tone: .error)
            desktopLog.error("macOS could not request Antigravity to quit.")
            updateControls()
            return
        }
        waitForExit(apps.map(\.processIdentifier), target: target, reopen: reopen, deadline: DispatchTime.now() + .seconds(45))
    }

    private func waitForExit(_ pids: [pid_t], target: String, reopen: Bool, deadline: DispatchTime) {
        if !pids.contains(where: processIsRunning) && runningApplications(at: target).isEmpty {
            // Give Electron helper processes and SingletonLock a brief moment to finish tearing down.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in
                guard let self else { return }
                let reopenTarget = reopen ? target : nil
                self.perform(.status, for: target) { [weak self] success in
                    guard let self else { return }
                    if success {
                        self.performDeferredWork(reopen: reopenTarget)
                    } else if let reopenTarget {
                        self.openTarget(reopenTarget)
                    } else {
                        self.restarting = false
                        self.updateControls()
                    }
                }
            }
        } else if DispatchTime.now() >= deadline {
            restarting = false
            pending = nil
            setFeedback("Antigravity 未能在 45 秒内退出，请手动退出后重试。", tone: .warning)
            desktopLog.error("Antigravity did not exit within 45 seconds.")
            updateControls()
        } else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
                self?.waitForExit(pids, target: target, reopen: reopen, deadline: deadline)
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

    private func setFeedback(_ text: String, tone: FeedbackTone = .info) {
        if text.isEmpty {
            manageLabel.stringValue = "版本管理"
            manageLabel.textColor = .secondaryLabelColor
            manageLabel.toolTip = nil
            return
        }
        manageLabel.stringValue = text
        manageLabel.toolTip = text
        switch tone {
        case .info: manageLabel.textColor = .secondaryLabelColor
        case .success: manageLabel.textColor = .systemGreen
        case .warning: manageLabel.textColor = .systemOrange
        case .error: manageLabel.textColor = .systemRed
        }
    }

    @objc private func checkPatchUpdate() {
        changePayload("patch-update")
    }

    @objc private func rollbackPayload() {
        guard status?.canRollback == true, !busy, !restarting, !checkingUpdate else { return }
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = "回滚补丁到上一版本？"
        alert.informativeText = "将切回上一可用云端版本或内置基线，重启 Antigravity 后生效。"
        alert.addButton(withTitle: "取消").keyEquivalent = "\u{1b}"
        alert.addButton(withTitle: "回滚")
        guard alert.runModal() == .alertSecondButtonReturn else { return }
        changePayload("patch-rollback")
    }

    private func changePayload(_ operation: String) {
        guard !checkingUpdate else { return }
        checkingUpdate = true
        setFeedback(operation == "patch-update" ? "正在检查补丁更新…" : "正在回滚补丁…", tone: .info)
        updateControls()
        helper.changePayload(operation, target: targetOverride) { [weak self] result in
            guard let self else { return }
            self.checkingUpdate = false
            switch result {
            case .success(let update):
                let tone: FeedbackTone
                if update.updated == true || update.requiresRestart == true {
                    tone = .success
                } else if update.reason == "up-to-date" || update.reason == "no-rollback" {
                    tone = .info
                } else {
                    tone = .error
                }
                self.setFeedback(update.message, tone: tone)
                self.perform(.status, for: self.targetOverride)
            case .failure(let error):
                self.setFeedback(error.localizedDescription, tone: .error)
                self.updateControls()
            }
        }
    }

    private func setClientStatus(_ text: String, tone: FeedbackTone = .info) {
        clientStatusLabel.stringValue = text
        clientStatusLabel.toolTip = text.isEmpty ? nil : text
        switch tone {
        case .info: clientStatusLabel.textColor = .secondaryLabelColor
        case .success: clientStatusLabel.textColor = .systemGreen
        case .warning: clientStatusLabel.textColor = .systemOrange
        case .error: clientStatusLabel.textColor = .systemRed
        }
        clientStatusLabel.isHidden = text.isEmpty
    }

    @objc private func checkForUpdates() {
        guard !checkingUpdate else { return }
        checkingUpdate = true
        setClientStatus("正在检查…", tone: .info)
        updateControls()
        helper.checkUpdate { [weak self] result in
            guard let self else { return }
            self.checkingUpdate = false
            switch result {
            case .success(let update) where update.updateAvailable:
                self.setClientStatus("发现 \(update.latestVersion)", tone: .warning)
                let alert = NSAlert()
                alert.messageText = "发现 GravMate 客户端 \(update.latestVersion)"
                alert.informativeText = "是否前往下载页面获取最新客户端？"
                alert.addButton(withTitle: "前往下载")
                alert.addButton(withTitle: "稍后")
                if alert.runModal() == .alertFirstButtonReturn {
                    _ = self.workspace.open(update.releaseUrl)
                }
            case .success:
                self.setClientStatus("已是最新", tone: .info)
            case .failure(let error):
                self.setClientStatus("检查失败", tone: .error)
                self.clientStatusLabel.toolTip = error.localizedDescription
            }
            self.updateControls()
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
