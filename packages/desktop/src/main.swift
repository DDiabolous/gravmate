import AppKit
import ServiceManagement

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
private final class Manager: NSObject, NSApplicationDelegate, NSWindowDelegate {
    private let helper = PatchHelper()
    private let workspace = NSWorkspace.shared
    private let defaults = UserDefaults.standard
    private let loginService = SMAppService.mainApp
    private let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let menu = NSMenu()
    private let summary = NSTextField(labelWithString: "正在检测安装…")
    private let version = NSTextField(labelWithString: "Antigravity")
    private let activity = NSTextField(wrappingLabelWithString: "")
    private let applyButton = NSButton(title: "应用插件", target: nil, action: nil)
    private let restartButton = NSButton(title: "打开 Antigravity", target: nil, action: nil)
    private let autoButton = NSButton(checkboxWithTitle: "自动恢复补丁", target: nil, action: nil)
    private let proxyButton = NSButton(checkboxWithTitle: "自动代理优化（免 TUN）", target: nil, action: nil)
    private let loginButton = NSButton(checkboxWithTitle: "登录时启动", target: nil, action: nil)
    private let errorButton = NSButton(title: "查看详情…", target: nil, action: nil)
    private let managerVersion = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
    private let updateStatus = NSTextField(wrappingLabelWithString: "")
    private let updateButton = NSButton(title: "检查更新", target: nil, action: nil)
    private var checkingUpdate = false
    private var updateURL: URL?
    private var window: NSWindow?
    private var status: PatchStatus?
    private var errorMessage: String?
    private var message = ""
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
        busy || restarting ? .terminateCancel : .terminateNow
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        sender.orderOut(nil)
        return false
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

