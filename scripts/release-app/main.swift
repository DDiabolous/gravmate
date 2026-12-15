import AppKit
import Foundation
import SwiftUI

// MARK: - Environment & Shell Runner

private let agBundleID = "com.google.antigravity"

@MainActor
enum AppRelaunch {
    static func alive(_ pid: pid_t) -> Bool {
        pid > 0 && (kill(pid, 0) == 0 || errno == EPERM)
    }

    static func instances(at url: URL) -> [NSRunningApplication] {
        let path = url.resolvingSymlinksInPath().standardizedFileURL.path
        return NSWorkspace.shared.runningApplications.filter {
            $0.bundleURL?.resolvingSymlinksInPath().standardizedFileURL.path == path &&
                alive($0.processIdentifier)
        }
    }

    private static func failure(_ message: String) -> NSError {
        NSError(domain: "GravMate.Dev.Restart", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
    }

    static func restart(at url: URL) async throws -> NSRunningApplication {
        let apps = instances(at: url)
        let oldPids = apps.map(\.processIdentifier)
        for app in apps where !app.terminate() && alive(app.processIdentifier) {
            throw failure("无法请求 Antigravity 退出，请手动退出后重试")
        }
        if !apps.isEmpty {
            let deadline = DispatchTime.now() + .seconds(45)
            while oldPids.contains(where: alive) || !instances(at: url).isEmpty {
                guard DispatchTime.now() < deadline else {
                    throw failure("等待 Antigravity 退出超时，请检查保存或退出提示")
                }
                try await Task.sleep(nanoseconds: 350_000_000)
            }
            // Allow Electron helpers and SingletonLock to finish tearing down.
            try await Task.sleep(nanoseconds: 800_000_000)
        }

        for attempt in 1...3 {
            let config = NSWorkspace.OpenConfiguration()
            config.activates = true
            config.createsNewApplicationInstance = instances(at: url).isEmpty
            do {
                _ = try await NSWorkspace.shared.openApplication(at: url, configuration: config)
            } catch {
                if attempt == 3 { throw error }
                try await Task.sleep(nanoseconds: 800_000_000)
                continue
            }
            try await Task.sleep(nanoseconds: 1_000_000_000)
            if let app = instances(at: url).first(where: { !oldPids.contains($0.processIdentifier) }) {
                if app.isHidden { app.unhide() }
                app.activate(options: [.activateAllWindows])
                return app
            }
        }
        throw failure("尝试启动三次后仍未检测到 Antigravity 主进程")
    }
}

struct PatchVersion: Decodable, Equatable {
    let version: String
    let seq: Int64
    var detail: String { "\(version) · #\(seq)" }

    static func manifest(_ data: Data?) -> PatchVersion? {
        struct Manifest: Decodable { let payloadVersion: String; let seq: Int64 }
        guard let data, let m = try? JSONDecoder().decode(Manifest.self, from: data),
              isValidPayloadVersion(m.payloadVersion) else { return nil }
        return PatchVersion(version: m.payloadVersion, seq: m.seq)
    }

    static func published() async -> PatchVersion? {
        struct Catalog: Decodable { let manifest: Data }
        for root in ["https://ddiabolous.github.io/gravmate", "https://github.com/DDiabolous/gravmate/releases/download"] {
            let url = URL(string: root + "/payload-latest/latest.json")!
            let request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 5)
            guard let (data, response) = try? await URLSession.shared.data(for: request),
                  (response as? HTTPURLResponse)?.statusCode == 200,
                  let catalog = try? JSONDecoder().decode(Catalog.self, from: data),
                  let version = manifest(catalog.manifest) else { continue }
            return version
        }
        return nil
    }
}

struct PatchSnapshot {
    var running: PatchVersion?
    var next: PatchVersion?
    var build: PatchVersion?
    var baseline = true
    var localSource: String {
        guard let next else { return build == nil ? "" : "仅试构建" }
        if let build, build.version != next.version {
            return build.seq > next.seq ? "新试构建未同步" : "试构建版本不同"
        }
        return baseline ? "本地基线" : "缓存"
    }

    var localDetails: String {
        "下次启动  \(next?.detail ?? "未找到")\n试构建  \(build?.detail ?? "未构建")"
    }

    var pending: Bool { running != nil && next != nil && running != next }

    static func read(repo: String, pid: pid_t?) -> PatchSnapshot {
        struct State: Decodable { let useBaseline: Bool?; let current: PatchVersion? }
        struct Record: Decodable { let pid: pid_t }
        let dir = NSHomeDirectory() + "/.gravmate/payload/"
        let files = FileManager.default
        let decoder = JSONDecoder()
        var result = PatchSnapshot()
        if let data = files.contents(atPath: dir + "running.json"),
           let record = try? decoder.decode(Record.self, from: data), record.pid == pid {
            result.running = try? decoder.decode(PatchVersion.self, from: data)
        }
        if let data = files.contents(atPath: dir + "state.json"),
           let state = try? decoder.decode(State.self, from: data), state.useBaseline != true,
           let current = state.current {
            result.next = current
            result.baseline = false
        } else {
            result.next = PatchVersion.manifest(files.contents(atPath: dir + "baseline/manifest.json"))
        }
        result.build = PatchVersion.manifest(files.contents(atPath: repo + "/.tmp/payload-check/manifest.json"))
        return result
    }
}

struct EnvSnapshot {
    var version: String = "—"
    var branch: String = "—"
    var dirtyCount: Int = 0
    var latestTag: String = ""
    var patches = PatchSnapshot()
    var ghAvailable: Bool = false
    var hasSigningKey: Bool = false
    var signingKeySource: String = "未检测到私钥"
    var repoValid: Bool = false
}

enum ReleaseMode: String, CaseIterable, Identifiable {
    case dev = "本地开发"
    case payload = "发布云端补丁"
    case client = "发布客户端"

    var id: String { rawValue }
}

enum PayloadVersionMode: String, CaseIterable, Identifiable {
    case auto = "自动"
    case custom = "自定义 Tag"

    var id: String { rawValue }
}

enum VersionBumpMode: String, CaseIterable, Identifiable {
    case patch = "Patch"
    case minor = "Minor"
    case major = "Major"
    case keep = "保持当前"
    case custom = "自定义"

    var id: String { rawValue }
}

enum RunPhase {
    case idle
    case running
    case succeeded
    case failed
}

enum DebugPlatform: String, CaseIterable, Identifiable {
    case macArm64 = "macOS arm64"
    case macX64 = "macOS x64"
    case winX64 = "Windows x64"
    case winArm64 = "Windows arm64"
    case linuxX64 = "Linux x64"
    case linuxArm64 = "Linux arm64"

    var id: String { rawValue }

    var command: String {
        switch self {
        case .macArm64: return "npm run build:desktop:mac:debug"
        case .macX64: return "npm run build:desktop:mac:x64:debug"
        case .winX64: return "npm run build:desktop:win:debug"
        case .winArm64: return "npm run build:desktop:win:arm64:debug"
        case .linuxX64: return "npm run build:desktop:linux:debug"
        case .linuxArm64: return "npm run build:desktop:linux:arm64:debug"
        }
    }
}

enum DevStep: CaseIterable {
    case buildCore
    case syncRuntime
    case buildPayload
    case checks

    var title: String {
        switch self {
        case .buildCore: return "构建词典与 CLI (build:locales + build:cli)"
        case .syncRuntime: return "同步本地补丁到本机 (npm run sync)"
        case .buildPayload: return "本地试构建补丁 (build:payload)"
        case .checks: return "类型检查与单元测试 (typecheck + test)"
        }
    }

    var shortTitle: String {
        switch self {
        case .buildCore: return "构建词典与 CLI"
        case .syncRuntime: return "同步本地补丁"
        case .buildPayload: return "本地试构建补丁"
        case .checks: return "类型检查与单元测试"
        }
    }

