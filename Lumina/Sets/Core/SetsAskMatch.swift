import Accelerate
import CoreGraphics
import CoreML
import CoreVideo
import Foundation
import ImageIO

// Wide search for the ask line, in every build: any wording of what the photos show ("buildings lit up at night",
// "the Bund") is matched against one embedding per photo from SigLIP 2 base (google/siglip2-base-patch16-224,
// Apache-2.0), which runs inside the app as two Core ML models on the Neural Engine (Tools/vision-router/SHIPPING.md
// §1: 4.6 ms a photo, 1.9 ms a query, the same kept sets as the research server on 19 of 20 queries). No server, no
// network: the models are read from the bundle, the previews from the opened folders, and nothing is written but the
// index, kept with the shoot (`siglip.json`, never beside the photos). A match is the model's own probability
// sigmoid(scale · cos + bias), scale and bias read from the model, with a cut relative to the best photo.
//
// One owner: this actor holds the index, the loaded models and the fill. The models load on the first ask or the first
// fill, never at launch, and are dropped on memory pressure (loaded again on the next ask, not within a minute). A
// live ask runs before any fill: the fill, at `.utility`, embeds four photos at a time and waits between chunks while
// an ask is in flight (REPORT-A7's rule, measured on the server: /text p95 202 → 66 ms during a fill).
// Debug builds can run the research server instead (`LUMINA_ASK_SIGLIP=server`, SetsAskSiglip.swift).
actor SetsAskMatch {
    /// Where the embeddings come from. `.server` is the Debug fallback (the loopback server; a Release build has no such code and
    /// answers no model for it).
    enum Source: Sendable { case coreML, server }

    /// Defaults agreed with loose-phrasing (shared notes ask-plan-format.md): the cut is rel × the best
    /// photo's probability, never under `floor`; 0.1 is the owner's "show more, I'll remove some".
    static let rel = 0.1, floor = 0.003, strong = 0.1
    /// A18 (owner, 2026-12-03: "only together with Vision labels, never a band on SigLIP alone"). Once Vision's labels are
    /// read, a word is found at a best photo of `foundWithLabels` (not only `strong`), and a kept photo whose own labels are
    /// read is shown on its score alone at `alone` × the best. Thing-word truth (8B, 24 words, card + November, release-band/
    /// a18_check.py): with labels P 0.978 R 0.194 → P 0.940 R 0.272, no photo shown for an absent word; fitted on one shoot,
    /// it holds on the other (P 0.92 / 1.00). On SigLIP alone the same band fell to P 0.44 on the other shoot, so a photo
    /// whose labels are not read keeps `strong`.
    static let alone = 0.25, foundWithLabels = 0.02
    /// Whether the phrase is found before any check: a sure label or index word on a kept photo, a strong photo, or (labels
    /// read) a best photo at `foundWithLabels`; never under the word's floor `found`.
    static func isFound(best: Double, sure: Bool, labelsRead: Bool) -> Bool {
        best >= found && (sure || best >= strong || (labelsRead && best >= foundWithLabels))
    }
    /// Where a photo the image match kept goes: shown, can't tell, or out. `voice`: something else says it shows the phrase
    /// (a Vision label it may mean; Debug: the 4B index's words). `check`: the 4B's answer on it (Debug), nil if not asked.
    enum Place: String, Sendable { case shown, unsure }
    static func place(score v: Double, best: Double, isFound: Bool, voice: Bool, labelsRead: Bool, check: String?) -> Place? {
        if check == "no" { return nil }
        if isFound, check != "can't tell", check == "yes" || voice || v >= strong || (labelsRead && v >= alone * best) { return .shown }
        return best >= found ? .unsure : nil
    }
    /// A word is found only when its best photo scores at least this, whatever the 4B says: the word's floor. On the 96
    /// phrasings (2026-12-02) it lets 4 of 61 junk phrasings through instead of 7, 0 of 6 absent things instead of 1,
    /// and every real one the 4B found (18 of 27); "motorcycle" on a card with none says 0 instead of its nearest photos.
    static let found = 0.008
    /// The longest preview edge decoded before the model's own resize to 224 px. The research index resized each preview
    /// in one step (PIL bilinear, `resize` below); a thumbnail step before it moves the embedding (384 px: median cosine
    /// 0.95 to the research index, Kyoto Tower lost; 768 px: 0.998, kept sets equal on 17 of 20 card queries). Sony's
    /// embedded previews are 1616 px on the long edge, so at 2048 the decode is the whole preview and the one resize is PIL's.
    static let pixels = 2048
    /// Photos embedded between two looks at whether a live ask is waiting.
    static let chunk = 4
    /// How long the models stay unloaded after memory pressure before an ask or a fill may load them again.
    static let cool: Duration = .seconds(60)
    /// Vision labels a thing word may mean, kept narrow (a word alone means its own label): "river" is not any water,
    /// "car" is not every vehicle. From the thing-word eval (Tools/vision-router/thing_eval.py, 2026-12-02). "tower" is the tower
    /// label alone: "not the tower" keeps the clock towers and the skyscrapers (owner, 2026-12-03; the page's scene map says the same).
    static let labelsFor: [String: [String]] = [
        "car": ["automobile", "car"], "automobile": ["automobile", "car"], "motorcycle": ["motorcycle", "moped"], "scooter": ["scooter", "moped"],
        "vehicle": ["vehicle", "automobile", "car", "bus", "truck", "motorcycle", "bicycle", "scooter", "train"],
        "food": ["food", "dish", "meal"], "bike": ["bicycle"], "motorbike": ["motorcycle", "moped", "scooter"]]
    /// The labels a content phrase asks for: its own words (singular and as written) and what `labelsFor` adds.
    static func labels(for content: String) -> Set<String> {
        let c = content.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
        let one = c.count > 3 && c.hasSuffix("s") && !c.hasSuffix("ss") ? String(c.dropLast()) : c
        return Set([c, one] + (labelsFor[one] ?? labelsFor[c] ?? []))
    }
    /// What the 4B index may call a thing instead: a word of the phrase is covered by itself or one of these in the index's
    /// words and Vision's labels, never as a look for SigLIP (a look that scores higher than the phrase moves the cut: "food"
    /// as "noodles" lost half its photos). Only what the thing-word eval showed helps (Tools/vision-router/ask_recall.mjs,
    /// 2026-12-02): boats +2 of 19, scooters +1 of 2, statues +3 of 22, automobiles +11 of 58; sunrise / haze and food gained
    /// nothing and are left out.
    static let alsoCalled: [String: [String]] = [
        "boat": ["ship", "ferry"], "ship": ["boat"], "scooter": ["moped", "motorbike", "motorcycle"], "moped": ["scooter"],
        "motorbike": ["motorcycle", "scooter"], "statue": ["sculpture"], "sculpture": ["statue"], "car": ["automobile"], "automobile": ["car"],
        "bike": ["bicycle"], "bicycle": ["bike"]]
    /// Each word of `want` with what it may be called, itself first.
    static func alsoCalled(_ want: Set<String>) -> [String: Set<String>] {
        var out: [String: Set<String>] = [:]
        for w in want { out[w] = Set([w] + (alsoCalled[w] ?? []).flatMap { words($0) }) }
        return out
    }
    /// Lowercase words of three letters or more, singular, for the sure band and index looks.
    static func words(_ s: String) -> Set<String> {
        let stop: Set<String> = ["the", "and", "with", "photo", "photos", "show", "some", "shot", "shots", "stuff", "ones", "from"]
        var out = Set<String>()
        for w in s.lowercased().split(whereSeparator: { !$0.isLetter }) where w.count > 2 {
            var x = String(w)
            if x.count > 3, x.hasSuffix("s"), !x.hasSuffix("ss") { x.removeLast() }
            if !stop.contains(x) { out.insert(x) }
        }
        return out
    }

    /// The index as kept with the shoot (`siglip.json`): the same file the Debug server wrote; `model` names what made
    /// the vectors, and an index from another model is dropped and built again (SHIPPING.md: the Core ML vectors agree
    /// with the server's to cosine 0.999, not to 1e-3 per element, so the two are never mixed).
    struct Kept: Codable {
        struct Photo: Codable { var p: String, o: Int, l: Int, r: Int; var v: String }   // v: base64 half floats × dim
        var model: String
        var dim: Int
        var photos: [Photo]
    }

    /// What the matcher has done, for the facts line and the tests.
    struct Stats: Sendable {
        var loads = 0, unloads = 0
        /// The last load: wall time in ms, and the process's physical footprint before and after, in MB.
        var loadMs = 0.0, footprintBeforeMB = 0.0, footprintAfterMB = 0.0
        var photos = 0, photoMs = 0.0        // embedded in fills, and the model time they took (decode left out)
        var queries = 0, queryMs = 0.0       // text embeddings asked for, and their time
        var waited = 0                        // fill chunks that waited for a live ask
        /// The warm-up after a shoot opens (`warm`): how many ran, and the last one's ms (load + one text embedding).
        var warms = 0, warmMs = 0.0
    }

    nonisolated let source: Source
    private let ingest: SetsIngest
    private var vecs: [SetsIngest.Preview: [Float]] = [:]
    private var model = ""
    private var dim = 0
    private var engine: (any SetsAskEmbedder)?
    private var loading: Task<(any SetsAskEmbedder)?, Never>?
    private var coolUntil: ContinuousClock.Instant?
    private var pressure: DispatchSourceMemoryPressure?
    /// The fill's turn: a new fill, an unload, takes over from the one running.
    private var turn = 0
    private var lanes = 0
    /// Live asks in flight or waiting: the fill holds while any is.
    private var live = 0
    /// The models could not be loaded on the last try (not in the bundle, or they failed to load): the fill stops until
    /// asked again, and the page says no image match is running.
    private(set) var noModel = false
    private(set) var stats = Stats()
    /// The text model has run once since the models loaded (`warm` or an ask): Core ML's first prediction on the Neural
    /// Engine builds its program, so the first ask after a load would pay for it.
    private var textWarm = false
    private var warming = false

    init(ingest: SetsIngest, source: Source = .coreML) {
        self.ingest = ingest
        self.source = source
    }

    var running: Bool { lanes > 0 }
    var loaded: Bool { engine != nil }
    var modelName: String { model }
    func indexed(_ items: [SetsIngest.Preview]) -> Int { items.filter { vecs[$0] != nil }.count }

    func seed(_ data: Data) {
        guard let k = try? JSONDecoder().decode(Kept.self, from: data), k.dim > 0, k.dim <= 4096 else { return }
        guard model.isEmpty || model == k.model else { return }
        model = k.model; dim = k.dim
        for x in k.photos {
            guard let d = Data(base64Encoded: x.v), d.count == k.dim * 2 else { continue }
            let p = SetsIngest.Preview(rel: x.p, offset: x.o, length: x.l, orientation: x.r)
            if vecs[p] == nil { vecs[p] = Self.floats(d) }
        }
    }

    func kept(_ items: [SetsIngest.Preview]) -> Data? {
        guard !model.isEmpty else { return nil }
        let list = items.compactMap { p in vecs[p].map { Kept.Photo(p: p.rel, o: p.offset, l: p.length, r: p.orientation, v: Self.halves($0).base64EncodedString()) } }
        return try? JSONEncoder().encode(Kept(model: model, dim: dim, photos: list))
    }

    // MARK: The models

    /// The loaded models, loading them on the first call (never at launch); nil when they can't be (and `noModel` says so),
    /// or within `cool` of memory pressure. Concurrent callers wait on the one load.
    private func engine(priority: TaskPriority = .userInitiated) async -> (any SetsAskEmbedder)? {
        if let engine { return engine }
        if let c = coolUntil, c > .now { return nil }
        if loading == nil {
            watchMemory()
            let source = source
            let before = Self.footprintMB()
            let t0 = ContinuousClock.now
            loading = Task.detached(priority: priority) { await Self.make(source) }   // an ask awaiting a warm's load raises it
            let e = await loading!.value
            let ms = (ContinuousClock.now - t0) / .milliseconds(1)
            loading = nil
            if let e {
                engine = e
                stats.loads += 1; stats.loadMs = ms; stats.footprintBeforeMB = before; stats.footprintAfterMB = Self.footprintMB()
                LuminaLog.app.notice("ask match: models loaded in \(Int(ms), privacy: .public) ms (\(e.name, privacy: .public))")
            } else {
                noModel = true
            }
            return e
        }
        // A second caller while the first loads gets the load's own result: on resuming it may run before the first caller
        // has stored `engine` (the actor is reentrant), and reading `engine` then gave nil, so the first ask after launch
        // said "image match not answering" (Release 1896, 2026-12-03).
        guard let l = loading else { return engine }
        let e = await l.value
        return engine ?? e
    }

    /// Where the two models are: the app's bundle. The probe (a SwiftPM tool with no bundle) names an app that has them,
    /// `LUMINA_ASK_MODELS=<…/Lumina.app>` (Tests/probe/scenarios/ask-latency.json); a Release build reads no such variable.
    static var modelBundle: Bundle {
        #if DEBUG || LUMINA_TOOLS
        if let p = ProcessInfo.processInfo.environment["LUMINA_ASK_MODELS"], !p.isEmpty, let b = Bundle(path: p) { return b }
        #endif
        return .main
    }

    private static func make(_ source: Source) async -> (any SetsAskEmbedder)? {
        switch source {
        case .coreML:
            do { return try SetsAskCoreML(bundle: modelBundle) } catch {
                LuminaLog.app.error("ask match: the models did not load: \(String(describing: error), privacy: .public)")
                return nil
            }
        case .server:
            #if DEBUG
            return await SetsAskSiglipServer.connect()
            #else
            return nil
            #endif
        }
    }

    /// Drops the models (memory pressure, or a test): the fill running stops at its next chunk, and nothing loads them
    /// again for `cool`. The index stays.
    func unload(cool: Bool = true) {
        guard engine != nil || loading != nil else { return }
        engine = nil
        loading = nil
        textWarm = false
        turn += 1
        if cool { coolUntil = .now + Self.cool }
        stats.unloads += 1
        LuminaLog.app.notice("ask match: models unloaded")
    }

    private func watchMemory() {
        guard pressure == nil else { return }
        let src = DispatchSource.makeMemoryPressureSource(eventMask: [.warning, .critical], queue: .global(qos: .utility))
        src.setEventHandler { [weak self] in
            guard let self else { return }
            Task { await self.unload() }
        }
        src.resume()
        pressure = src
    }

    // MARK: The fill

    /// Embeds every photo of `items` not held yet, `chunk` at a time, at `.utility`, waiting while a live ask is in
    /// flight; `save` every 64 photos and at the end. One fill at a time: a new call takes over from the last.
    func fill(_ items: [SetsIngest.Preview], save: @escaping @Sendable () -> Void) {
        turn += 1
        noModel = false
        warm()
        guard items.contains(where: { vecs[$0] == nil }) else { return }
        lanes += 1
        let mine = turn
        Task.detached(priority: .utility) { [self] in await self.run(items, turn: mine, save: save) }
    }

    private enum Gate { case go, wait, stop }
    private func gate(_ t: Int) -> Gate {
        if t != turn || engine == nil { return .stop }
        if live > 0 { stats.waited += 1; return .wait }
        return .go
    }
    private func laneDone() { lanes -= 1 }
    private func failed() { noModel = true }
    /// What the fill has left to do, once the models are known: an index from another model is dropped first.
    private func todo(_ items: [SetsIngest.Preview], engine e: any SetsAskEmbedder) -> [SetsIngest.Preview] {
        if model != e.name { vecs = [:]; model = e.name; dim = e.dim }
        return items.filter { vecs[$0] == nil }
    }
    private func store(_ pairs: [(SetsIngest.Preview, [Float])], ms: Double) {
        for (p, v) in pairs where v.count == dim { vecs[p] = v }
        stats.photos += pairs.count; stats.photoMs += ms
    }

    nonisolated private func run(_ items: [SetsIngest.Preview], turn: Int, save: @escaping @Sendable () -> Void) async {
        defer { Task { await self.laneDone() } }
        guard let e = await engine() else { await failed(); return }
        let list = await todo(items, engine: e)
        var since = 0, at = 0
        while at < list.count {
            switch await gate(turn) {
            case .stop: if since > 0 { save() }; return
            case .wait: try? await Task.sleep(for: .milliseconds(15)); continue
            case .go: break
            }
            // Slowed by the thermal state or Low Power Mode (RAW 9 §4): the fill keeps going, a little apart.
            if LookDecoderProbe.slowed { try? await Task.sleep(for: .milliseconds(100)) }
            let chunk = list[at..<min(at + Self.chunk, list.count)]; at += chunk.count
            var ps: [SetsIngest.Preview] = [], jpegs: [Data] = []
            for p in chunk where !ingest.isGone(p.rel) {
                guard let j = try? ingest.preview(p) else { continue }
                ps.append(p); jpegs.append(j)
            }
            guard !jpegs.isEmpty else { continue }
            let t0 = ContinuousClock.now
            guard let embs = await e.embed(jpegs: jpegs) else { await failed(); if since > 0 { save() }; return }
            let ms = (ContinuousClock.now - t0) / .milliseconds(1)
            var pairs: [(SetsIngest.Preview, [Float])] = []
            for (p, v) in zip(ps, embs) { if let v { pairs.append((p, v)) } }
            await store(pairs, ms: ms)
            since += pairs.count
            if since >= 64 { since = 0; save() }
        }
        if since > 0 { save() }
    }

    // MARK: A live ask

    /// An ask is in flight (or waiting): the fill holds at its next chunk until `leave`. `scores` does both; the tests use them.
    // MARK: The warm-up

    /// Readies the models for the first ask of a shoot, at `.utility`, once the shoot is open and nothing is asked: loads
    /// them (a cold load on the Neural Engine took over 8 s, live-loop 47cd9865, and the first ask after a launch sat on
    /// "looking for …" through it) and runs the text model once. Called with every fill (the page asks for one when a shoot
    /// opens), so a shoot whose index is whole, which starts no fill, still warms. Once per load; never within `cool` of
    /// memory pressure; an ask that arrives meanwhile waits on the same load, raised to its own priority.
    func warm(after: Duration = .milliseconds(600)) {
        guard !warming, !textWarm || engine == nil, !noModel else { return }
        if let c = coolUntil, c > .now { return }
        warming = true
        Task.detached(priority: .utility) { [self] in
            try? await Task.sleep(for: after)   // the read's first frames go first
            await self.runWarm()
        }
    }

    private func runWarm() async {
        defer { warming = false }
        let t0 = ContinuousClock.now
        guard let e = await engine(priority: .utility) else { return }
        if !textWarm, live == 0 {
            textWarm = true
            _ = await e.embed(texts: ["a photo"])
        }
        stats.warms += 1; stats.warmMs = (ContinuousClock.now - t0) / .milliseconds(1)
        LuminaLog.app.notice("ask match: warm in \(Int(self.stats.warmMs), privacy: .public) ms")
    }

    func enter() { live += 1 }
    func leave() { live -= 1 }

    /// The probability per photo that it shows `texts` (the max over them); nil when the models can't be loaded or
    /// nothing of `items` is indexed. Runs before the fill: the fill waits at its next chunk while this is in flight.
    func scores(_ texts: [String], _ items: [SetsIngest.Preview]) async -> [SetsIngest.Preview: Double]? {
        let qs = texts.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty && $0.count <= 400 }.prefix(8)
        guard !qs.isEmpty else { return nil }
        enter()
        defer { leave() }
        guard let e = await engine() else { return nil }
        let held: [(SetsIngest.Preview, [Float])] = items.compactMap { p in vecs[p].map { (p, $0) } }
        guard !held.isEmpty else { return nil }
        let t0 = ContinuousClock.now
        guard let ts = await e.embed(texts: Array(qs)) else { return nil }
        textWarm = true
        stats.queries += qs.count; stats.queryMs += (ContinuousClock.now - t0) / .milliseconds(1)
        let n = vDSP_Length(dim)
        var out: [SetsIngest.Preview: Double] = [:]
        for (p, v) in held {
            var best = -Double.infinity
            for t in ts where t.count == v.count {
                var dot: Float = 0
                vDSP_dotpr(v, 1, t, 1, &dot, n)
                best = max(best, 1 / (1 + exp(-(e.scale * Double(dot) + e.bias))))
            }
            if best.isFinite { out[p] = best }
        }
        return out
    }

    // MARK: Pictures that are not the shoot's photos (Skim's layers)

    /// SigLIP's vector for each picture (a JPEG), nil for one that doesn't decode; nil as a whole without the models.
    /// Nothing is kept here: the caller holds what it wants again (SkimLayerNames).
    /// `priority`: what a first call loads the models at (Skim's clip reading works at `.utility`).
    func vectors(jpegs: [Data], priority: TaskPriority = .userInitiated) async -> [[Float]?]? {
        guard !jpegs.isEmpty else { return [] }
        enter()
        defer { leave() }
        guard let e = await engine(priority: priority) else { return nil }
        return await e.embed(jpegs: jpegs)
    }

    /// Whether this build can match at all, said without loading anything: the models are in the bundle (Debug: or the
    /// research server is the source) and no load of them has failed.
    var present: Bool {
        if noModel { return false }
        if source == .server { return true }
        let b = Self.modelBundle
        return SetsAskCoreML.bundled("SiglipImage", in: b) != nil && SetsAskCoreML.bundled("SiglipText", in: b) != nil
    }
    var slowed: Bool { LookDecoderProbe.slowed }

    /// The vector of each phrase with the model's scale and bias (a match is sigmoid(scale · cos + bias)), or nil.
    func vectors(texts: [String]) async -> (vectors: [[Float]], scale: Double, bias: Double)? {
        guard !texts.isEmpty else { return nil }
        enter()
        defer { leave() }
        guard let e = await engine(), let v = await e.embed(texts: texts), v.count == texts.count else { return nil }
        return (v, e.scale, e.bias)
    }

    // MARK: Helpers

    // Half floats through vImage, not Swift's Float16: Float16 has no x86_64 slice, and Release is built universal (ship, 2026-12-03).
    static func halves(_ v: [Float]) -> Data {
        guard !v.isEmpty else { return Data() }
        var h = [UInt16](repeating: 0, count: v.count)
        v.withUnsafeBufferPointer { src in h.withUnsafeMutableBufferPointer { dst in
            var a = vImage_Buffer(data: UnsafeMutableRawPointer(mutating: src.baseAddress!), height: 1, width: vImagePixelCount(v.count), rowBytes: v.count * 4)
            var b = vImage_Buffer(data: dst.baseAddress!, height: 1, width: vImagePixelCount(v.count), rowBytes: v.count * 2)
            _ = vImageConvert_PlanarFtoPlanar16F(&a, &b, vImage_Flags(kvImageNoFlags))
        } }
        return h.withUnsafeBytes { Data($0) }
    }

    static func floats(_ d: Data) -> [Float] {
        let n = d.count / 2
        guard n > 0 else { return [] }
        var h = [UInt16](repeating: 0, count: n)
        _ = h.withUnsafeMutableBytes { d.copyBytes(to: $0, count: n * 2) }   // aligned, whatever the Data's own storage is
        return halfFloats(h)
    }

    static func halfFloats(_ h: [UInt16]) -> [Float] {
        guard !h.isEmpty else { return [] }
        var out = [Float](repeating: 0, count: h.count)
        h.withUnsafeBufferPointer { src in out.withUnsafeMutableBufferPointer { dst in
            var a = vImage_Buffer(data: UnsafeMutableRawPointer(mutating: src.baseAddress!), height: 1, width: vImagePixelCount(h.count), rowBytes: h.count * 2)
            var b = vImage_Buffer(data: dst.baseAddress!, height: 1, width: vImagePixelCount(h.count), rowBytes: h.count * 4)
            _ = vImageConvert_Planar16FtoPlanarF(&a, &b, vImage_Flags(kvImageNoFlags))
        } }
        return out
    }

    /// The process's physical footprint in MB (what Activity Monitor calls Memory).
    nonisolated static func footprintMB() -> Double {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
        let kr = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
        }
        return kr == KERN_SUCCESS ? Double(info.phys_footprint) / 1_048_576 : 0
    }
}

