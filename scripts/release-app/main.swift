import AppKit
import Foundation
import SwiftUI

// MARK: - Environment & Shell Runner

struct EnvSnapshot {
    var version: String = "—"
    var branch: String = "—"
    var dirtyCount: Int = 0
    var latestTag: String = ""
    var latestPayloadTag: String = ""
    var ghAvailable: Bool = false
    var hasSigningKey: Bool = false
    var signingKeySource: String = "未检测到私钥"
    var repoValid: Bool = false
}

enum ReleaseMode: String, CaseIterable, Identifiable {
    case client = "发布客户端"
    case payload = "发布云端补丁"

    var id: String { rawValue }
}

enum PayloadVersionMode: String, CaseIterable, Identifiable {
    case auto = "自动 (UTC 时间戳)"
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

enum ReleaseStep {
    case checks
    case locales
    case build
    case sync
    case git
    case github
    case payloadLocalBuild
    case payloadGitPush
    case payloadPublish

    var title: String {
        switch self {
        case .checks: return "类型检查与单元测试"
        case .locales: return "构建词典包 (locales-dist)"
        case .build: return "构建 CLI 与全平台安装包"
        case .sync: return "同步本地运行时 (仅开发)"
        case .git: return "Git 提交、打标签并推送远程"
        case .github: return "创建/更新 GitHub Release 并上传安装包"
        case .payloadLocalBuild: return "本地试构建并校验补丁包"
        case .payloadGitPush: return "提交并推送当前分支变更"
        case .payloadPublish: return "触发云端补丁签名发布"
        }
    }

    var helpText: String {
        switch self {
        case .checks: return "单独运行类型检查与单元测试 (typecheck + test)"
        case .locales: return "单独构建词典包 (npm run build:locales)"
        case .build: return "单独构建 CLI 与 macOS / Windows / Linux 安装包"
        case .sync: return "单独同步本地运行时 (npm run sync，仅开发调试用)"
        case .git: return "单独执行 Git 提交、打标签并推送远程"
        case .github: return "单独创建/更新 GitHub Release 并上传安装包"
        case .payloadLocalBuild: return "单独在本地试构建补丁包以验证产物完整性"
        case .payloadGitPush: return "单独提交工作区变更并推送到当前远程分支"
        case .payloadPublish: return "单独触发 GitHub Actions 发布云端补丁"
        }
    }

    var needsConfirm: Bool {
        switch self {
        case .git, .github, .payloadGitPush, .payloadPublish: return true
        case .checks, .locales, .build, .sync, .payloadLocalBuild: return false
        }
    }

