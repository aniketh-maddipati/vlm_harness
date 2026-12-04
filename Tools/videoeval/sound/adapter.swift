import Foundation

// How the runner drives SkimSync: what the bridge does between the decoded sound and the answer.
enum SyncAdapter {
    static func feed(_ x: [Float]) -> SkimSync.Sound {
        var s = SkimSync.Sound(audioRate: 16_000)
        var i = 0
        x.withUnsafeBufferPointer { p in
            while i < p.count { let j = min(p.count, i + 4096); s.feed(UnsafeBufferPointer(rebasing: p[i..<j])); i = j }
        }
        return s
    }
    static func match(_ a: [Float], _ b: [Float], reach: Double) -> SkimSync.Match? {
        SkimSync.match(feed(a), feed(b), reach: reach)
    }
}