    var command: String {
        switch self {
        case .buildCore: return "npm run build"
        case .syncRuntime: return "npm run sync"
        case .buildPayload: return "npm run build:payload -- --out .tmp/payload-check"
        case .checks: return "npm run typecheck && npm test"
        }
    }
}

enum ReleaseStep {
    case checks
    case clientBuild
    case gitPush
    case gitTag
    case github
    case clientTriggerPayload
    case payloadBuild
    case payloadGitPush
    case payloadPublish

    var title: String {
        switch self {
        case .checks: return "类型检查与单元测试"
        case .clientBuild: return "构建词典、CLI 与全平台正式包"
        case .gitPush: return "Git 提交并推送当前分支"
        case .gitTag: return "打 v* 标签并推送（触发 npm 发布）"
        case .github: return "创建/更新 GitHub Release 并上传安装包"
        case .clientTriggerPayload: return "触发云端补丁签名发布"
        case .payloadBuild: return "构建词典与本地补丁校验"
        case .payloadGitPush: return "提交并推送当前分支变更"
        case .payloadPublish: return "触发云端补丁签名发布"
        }
    }

    var helpText: String {
        switch self {
        case .checks: return "单独运行类型检查与单元测试 (typecheck + test)"
        case .clientBuild: return "单独构建词典包、CLI 与 macOS / Windows / Linux 正式安装包"
        case .gitPush: return "单独执行 Git 提交并推送到当前远程分支（不打标签，不触发 npm 发布）"
        case .gitTag: return "单独创建并推送 v* 标签到远程（推送后自动触发 GitHub Actions 发布 npm）"
        case .github: return "单独创建/更新 GitHub Release 并上传安装包"
        case .clientTriggerPayload: return "单独触发 publish-payload.yml 发布云端补丁"
        case .payloadBuild: return "单独构建词典包并在本地试构建校验补丁产物"
        case .payloadGitPush: return "单独提交工作区变更并推送到当前远程分支"
        case .payloadPublish: return "单独触发 GitHub Actions 发布云端补丁"
        }
    }

    var needsConfirm: Bool {
        switch self {
        case .gitPush, .gitTag, .github, .clientTriggerPayload, .payloadGitPush, .payloadPublish: return true
        case .checks, .clientBuild, .payloadBuild: return false
        }
    }

    var needsValidVersion: Bool {
        switch self {
        case .gitTag, .github: return true
        case .checks, .clientBuild, .gitPush, .clientTriggerPayload, .payloadBuild, .payloadGitPush, .payloadPublish: return false
        }
    }
}

private func shellQuote(_ value: String) -> String {
    "'" + value.replacingOccurrences(of: "'", with: "'\\''") + "'"
}

private func buildLoginShellEnv() -> [String: String] {
    var env = ProcessInfo.processInfo.environment
    let extraPaths = [
        "/opt/homebrew/bin",
        "/opt/homebrew/sbin",
        "/usr/local/bin",
        "\(NSHomeDirectory())/.nvm/versions/node",
        "\(NSHomeDirectory())/.volta/bin",
        "\(NSHomeDirectory())/.fnm/current/bin",
    ]
    let currentPath = env["PATH"] ?? "/usr/bin:/bin:/usr/sbin:/sbin"
    env["PATH"] = (extraPaths + [currentPath]).joined(separator: ":")
    env["FORCE_COLOR"] = "0"
    env["NO_COLOR"] = "1"
    return env
}

private func runCapture(script: String, cwd: String) -> (Int32, String) {
    let proc = Process()
    proc.executableURL = URL(fileURLWithPath: "/bin/zsh")
    proc.arguments = ["-lc", script]
    proc.currentDirectoryURL = URL(fileURLWithPath: cwd)
    proc.environment = buildLoginShellEnv()

    let pipe = Pipe()
    proc.standardOutput = pipe
    proc.standardError = pipe
    do {
        try proc.run()
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        proc.waitUntilExit()
        let text = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return (proc.terminationStatus, text)
    } catch {
        return (-1, error.localizedDescription)
    }
}

private func parseSemver(_ v: String) -> (Int, Int, Int)? {
    let parts = v.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: ".")
    guard parts.count == 3,
          let a = Int(parts[0]),
          let b = Int(parts[1]),
          let c = Int(parts[2]),
          a >= 0, b >= 0, c >= 0 else { return nil }
    return (a, b, c)
}

private func isValidPayloadVersion(_ v: String) -> Bool {
    let trimmed = v.trimmingCharacters(in: .whitespacesAndNewlines)
    return trimmed.range(of: "^[0-9]+(\\.[0-9]+)+(-[A-Za-z0-9]+)?$", options: .regularExpression) != nil
}

private func detectSigningKey(cwd: String) -> (Bool, String) {
    let env = ProcessInfo.processInfo.environment
    if let inline = env["PAYLOAD_SIGNING_KEY"], !inline.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
        return (true, "环境变量 PAYLOAD_SIGNING_KEY")
    }
    if let file = env["PAYLOAD_SIGNING_KEY_FILE"], FileManager.default.fileExists(atPath: file) {
        return (true, file)
    }
    let repoKey = cwd + "/.payload-keys/primary.private.pem"
    if FileManager.default.fileExists(atPath: repoKey) {
        return (true, ".payload-keys/primary.private.pem")
    }
    let homeKey = NSHomeDirectory() + "/.gravmate/signing-keys/primary.pem"
    if FileManager.default.fileExists(atPath: homeKey) {
        return (true, "~/.gravmate/signing-keys/primary.pem")
    }
    return (false, "未找到私钥（正式构建客户端需配置）")
}

// MARK: - ViewModel

@MainActor
final class ReleaseViewModel: ObservableObject {
    @Published var repoPath: String
    @Published var env = EnvSnapshot()
    @Published var isRefreshingEnv = false
    @Published var cloudPatch: PatchVersion?
    @Published var loadingCloud = false
    @Published var restarting = false

    private var antigravity: NSRunningApplication? {
        NSRunningApplication.runningApplications(withBundleIdentifier: agBundleID).first { AppRelaunch.alive($0.processIdentifier) }
    }

    func refreshPatches() {
        env.patches = PatchSnapshot.read(repo: repoPath, pid: antigravity?.processIdentifier)
    }

    func restartAntigravity() {
        guard phase != .running else { return }
        if dryRun {
            appendLog("\n[DRY-RUN] 重启 Antigravity\n")
            return
        }
        let app = antigravity
        guard let url = app?.bundleURL ?? NSWorkspace.shared.urlForApplication(withBundleIdentifier: agBundleID) else {
            appendLog("\n未找到 Antigravity.app\n")
            return
        }
        restarting = true
        phase = .running
        currentStepLabel = "正在重启 Antigravity"
        appendLog("\n▶ 重启 Antigravity\n")
        Task {
            defer {
                restarting = false
                refreshPatches()
                appendLog(currentStepLabel + "\n")
            }
            do {
                let launched = try await AppRelaunch.restart(at: url)
                for _ in 0..<50 {
                    refreshPatches()
                    if env.patches.running != nil || launched.isTerminated { break }
                    try? await Task.sleep(nanoseconds: 200_000_000)
                }
                phase = launched.isTerminated ? .failed : .succeeded
                currentStepLabel = launched.isTerminated ? "Antigravity 启动后退出" :
                    "Antigravity 已启动 · " + (env.patches.running?.detail ?? "暂未读取到运行补丁")
            } catch {
                phase = .failed
                currentStepLabel = "启动失败 · " + error.localizedDescription
            }
        }
    }

    @Published var releaseMode: ReleaseMode = .dev

    // Local dev options
    @Published var devDoBuildCore = false
    @Published var devDoSyncRuntime = false
    @Published var devDoBuildPayload = false
    @Published var devDoChecks = false
    @Published var selectedDebugPlatforms: Set<DebugPlatform> = [.macArm64]

    // Client release options
    @Published var bumpMode: VersionBumpMode = .patch
    @Published var customVersion: String = ""
    @Published var doChecks = true
    @Published var doClientBuild = true
    @Published var doGitPush = true
    @Published var doGitTag = true
    @Published var commitMessage = ""
    @Published var commitMessageEdited = false
    @Published var doGithub = false
    @Published var doClientTriggerPayload = false

