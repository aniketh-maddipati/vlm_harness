import Foundation

/// What Skim's sound track shows of one file (`lumina.video.sound`, bridge op `skimSound`): every beat row (this file's
/// own, the learned tracker's own, and the grid made of both, `SkimBeats.rows`), bar lines, phrases and bpm from the
/// grid, short-term and integrated loudness (`SkimLoudness`). Seconds from the file's start, ascending. Labels come
/// later (null). The reading itself is `SkimSoundWork` (AVFoundation); this is the answer's form. Foundation only.
nonisolated enum SkimSound {
    /// Bump when the answer for the same file would change: the cache keeps answers by key and version.
    static let version = 1
    /// Beats are found on the first 10 minutes (a clip's sound past that is still measured for loudness).
    static let beatSeconds = 600.0
    /// The bytes are hashed (`sha`, the answer key's name) only up to this size: songs, not camera clips.
    static let shaLimit = 200 << 20

    /// Phrase starts → [start, end] ranges, the last to `end`.
    static func ranges(_ starts: [Double], end: Double) -> [[Double]] {
        let s = starts.sorted()
        return s.indices.compactMap { i in
            let b = i + 1 < s.count ? s[i + 1] : max(s[i], end)
            return b > s[i] ? [s[i], b] : nil
        }
    }

    static func ms(_ v: [Double]) -> [Double] { v.map { ($0 * 1000).rounded() / 1000 } }

    /// The page's answer. `rows` nil: too short or silent for beats (their fields null). `beatsUpTo`: beats were found
    /// on the file's first so many seconds only.
    static func json(key: String, sha: String?, dur: Double, rate: Double, rows: SkimBeats.Rows?, beatsUpTo: Double?,
                     loud: SkimLoudness) -> [String: Any] {
        var o: [String: Any] = [
            "v": 1, "key": key, "sha": sha ?? NSNull(), "dur": (dur * 1000).rounded() / 1000, "rate": rate,
            "lufs": ["step": SkimLoudness.step, "window": SkimLoudness.window, "short": loud.short,
                     "integrated": loud.integrated ?? NSNull()] as [String: Any],
            "labels": NSNull(),
        ]
        if let beatsUpTo { o["beatsUpTo"] = beatsUpTo }
        guard let r = rows else {
            for k in ["beats", "downbeats", "bars", "bpm", "phrases", "learned"] { o[k] = NSNull() }
            return o
        }
        let bt: Any = r.beatthis.map { ms($0.beats) } ?? NSNull(), dt: Any = r.beatthis.map { ms($0.downbeats) } ?? NSNull()
        o["beats"] = ["skim": ms(r.skim.beats), "beatthis": bt, "grid": ms(r.grid.beats)] as [String: Any]
        o["downbeats"] = ["skim": ms(r.skim.downbeats), "beatthis": dt, "grid": ms(r.grid.downbeats)] as [String: Any]
        o["bars"] = ms(r.grid.downbeats)
        o["bpm"] = (r.grid.bpm * 100).rounded() / 100
        o["learned"] = r.grid.learned
        o["phrases"] = ranges(ms(r.grid.phrases), end: (min(dur, beatsUpTo ?? dur) * 1000).rounded() / 1000)
        return o
    }
}
