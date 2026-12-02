import Foundation

/// The local failure report (roadmap P4): one plain-text file per launch in the app's container,
/// `reports/<launch>.txt`, one line per event, each with its time and a duration. It records what a
/// beta tester would otherwise have to describe from memory: a crash (the launch before this one
/// did not exit cleanly, or an export the crash journal found cut short), a main-thread hang over
/// `SetsHangWatchdog.threshold`, a bridge op over `slowAfter`, a file the reader could not read, and
/// a model falling back (RAW 9 → 8; in Debug the ask line's model giving no answer). Nothing is
/// sent anywhere: the page's Settings sheet offers Copy report (the text, through the `report` op)
/// and Reveal report (the file in Finder). The user clicks; the app never does either by itself.
///
/// Names and paths: a line names a file (`DSC01003.ARW`), never its folder, unless the user chose to
/// include paths (`includePaths`, off). Every detail string goes through `redact`, which keeps the
/// last component of anything that looks like a path, so an error text that carries one is safe too.
///
/// Size: the file of this launch stops at `fileCap` (one last line says so); the folder is kept
/// under `folderCap` by removing the oldest reports first. Foundation only, so the Linux tests can
/// hold it too; one lock around the file.
nonisolated final class SetsFailureReport: @unchecked Sendable {
    enum Kind: String, CaseIterable, Sendable {
        case launch, quit, crash, hang, slow, unreadable, fallback, model, note
    }

    /// Bridge ops longer than this are a `slow` line.
    static let slowAfter: TimeInterval = 2
    /// This launch's file stops here; the folder of reports stays under `folderCap`.
    static let fileCap = 512 << 10
    static let folderCap = 1 << 20
    /// A detail longer than this is cut: the page sends error texts, and a hostile one is 10 MB.
    static let detailCap = 400
    static let marker = "running.txt"

    let directory: URL
    let url: URL
    /// The report of the launch before this one, when it did not exit cleanly: `text()` leads with it.
    private(set) var uncleanPrevious: URL?
    var includePaths = false
    private let lock = NSLock()
    private var bytes = 0
    private var full = false
    private let now: () -> Date
    private let stamp: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd HH:mm:ss.SSS"
        return f
    }()

    /// Opens this launch's report in `directory` (made if needed), notices an unclean previous exit
    /// (its `running.txt` marker still there), writes the launch line, and rotates older reports.
    /// `build`: the app's version words for the launch line.
    init(directory: URL, build: String = SetsFailureReport.buildWords(), now: @escaping () -> Date = Date.init) {
        self.directory = directory
        self.now = now
        let fm = FileManager.default
        try? fm.createDirectory(at: directory, withIntermediateDirectories: true)
        let t = now()
        let nameStamp = DateFormatter()
        nameStamp.locale = Locale(identifier: "en_US_POSIX")
        nameStamp.dateFormat = "yyyyMMdd-HHmmss"
        var name = "report-\(nameStamp.string(from: t)).txt"
        if fm.fileExists(atPath: directory.appendingPathComponent(name).path) { name = "report-\(nameStamp.string(from: t))-\(Int(t.timeIntervalSince1970 * 1000) % 1000).txt" }
        url = directory.appendingPathComponent(name)
        let markerURL = directory.appendingPathComponent(Self.marker)
        let previous = (try? String(contentsOf: markerURL, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines)
        try? Data(name.utf8).write(to: markerURL, options: .atomic)
        fm.createFile(atPath: url.path, contents: nil)
        write(.launch, duration: nil, build)
        if let previous, !previous.isEmpty {
            // The marker was still there: the last process never reached `cleanExit`.
            let prevURL = directory.appendingPathComponent(previous)
            if fm.fileExists(atPath: prevURL.path) { uncleanPrevious = prevURL }
            write(.crash, duration: nil, "the launch before this one did not exit cleanly" + (uncleanPrevious == nil ? "" : " · its report: \(previous)"))
        }
        rotate()
    }

    /// Called when the app quits on purpose: removes the marker, so the next launch finds no crash.
    func cleanExit() {
        write(.quit, duration: nil, "quit")
        try? FileManager.default.removeItem(at: directory.appendingPathComponent(Self.marker))
    }

    // MARK: Events

    /// One line: time, kind, the duration (if any), the detail. The detail is redacted and capped.
    func note(_ kind: Kind, duration: TimeInterval? = nil, _ detail: String) {
        write(kind, duration: duration, detail)
    }

    /// A bridge op that took over `slowAfter`. `files`: how many files the op named, when it named any.
    func slow(op: String, duration: TimeInterval, files: Int?) {
        guard duration >= Self.slowAfter else { return }
        write(.slow, duration: duration, "bridge op \(op)" + (files.map { " · \($0) file\($0 == 1 ? "" : "s")" } ?? ""))
    }

    /// A main-thread hang: how long, and what the bridge had in flight when it was noticed.
    func hang(duration: TimeInterval, during ops: [String]) {
        write(.hang, duration: duration, "main thread" + (ops.isEmpty ? " · no bridge op in flight" : " · during " + ops.joined(separator: ", ")))
    }

    /// A file the reader could not read (the page's grey `unread` tile): its name, size and the error.
    func unreadable(name: String, bytes: Int?, reason: String, duration: TimeInterval?) {
        let n = (name as NSString).lastPathComponent
        write(.unreadable, duration: duration, [n.isEmpty ? "a file" : n, bytes.map(Self.bytesText), reason.isEmpty ? nil : reason].compactMap { $0 }.joined(separator: " · "))
    }

    /// A decoder or model that gave way: RAW 9 → RAW 8 for one file, or the ask line's model not answering.
    func fallback(what: String, from: String, to: String, reason: String?, duration: TimeInterval?) {
        write(.fallback, duration: duration, "\(what) · \(from) → \(to)" + (reason.map { " · \($0)" } ?? ""))
    }

    // MARK: Reading

    /// The report as the page shows and copies it: this launch's lines, led by the previous launch's
    /// when that one did not exit cleanly. Never more than two files.
    func text() -> String {
        lock.lock(); defer { lock.unlock() }
        var out = ""
        if let p = uncleanPrevious, let prev = try? String(contentsOf: p, encoding: .utf8) {
            out += "— the launch before this one, which did not exit cleanly (\(p.lastPathComponent)) —\n" + prev + "\n— this launch (\(url.lastPathComponent)) —\n"
        }
        out += (try? String(contentsOf: url, encoding: .utf8)) ?? ""
        return out
    }

    /// The reports on disk, oldest first.
    func files() -> [URL] {
        let fm = FileManager.default
        return ((try? fm.contentsOfDirectory(at: directory, includingPropertiesForKeys: [.fileSizeKey])) ?? [])
            .filter { $0.lastPathComponent.hasPrefix("report-") && $0.pathExtension == "txt" }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    // MARK: Redaction

    /// Keeps the last component of anything that looks like a path (`/Volumes/Card/DCIM/DSC01003.ARW`,
    /// `Shoot/DSC01003.ARW`, `~/Pictures/x`) so a file is named and its folder is not. A `→`, a `·`, a
    /// number with a unit and plain words pass unchanged. With `includePaths` nothing is removed.
    static func redact(_ s: String) -> String {
        // A quoted path first (Foundation's error texts: “/Volumes/My Card/DCIM/DSC01003.ARW” couldn’t be opened):
        // the quotes mark where it begins and ends, spaces and all.
        var s = s
        if let re = try? NSRegularExpression(pattern: #"([“"'])([^“”"']*/[^“”"']*)([”"'])"#) {
            let ns = s as NSString
            for m in re.matches(in: s, range: NSRange(location: 0, length: ns.length)).reversed() {
                let inner = ns.substring(with: m.range(at: 2))
                let last = inner.split(separator: "/", omittingEmptySubsequences: true).last.map(String.init) ?? "…"
                s = (s as NSString).replacingCharacters(in: m.range, with: ns.substring(with: m.range(at: 1)) + last + ns.substring(with: m.range(at: 3)))
            }
        }
        var out = ""
        for word in s.split(separator: " ", omittingEmptySubsequences: false) {
            var w = Substring(word)
            var lead = "", trail = ""
            while let f = w.first, "(\"'[".contains(f) { lead.append(f); w = w.dropFirst() }
            while let l = w.last, ")\"'],;:".contains(l) { trail = String(l) + trail; w = w.dropLast() }
            if w.contains("/"), w.count > 1, !w.hasPrefix("http") {
                let parts = w.split(separator: "/", omittingEmptySubsequences: true)
                let numbers = parts.allSatisfy { $0.allSatisfy(\.isNumber) }          // 1/250 s is a shutter speed, not a path
                if let last = parts.last, !numbers, parts.count >= 2 || w.hasPrefix("/") || w.hasPrefix("~") {
                    w = Substring(last.isEmpty ? "…" : String(last))
                }
            }
            out += (out.isEmpty ? "" : " ") + lead + w + trail
        }
        return out
    }

    static func bytesText(_ n: Int) -> String {
        if n < 1024 { return "\(n) B" }
        if n < 1024 * 1024 { return String(format: "%.0f KB", Double(n) / 1024) }
        if n < 1024 * 1024 * 1024 { return String(format: "%.1f MB", Double(n) / 1024 / 1024) }
        return String(format: "%.2f GB", Double(n) / 1024 / 1024 / 1024)
    }

    static func durationText(_ d: TimeInterval) -> String {
        if d < 1 { return "\(Int((d * 1000).rounded())) ms" }
        if d < 100 { return String(format: "%.1f s", d) }
        return "\(Int(d.rounded())) s"
    }

    static func buildWords() -> String {
        let info = Bundle.main.infoDictionary ?? [:]
        let v = info["CFBundleShortVersionString"] as? String ?? "?", b = info["CFBundleVersion"] as? String ?? "?"
        let os = ProcessInfo.processInfo.operatingSystemVersion
        #if DEBUG
        let cfg = "Debug"
        #else
        let cfg = "Release"
        #endif
        return "Lumina \(v) (\(b)) · \(cfg) · macOS \(os.majorVersion).\(os.minorVersion).\(os.patchVersion)"
    }

    // MARK: Writing

    /// `time  kind        duration  detail`. The duration column is blank for a line without one.
    func line(_ kind: Kind, duration: TimeInterval?, _ detail: String, at t: Date) -> String {
        var d = String(detail.prefix(Self.detailCap)).replacingOccurrences(of: "\n", with: " ")
        if !includePaths { d = Self.redact(d) }
        let dur = duration.map(Self.durationText) ?? ""
        return "\(stamp.string(from: t))  \(kind.rawValue.padding(toLength: 10, withPad: " ", startingAt: 0))  \(dur.padding(toLength: 8, withPad: " ", startingAt: 0))  \(d)\n"
    }

    private func write(_ kind: Kind, duration: TimeInterval?, _ detail: String) {
        let text = line(kind, duration: duration, detail, at: now())
        lock.lock(); defer { lock.unlock() }
        guard !full else { return }
        var data = Data(text.utf8)
        if bytes + data.count > Self.fileCap {
            full = true
            data = Data(line(.note, duration: nil, "report full · nothing more is written this launch", at: now()).utf8)
        }
        guard let h = try? FileHandle(forWritingTo: url) else { return }
        defer { try? h.close() }
        _ = try? h.seekToEnd()
        try? h.write(contentsOf: data)
        bytes += data.count
    }

    /// Oldest reports out until the folder is under `folderCap`; this launch's file always stays.
    func rotate() {
        lock.lock(); defer { lock.unlock() }
        let fm = FileManager.default
        var list = files().map { ($0, (try? $0.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) }
        var total = list.reduce(0) { $0 + $1.1 }
        while total > Self.folderCap, let (oldest, size) = list.first, oldest != url {
            try? fm.removeItem(at: oldest)
            list.removeFirst()
            total -= size
        }
    }
}

/// Notices the main thread not answering. Every `period` a tick is posted to the main queue; when
/// its answer is `threshold` late the hang is on, `context()` is asked once what was in flight, and
/// when the answer arrives the hang's length goes to the report as one line. A process that dies
/// mid-hang leaves the report's marker, so the next launch writes the crash line instead.
nonisolated final class SetsHangWatchdog: @unchecked Sendable {
    static let threshold: TimeInterval = 3
    let threshold: TimeInterval
    let period: TimeInterval
    private let report: SetsFailureReport
    private let context: @Sendable () -> [String]
    private let lock = NSLock()
    private var sent: Date?
    private var acked = true
    private var noticed: [String]?
    private var stopped = false
    private(set) var hangs = 0

    init(report: SetsFailureReport, threshold: TimeInterval = SetsHangWatchdog.threshold, period: TimeInterval = 0.25, context: @escaping @Sendable () -> [String]) {
        self.report = report; self.threshold = threshold; self.period = period; self.context = context
    }

    func start() {
        let t = Thread { [weak self] in
            while let self, !self.lock.withLock({ self.stopped }) {
                self.tick()
                Thread.sleep(forTimeInterval: self.period)
            }
        }
        t.name = "lumina.hang-watchdog"
        t.qualityOfService = .default          // utility timers coalesce: a tick would come late and shorten the hang it measures
        t.start()
    }

    func stop() { lock.withLock { stopped = true } }

    private func tick() {
        let now = Date()
        let (post, late) = lock.withLock { () -> (Bool, Bool) in
            if acked { sent = now; acked = false; return (true, false) }
            guard let s = sent else { return (false, false) }
            return (false, now.timeIntervalSince(s) >= threshold && noticed == nil)
        }
        if late {
            let ctx = context()
            lock.withLock { noticed = ctx }
        }
        guard post else { return }
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            let (dur, ctx) = self.lock.withLock { () -> (TimeInterval, [String]?) in
                let d = self.sent.map { Date().timeIntervalSince($0) } ?? 0
                let c = self.noticed
                self.acked = true; self.noticed = nil
                return (d, c)
            }
            if dur >= self.threshold {
                self.lock.withLock { self.hangs += 1 }
                self.report.hang(duration: dur, during: ctx ?? self.context())
            }
        }
    }
}