    // Cloud payload release options
    @Published var payloadVersionMode: PayloadVersionMode = .auto
    @Published var customPayloadVersion = ""
    @Published var payloadDoChecks = true
    @Published var payloadDoBuild = true
    @Published var payloadDoGitPush = true
    @Published var payloadCommitMessage = "chore: publish payload"
    @Published var payloadDoPublish = true

    @Published var dryRun = false

    @Published var phase: RunPhase = .idle
    @Published var currentStepLabel = ""
    @Published var logText = ""
    @Published var showConfirmAlert = false
    @Published var pendingSingleStep: ReleaseStep? = nil

    private var activeProcess: Process?
    private var cancelled = false

    init() {
        let bundledRepo = Bundle.main.object(forInfoDictionaryKey: "GravMateRepoPath") as? String
        let saved = UserDefaults.standard.string(forKey: "GravMateRelease.repoPath")
        if let saved, FileManager.default.fileExists(atPath: saved + "/package.json") {
            self.repoPath = saved
        } else if let bundledRepo, FileManager.default.fileExists(atPath: bundledRepo + "/package.json") {
            self.repoPath = bundledRepo
        } else {
            self.repoPath = FileManager.default.currentDirectoryPath
        }
        refreshEnvironment()
    }

    var targetVersion: String {
        guard let (maj, min, pat) = parseSemver(env.version) else {
            return customVersion.isEmpty ? env.version : customVersion
        }
        switch bumpMode {
        case .patch: return "\(maj).\(min).\(pat + 1)"
        case .minor: return "\(maj).\(min + 1).0"
        case .major: return "\(maj + 1).0.0"
        case .keep: return env.version
        case .custom:
            return customVersion.trimmingCharacters(in: .whitespacesAndNewlines)
                .replacingOccurrences(of: "^v", with: "", options: .regularExpression)
        }
    }

    var isTargetVersionValid: Bool {
        parseSemver(targetVersion) != nil
    }

    var effectiveCommitMessage: String {
        let trimmed = commitMessage.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? "chore: release v\(targetVersion)" : trimmed
    }