/// What turns previews and phrases into SigLIP 2's vectors: the bundled Core ML models, or (Debug) the research server.
nonisolated protocol SetsAskEmbedder: Sendable {
    /// Names the model for the index: vectors from another are not mixed with this one's.
    var name: String { get }
    var dim: Int { get }
    /// The model's logit scale (exp) and bias: a match is sigmoid(scale · cos + bias).
    var scale: Double { get }
    var bias: Double { get }
    /// One L2-normalised vector per JPEG, nil for one that doesn't decode; nil as a whole when the model answers nothing.
    func embed(jpegs: [Data]) async -> [[Float]?]?
    /// One L2-normalised vector per phrase (the prompt form added), or nil when the model answers nothing.
    func embed(texts: [String]) async -> [[Float]]?
}

/// SigLIP 2 base as the two Core ML models in the bundle (`SiglipImage.mlmodelc`, `SiglipText.mlmodelc`, fp16, compiled
/// into the app by Scripts/embed_ask_models.sh from ~/LuminaEvidence/vision-router/ship, which siglip_ship.py makes)
/// and its tokenizer's tables (`siglip-tokenizer.bin`). Scale, bias, the prompt form and the index's name are the
/// models' own metadata (`lumina.*` keys, written at conversion). Both models run on the Neural Engine with the CPU as
/// fallback (`.cpuAndNeuralEngine`: the setting the kept sets were measured with). The image is resized as the model's
/// processor does, with PIL's bilinear filter: Core Graphics' own resize gives other pixels and other vectors (cos 0.93–0.98).
nonisolated final class SetsAskCoreML: SetsAskEmbedder, @unchecked Sendable {   // MLModel predictions are thread-safe; the rest is immutable
    let image: MLModel
    let text: MLModel
    let tokenizer: SetsAskTokenizer
    let name: String
    let dim = 768
    let scale: Double
    let bias: Double
    /// The server's prompt form around a phrase ("this is a photo of {}."), from the text model's metadata.
    let prompt: String
    /// The model's input edge.
    static let side = 224

    struct Failure: Error, CustomStringConvertible { let description: String }

    /// The models in the bundle, or nil when a build ships none (the page then says no image match is running).
    static func bundled(_ name: String, in bundle: Bundle) -> URL? { bundle.url(forResource: name, withExtension: "mlmodelc") }

    init(bundle: Bundle = .main) throws {
        guard let img = Self.bundled("SiglipImage", in: bundle), let txt = Self.bundled("SiglipText", in: bundle),
              let tok = bundle.url(forResource: "siglip-tokenizer", withExtension: "bin") else { throw Failure(description: "no ask models in this build") }
        let cfg = MLModelConfiguration()
        cfg.computeUnits = .cpuAndNeuralEngine
        image = try MLModel(contentsOf: img, configuration: cfg)
        text = try MLModel(contentsOf: txt, configuration: cfg)
        tokenizer = try SetsAskTokenizer(contentsOf: tok)
        let meta = (text.modelDescription.metadata[.creatorDefinedKey] as? [String: String]) ?? [:]
        guard let s = meta["lumina.scale"].flatMap(Double.init), let b = meta["lumina.bias"].flatMap(Double.init), s > 0, s.isFinite, b.isFinite,
              let index = meta["lumina.index"], !index.isEmpty else { throw Failure(description: "the text model carries no scale and bias") }
        scale = s; bias = b; name = index
        prompt = meta["lumina.prompt"] ?? "this is a photo of {}."
        guard text.modelDescription.inputDescriptionsByName["input_ids"] != nil, image.modelDescription.inputDescriptionsByName["image"] != nil else {
            throw Failure(description: "the models' inputs are not the ones expected")
        }
    }

    func embed(jpegs: [Data]) async -> [[Float]?]? {
        var out: [[Float]?] = []
        out.reserveCapacity(jpegs.count)
        for j in jpegs {
            guard let pb = Self.pixels(jpeg: j) else { out.append(nil); continue }
            guard let v = try? Self.vector(Self.predict(image, MLDictionaryFeatureProvider(dictionary: ["image": MLFeatureValue(pixelBuffer: pb)]))) else { return nil }
            out.append(v)
        }
        return out
    }

    func embed(texts: [String]) async -> [[Float]]? {
        var out: [[Float]] = []
        for t in texts {
            let ids = tokenizer.ids(prompt.replacingOccurrences(of: "{}", with: t))
            guard let a = try? MLMultiArray(shape: [1, NSNumber(value: ids.count)], dataType: .int32) else { return nil }
            a.withUnsafeMutableBytes { raw, _ in
                let p = raw.baseAddress!.assumingMemoryBound(to: Int32.self)
                for (i, v) in ids.enumerated() { p[i] = v }
            }
            guard let v = try? Self.vector(Self.predict(text, MLDictionaryFeatureProvider(dictionary: ["input_ids": MLFeatureValue(multiArray: a)]))) else { return nil }
            out.append(v)
        }
        return out
    }

    /// One synchronous prediction (in an async context Swift would pick Core ML's async overload; this runs on the caller's thread).
    private static func predict(_ m: MLModel, _ input: MLFeatureProvider) throws -> MLFeatureProvider { try m.prediction(from: input) }

    /// The model's `embedding` as floats, normalised (the model already is; the ANE's fp16 leaves it at 0.999…).
    private static func vector(_ r: MLFeatureProvider) -> [Float]? {
        guard let a = r.featureValue(for: "embedding")?.multiArrayValue, a.count > 0 else { return nil }
        var v = [Float](repeating: 0, count: a.count)
        switch a.dataType {
        case .float32: a.withUnsafeBufferPointer(ofType: Float.self) { p in for i in 0..<v.count { v[i] = p[i] } }
        case .float16: v = SetsAskMatch.halfFloats(Array(UnsafeBufferPointer(start: a.dataPointer.assumingMemoryBound(to: UInt16.self), count: v.count)))   // contiguous, as the other cases read it
        case .double: a.withUnsafeBufferPointer(ofType: Double.self) { p in for i in 0..<v.count { v[i] = Float(p[i]) } }
        default: for i in 0..<v.count { v[i] = a[i].floatValue }
        }
        var ss: Float = 0
        vDSP_svesq(v, 1, &ss, vDSP_Length(v.count))
        guard ss > 0, ss.isFinite else { return nil }
        var k = 1 / ss.squareRoot()
        vDSP_vsmul(v, 1, &k, &v, 1, vDSP_Length(v.count))
        return v
    }

    // MARK: The picture the model takes

    /// The embedded preview decoded at `SetsAskMatch.pixels` on its long edge (upright, as the camera held it), then resized
    /// to 224 × 224 with PIL's bilinear filter (a triangle filter whose support grows with the reduction, the way the model's
    /// processor and the research server resize), as a BGRA pixel buffer for the model's RGB input.
    static func pixels(jpeg: Data) -> CVPixelBuffer? {
        guard let src = CGImageSourceCreateWithData(jpeg as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                     kCGImageSourceThumbnailMaxPixelSize: SetsAskMatch.pixels]
        guard let img = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else { return nil }
        return resize(img)
    }

    /// PIL's `resize((224, 224), BILINEAR)`: a separable triangle filter, support = the scale, weights normalised, each pass
    /// rounded to 8 bits as PIL does (horizontal first). Alpha is dropped. Matches the processor's pixels to the byte.
    static func resize(_ img: CGImage) -> CVPixelBuffer? {
        let W = img.width, H = img.height, S = side
        guard W > 0, H > 0, let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W * 4,
                                                 space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        ctx.draw(img, in: CGRect(x: 0, y: 0, width: W, height: H))
        guard let data = ctx.data else { return nil }
        let sp = data.assumingMemoryBound(to: UInt8.self), srcRow = ctx.bytesPerRow
        func weights(_ inSize: Int, _ outSize: Int) -> [(Int, [Float])] {
            let scale = Float(inSize) / Float(outSize), fs = max(scale, 1), support = fs, ss = 1 / fs
            return (0..<outSize).map { xx in
                let center = (Float(xx) + 0.5) * scale
                let xmin = max(0, Int(center - support + 0.5)), xmax = min(inSize, Int(center + support + 0.5))
                var w = (xmin..<xmax).map { x -> Float in let v = abs((Float(x) - center + 0.5) * ss); return v < 1 ? 1 - v : 0 }
                let sum = w.reduce(0, +); if sum > 0 { w = w.map { $0 / sum } }
                return (xmin, w)
            }
        }
        let wx = weights(W, S), wy = weights(H, S)
        var tmp = [UInt8](repeating: 0, count: S * H * 3)
        tmp.withUnsafeMutableBufferPointer { tp in
            for y in 0..<H {
                let row = sp + y * srcRow
                for (xx, (x0, w)) in wx.enumerated() {
                    var r: Float = 0, g: Float = 0, b: Float = 0
                    var px = row + x0 * 4
                    for wv in w { r += wv * Float(px[0]); g += wv * Float(px[1]); b += wv * Float(px[2]); px += 4 }
                    let o = (y * S + xx) * 3
                    tp[o] = UInt8(max(0, min(255, (r + 0.5).rounded(.down))))
                    tp[o + 1] = UInt8(max(0, min(255, (g + 0.5).rounded(.down))))
                    tp[o + 2] = UInt8(max(0, min(255, (b + 0.5).rounded(.down))))
                }
            }
        }
        var pb: CVPixelBuffer?
        CVPixelBufferCreate(nil, S, S, kCVPixelFormatType_32BGRA, [kCVPixelBufferCGImageCompatibilityKey: true, kCVPixelBufferCGBitmapContextCompatibilityKey: true] as CFDictionary, &pb)
        guard let p = pb else { return nil }
        CVPixelBufferLockBaseAddress(p, []); defer { CVPixelBufferUnlockBaseAddress(p, []) }
        guard let base = CVPixelBufferGetBaseAddress(p) else { return nil }
        let dp = base.assumingMemoryBound(to: UInt8.self), dstRow = CVPixelBufferGetBytesPerRow(p)
        tmp.withUnsafeBufferPointer { tp in
            for (yy, (y0, w)) in wy.enumerated() {
                for x in 0..<S {
                    var r: Float = 0, g: Float = 0, b: Float = 0
                    for (i, wv) in w.enumerated() { let o = ((y0 + i) * S + x) * 3; r += wv * Float(tp[o]); g += wv * Float(tp[o + 1]); b += wv * Float(tp[o + 2]) }
                    let o = yy * dstRow + x * 4
                    dp[o] = UInt8(max(0, min(255, (b + 0.5).rounded(.down))))
                    dp[o + 1] = UInt8(max(0, min(255, (g + 0.5).rounded(.down))))
                    dp[o + 2] = UInt8(max(0, min(255, (r + 0.5).rounded(.down))))
                    dp[o + 3] = 255
                }
            }
        }
        return p
    }
}

/// Skim's clip search reads its frames and words with the same models (SkimSee).
extension SetsAskMatch: SkimSeeReader {}
