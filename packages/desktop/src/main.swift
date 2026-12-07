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
    private let helper = PatchHelper()
    private let workspace = NSWorkspace.shared
    private let defaults = UserDefaults.standard
    private let loginService = SMAppService.mainApp
    private let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let menu = NSMenu()
    private let summary = NSTextField(labelWithString: "正在检测安装…")
    private let patchVersionPill = PatchVersionPill()
    private let version = NSTextField(labelWithString: "Antigravity")
    private let statusPill = StatusPillView()
    private let applyButton = NSButton(title: "应用插件", target: nil, action: nil)
    private let restartButton = NSButton(title: "打开 Antigravity", target: nil, action: nil)
    private let restoreButton = NSButton(title: "还原原版", target: nil, action: nil)
    private let autoSwitch = NSSwitch()
    private let proxySwitch = NSSwitch()
    private let loginSwitch = NSSwitch()
    private let managerVersion = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
    private let updateStatus = NSTextField(labelWithString: "")
    private let updateButton = NSButton(title: "检查更新", target: nil, action: nil)
    private var checkingUpdate = false
    private var updateURL: URL?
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
        let window = PanelWindow(contentRect: NSRect(x: 0, y: 0, width: 360, height: 344),
            styleMask: [.titled, .closable, .fullSizeContentView], backing: .buffered, defer: false)
        window.title = "GravMate"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.isMovableByWindowBackground = true
        window.backgroundColor = .windowBackgroundColor
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.center()

        // 1. Hero Card: App icon, status, live running pill, and equal-width action buttons
        let heroCard = CardView()
        let icon = PanelIconView()
        icon.updateIcon()
        icon.widthAnchor.constraint(equalToConstant: 40).isActive = true
        icon.heightAnchor.constraint(equalToConstant: 40).isActive = true

        summary.font = .systemFont(ofSize: 15, weight: .semibold)
        version.font = .systemFont(ofSize: 11.5)
        version.textColor = .secondaryLabelColor
        let summaryRow = NSStackView(views: [summary, patchVersionPill])
        summaryRow.orientation = .horizontal
        summaryRow.alignment = .centerY
        summaryRow.spacing = 6
        let labels = NSStackView(views: [summaryRow, version])
        labels.orientation = .vertical
        labels.alignment = .leading
        labels.spacing = 2
        labels.setContentHuggingPriority(.defaultLow, for: .horizontal)

        statusPill.setContentHuggingPriority(.required, for: .horizontal)
        statusPill.setContentCompressionResistancePriority(.required, for: .horizontal)

        let headerSpacer = NSView()
        headerSpacer.setContentHuggingPriority(.defaultLow, for: .horizontal)
        let headerRow = NSStackView(views: [icon, labels, headerSpacer, statusPill])
        headerRow.orientation = .horizontal
        headerRow.spacing = 10
        headerRow.alignment = .centerY

        configure(applyButton, action: #selector(apply))
        applyButton.bezelColor = .controlAccentColor
        applyButton.controlSize = .large
        configure(restartButton, action: #selector(restart))
        restartButton.controlSize = .large

        let buttonsRow = NSStackView(views: [applyButton, restartButton])
        buttonsRow.orientation = .horizontal
        buttonsRow.distribution = .fillEqually
        buttonsRow.spacing = 8

        let heroStack = NSStackView(views: [headerRow, buttonsRow])
        heroStack.orientation = .vertical
        heroStack.alignment = .leading
        heroStack.spacing = 12
        heroStack.translatesAutoresizingMaskIntoConstraints = false
        heroCard.addSubview(heroStack)
        heroCard.setContentHuggingPriority(.required, for: .vertical)
        heroStack.setContentHuggingPriority(.required, for: .vertical)
        NSLayoutConstraint.activate([
            heroStack.topAnchor.constraint(equalTo: heroCard.topAnchor, constant: 13),
            heroStack.bottomAnchor.constraint(equalTo: heroCard.bottomAnchor, constant: -13),
            heroStack.leadingAnchor.constraint(equalTo: heroCard.leadingAnchor, constant: 14),
            heroStack.trailingAnchor.constraint(equalTo: heroCard.trailingAnchor, constant: -14),
            headerRow.widthAnchor.constraint(equalTo: heroStack.widthAnchor),
            buttonsRow.widthAnchor.constraint(equalTo: heroStack.widthAnchor),
        ])

        // 2. Grouped Settings Card with NSSwitch toggles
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

        configure(restoreButton, action: #selector(restore))
        restoreButton.controlSize = .small
        restoreButton.setContentCompressionResistancePriority(.required, for: .horizontal)
        configure(updateButton, action: #selector(useUpdateButton))
        updateButton.controlSize = .small
        updateButton.setContentCompressionResistancePriority(.required, for: .horizontal)
        let footerActions = NSStackView(views: [restoreButton, updateButton])
        footerActions.orientation = .horizontal
        footerActions.alignment = .centerY
        footerActions.spacing = 6
        let versionLabel = NSTextField(labelWithString: managerVersion.map { "GravMate \($0)" } ?? "GravMate")
        versionLabel.font = .systemFont(ofSize: 11.5, weight: .medium)
        versionLabel.setContentCompressionResistancePriority(.required, for: .horizontal)
        updateStatus.font = .systemFont(ofSize: 11)
        updateStatus.textColor = .secondaryLabelColor
        updateStatus.maximumNumberOfLines = 1
        updateStatus.lineBreakMode = .byTruncatingTail
        updateStatus.isHidden = true
        updateStatus.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        let updateLabels = NSStackView(views: [versionLabel, updateStatus])
        updateLabels.orientation = .horizontal
        updateLabels.alignment = .firstBaseline
        updateLabels.spacing = 7
        updateLabels.translatesAutoresizingMaskIntoConstraints = false
        updateLabels.setContentHuggingPriority(.defaultLow, for: .horizontal)
        updateLabels.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

        footerActions.translatesAutoresizingMaskIntoConstraints = false
        footerActions.setContentHuggingPriority(.required, for: .horizontal)
        footerActions.setContentCompressionResistancePriority(.required, for: .horizontal)

        let content = NSStackView(views: [heroCard, settingsCard])
        content.orientation = .vertical
        content.alignment = .leading
        content.spacing = 12
        content.translatesAutoresizingMaskIntoConstraints = false

        let footerDivider = makeHairline()
        let footerBar = NSVisualEffectView()
        footerBar.material = .headerView
        footerBar.blendingMode = .withinWindow
        footerBar.state = .active
        footerBar.translatesAutoresizingMaskIntoConstraints = false
        footerBar.addSubview(updateLabels)
        footerBar.addSubview(footerActions)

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
                settingsCard.widthAnchor.constraint(equalTo: content.widthAnchor),

                footerDivider.topAnchor.constraint(equalTo: content.bottomAnchor, constant: 12),
                footerDivider.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                footerDivider.trailingAnchor.constraint(equalTo: view.trailingAnchor),

                footerBar.topAnchor.constraint(equalTo: footerDivider.bottomAnchor),
                footerBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                footerBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
                footerBar.bottomAnchor.constraint(equalTo: view.bottomAnchor),

                updateLabels.leadingAnchor.constraint(equalTo: footerBar.leadingAnchor, constant: 16),
                updateLabels.centerYAnchor.constraint(equalTo: footerBar.centerYAnchor),
                updateLabels.topAnchor.constraint(greaterThanOrEqualTo: footerBar.topAnchor, constant: 10),
                updateLabels.bottomAnchor.constraint(lessThanOrEqualTo: footerBar.bottomAnchor, constant: -12),
                updateLabels.trailingAnchor.constraint(lessThanOrEqualTo: footerActions.leadingAnchor, constant: -10),

                footerActions.trailingAnchor.constraint(equalTo: footerBar.trailingAnchor, constant: -16),
                footerActions.centerYAnchor.constraint(equalTo: footerBar.centerYAnchor),
                footerActions.topAnchor.constraint(greaterThanOrEqualTo: footerBar.topAnchor, constant: 10),
                footerActions.bottomAnchor.constraint(lessThanOrEqualTo: footerBar.bottomAnchor, constant: -12),
            ])
            view.layoutSubtreeIfNeeded()
            let fitHeight = max(280, ceil(view.fittingSize.height))
            window.setContentSize(NSSize(width: 360, height: fitHeight))
            window.center()
        }
        self.window = window
    }

    private func resizeWindowToFit() {
        guard let window, let view = window.contentView else { return }
        view.layoutSubtreeIfNeeded()
        let fitHeight = max(280, ceil(view.fittingSize.height))
        let currentContentHeight = window.contentRect(forFrameRect: window.frame).height
        guard abs(fitHeight - currentContentHeight) > 0.5 else { return }
        let targetFrameSize = window.frameRect(forContentRect: NSRect(x: 0, y: 0, width: 360, height: fitHeight)).size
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
        let bundledVer = status?.bundledPatchVersion ?? managerVersion
        var patchVersionText: String?
        summary.textColor = .labelColor
        if let status {
            switch pending {
            case .apply: summary.stringValue = "退出后应用插件"
            case .restore: summary.stringValue = "退出后还原原版"
            default:
                if status.isPatched {
                    if let applied = status.appliedPatchVersion, !applied.isEmpty {
                        if let bundled = bundledVer, !bundled.isEmpty, applied != bundled {
                            summary.stringValue = "可更新"
                            summary.textColor = .systemOrange
                            patchVersionText = "\(applied) → \(bundled)"
                        } else {
                            summary.stringValue = "已应用"
                            patchVersionText = applied
                        }
                    } else {
                        summary.stringValue = "已应用插件"
                    }
                } else {
                    summary.stringValue = status.appUpdatedSincePatch ? "更新后需要重新应用" : "尚未应用插件"
                }
            }
            version.stringValue = status.version == "unknown" ? "Antigravity" : "Antigravity \(status.version)"
        } else {
            summary.stringValue = busy ? "正在检测安装…" : "未检测到 Antigravity"
            version.stringValue = "Antigravity"
        }
        patchVersionPill.update(patchVersionText)
        statusPill.update(running: running, visible: status != nil)
        resizeWindowToFit()
        restartButton.title = restarting ? "正在重启…" : running ? "重启 Antigravity" : "打开 Antigravity"
        let canRestart = status != nil && !locked
        let canApply = canRestart && pending == nil
        let canRestore = status?.isPatched == true && status?.hasBackup == true && !locked && pending == nil
        applyButton.isEnabled = canApply
        restartButton.isEnabled = canRestart
        restoreButton.isEnabled = canRestore
        restoreButton.isHidden = status?.isPatched != true
        autoSwitch.isEnabled = !locked
        autoSwitch.state = autoRestore ? .on : .off
        proxySwitch.isEnabled = !locked
        proxySwitch.state = readProxyEnabled() ? .on : .off
        let loginStatus = loginService.status
        loginSwitch.state = loginStatus == .enabled ? .on : .off
        loginSwitch.toolTip = loginStatus == .requiresApproval ? "等待在系统设置中批准" : nil

        menu.removeAllItems()
        addMenuItem("打开面板", action: #selector(showWindow))
        menu.addItem(.separator())
        addMenuItem("应用插件", action: #selector(apply), enabled: canApply)
        addMenuItem(restartButton.title, action: #selector(restart), enabled: canRestart)
        menu.addItem(.separator())
        addMenuItem("自动恢复补丁", action: #selector(toggleAuto), enabled: !locked, state: autoSwitch.state)
        addMenuItem("自动代理优化（免 TUN）", action: #selector(toggleProxy), enabled: !locked, state: proxySwitch.state)
        addMenuItem("登录时启动", action: #selector(toggleLogin), state: loginStatus == .enabled ? .on : loginStatus == .requiresApproval ? .mixed : .off)
        addMenuItem("还原原版…", action: #selector(restore), enabled: canRestore)
        menu.addItem(.separator())
        if let managerVersion {
            addMenuItem("GravMate \(managerVersion)", action: #selector(showWindow), enabled: false)
        }
        addMenuItem(checkingUpdate ? "正在检查更新…" : "检查更新…", action: #selector(checkForUpdates), enabled: !checkingUpdate)
        menu.addItem(.separator())
        addMenuItem("退出管理器", action: #selector(quit), enabled: !locked && pending == nil)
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
            if let targetToOpen { openTarget(targetToOpen) }
            return
        }
        guard runningApplications(at: status.appPath).isEmpty else {
            if let targetToOpen { openTarget(targetToOpen) }
            return
        }
        autoAttempted = true
        pending = nil
        perform(operation, for: status.appPath) { [weak self] _ in
            if let targetToOpen { self?.openTarget(targetToOpen) }
        }
    }

    @objc private func apply() { request(.apply) }

    private func request(_ operation: PatchOperation) {
        guard let status, !busy, !restarting, pending == nil else { return }
        pending = operation
        if runningApplications(at: status.appPath).isEmpty {
            performDeferredWork()
        } else {
            updateControls()
        }
    }

    @objc private func restore() {
        guard status?.isPatched == true, status?.hasBackup == true, !busy, !restarting, pending == nil else { return }
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = "还原 Antigravity 原版？"
        alert.informativeText = "还原会关闭自动恢复补丁。如果 Antigravity 正在运行，将在它退出后还原。"
        alert.addButton(withTitle: "取消").keyEquivalent = "\u{1b}"
        alert.addButton(withTitle: "还原")
        guard alert.runModal() == .alertSecondButtonReturn else { return }
        autoRestore = false
        request(.restore)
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
        restarting = true
        autoAttempted = false
        updateControls()
        let apps = runningApplications(at: status.appPath)
        for app in apps where !app.terminate() && processIsRunning(app.processIdentifier) {
            restarting = false
            desktopLog.error("macOS could not request Antigravity to quit.")
            updateControls()
            return
        }
        waitForExit(apps.map(\.processIdentifier), target: status.appPath, deadline: DispatchTime.now() + .seconds(45))
    }

    private func waitForExit(_ pids: [pid_t], target: String, deadline: DispatchTime) {
        if !pids.contains(where: processIsRunning) && runningApplications(at: target).isEmpty {
            // Give Electron helper processes and SingletonLock a brief moment to finish tearing down.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in
                guard let self else { return }
                self.perform(.status, for: target) { [weak self] success in
                    if success {
                        self?.performDeferredWork(reopen: target)
                    } else {
                        self?.openTarget(target)
                    }
                }
            }
        } else if DispatchTime.now() >= deadline {
            restarting = false
            desktopLog.error("Antigravity did not exit within 45 seconds.")
            updateControls()
        } else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
                self?.waitForExit(pids, target: target, deadline: deadline)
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

    private func setUpdateStatus(_ text: String) {
        updateStatus.stringValue = text
        updateStatus.toolTip = text.isEmpty ? nil : text
        updateStatus.isHidden = text.isEmpty
    }

    @objc private func useUpdateButton() {
        if let updateURL {
            if !workspace.open(updateURL) {
                setUpdateStatus("无法打开发布页面。")
            }
            return
        }
        checkForUpdates()
    }

    @objc private func checkForUpdates() {
        guard !checkingUpdate else { return }
        checkingUpdate = true
        updateURL = nil
        updateButton.isEnabled = false
        updateButton.title = "检查更新"
        setUpdateStatus("正在检查更新…")
        NSApp.activate(ignoringOtherApps: true)
        window?.makeKeyAndOrderFront(nil)
        updateControls()
        helper.checkUpdate { [weak self] result in
            guard let self else { return }
            self.checkingUpdate = false
            self.updateButton.isEnabled = true
            switch result {
            case .success(let update) where update.updateAvailable:
                self.setUpdateStatus("发现新版本 \(update.latestVersion)")
                self.updateButton.title = "前往下载…"
                self.updateURL = update.releaseUrl
            case .success:
                self.setUpdateStatus("没有可用更新。")
            case .failure(let error):
                desktopLog.error("Update check failed: \(error.localizedDescription, privacy: .private)")
                self.setUpdateStatus("检查更新失败，请稍后重试。")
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