    private func configureWindow() {
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 340, height: 300),
            styleMask: [.titled, .closable], backing: .buffered, defer: false)
        window.title = "GravMate"
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.center()

        let icon = PanelIconView()
        icon.updateIcon()
        icon.widthAnchor.constraint(equalToConstant: 34).isActive = true
        icon.heightAnchor.constraint(equalToConstant: 34).isActive = true
        summary.font = .systemFont(ofSize: 15, weight: .semibold)
        version.font = .systemFont(ofSize: 11)
        version.textColor = .secondaryLabelColor
        let labels = NSStackView(views: [summary, version])
        labels.orientation = .vertical
        labels.alignment = .leading
        labels.spacing = 3
        let header = NSStackView(views: [icon, labels])
        header.spacing = 9
        header.alignment = .centerY

        configure(applyButton, action: #selector(apply))
        applyButton.bezelColor = .controlAccentColor
        configure(restartButton, action: #selector(restart))
        configure(autoButton, action: #selector(toggleAuto))
        configure(proxyButton, action: #selector(toggleProxy))
        configure(loginButton, action: #selector(toggleLogin))
        configure(errorButton, action: #selector(showError))
        errorButton.controlSize = .small
        errorButton.isHidden = true
        let buttons = NSStackView(views: [applyButton, restartButton])
        buttons.spacing = 8
        let preferences = NSStackView(views: [autoButton, proxyButton, loginButton])
        preferences.orientation = .vertical
        preferences.alignment = .leading
        preferences.spacing = 8

        activity.textColor = .secondaryLabelColor
        activity.font = .systemFont(ofSize: 11)
        activity.maximumNumberOfLines = 2
        let footer = NSStackView(views: [activity, errorButton])
        footer.spacing = 6
        errorButton.setContentCompressionResistancePriority(.required, for: .horizontal)
        activity.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        let divider = NSBox()
        divider.boxType = .separator
        configure(updateButton, action: #selector(useUpdateButton))
        updateButton.controlSize = .small
        updateButton.setContentCompressionResistancePriority(.required, for: .horizontal)
        let versionLabel = NSTextField(labelWithString: managerVersion.map { "GravMate \($0)" } ?? "GravMate")
        versionLabel.font = .systemFont(ofSize: 11, weight: .medium)
        updateStatus.font = .systemFont(ofSize: 11)
        updateStatus.textColor = .secondaryLabelColor
        updateStatus.maximumNumberOfLines = 2
        updateStatus.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        let updateLabels = NSStackView(views: [versionLabel, updateStatus])
        updateLabels.orientation = .vertical
        updateLabels.alignment = .leading
        updateLabels.spacing = 3
        let updateRow = NSStackView(views: [updateLabels, updateButton])
        updateRow.alignment = .centerY
        updateRow.distribution = .equalSpacing
        let content = NSStackView(views: [header, buttons, divider, preferences, footer, updateRow])
        content.orientation = .vertical
        content.alignment = .leading
        content.spacing = 13
        content.translatesAutoresizingMaskIntoConstraints = false

        if let view = window.contentView {
            view.addSubview(content)
            NSLayoutConstraint.activate([
                content.topAnchor.constraint(equalTo: view.topAnchor, constant: 17),
                content.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 18),
                content.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -18),
                divider.widthAnchor.constraint(equalTo: content.widthAnchor),
                footer.widthAnchor.constraint(equalTo: content.widthAnchor),
                footer.heightAnchor.constraint(greaterThanOrEqualToConstant: 16),
                updateRow.widthAnchor.constraint(equalTo: content.widthAnchor),
            ])
        }
        self.window = window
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
            !$0.isTerminated && $0.bundleURL?.resolvingSymlinksInPath().standardizedFileURL.path == targetURL.path
        }
    }

    private func updateControls() {
        let locked = busy || restarting
        let running = status.map { !runningApplications(at: $0.appPath).isEmpty } ?? false
        if let status {
            summary.stringValue = status.isPatched ? "已应用插件"
                : status.appUpdatedSincePatch ? "更新后需要重新应用" : "尚未应用插件"
            version.stringValue = status.version == "unknown" ? "Antigravity" : "Antigravity \(status.version)"
        } else {
            summary.stringValue = busy ? "正在检测安装…" : "未检测到 Antigravity"
            version.stringValue = "Antigravity"
        }
        activity.stringValue = message.isEmpty
            ? (running ? "Antigravity 运行中" : status == nil ? "" : "Antigravity 未运行")
            : message
        errorButton.isHidden = errorMessage == nil
        restartButton.title = running ? "重启 Antigravity" : "打开 Antigravity"
        let canApply = status != nil && !locked
        let canRestore = status?.isPatched == true && status?.hasBackup == true && !locked
        applyButton.isEnabled = canApply
        restartButton.isEnabled = canApply
        autoButton.isEnabled = !locked
        autoButton.state = autoRestore ? .on : .off
        proxyButton.isEnabled = !locked
        proxyButton.state = readProxyEnabled() ? .on : .off
        let loginStatus = loginService.status
        loginButton.state = loginStatus == .enabled ? .on : loginStatus == .requiresApproval ? .mixed : .off
        loginButton.toolTip = loginStatus == .requiresApproval ? "等待在系统设置中批准" : nil

        menu.removeAllItems()
        addMenuItem("打开面板", action: #selector(showWindow))
        menu.addItem(.separator())
        addMenuItem("应用插件", action: #selector(apply), enabled: canApply)
        addMenuItem(restartButton.title, action: #selector(restart), enabled: canApply)
        if pending != nil {
            addMenuItem("取消待执行操作", action: #selector(cancelPending), enabled: !locked)
        }
        menu.addItem(.separator())
        addMenuItem("自动恢复补丁", action: #selector(toggleAuto), enabled: !locked, state: autoButton.state)
        addMenuItem("自动代理优化（免 TUN）", action: #selector(toggleProxy), enabled: !locked, state: proxyButton.state)
        addMenuItem("登录时启动", action: #selector(toggleLogin), state: loginButton.state)
        addMenuItem("还原原版…", action: #selector(restore), enabled: canRestore)
        if errorMessage != nil {
            addMenuItem("查看错误详情…", action: #selector(showError))
        }
        menu.addItem(.separator())
        if let managerVersion {
            addMenuItem("GravMate \(managerVersion)", action: #selector(showWindow), enabled: false)
        }
        addMenuItem(checkingUpdate ? "正在检查更新…" : "检查更新…", action: #selector(checkForUpdates), enabled: !checkingUpdate)
        menu.addItem(.separator())
        addMenuItem("退出管理器", action: #selector(quit), enabled: !locked)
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
                self.fingerprint = current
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
        if operation != .status {
            errorMessage = nil
            message = operation == .apply ? "正在应用插件…" : "正在还原原版…"
        }
        updateControls()
        helper.run(operation, target: target) { [weak self] result in
            guard let self else { return }
            self.busy = false
            switch result {
            case let .success(newStatus):
                self.status = newStatus
                if operation != .status {
                    self.message = operation == .apply ? "插件已应用，下次启动生效。" : "已还原原版。"
                    self.fingerprint = self.fileFingerprint()
                } else if self.message == "无法检测安装" {
                    self.message = ""
                    self.errorMessage = nil
                }
                self.updateControls()
                completion?(true)
            case let .failure(error):
                if operation == .status {
                    self.status = nil
                    self.setError(error, message: "无法检测安装")
                } else {
                    self.fingerprint = nil
                    self.setError(error, message: operation == .apply ? "应用插件失败" : "还原失败")
                }
                completion?(false)
            }
        }
    }

    private func setError(_ error: Error, message: String) {
        self.errorMessage = error.localizedDescription
        self.message = message
        updateControls()
    }

    private func performDeferredWork(reopen targetToOpen: String? = nil) {
        guard let status, runningApplications(at: status.appPath).isEmpty else {
            if let targetToOpen { openTarget(targetToOpen) }
            return
        }
        let operation = pending ?? (autoRestore && status.appUpdatedSincePatch && !autoAttempted ? .apply : nil)
        guard let operation else {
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
        guard let status, !busy, !restarting else { return }
        pending = operation
        errorMessage = nil
        if runningApplications(at: status.appPath).isEmpty {
            performDeferredWork()
        } else {
            message = operation == .apply ? "退出 Antigravity 后应用插件。" : "退出 Antigravity 后还原原版。"
            updateControls()
        }
    }

    @objc private func restore() {
        guard status?.isPatched == true, status?.hasBackup == true, !busy, !restarting else { return }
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

    @objc private func cancelPending() {
        pending = nil
        message = "已取消待执行操作。"
        updateControls()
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
            message = next
                ? "已开启自动代理优化（跟随系统代理），重启 Antigravity 后生效。"
                : "已关闭自动代理优化，重启 Antigravity 后生效。"
            updateControls()
        } catch {
            setError(error, message: "无法保存网络代理设置")
        }
    }

    @objc private func toggleAuto() {
        autoRestore.toggle()
        autoAttempted = false
        message = autoRestore ? "更新覆盖补丁后，退出 Antigravity 时自动恢复。" : "自动恢复补丁已关闭。"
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
            setError(error, message: "无法更改登录启动")
        }
    }

    @objc private func restart() {
        guard let status, !busy, !restarting else { return }
        restarting = true
        errorMessage = nil
        message = "正在等待 Antigravity 退出…"
        updateControls()
        let apps = runningApplications(at: status.appPath)
        for app in apps where !app.terminate() && !app.isTerminated {
            restarting = false
            setError(PatchError(error: "macOS 无法请求 Antigravity 正常退出。"), message: "无法重启 Antigravity")
            return
        }
        waitForExit(apps, target: status.appPath, deadline: DispatchTime.now() + .seconds(45))
    }

    private func waitForExit(_ apps: [NSRunningApplication], target: String, deadline: DispatchTime) {
        if apps.allSatisfy(\.isTerminated) && runningApplications(at: target).isEmpty {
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
            setError(PatchError(error: "等待 45 秒后 Antigravity 仍在运行。请检查是否有退出确认或待保存的内容。"),
                message: "Antigravity 未退出")
        } else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
                self?.waitForExit(apps, target: target, deadline: deadline)
            }
        }
    }

    private func openTarget(_ target: String, attempt: Int = 1) {
        if errorMessage == nil { message = "正在打开 Antigravity…" }
        updateControls()
        let config = NSWorkspace.OpenConfiguration()
        config.activates = true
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
                    self.setError(error, message: "无法打开 Antigravity")
                    return
                }
                // Verify the Electron app stayed running (did not immediately exit due to a lingering SingletonLock).
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in
                    guard let self else { return }
                    if self.runningApplications(at: target).isEmpty && attempt < 3 {
                        self.openTarget(target, attempt: attempt + 1)
                        return
                    }
                    self.restarting = false
                    if self.errorMessage == nil {
                        self.message = "Antigravity 已打开。"
                        self.updateControls()
                    } else {
                        self.updateControls()
                    }
                }
            }
        }
    }

    @objc private func showError() {
        guard let errorMessage else { return }
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = message
        alert.informativeText = errorMessage
        alert.addButton(withTitle: "好")
        alert.runModal()
    }

    @objc private func useUpdateButton() {
        if let updateURL {
            if !workspace.open(updateURL) {
                updateStatus.stringValue = "无法打开发布页面。"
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
        updateStatus.stringValue = "正在检查更新…"
        NSApp.activate(ignoringOtherApps: true)
        window?.makeKeyAndOrderFront(nil)
        updateControls()
        helper.checkUpdate { [weak self] result in
            guard let self else { return }
            self.checkingUpdate = false
            self.updateButton.isEnabled = true
            switch result {
            case .success(let update) where update.updateAvailable:
                self.updateStatus.stringValue = "发现新版本 \(update.latestVersion)"
                self.updateButton.title = "前往下载…"
                self.updateURL = update.releaseUrl
            case .success:
                self.updateStatus.stringValue = "没有可用更新。"
            case .failure(let error):
                self.updateStatus.stringValue = (error as? PatchError)?.error ?? "检查更新失败，请稍后重试。"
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