    var cleanedCustomPayloadVersion: String {
        customPayloadVersion
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "^payload-v", with: "", options: .regularExpression)
    }

    var isPayloadVersionValid: Bool {
        payloadVersionMode == .auto || isValidPayloadVersion(cleanedCustomPayloadVersion)
    }

    var effectivePayloadCommitMessage: String {
        let trimmed = payloadCommitMessage.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? "chore: publish payload" : trimmed
    }

    var allDevStepsSelected: Bool {
        devDoBuildCore && devDoSyncRuntime && devDoBuildPayload && devDoChecks
    }

    func toggleAllDevSteps() {
        let selected = !allDevStepsSelected
        devDoBuildCore = selected
        devDoSyncRuntime = selected
        devDoBuildPayload = selected
        devDoChecks = selected
    }

    var allDebugPlatformsSelected: Bool {
        selectedDebugPlatforms.count == DebugPlatform.allCases.count
    }

    var allPayloadStepsSelected: Bool {
        let publishAvailable = !(payloadVersionMode == .auto && !env.ghAvailable)
        return payloadDoChecks && payloadDoBuild && payloadDoGitPush && (!publishAvailable || payloadDoPublish)
    }

    func toggleAllPayloadSteps() {
        let next = !allPayloadStepsSelected
        payloadDoChecks = next
        payloadDoBuild = next
        payloadDoGitPush = next
        if !(payloadVersionMode == .auto && !env.ghAvailable) {
            payloadDoPublish = next
        }
    }

    var allClientStepsSelected: Bool {
        let ghOk = env.ghAvailable
        return doChecks && doClientBuild && doGitPush && doGitTag && (!ghOk || (doGithub && doClientTriggerPayload))
    }

    func toggleAllClientSteps() {
        let next = !allClientStepsSelected
        doChecks = next
        doClientBuild = next
        doGitPush = next
        doGitTag = next
        if env.ghAvailable {
            doGithub = next
            doClientTriggerPayload = next
        }
    }

    var hasAnyDevSelection: Bool {
        devDoBuildCore || devDoSyncRuntime || devDoBuildPayload || devDoChecks || !selectedDebugPlatforms.isEmpty
    }

    var canRunDevAction: Bool {
        phase != .running && env.repoValid
    }

    var canStartRelease: Bool {
        guard phase != .running, env.repoValid else { return false }
        switch releaseMode {
        case .dev:
            return hasAnyDevSelection
        case .client:
            return isTargetVersionValid
        case .payload:
            if payloadDoPublish && payloadVersionMode == .auto && !env.ghAvailable {
                return false
            }
            return isPayloadVersionValid
        }
    }

    func toggleAllDebugPlatforms() {
        if allDebugPlatformsSelected {
            selectedDebugPlatforms.removeAll()
        } else {
            selectedDebugPlatforms = Set(DebugPlatform.allCases)
        }
    }

    func bindingForDebugPlatform(_ platform: DebugPlatform) -> Binding<Bool> {
        Binding(
            get: { self.selectedDebugPlatforms.contains(platform) },
            set: { checked in
                if checked {
                    self.selectedDebugPlatforms.insert(platform)
                } else {
                    self.selectedDebugPlatforms.remove(platform)
                }
            }
        )
    }

    func chooseRepoFolder() {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = false
        panel.message = "选择 GravMate 仓库根目录"
        panel.directoryURL = URL(fileURLWithPath: repoPath)
        if panel.runModal() == .OK, let url = panel.url {
            repoPath = url.path
            UserDefaults.standard.set(repoPath, forKey: "GravMateRelease.repoPath")
            refreshEnvironment()
        }
    }

    func refreshEnvironment() {
        guard !isRefreshingEnv else { return }
        isRefreshingEnv = true
        if !loadingCloud {
            loadingCloud = true
            Task {
                cloudPatch = await PatchVersion.published()
                loadingCloud = false
            }
        }
        let cwd = repoPath
        Task.detached {
            var snap = EnvSnapshot()
            let pkgPath = cwd + "/package.json"
            if let data = FileManager.default.contents(atPath: pkgPath),
               let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let ver = obj["version"] as? String {
                snap.version = ver
                snap.repoValid = FileManager.default.fileExists(atPath: cwd + "/scripts/bump-version.mjs")
            }
            if snap.repoValid {
                let (bCode, branch) = runCapture(script: "git rev-parse --abbrev-ref HEAD", cwd: cwd)
                if bCode == 0 { snap.branch = branch }
                let (sCode, status) = runCapture(script: "git status --short", cwd: cwd)
                if sCode == 0 && !status.isEmpty {
                    snap.dirtyCount = status.split(separator: "\n").count
                }
                let (tCode, tag) = runCapture(script: "git describe --tags --abbrev=0 --match 'v*'", cwd: cwd)
                if tCode == 0 { snap.latestTag = tag }
                let (gCode, _) = runCapture(script: "command -v gh", cwd: cwd)
                snap.ghAvailable = (gCode == 0)
                let (hasKey, keySource) = detectSigningKey(cwd: cwd)
                snap.hasSigningKey = hasKey
                snap.signingKeySource = keySource
            }
            let finalSnap = snap
            await MainActor.run {
                self.env = finalSnap
                self.refreshPatches()
                if self.customVersion.isEmpty && finalSnap.version != "—" {
                    self.customVersion = finalSnap.version
                }
                if !self.commitMessageEdited {
                    self.commitMessage = "chore: release v\(self.targetVersion)"
                }
                self.isRefreshingEnv = false
            }
        }
    }

    func openDistFolder() {
        let dist = repoPath + "/.tmp/desktop-dist"
        if FileManager.default.fileExists(atPath: dist) {
            NSWorkspace.shared.open(URL(fileURLWithPath: dist))
        } else {
            NSWorkspace.shared.open(URL(fileURLWithPath: repoPath))
        }
    }

    func stopRelease() {
        cancelled = true
        if let proc = activeProcess, proc.isRunning {
            proc.terminate()
            appendLog("\n[已请求中止当前任务]\n")
        }
    }

    func clearLog() {
        logText = ""
    }

    func copyLog() {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(logText, forType: .string)
    }

    private func appendLog(_ chunk: String) {
        logText += chunk
    }

    private func runStreaming(label: String, script: String, dryRun: Bool) async -> Int32 {
        currentStepLabel = label
        appendLog("\n▶ \(label)\n$ \(script)\n")
        if dryRun {
            appendLog("  [dry-run] 已跳过实际执行\n")
            return 0
        }

        let cwd = repoPath
        return await withCheckedContinuation { continuation in
            let proc = Process()
            proc.executableURL = URL(fileURLWithPath: "/bin/zsh")
            proc.arguments = ["-lc", script]
            proc.currentDirectoryURL = URL(fileURLWithPath: cwd)
            proc.environment = buildLoginShellEnv()

            let pipe = Pipe()
            proc.standardOutput = pipe
            proc.standardError = pipe

            pipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
                let data = handle.availableData
                guard !data.isEmpty, let str = String(data: data, encoding: .utf8) else { return }
                Task { @MainActor [weak self] in
                    self?.appendLog(str)
                }
            }

            proc.terminationHandler = { [weak self] finished in
                pipe.fileHandleForReading.readabilityHandler = nil
                let remaining = pipe.fileHandleForReading.readDataToEndOfFile()
                let tail = String(data: remaining, encoding: .utf8) ?? ""
                Task { @MainActor [weak self] in
                    if !tail.isEmpty {
                        self?.appendLog(tail)
                    }
                    self?.activeProcess = nil
                    continuation.resume(returning: finished.terminationStatus)
                }
            }

            self.activeProcess = proc
            do {
                try proc.run()
            } catch {
                self.activeProcess = nil
                self.appendLog("启动失败: \(error.localizedDescription)\n")
                continuation.resume(returning: -1)
            }
        }
    }

    func runDevStep(_ step: DevStep) {
        guard canRunDevAction else { return }
        runDevCommands(
            banner: "=== 本地开发: \(step.shortTitle) ===",
            completionLabel: "\(step.shortTitle)完成",
            tasks: [(step.shortTitle, step.command)]
        )
    }

    func executeDevSelected() {
        guard canStartRelease else { return }
        var tasks: [(String, String)] = []
        if devDoBuildCore { tasks.append((DevStep.buildCore.shortTitle, DevStep.buildCore.command)) }
        if devDoSyncRuntime { tasks.append((DevStep.syncRuntime.shortTitle, DevStep.syncRuntime.command)) }
        if devDoBuildPayload { tasks.append((DevStep.buildPayload.shortTitle, DevStep.buildPayload.command)) }
        if devDoChecks { tasks.append((DevStep.checks.shortTitle, DevStep.checks.command)) }
        for platform in DebugPlatform.allCases where selectedDebugPlatforms.contains(platform) {
            tasks.append(("打包 \(platform.rawValue) Debug", platform.command))
        }
        guard !tasks.isEmpty else { return }
        runDevCommands(
            banner: "=== 本地开发任务开始（共 \(tasks.count) 项） ===",
            completionLabel: "本地开发任务全部完成",
            tasks: tasks
        )
    }

    private func runDevCommands(banner: String, completionLabel: String, tasks: [(String, String)]) {
        phase = .running
        cancelled = false
        logText = ""
        let isDry = dryRun
        appendLog("\(banner)\(isDry ? " [DRY-RUN]" : "")\n")

        Task { @MainActor in
            for (label, command) in tasks {
                let code = await runStreaming(label: label, script: command, dryRun: isDry)
                if cancelled || code != 0 {
                    phase = .failed
                    currentStepLabel = cancelled ? "已中止" : "执行失败 (退出码 \(code))"
                    appendLog("\n✗ \(currentStepLabel)\n")
                    refreshEnvironment()
                    return
                }
            }
            phase = .succeeded
            currentStepLabel = completionLabel
            appendLog("\n✓ \(completionLabel)\(isDry ? " [DRY-RUN]" : "")\n")
            refreshEnvironment()
        }
    }

    func canRunSingleStep(_ step: ReleaseStep) -> Bool {
        guard phase != .running, env.repoValid else { return false }
        if (step == .github || step == .clientTriggerPayload) && !env.ghAvailable { return false }
        if step == .payloadPublish {
            if payloadVersionMode == .auto && !env.ghAvailable { return false }
            if payloadVersionMode == .custom && !isPayloadVersionValid { return false }
        }
        if step.needsValidVersion && !isTargetVersionValid { return false }
        return true
    }

    func requestSingleStep(_ step: ReleaseStep) {
        guard canRunSingleStep(step) else { return }
        if step.needsConfirm {
            pendingSingleStep = step
            showConfirmAlert = true
        } else {
            executeSingleStep(step)
        }
    }

    func executeSingleStep(_ step: ReleaseStep) {
        guard canRunSingleStep(step) else { return }
        pendingSingleStep = nil
        runPipeline(
            banner: "=== GravMate 单独执行: \(step.title) ===",
            completionLabel: "\(step.title)完成",
            willBump: false,
            steps: [step]
        )
    }

    func executeRelease() {
        guard canStartRelease else { return }
        pendingSingleStep = nil
        switch releaseMode {
        case .dev:
            return
        case .client:
            var steps: [ReleaseStep] = []
            if doChecks { steps.append(.checks) }
            if doClientBuild { steps.append(.clientBuild) }
            if doGitPush { steps.append(.gitPush) }
            if doGitTag { steps.append(.gitTag) }
            if doGithub { steps.append(.github) }
            if doClientTriggerPayload && env.ghAvailable { steps.append(.clientTriggerPayload) }
            runPipeline(
                banner: "=== GravMate 客户端发布开始: v\(targetVersion) ===",
                completionLabel: "客户端发布完成 (v\(targetVersion))",
                willBump: targetVersion != env.version,
                steps: steps
            )
        case .payload:
            var steps: [ReleaseStep] = []
            if payloadDoChecks { steps.append(.checks) }
            if payloadDoBuild { steps.append(.payloadBuild) }
            if payloadDoGitPush { steps.append(.payloadGitPush) }
            if payloadDoPublish { steps.append(.payloadPublish) }
            let labelVer = payloadVersionMode == .auto ? "自动版本" : "payload-v\(cleanedCustomPayloadVersion)"
            runPipeline(
                banner: "=== GravMate 云端补丁发布开始 (\(labelVer)) ===",
                completionLabel: "云端补丁发布流程完成",
                willBump: false,
                steps: steps
            )
        }
    }

    private func runPipeline(banner: String, completionLabel: String, willBump: Bool, steps: [ReleaseStep]) {
        phase = .running
        cancelled = false
        logText = ""

        let version = targetVersion
        let stepSet = Set(steps)
        let msg = effectiveCommitMessage
        let payloadMsg = effectivePayloadCommitMessage
        let payloadMode = payloadVersionMode
        let payloadCustomVer = cleanedCustomPayloadVersion
        let hasSigningKey = env.hasSigningKey
        let isDry = dryRun
        let branch = env.branch
        let prevTag = env.latestTag
        let cwd = repoPath

        appendLog("\(banner)\(isDry ? " [DRY-RUN]" : "")\n")

        Task { @MainActor in
            @MainActor func check(_ code: Int32) -> Bool {
                if cancelled || code != 0 {
                    phase = .failed
                    currentStepLabel = cancelled ? "已中止" : "执行失败 (退出码 \(code))"
                    appendLog("\n✗ \(currentStepLabel)\n")
                    refreshEnvironment()
                    return false
                }
                return true
            }

            if willBump {
                let bumpCmd = isDry
                    ? "node scripts/bump-version.mjs \(shellQuote(version)) --dry-run"
                    : "node scripts/bump-version.mjs \(shellQuote(version))"
                let code = await runStreaming(label: "升级版本号至 v\(version)", script: bumpCmd, dryRun: false)
                if !check(code) { return }
            }

            if stepSet.contains(.checks) {
                if !check(await runStreaming(label: "TypeScript 类型检查", script: "npm run typecheck", dryRun: isDry)) { return }
                if !check(await runStreaming(label: "运行单元测试", script: "npm test", dryRun: isDry)) { return }
            }

            if stepSet.contains(.payloadBuild) {
                if !check(await runStreaming(label: "构建词典包 (locales-dist)", script: "npm run build:locales", dryRun: isDry)) { return }
                let signFlag = hasSigningKey ? " --require-signature" : ""
                let cmd = "node scripts/build-payload.mjs --out .tmp/payload-check\(signFlag)"
                if !check(await runStreaming(label: "本地试构建并校验补丁包", script: cmd, dryRun: isDry)) { return }
            }

            if stepSet.contains(.payloadGitPush) {
                let commitMsgRel = ".tmp/commit-msg-payload.txt"
                let pushScript = """
                git add -A
                if ! git diff --cached --quiet; then
                  if node scripts/read-changelog.mjs --payload --commit-message --subject \(shellQuote(payloadMsg)) --out \(shellQuote(commitMsgRel)); then
                    echo "已从 CHANGELOG.md 读取最新补丁提交说明"
                    git commit -F \(shellQuote(commitMsgRel))
                  else
                    git commit -m \(shellQuote(payloadMsg))
                  fi
                else
                  echo '工作区无新变更，跳过 commit'
                fi
                git push origin \(shellQuote(branch))
                """
                if !check(await runStreaming(label: "提交并推送当前分支 (\(branch))", script: pushScript, dryRun: isDry)) { return }
            }

            if stepSet.contains(.payloadPublish) {
                if payloadMode == .auto {
                    let wfCmd = "gh workflow run publish-payload.yml --ref \(shellQuote(branch))"
                    if !check(await runStreaming(label: "触发 GitHub Actions 发布云端补丁", script: wfCmd, dryRun: isDry)) { return }
                } else {
                    let payloadTag = "payload-v\(payloadCustomVer)"
                    let tagScript = """
                    if git rev-parse -q --verify refs/tags/\(shellQuote(payloadTag)) >/dev/null; then
                      echo "错误: 标签 \(payloadTag) 已存在，请更换新的补丁版本号。" >&2
                      exit 1
                    fi
                    git tag \(shellQuote(payloadTag))
                    git push origin \(shellQuote(payloadTag))
                    """
                    if !check(await runStreaming(label: "推送补丁标签触发签名发布 (\(payloadTag))", script: tagScript, dryRun: isDry)) { return }
                }
            }

            if stepSet.contains(.clientBuild) {
                if !check(await runStreaming(label: "构建词典包与 CLI", script: "npm run build", dryRun: isDry)) { return }
                if !check(await runStreaming(label: "构建 macOS (arm64/x64)、Windows 与 Linux 正式安装包", script: "GRAVMATE_RELEASE_BUILD=1 npm run build:desktop:all", dryRun: isDry)) { return }
            }

            if stepSet.contains(.gitPush) {
                let commitMsgRel = ".tmp/commit-msg-v\(version).txt"
                if !check(await runStreaming(label: "暂存变更", script: "git add -A", dryRun: isDry)) { return }
                let commitScript = """
                if ! git diff --cached --quiet; then
                  if node scripts/read-changelog.mjs \(shellQuote(version)) --commit-message --subject \(shellQuote(msg)) --out \(shellQuote(commitMsgRel)); then
                    echo "已从 CHANGELOG.md 读取 v\(version) 提交说明"
                    git commit -F \(shellQuote(commitMsgRel))
                  else
                    git commit -m \(shellQuote(msg))
                  fi
                else
                  echo '工作区无新变更，跳过 commit'
                fi
                git push origin \(shellQuote(branch))
                """
                if !check(await runStreaming(label: "提交代码并推送分支 (\(branch))", script: commitScript, dryRun: isDry)) { return }
            }

            if stepSet.contains(.gitTag) {
                let tagName = "v\(version)"
                let tagPushScript = """
                if git rev-parse -q --verify refs/tags/\(shellQuote(tagName)) >/dev/null; then
                  git tag -f \(shellQuote(tagName))
                  git push origin \(shellQuote(tagName)) --force
                else
                  git tag \(shellQuote(tagName))
                  git push origin \(shellQuote(tagName))
                fi
                """
                if !check(await runStreaming(label: "打标签并推送远程 (\(tagName))", script: tagPushScript, dryRun: isDry)) { return }
            }

            if stepSet.contains(.github) {
                let tagName = "v\(version)"
                let notesRel = ".tmp/release-v\(version).md"
                let notesAbs = cwd + "/" + notesRel
                if !isDry {
                    let (clCode, _) = runCapture(
                        script: "node scripts/read-changelog.mjs \(shellQuote(version)) --release-notes --out \(shellQuote(notesRel))",
                        cwd: cwd
                    )
                    if clCode == 0 {
                        appendLog("\n[已从 CHANGELOG.md 读取 v\(version) 更新说明 -> \(notesRel)]\n")
                    } else if !FileManager.default.fileExists(atPath: notesAbs) {
                        let range = prevTag.isEmpty ? "HEAD~10..HEAD" : "\(prevTag)..HEAD"
                        let (_, rawLog) = runCapture(script: "git log \(shellQuote(range)) --pretty=format:'- %s' --no-merges", cwd: cwd)
                        let commits = rawLog
                            .split(separator: "\n")
                            .map { String($0).trimmingCharacters(in: .whitespaces) }
                            .filter { !$0.isEmpty && !$0.hasPrefix("- chore: release") }
                        var lines = [
                            "## GravMate \(tagName)",
                            "",
                            "### 安装包",
                            "- **macOS (Apple Silicon, macOS 13+)**：下载 `GravMate-\(version)-macOS-arm64.dmg`，拖入「应用程序」。",
                            "- **macOS (Intel x64, macOS 13+)**：下载 `GravMate-\(version)-macOS-x64.dmg`，拖入「应用程序」。",
                            "- **Windows (x64)**：运行 `GravMate-\(version)-Windows-x64-Setup.exe` 完成安装。",
                            "- **Windows (ARM64)**：运行 `GravMate-\(version)-Windows-arm64-Setup.exe` 完成安装。",
                            "- **Linux (x64)**：解压 `GravMate-\(version)-Linux-x64.tar.xz`，运行 `./gravmate.sh`。",
                            "- **Linux (ARM64)**：解压 `GravMate-\(version)-Linux-arm64.tar.xz`，运行 `./gravmate.sh`。",
                            "- **CLI (npm)**：`npm i -g gravmate@\(version)`",
                        ]
                        if !commits.isEmpty {
                            lines.append("")
                            lines.append("### 变更内容")
                            lines.append(contentsOf: commits)
                        }
                        try? FileManager.default.createDirectory(atPath: cwd + "/.tmp", withIntermediateDirectories: true)
                        try? (lines.joined(separator: "\n") + "\n").write(toFile: notesAbs, atomically: true, encoding: .utf8)
                    }
                }

                let distDir = ".tmp/desktop-dist/GravMate-\(version)"
                let dmgArm64 = "\(distDir)/GravMate-\(version)-macOS-arm64.dmg"
                let dmgX64 = "\(distDir)/GravMate-\(version)-macOS-x64.dmg"
                let exeX64 = "\(distDir)/GravMate-\(version)-Windows-x64-Setup.exe"
                let exeArm64 = "\(distDir)/GravMate-\(version)-Windows-arm64-Setup.exe"
                let linuxX64 = "\(distDir)/GravMate-\(version)-Linux-x64.tar.xz"
                let linuxArm64 = "\(distDir)/GravMate-\(version)-Linux-arm64.tar.xz"
                let ghScript = """
                ASSETS=()
                [ -f \(shellQuote(dmgArm64)) ] && ASSETS+=(\(shellQuote(dmgArm64)))
                [ -f \(shellQuote(dmgX64)) ] && ASSETS+=(\(shellQuote(dmgX64)))
                [ -f \(shellQuote(exeX64)) ] && ASSETS+=(\(shellQuote(exeX64)))
                [ -f \(shellQuote(exeArm64)) ] && ASSETS+=(\(shellQuote(exeArm64)))
                [ -f \(shellQuote(linuxX64)) ] && ASSETS+=(\(shellQuote(linuxX64)))
                [ -f \(shellQuote(linuxArm64)) ] && ASSETS+=(\(shellQuote(linuxArm64)))
                if gh release view \(shellQuote(tagName)) >/dev/null 2>&1; then
                  if [ ${#ASSETS[@]} -gt 0 ]; then
                    gh release upload \(shellQuote(tagName)) "${ASSETS[@]}" --clobber
                  fi
                  gh release edit \(shellQuote(tagName)) --notes-file \(shellQuote(notesRel))
                else
                  gh release create \(shellQuote(tagName)) "${ASSETS[@]}" --title \(shellQuote("GravMate \(tagName)")) --notes-file \(shellQuote(notesRel))
                fi
                """
                if !check(await runStreaming(label: "创建/更新 GitHub Release (\(tagName))", script: ghScript, dryRun: isDry)) { return }
            }

            if stepSet.contains(.clientTriggerPayload) {
                let wfCmd = "gh workflow run publish-payload.yml --ref \(shellQuote(branch))"
                if !check(await runStreaming(label: "触发 GitHub Actions 发布云端补丁", script: wfCmd, dryRun: isDry)) { return }
            }

            phase = .succeeded
            currentStepLabel = completionLabel
            appendLog("\n✓ \(completionLabel)\(isDry ? " [DRY-RUN]" : "")\n")
            refreshEnvironment()
        }
    }
}