    var needsValidVersion: Bool {
        switch self {
        case .git, .github: return true
        case .checks, .locales, .build, .sync, .payloadLocalBuild, .payloadGitPush, .payloadPublish: return false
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

    @Published var releaseMode: ReleaseMode = .client
    @Published var bumpMode: VersionBumpMode = .patch
    @Published var customVersion: String = ""

    @Published var doChecks = true
    @Published var doBuildLocales = true
    @Published var doBuildDesktop = true
    @Published var doSync = false
    @Published var doGit = true
    @Published var commitMessage = ""
    @Published var commitMessageEdited = false
    @Published var doGithub = false

    // Cloud payload publish options
    @Published var payloadVersionMode: PayloadVersionMode = .auto
    @Published var customPayloadVersion = ""
    @Published var payloadDoChecks = true
    @Published var payloadDoLocales = true
    @Published var payloadDoLocalBuild = true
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
            let cleaned = customVersion.trimmingCharacters(in: .whitespacesAndNewlines)
                .replacingOccurrences(of: "^v", with: "", options: .regularExpression)
            return cleaned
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

    var canStartRelease: Bool {
        guard phase != .running, env.repoValid else { return false }
        switch releaseMode {
        case .client:
            return isTargetVersionValid
        case .payload:
            if payloadDoPublish && payloadVersionMode == .auto && !env.ghAvailable {
                return false
            }
            return isPayloadVersionValid
        }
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
                let (ptCode, pTag) = runCapture(script: "git describe --tags --abbrev=0 --match 'payload-v*'", cwd: cwd)
                if ptCode == 0 { snap.latestPayloadTag = pTag }
                let (gCode, _) = runCapture(script: "command -v gh", cwd: cwd)
                snap.ghAvailable = (gCode == 0)
                let (hasKey, keySource) = detectSigningKey(cwd: cwd)
                snap.hasSigningKey = hasKey
                snap.signingKeySource = keySource
            }
            let finalSnap = snap
            await MainActor.run {
                self.env = finalSnap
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

    func canRunSingleStep(_ step: ReleaseStep) -> Bool {
        guard phase != .running, env.repoValid else { return false }
        if step == .github && !env.ghAvailable { return false }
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
        case .client:
            var steps: [ReleaseStep] = []
            if doChecks { steps.append(.checks) }
            if doBuildLocales { steps.append(.locales) }
            if doBuildDesktop { steps.append(.build) }
            if doSync { steps.append(.sync) }
            if doGit { steps.append(.git) }
            if doGithub { steps.append(.github) }
            runPipeline(
                banner: "=== GravMate 客户端发布开始: v\(targetVersion) ===",
                completionLabel: "客户端发布完成 (v\(targetVersion))",
                willBump: targetVersion != env.version,
                steps: steps
            )
        case .payload:
            var steps: [ReleaseStep] = []
            if payloadDoChecks { steps.append(.checks) }
            if payloadDoLocales { steps.append(.locales) }
            if payloadDoLocalBuild { steps.append(.payloadLocalBuild) }
            if payloadDoGitPush { steps.append(.payloadGitPush) }
            if payloadDoPublish { steps.append(.payloadPublish) }
            let labelVer = payloadVersionMode == .auto ? "自动时间戳" : "payload-v\(cleanedCustomPayloadVersion)"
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
                // Always run bump-version with --dry-run in dry mode so user sees exact file list
                let code = await runStreaming(label: "升级版本号至 v\(version)", script: bumpCmd, dryRun: false)
                if !check(code) { return }
            }

            if stepSet.contains(.checks) {
                if !check(await runStreaming(label: "TypeScript 类型检查", script: "npm run typecheck", dryRun: isDry)) { return }
                if !check(await runStreaming(label: "运行单元测试", script: "npm test", dryRun: isDry)) { return }
            }

            if stepSet.contains(.locales) {
                if !check(await runStreaming(label: "构建词典包 (locales-dist)", script: "npm run build:locales", dryRun: isDry)) { return }
            }

            if stepSet.contains(.payloadLocalBuild) {
                let signFlag = hasSigningKey ? " --require-signature" : ""
                let cmd = "node scripts/build-payload.mjs --out .tmp/payload-check\(signFlag)"
                if !check(await runStreaming(label: "本地试构建并校验补丁包", script: cmd, dryRun: isDry)) { return }
            }

            if stepSet.contains(.payloadGitPush) {
                let pushScript = """
                git add -A
                if ! git diff --cached --quiet; then
                  git commit -m \(shellQuote(payloadMsg))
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
                    if !check(await runStreaming(label: "触发 GitHub Actions 发布云端补丁 (自动 UTC 版本)", script: wfCmd, dryRun: isDry)) { return }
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

            if stepSet.contains(.build) {
                if !check(await runStreaming(label: "构建 CLI 与运行时", script: "npm run build:cli", dryRun: isDry)) { return }
                if !check(await runStreaming(label: "构建 macOS (arm64/x64)、Windows 与 Linux 安装包", script: "GRAVMATE_RELEASE_BUILD=1 npm run build:desktop:all", dryRun: isDry)) { return }
            }

            if stepSet.contains(.sync) {
                if !check(await runStreaming(label: "同步本地运行时", script: "npm run sync", dryRun: isDry)) { return }
            }

            if stepSet.contains(.git) {
                let tagName = "v\(version)"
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
                """
                if !check(await runStreaming(label: "提交代码", script: commitScript, dryRun: isDry)) { return }
                let tagPushScript = """
                if git rev-parse -q --verify refs/tags/\(shellQuote(tagName)) >/dev/null; then
                  git tag -f \(shellQuote(tagName))
                  git push origin \(shellQuote(branch))
                  git push origin \(shellQuote(tagName)) --force
                else
                  git tag \(shellQuote(tagName))
                  git push origin \(shellQuote(branch))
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

                let dmgArm64 = ".tmp/desktop-dist/GravMate-\(version)-macOS-arm64.dmg"
                let dmgX64 = ".tmp/desktop-dist/GravMate-\(version)-macOS-x64.dmg"
                let exeX64 = ".tmp/desktop-dist/GravMate-\(version)-Windows-x64-Setup.exe"
                let exeArm64 = ".tmp/desktop-dist/GravMate-\(version)-Windows-arm64-Setup.exe"
                let linuxX64 = ".tmp/desktop-dist/GravMate-\(version)-Linux-x64.tar.xz"
                let linuxArm64 = ".tmp/desktop-dist/GravMate-\(version)-Linux-arm64.tar.xz"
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
                .frame(minWidth: 370, idealWidth: 410, maxWidth: 460)
            rightLogPanel
                .frame(minWidth: 420, idealWidth: 520)
        }
        .frame(minWidth: 840, minHeight: 620)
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
            if step == .git || step == .github {
                lines.append("• 目标版本：v\(vm.targetVersion)（不修改版本号）")
            } else if step == .payloadPublish {
                let target = vm.payloadVersionMode == .auto
                    ? "GitHub Actions 自动生成 UTC 版本"
                    : "标签 payload-v\(vm.cleanedCustomPayloadVersion)"
                lines.append("• 云端补丁：\(target)")
            }
            lines.append("• 执行步骤：\(step.title)")
            if vm.dryRun { lines.append("\n（当前为演练模式，不会实际修改或发布）") }
            return lines.joined(separator: "\n")
        }
        var items: [String] = []
        switch vm.releaseMode {
        case .client:
            if vm.targetVersion != vm.env.version {
                items.append("• 升级版本：v\(vm.env.version) → v\(vm.targetVersion)")
            } else {
                items.append("• 版本保持：v\(vm.targetVersion)")
            }
            if vm.doChecks { items.append("• 类型检查 + 单元测试") }
            if vm.doBuildLocales { items.append("• 构建词典包 (locales-dist)") }
            if vm.doBuildDesktop { items.append("• 构建 CLI + macOS (arm64/x64) / Windows / Linux 安装包") }
            if vm.doSync { items.append("• 同步本地运行时 (仅开发)") }
            if vm.doGit { items.append("• Git 提交并推送标签 v\(vm.targetVersion)（推送后自动触发 GitHub Actions 发布 npm）") }
            if vm.doGithub { items.append("• 创建/更新 GitHub Release v\(vm.targetVersion)") }
        case .payload:
            let modeDesc = vm.payloadVersionMode == .auto
                ? "自动 UTC 时间戳 (workflow_dispatch)"
                : "自定义标签 payload-v\(vm.cleanedCustomPayloadVersion)"
            items.append("• 补丁版本：\(modeDesc)")
            if vm.payloadDoChecks { items.append("• 类型检查 + 单元测试") }
            if vm.payloadDoLocales { items.append("• 构建词典包 (locales-dist)") }
            if vm.payloadDoLocalBuild { items.append("• 本地试构建补丁包校验") }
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
                    Picker("", selection: $vm.releaseMode) {
                        ForEach(ReleaseMode.allCases) { mode in
                            Text(mode.rawValue).tag(mode)
                        }
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                    .disabled(vm.phase == .running)

                    if vm.releaseMode == .client {
                        versionCard
                        stepsCard
                    } else {
                        payloadVersionCard
                        payloadStepsCard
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
                } else {
                    Button {
                        vm.pendingSingleStep = nil
                        vm.showConfirmAlert = true
                    } label: {
                        let actionText = vm.releaseMode == .client
                            ? (vm.dryRun ? "演练发布" : "开始发布")
                            : (vm.dryRun ? "演练发布补丁" : "发布云端补丁")
                        Label(actionText, systemImage: vm.dryRun ? "play.circle" : (vm.releaseMode == .client ? "paperplane.fill" : "icloud.and.arrow.up.fill"))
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
                Text("GravMate 发布助手")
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

    private var statusCard: some View {
        GroupBox {
            VStack(alignment: .leading, spacing: 7) {
                statusRow("当前版本", value: vm.env.repoValid ? "v\(vm.env.version)" : "未找到 GravMate 仓库", ok: vm.env.repoValid)
                if !vm.env.latestPayloadTag.isEmpty {
                    statusRow("最新补丁", value: vm.env.latestPayloadTag, ok: true)
                }
                statusRow(
                    "Git 分支",
                    value: vm.env.dirtyCount > 0 ? "\(vm.env.branch)（\(vm.env.dirtyCount) 处未提交）" : "\(vm.env.branch)（干净）",
                    ok: vm.env.repoValid
                )
                statusRow("签名密钥", value: vm.env.signingKeySource, ok: vm.env.hasSigningKey)
                statusRow("GitHub CLI", value: vm.env.ghAvailable ? "gh 可用" : "未安装 gh", ok: vm.env.ghAvailable)
                statusRow("自动发布", value: "npm (v*) · 云端补丁 (publish-payload.yml)", ok: true)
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
            Spacer()
        }
    }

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
                    TextField("输入 X.Y.Z（如 1.0.2）", text: $vm.customVersion)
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
        GroupBox("2. 云端补丁发布步骤") {
            VStack(alignment: .leading, spacing: 9) {
                stepRow("类型检查与单元测试 (typecheck + test)", isOn: $vm.payloadDoChecks, step: .checks)
                stepRow("构建词典包 (build:locales)", isOn: $vm.payloadDoLocales, step: .locales)
                stepRow("本地试构建补丁校验 (build:payload)", isOn: $vm.payloadDoLocalBuild, step: .payloadLocalBuild)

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
        }
    }

    private var stepsCard: some View {
        GroupBox("2. 发布步骤") {
            VStack(alignment: .leading, spacing: 9) {
                stepRow("类型检查与单元测试 (typecheck + test)", isOn: $vm.doChecks, step: .checks)
                stepRow("构建词典包 (build:locales)", isOn: $vm.doBuildLocales, step: .locales)
                stepRow("构建 CLI 与 macOS / Windows / Linux 安装包", isOn: $vm.doBuildDesktop, step: .build)
                stepRow("同步本地运行时 (npm run sync, 仅开发)", isOn: $vm.doSync, step: .sync)

                Divider()

                stepRow("Git 提交、打标签并推送远程", isOn: $vm.doGit, step: .git)
                if vm.doGit {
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

                stepRow("创建/更新 GitHub Release 并上传安装包", isOn: $vm.doGithub, step: .github, toggleDisabled: !vm.env.ghAvailable)
            }
            .toggleStyle(.checkbox)
            .disabled(vm.phase == .running)
            .padding(.vertical, 4)
        }
    }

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
                    Text(vm.logText.isEmpty ? "准备就绪。选择版本和步骤后点击左下角「开始发布」。" : vm.logText)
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
        WindowGroup("GravMate 发布助手") {
            ReleaseContentView()
        }
        .defaultSize(width: 960, height: 660)
    }
}
