import Foundation

/// Clips found by what is in them ("the dog", "kurtas", "the beach"), for Skim's ask line (`lumina.video.see`, the
/// bridge's `skimSee`). The page sends the frames it already holds of each clip (the strip it drew from its own
/// `<video>`, up to 8 a clip, as JPEGs) with the clip's id and each frame's time; each is read by the ask line's own
/// image match, SigLIP 2 as the two Core ML models in the bundle (SetsAskMatch), and only its vector is kept, in
/// memory, by clip and time, for the folder on show. A few words are then matched against every vector held: a clip is
/// found at its best frame. On the Mac; no frame is written and nothing leaves it. One batch at a time at `.utility`
/// (a batch is at most `batch` frames, at most `waiting` batches wait, more is answered "busy"). A build without the
/// models (Lumina Skim) answers "no" and the page searches the clips' names, as it did.
/// The cut (`found`) and what was measured for it: docs/video/CLIP-SEARCH.md.
nonisolated enum SkimSee {
    /// Frames one call may bring, batches that may wait, and the frames held in all (768 floats each: about 3 KB).
    static let batch = 16, waiting = 4, held = 16_000
    /// A frame's JPEG as base64 text, at most this long (a 1280 px frame is about 0.2 MB of it).
    static let frameText = 4_000_000
    /// The words of one ask, at most this many letters.
    static let letters = 80

    // MARK: The cut

    /// A clip found: its id, the time of its best frame, and the model's probability there.
    nonisolated struct Hit: Equatable, Sendable { var id: String, t: Double, p: Double }

    /// The words are found only when their best clip scores at least `floor`; then every clip within `rel` of the best
    /// is shown, never one under `floor`, the best first. `rel` is the Pick ask line's ("show more, I'll remove some");
    /// `floor` was chosen on two sets of clips with hand labels (50 clips of one shoot, 9 others held out): at 0.03 no
    /// absent or nonsense phrase of 27 shows a clip, where 0.01 showed one for 5. docs/video/CLIP-SEARCH.md has the numbers.
    static let floor = 0.03, rel = 0.1
    static func found(_ best: [Hit]) -> [Hit] {
        guard let top = best.map(\.p).max(), top >= floor else { return [] }
        let cut = max(floor, rel * top)
        return best.filter { $0.p >= cut }.sorted { $0.p != $1.p ? $0.p > $1.p : $0.id < $1.id }
    }

    /// The model's probability that a frame shows the words: sigmoid(scale · cos + bias), the vectors already unit length.
    static func probability(_ a: [Float], _ b: [Float], scale: Double, bias: Double) -> Double {
        guard a.count == b.count, !a.isEmpty else { return 0 }
        var dot: Float = 0
        for i in a.indices { dot += a[i] * b[i] }
        return 1 / (1 + exp(-(scale * Double(dot) + bias)))
    }

    // MARK: What the page may send

    nonisolated struct Frame: Sendable { var id: String, ms: Int, jpeg: Data }

    /// A clip's id or a folder's key as the page sends it: 1 … 256 bytes of text, no control characters.
    static func name(_ any: Any?) -> String? {
        guard let s = any as? String, !s.isEmpty, s.utf8.count <= 256, !s.unicodeScalars.contains(where: { $0.value < 32 || $0.value == 127 }) else { return nil }
        return s
    }

    /// The words of an ask: letters, digits, spaces, hyphens and apostrophes, lower case, 2 … `letters` long; else nil.
    static func words(_ any: Any?) -> String? {
        guard let raw = any as? String else { return nil }
        let s = raw.lowercased().replacingOccurrences(of: "’", with: "'").split(whereSeparator: { $0 == " " || $0 == "\t" || $0 == "\n" }).joined(separator: " ")
        guard s.count >= 2, s.count <= letters,
              s.unicodeScalars.allSatisfy({ CharacterSet.letters.contains($0) || CharacterSet.decimalDigits.contains($0) || $0 == " " || $0 == "-" || $0 == "'" }),
              s.unicodeScalars.contains(where: { CharacterSet.letters.contains($0) }) else { return nil }
        return s
    }

    /// The frames of one call: `[{id, t, frame}]`, `frame` a JPEG as base64. One that is not that is left out; more than
    /// `batch`, or a list that is no list, is nil.
    static func frames(_ any: Any?) -> [Frame]? {
        guard let list = any as? [Any], !list.isEmpty, list.count <= batch else { return nil }
        var out: [Frame] = []
        for x in list {
            guard let d = x as? [String: Any], let id = name(d["id"]), let t = (d["t"] as? NSNumber)?.doubleValue, t.isFinite, t >= 0, t <= 864_000,
                  let text = d["frame"] as? String, !text.isEmpty, text.utf8.count <= frameText, let jpeg = Data(base64Encoded: text),
                  jpeg.count > 3, jpeg[jpeg.startIndex] == 0xFF, jpeg[jpeg.startIndex + 1] == 0xD8 else { continue }
            out.append(Frame(id: id, ms: Int((t * 1000).rounded()), jpeg: jpeg))
        }
        return out
    }

    // MARK: The op

    /// `skimSee`: `{shoot, frames}` brings frames to read, `{shoot, words}` asks, `{shoot}` alone says where the reading is.
    /// Every answer has `state` and what is held: `clips`, `frames`, and the batches `waiting`.
    /// state "ok": taken (or nothing to take); "busy": too many batches wait, send it again later; "no": this build has no
    /// image match; "wait": the models can't be loaded just now (memory pressure), the frames sent were let go.
    /// An ask adds `found: [{id, t, p}]` (the best first) and `best`, with state "done".
    static func answer(_ body: [String: Any], reader: any SkimSeeReader, session: Session = .shared) async -> [String: Any] {
        guard await reader.present else { return ["state": "no", "clips": 0, "frames": 0, "waiting": 0] }
        guard let shoot = name(body["shoot"]) else { return await session.status("ok") }
        await session.open(shoot)
        if body["words"] != nil {
            guard let w = words(body["words"]) else { var a = await session.status("done"); a["found"] = [[String: Any]](); a["best"] = 0; return a }
            return await session.find(w, reader: reader)
        }
        if body["frames"] != nil {
            guard let f = frames(body["frames"]), !f.isEmpty else { return await session.status("ok") }
            return await session.add(f, reader: reader)
        }
        return await session.status("ok")
    }

    /// The vectors held, for one folder at a time, and the one reader working through what waits.
    actor Session {
        static let shared = Session()

        private var shoot = ""
        /// clip → time in ms → vector
        private var vecs: [String: [Int: [Float]]] = [:]
        /// The clips held, the one read longest ago first.
        private var order: [String] = []
        private var count = 0
        private var queue: [[Frame]] = []
        private var working = false
        /// A new folder lets go of what the last one's reader was on.
        private var turn = 0
        /// The models could not be loaded on the last batch: "wait" until a batch is read again.
        private var stalled = false
        /// What the reading took: frames read, the model's time for them, asks and their time.
        private(set) var read = 0, readMs = 0.0, asks = 0, askMs = 0.0

        /// Another folder: everything of the last one is let go.
        func open(_ key: String) {
            guard key != shoot else { return }
            shoot = key; vecs = [:]; order = []; count = 0; queue = []; stalled = false; turn += 1
        }

        func forget() { shoot = ""; vecs = [:]; order = []; count = 0; queue = []; stalled = false; turn += 1 }

        func status(_ state: String) -> [String: Any] {
            ["state": stalled && state == "ok" ? "wait" : state, "clips": vecs.count, "frames": count, "waiting": queue.count + (working ? 1 : 0)]
        }

        func add(_ frames: [Frame], reader: any SkimSeeReader) -> [String: Any] {
            guard queue.count < SkimSee.waiting else { return status("busy") }
            queue.append(frames)
            stalled = false
            if !working {
                working = true
                let mine = turn
                Task.detached(priority: .utility) { [self] in await self.work(reader, turn: mine) }
            }
            return status("ok")
        }

        private func next(_ t: Int) -> [Frame]? {
            guard t == turn, !queue.isEmpty else { return nil }
            return queue.removeFirst()
        }

        private func work(_ reader: any SkimSeeReader, turn t: Int) async {
            while let b = next(t) {
                // Slowed by the thermal state or Low Power Mode: the reading keeps going, a little apart (as the Pick fill does).
                if await reader.slowed { try? await Task.sleep(for: .milliseconds(100)) }
                let t0 = ContinuousClock.now
                let got = await reader.vectors(jpegs: b.map(\.jpeg), priority: .utility)
                let ms = (ContinuousClock.now - t0) / .milliseconds(1)
                guard t == turn else { break }
                guard let got else { queue = []; stalled = true; break }
                for (f, v) in zip(b, got) { if let v { keep(f, v) } }
                read += b.count; readMs += ms
            }
            if t == turn { working = false } else if queue.isEmpty { working = false } else {
                // The folder changed under this reader: the new folder's batches get their own.
                let mine = turn
                Task.detached(priority: .utility) { [self] in await self.work(reader, turn: mine) }
            }
        }

        private func keep(_ f: Frame, _ v: [Float]) {
            if vecs[f.id] == nil { vecs[f.id] = [:]; order.append(f.id) }
            if vecs[f.id]![f.ms] == nil { count += 1 }
            vecs[f.id]![f.ms] = v
            while count > SkimSee.held, order.count > 1, let old = order.first, old != f.id { count -= vecs[old]?.count ?? 0; vecs[old] = nil; order.removeFirst() }
        }

        func find(_ words: String, reader: any SkimSeeReader) async -> [String: Any] {
            let t0 = ContinuousClock.now, mine = turn
            guard !vecs.isEmpty else { var a = status("done"); a["found"] = [[String: Any]](); a["best"] = 0; return a }
            guard let t = await reader.vectors(texts: [words]), let tv = t.vectors.first else {
                var a = status("ok"); a["state"] = await reader.present ? "wait" : "no"
                a["found"] = [[String: Any]](); a["best"] = 0; return a
            }
            guard mine == turn else { var a = status("done"); a["found"] = [[String: Any]](); a["best"] = 0; return a }
            let best = Self.best(vecs, tv, scale: t.scale, bias: t.bias)
            let hits = SkimSee.found(best)
            asks += 1; askMs += (ContinuousClock.now - t0) / .milliseconds(1)
            var a = status("done")
            a["found"] = hits.map { ["id": $0.id, "t": $0.t, "p": ($0.p * 10_000).rounded() / 10_000] as [String: Any] }
            a["best"] = ((best.map(\.p).max() ?? 0) * 10_000).rounded() / 10_000
            return a
        }

        /// Each clip at its best frame.
        static func best(_ vecs: [String: [Int: [Float]]], _ text: [Float], scale: Double, bias: Double) -> [Hit] {
            vecs.compactMap { id, frames in
                var top: (ms: Int, p: Double)?
                for (ms, v) in frames {
                    let p = SkimSee.probability(v, text, scale: scale, bias: bias)
                    if top == nil || p > top!.p || (p == top!.p && ms < top!.ms) { top = (ms, p) }
                }
                return top.map { Hit(id: id, t: Double($0.ms) / 1000, p: $0.p) }
            }
        }

        /// Every frame's probability for the words, for the measure (Tools/skim-see): nothing the app asks.
        func all(_ words: String, reader: any SkimSeeReader) async -> [String: [Int: Double]]? {
            guard let t = await reader.vectors(texts: [words]), let tv = t.vectors.first else { return nil }
            return vecs.mapValues { $0.mapValues { SkimSee.probability($0, tv, scale: t.scale, bias: t.bias) } }
        }
    }
}

/// What reads frames and words into vectors for `SkimSee`: the ask line's image match (SetsAskMatch), or a stand-in in the tests.
nonisolated protocol SkimSeeReader: Sendable {
    /// Whether this build can match at all, said without loading anything.
    var present: Bool { get async }
    /// The Mac is hot or on Low Power Mode: batches are read a little apart.
    var slowed: Bool { get async }
    func vectors(jpegs: [Data], priority: TaskPriority) async -> [[Float]?]?
    func vectors(texts: [String]) async -> (vectors: [[Float]], scale: Double, bias: Double)?
}