// MARK: - Views

struct ReleaseContentView: View {
    @StateObject private var vm = ReleaseViewModel()

    var body: some View {
        HSplitView {
            leftPanel
                .frame(minWidth: 380, idealWidth: 420, maxWidth: 460)
            rightLogPanel
                .frame(minWidth: 420, idealWidth: 520)
        }
        .frame(minWidth: 850, minHeight: 620)
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            vm.refreshPatches()
        }
        .onChange(of: vm.bumpMode) { _ in
            if !vm.commitMessageEdited {
                vm.commitMessage = "chore: release v\(vm.targetVersion)"
            }
        }
        .onChange(of: vm.customVersion) { _ in
            if !vm.commitMessageEdited {
                vm.commitMessage = "chore: release v\(vm.targetVersion)"
            }
        }
        .alert(vm.pendingSingleStep == nil ? "确认开始发布？" : "确认单独执行？", isPresented: $vm.showConfirmAlert) {
            Button("取消", role: .cancel) {
                vm.pendingSingleStep = nil
            }
            Button(vm.dryRun ? "开始演练 (Dry-Run)" : (vm.pendingSingleStep == nil ? "确认发布" : "确认执行")) {
                if let step = vm.pendingSingleStep {
                    vm.executeSingleStep(step)
                } else {
                    vm.executeRelease()
                }
            }
        } message: {
            Text(confirmSummary)
        }
    }

    private var confirmSummary: String {
        if let step = vm.pendingSingleStep {
            var lines: [String] = []
            if step == .gitTag || step == .github {
                lines.append("• 目标版本：v\(vm.targetVersion)（不修改版本号）")
            } else if step == .gitPush {
                lines.append("• 目标分支：\(vm.env.branch)（仅提交推送分支，不打标签）")
            } else if step == .payloadPublish {
                let target = vm.payloadVersionMode == .auto
                    ? "GitHub Actions 自动生成版本"
                    : "标签 payload-v\(vm.cleanedCustomPayloadVersion)"
                lines.append("• 云端补丁：\(target)")
            }
            lines.append("• 执行步骤：\(step.title)")
            if vm.dryRun { lines.append("\n（当前为演练模式，不会实际修改或发布）") }
            return lines.joined(separator: "\n")
        }
        var items: [String] = []
        switch vm.releaseMode {
        case .dev:
            break
        case .client:
            if vm.targetVersion != vm.env.version {
                items.append("• 升级版本：v\(vm.env.version) → v\(vm.targetVersion)")
            } else {
                items.append("• 版本保持：v\(vm.targetVersion)")
            }
            if vm.doChecks { items.append("• 类型检查 + 单元测试") }
            if vm.doClientBuild { items.append("• 构建词典、CLI 与全平台正式安装包") }
            if vm.doGitPush { items.append("• Git 提交并推送分支 \(vm.env.branch)") }
            if vm.doGitTag { items.append("• 打标签 v\(vm.targetVersion) 并推送远程（自动触发 GitHub Actions 发布 npm）") }
            if vm.doGithub { items.append("• 创建/更新 GitHub Release v\(vm.targetVersion)") }
            if vm.doClientTriggerPayload && vm.env.ghAvailable { items.append("• 同时触发 publish-payload.yml 发布云端补丁") }
        case .payload:
            let modeDesc = vm.payloadVersionMode == .auto
                ? "自动生成 (workflow_dispatch)"
                : "自定义标签 payload-v\(vm.cleanedCustomPayloadVersion)"
            items.append("• 补丁版本：\(modeDesc)")
            if vm.payloadDoChecks { items.append("• 类型检查 + 单元测试") }
            if vm.payloadDoBuild { items.append("• 构建词典 + 本地补丁校验") }
            if vm.payloadDoGitPush { items.append("• 提交并推送分支 \(vm.env.branch)") }
            if vm.payloadDoPublish { items.append("• 触发 publish-payload.yml 自动签名并更新 payload-latest") }
        }
        if vm.dryRun { items.append("\n（当前为演练模式，不会实际修改或发布）") }
        return items.joined(separator: "\n")
    }

    private var leftPanel: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    headerSection
                    statusCard
                    patchCard
                    Picker("", selection: $vm.releaseMode) {
                        ForEach(ReleaseMode.allCases) { mode in
                            Text(mode.rawValue).tag(mode)
                        }
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                    .disabled(vm.phase == .running)

                    switch vm.releaseMode {
                    case .dev:
                        devToolsCard
                        devDebugPackagesCard
                    case .payload:
                        payloadVersionCard
                        payloadStepsCard
                    case .client:
                        versionCard
                        stepsCard
                    }
                }
                .padding(16)
            }

            Divider()

            HStack(spacing: 10) {
                Toggle("演练模式", isOn: $vm.dryRun)
                    .toggleStyle(.checkbox)
                    .help("勾选后只打印将执行的命令，不实际改动文件或发布")
                    .disabled(vm.phase == .running)

                Spacer()

                if vm.phase == .running {
                    Button(role: .destructive) {
                        vm.stopRelease()
                    } label: {
                        Label("中止", systemImage: "stop.fill")
                    }
                    .controlSize(.large)
                    .disabled(vm.restarting)
                } else {
                    Button {
                        if vm.releaseMode == .dev {
                            vm.executeDevSelected()
                        } else {
                            vm.pendingSingleStep = nil
                            vm.showConfirmAlert = true
                        }
                    } label: {
                        switch vm.releaseMode {
                        case .dev:
                            Label(vm.dryRun ? "演练执行" : "开始执行", systemImage: vm.dryRun ? "play.circle" : "play.fill")
                        case .payload:
                            Label(vm.dryRun ? "演练发布补丁" : "发布云端补丁", systemImage: vm.dryRun ? "play.circle" : "icloud.and.arrow.up.fill")
                        case .client:
                            Label(vm.dryRun ? "演练发布" : "开始发布", systemImage: vm.dryRun ? "play.circle" : "paperplane.fill")
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .disabled(!vm.canStartRelease)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .background(.bar)
        }
    }

    private var headerSection: some View {
        HStack(spacing: 10) {
            Image(nsImage: NSApp.applicationIconImage)
                .resizable()
                .frame(width: 36, height: 36)
            VStack(alignment: .leading, spacing: 2) {
                Text("GravMate 开发助手")
                    .font(.headline)
                Text(vm.repoPath)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
            Spacer()
            Button {
                vm.chooseRepoFolder()
            } label: {
                Image(systemName: "folder")
            }
            .buttonStyle(.borderless)
            .help("切换仓库目录")

            Button {
                vm.refreshEnvironment()
            } label: {
                Image(systemName: "arrow.clockwise")
            }
            .buttonStyle(.borderless)
            .disabled(vm.isRefreshingEnv || vm.phase == .running)
            .help("刷新环境状态")
        }
    }

    private var patchCard: some View {
        let patches = vm.env.patches
        return GroupBox {
            VStack(spacing: 6) {
                HStack {
                    Text("补丁版本").font(.headline)
                    if patches.pending {
                        Text("待重启").foregroundStyle(.orange).font(.caption)
                    } else if patches.running != nil && patches.running == patches.next {
                        Text("已生效").foregroundStyle(.green).font(.caption)
                    }
                    Spacer()
                    Button { vm.restartAntigravity() } label: {
                        Label("重启 Antigravity", systemImage: "arrow.clockwise.circle")
                    }
                    .controlSize(.small)
                    .disabled(vm.phase == .running)
                    .help("正常退出并重新打开 Antigravity，未运行时直接启动")
                }
                Divider()
                patchRow("运行中", patches.running, "未运行或未加载")
                patchRow("本地补丁", patches.next ?? patches.build, "未找到", patches.localSource, details: patches.localDetails)
                patchRow("云端发布", vm.cloudPatch, vm.loadingCloud ? "查询中…" : "暂不可用")
            }
            .padding(.vertical, 2)
        }
    }

    private func patchRow(_ label: String, _ patch: PatchVersion?, _ empty: String, _ source: String = "", details: String? = nil) -> some View {
        HStack(spacing: 8) {
            Text(label).foregroundStyle(.secondary).frame(width: 64, alignment: .leading)
            Text(patch?.version ?? empty).monospaced().textSelection(.enabled)
            Spacer(minLength: 0)
            if !source.isEmpty {
                Text(source).foregroundStyle(.secondary)
            } else if let patch, let next = vm.env.patches.next, label != "运行中" {
                if patch == next {
                    Text("与本地相同").foregroundStyle(.secondary)
                } else if patch.seq > next.seq {
                    Text("比本地新").foregroundStyle(.blue)
                } else {
                    Text(patch.seq == next.seq ? "版本不同" : "比本地早").foregroundStyle(.secondary)
                }
            }
        }
        .font(.caption)
        .help(details ?? patch?.detail ?? empty)
    }

    private var statusCard: some View {
        GroupBox {
            VStack(alignment: .leading, spacing: 7) {
                statusRow("当前版本", value: vm.env.repoValid ? "v\(vm.env.version)" : "未找到 GravMate 仓库", ok: vm.env.repoValid)
                statusRow(
                    "Git 分支",
                    value: vm.env.dirtyCount > 0 ? "\(vm.env.branch)（\(vm.env.dirtyCount) 处未提交）" : "\(vm.env.branch)（干净）",
                    ok: vm.env.repoValid
                )
                statusRow("签名密钥", value: vm.env.signingKeySource, ok: vm.env.hasSigningKey)
                statusRow("GitHub CLI", value: vm.env.ghAvailable ? "gh 可用" : "未安装 gh", ok: vm.env.ghAvailable)
            }
            .padding(.vertical, 2)
        }
    }

    private func statusRow(_ title: String, value: String, ok: Bool) -> some View {
        HStack {
            Text(title)
                .font(.caption)
                .foregroundStyle(.secondary)
                .frame(width: 64, alignment: .leading)
            Text(value)
                .font(.caption.monospaced())
                .foregroundStyle(ok ? Color.primary : Color.orange)
                .lineLimit(1)
                .truncationMode(.middle)
            Spacer()
        }
    }

    // MARK: - Dev Tab

    private func devStepRow(_ step: DevStep, isOn: Binding<Bool>) -> some View {
        HStack(spacing: 6) {
            Toggle(step.title, isOn: isOn)
            Spacer()
            Button {
                vm.runDevStep(step)
            } label: {
                Image(systemName: "play.circle")
                    .font(.system(size: 14))
                    .foregroundStyle(vm.canRunDevAction ? Color.secondary : Color.secondary.opacity(0.35))
            }
            .buttonStyle(.borderless)
            .disabled(!vm.canRunDevAction)
            .help("单独运行：\(step.command)")
        }
    }

    private var devToolsCard: some View {
        GroupBox {
            VStack(alignment: .leading, spacing: 9) {
                devStepRow(.buildCore, isOn: $vm.devDoBuildCore)
                devStepRow(.syncRuntime, isOn: $vm.devDoSyncRuntime)
                devStepRow(.buildPayload, isOn: $vm.devDoBuildPayload)
                devStepRow(.checks, isOn: $vm.devDoChecks)
            }
            .toggleStyle(.checkbox)
            .disabled(vm.phase == .running)
            .padding(.vertical, 4)
        } label: {
            HStack {
                Text("1. 构建与同步")
                Spacer()
                Button(vm.allDevStepsSelected ? "取消全选" : "全选") {
                    vm.toggleAllDevSteps()
                }
                .buttonStyle(.link)
                .font(.caption)
                .disabled(vm.phase == .running)
            }
        }
    }

    private func debugPlatformToggle(_ platform: DebugPlatform) -> some View {
        Toggle(platform.rawValue, isOn: vm.bindingForDebugPlatform(platform))
            .frame(maxWidth: .infinity, alignment: .leading)
            .help(platform.command)
    }

    private var devDebugPackagesCard: some View {
        GroupBox {
            VStack(alignment: .leading, spacing: 9) {
                HStack(spacing: 12) {
                    debugPlatformToggle(.macArm64)
                    debugPlatformToggle(.macX64)
                }
                HStack(spacing: 12) {
                    debugPlatformToggle(.winX64)
                    debugPlatformToggle(.winArm64)
                }
                HStack(spacing: 12) {
                    debugPlatformToggle(.linuxX64)
                    debugPlatformToggle(.linuxArm64)
                }
            }
            .toggleStyle(.checkbox)
            .disabled(vm.phase == .running)
            .padding(.vertical, 4)
        } label: {
            HStack {
                Text("2. 本地 Debug 打包（产物带 -debug 后缀）")
                Spacer()
                Button(vm.allDebugPlatformsSelected ? "取消全选" : "全选") {
                    vm.toggleAllDebugPlatforms()
                }
                .buttonStyle(.link)
                .font(.caption)
                .disabled(vm.phase == .running)
            }
        }
    }

    // MARK: - Payload Tab

    private var payloadVersionCard: some View {
        GroupBox("1. 补丁版本") {
            VStack(alignment: .leading, spacing: 10) {
                Picker("", selection: $vm.payloadVersionMode) {
                    ForEach(PayloadVersionMode.allCases) { mode in
                        Text(mode.rawValue).tag(mode)
                    }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .disabled(vm.phase == .running)

                if vm.payloadVersionMode == .custom {
                    TextField("输入补丁版本（如 2026.12.09.1）", text: $vm.customPayloadVersion)
                        .textFieldStyle(.roundedBorder)
                        .font(.body.monospaced())
                        .disabled(vm.phase == .running)
                }

                HStack {
                    Text("发布方式：")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    if vm.payloadVersionMode == .auto {
                        Text(vm.env.ghAvailable ? "CI 自动生成 YYYY.MM.DD.HHMM" : "需安装 gh CLI 触发 workflow")
                            .font(.caption.monospaced())
                            .foregroundStyle(vm.env.ghAvailable ? Color.blue : Color.orange)
                    } else if vm.isPayloadVersionValid {
                        Text("推送标签 payload-v\(vm.cleanedCustomPayloadVersion)")
                            .font(.caption.bold().monospaced())
                            .foregroundStyle(.blue)
                    } else {
                        Text("请输入合法版本号（如 2026.12.09.1）")
                            .font(.caption)
                            .foregroundStyle(.red)
                    }
                    Spacer()
                }
            }
            .padding(.vertical, 4)
        }
    }

    private var payloadStepsCard: some View {
        GroupBox {
            VStack(alignment: .leading, spacing: 9) {
                stepRow("类型检查与单元测试 (typecheck + test)", isOn: $vm.payloadDoChecks, step: .checks)
                stepRow("构建词典与本地补丁校验 (build:locales + payload)", isOn: $vm.payloadDoBuild, step: .payloadBuild)

                Divider()

                stepRow("提交并推送当前分支变更", isOn: $vm.payloadDoGitPush, step: .payloadGitPush)
                if vm.payloadDoGitPush {
                    TextField("Commit 信息", text: $vm.payloadCommitMessage)
                        .textFieldStyle(.roundedBorder)
                        .font(.caption.monospaced())
                        .padding(.leading, 20)
                }

                stepRow(
                    vm.payloadVersionMode == .auto
                        ? "触发 GitHub Actions 签名发布 (publish-payload.yml)"
                        : "推送 payload-v* 标签触发云端签名发布",
                    isOn: $vm.payloadDoPublish,
                    step: .payloadPublish,
                    toggleDisabled: vm.payloadVersionMode == .auto && !vm.env.ghAvailable
                )
            }
            .toggleStyle(.checkbox)
            .disabled(vm.phase == .running)
            .padding(.vertical, 4)
        } label: {
            HStack {
                Text("2. 云端补丁发布步骤")
                Spacer()
                Button(vm.allPayloadStepsSelected ? "取消全选" : "全选") {
                    vm.toggleAllPayloadSteps()
                }
                .buttonStyle(.link)
                .font(.caption)
                .disabled(vm.phase == .running)
            }
        }
    }

    // MARK: - Client Tab

    private var versionCard: some View {
        GroupBox("1. 目标版本") {
            VStack(alignment: .leading, spacing: 10) {
                Picker("", selection: $vm.bumpMode) {
                    ForEach(VersionBumpMode.allCases) { mode in
                        Text(mode.rawValue).tag(mode)
                    }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .disabled(vm.phase == .running)

                if vm.bumpMode == .custom {
                    TextField("输入 X.Y.Z（如 1.1.3）", text: $vm.customVersion)
                        .textFieldStyle(.roundedBorder)
                        .font(.body.monospaced())
                        .disabled(vm.phase == .running)
                }

                HStack {
                    Text("发布版本：")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    if vm.isTargetVersionValid {
                        Text(vm.targetVersion == vm.env.version ? "v\(vm.targetVersion)（保持不变）" : "v\(vm.env.version) → v\(vm.targetVersion)")
                            .font(.caption.bold().monospaced())
                            .foregroundStyle(.blue)
                    } else {
                        Text("请输入合法的 X.Y.Z 版本号")
                            .font(.caption)
                            .foregroundStyle(.red)
                    }
                    Spacer()
                }
            }
            .padding(.vertical, 4)
        }
    }

    private func stepRow(_ title: String, isOn: Binding<Bool>, step: ReleaseStep, toggleDisabled: Bool = false) -> some View {
        HStack(spacing: 6) {
            Toggle(title, isOn: isOn)
                .disabled(toggleDisabled)
            Spacer()
            Button {
                vm.requestSingleStep(step)
            } label: {
                Image(systemName: "play.circle")
                    .font(.system(size: 14))
                    .foregroundStyle(vm.canRunSingleStep(step) ? Color.secondary : Color.secondary.opacity(0.35))
            }
            .buttonStyle(.borderless)
            .disabled(!vm.canRunSingleStep(step))
            .help(step.helpText)
        }
    }

    private var stepsCard: some View {
        GroupBox {
            VStack(alignment: .leading, spacing: 9) {
                stepRow("类型检查与单元测试 (typecheck + test)", isOn: $vm.doChecks, step: .checks)
                stepRow("构建词典、CLI 与全平台正式安装包", isOn: $vm.doClientBuild, step: .clientBuild)

                Divider()

                stepRow("Git 提交并推送当前分支", isOn: $vm.doGitPush, step: .gitPush)
                if vm.doGitPush {
                    TextField("Commit 信息", text: Binding(
                        get: { vm.commitMessage },
                        set: {
                            vm.commitMessageEdited = true
                            vm.commitMessage = $0
                        }
                    ))
                    .textFieldStyle(.roundedBorder)
                    .font(.caption.monospaced())
                    .padding(.leading, 20)
                }
                stepRow("打 v* 标签并推送（触发 npm 发布）", isOn: $vm.doGitTag, step: .gitTag)

                stepRow("创建/更新 GitHub Release 并上传安装包", isOn: $vm.doGithub, step: .github, toggleDisabled: !vm.env.ghAvailable)
                stepRow("同时触发云端补丁发布 (publish-payload.yml)", isOn: $vm.doClientTriggerPayload, step: .clientTriggerPayload, toggleDisabled: !vm.env.ghAvailable)
            }
            .toggleStyle(.checkbox)
            .disabled(vm.phase == .running)
            .padding(.vertical, 4)
        } label: {
            HStack {
                Text("2. 客户端发布步骤")
                Spacer()
                Button(vm.allClientStepsSelected ? "取消全选" : "全选") {
                    vm.toggleAllClientSteps()
                }
                .buttonStyle(.link)
                .font(.caption)
                .disabled(vm.phase == .running)
            }
        }
    }

    // MARK: - Log Panel

    private var rightLogPanel: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                phaseBadge
                if !vm.currentStepLabel.isEmpty {
                    Text(vm.currentStepLabel)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                Spacer()
                Button("产物目录") {
                    vm.openDistFolder()
                }
                .controlSize(.small)
                Button("复制日志") {
                    vm.copyLog()
                }
                .controlSize(.small)
                .disabled(vm.logText.isEmpty)
                Button("清空") {
                    vm.clearLog()
                }
                .controlSize(.small)
                .disabled(vm.logText.isEmpty || vm.phase == .running)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(.bar)

            Divider()

            ScrollViewReader { proxy in
                ScrollView {
                    Text(vm.logText.isEmpty ? "准备就绪。选择页签执行本地开发或发布任务。" : vm.logText)
                        .font(.system(size: 11.5, design: .monospaced))
                        .foregroundStyle(vm.logText.isEmpty ? .secondary : .primary)
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(12)
                        .id("log-bottom")
                }
                .background(Color(nsColor: .textBackgroundColor))
                .onChange(of: vm.logText) { _ in
                    proxy.scrollTo("log-bottom", anchor: .bottom)
                }
            }
        }
    }

    @ViewBuilder
    private var phaseBadge: some View {
        switch vm.phase {
        case .idle:
            Label("就绪", systemImage: "circle.fill")
                .font(.caption.bold())
                .foregroundStyle(.secondary)
        case .running:
            HStack(spacing: 6) {
                ProgressView()
                    .controlSize(.small)
                Text("执行中")
                    .font(.caption.bold())
                    .foregroundStyle(.blue)
            }
        case .succeeded:
            Label("成功", systemImage: "checkmark.circle.fill")
                .font(.caption.bold())
                .foregroundStyle(.green)
        case .failed:
            Label("失败", systemImage: "xmark.circle.fill")
                .font(.caption.bold())
                .foregroundStyle(.red)
        }
    }
}

@main
struct GravMateReleaseApp: App {
    init() {
        NSApplication.shared.setActivationPolicy(.regular)
        DispatchQueue.main.async {
            NSApp.activate(ignoringOtherApps: true)
        }
    }

    var body: some Scene {
        WindowGroup("GravMate 开发助手") {
            ReleaseContentView()
        }
        .defaultSize(width: 960, height: 660)
    }
}
