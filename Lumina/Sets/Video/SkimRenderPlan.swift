import Foundation

/// What the Reel asks to render (`lumina.video.render`, `SkimRender`): the shots in order (a clip in the opened folder,
/// where it starts and how long it plays, the look it is drawn through as a colour cube, the look inside its followed
/// shape as a second cube with the track that is the shape, and the Remove patch over it), the clip sound's and the
/// music's volume over the reel, and where the music starts. Read and checked here, Foundation only (tested on Linux);
/// the page has already worked out every number, so nothing here decides how the reel looks or sounds.
nonisolated enum SkimRenderPlan {
    static let maxShots = 2000
    static let maxCubes = 64
    static let maxRamps = 20_000
    /// The shortest shot rendered (a tenth of a second); the longest reel, four hours.
    static let shortest = 0.1
    static let longest = 4 * 3600.0

    struct Shot: Equatable, Sendable {
        var path: String
        var from: Double
        var length: Double
        /// Index into `cubes`, or nil: the clip as it is.
        var cube: Int?
        /// Inside the shape (2026-12-02): the cube of the look inside the followed shape, and the Mac's track whose
        /// outlines are the shape, frame by frame (`skimTrack`; the bridge turns the id into its samples). Both or neither.
        var inside: Int?
        var matte: String?
        /// The shape's edge as the page set it (`SkimFollow.edge`): grown and softened, fractions of the long edge.
        var grow = 0.0
        var soft = 0.0
        /// Healing: the Remove patch over this clip (`skimRemove`'s `<clip> patch.mov`, alpha), by its path; the bridge
        /// takes only one inside a folder Skim may read.
        var patch: String?
        /// Steady (2026-12-04): the shot drawn along a calm camera path (`VideoSteady`), `calm` or `locked`; nil is off.
        var steady: String?
        /// Speed (2026-12-08): clip seconds for each second of the reel (0.4 is slow motion); 1 is as shot. `length` is
        /// the shot's time on the reel, so `length × speed` of the clip plays, from `from`.
        var speed = 1.0
    }

    /// The slowest and fastest a shot plays (the cut statement's own limits).
    static let speeds = 0.1...10.0

    /// The feather of the inside look's edge, a fraction of the long edge (the page's LK_LOC.feather): wider than a
    /// matte's, so a grade fades at the shape instead of cutting.
    static let insideFeather = 0.012
    /// The long edge the mask is rasterised at: a feathered edge needs no more, and it is scaled to the frame.
    static let maskEdge = 960

    /// The mask's size for a frame `width × height`: the frame's aspect, at most `maskEdge` on the long edge, even.
    static func maskSize(width: Int, height: Int) -> (width: Int, height: Int) {
        guard width > 0, height > 0 else { return (2, 2) }
        let s = min(1, Double(maskEdge) / Double(max(width, height)))
        func even(_ v: Double) -> Int { max(2, Int((v / 2).rounded()) * 2) }
        return (even(Double(width) * s), even(Double(height) * s))
    }

    /// The followed frame a reel frame at clip time `t` takes its mask from: the nearest one (`SkimFollow.around`); nil
    /// when there is none, or the shape is not in it (an empty outline), so that frame has no inside.
    static func matteAt(_ t: Double, in s: [SkimFollow.Sample]) -> Int? {
        guard let a = SkimFollow.around(t, in: s) else { return nil }
        let i = a.before == a.after ? a.before : a.weight < 0.5 ? a.before : a.after
        return s[i].outline.isEmpty ? nil : i
    }

    /// A colour cube: `size`³ RGB triples, red fastest, values 0…1 (the page's lkCube without its text).
    struct Cube: Equatable, Sendable {
        var size: Int
        var data: [Float]
    }

    /// A volume at a time on the reel; between two the volume moves in a straight line.
    struct Key: Equatable, Sendable {
        var t: Double
        var v: Float
    }

    struct Plan: Equatable, Sendable {
        var name: String
        var shots: [Shot]
        var cubes: [Cube]
        var clipGain: [Key]
        var musicGain: [Key]
        var musicFrom: Double
        var length: Double { shots.reduce(0) { $0 + $1.length } }
    }

    static func num(_ v: Any?) -> Double? { (v as? NSNumber).map(\.doubleValue).flatMap { $0.isFinite ? $0 : nil } }

    static func cube(_ v: Any?) -> Cube? {
        guard let o = v as? [String: Any], let n = num(o["n"]).map({ Int($0) }), (2...65).contains(n),
              let d = o["d"] as? [Any], d.count == n * n * n * 3 else { return nil }
        var out = [Float](); out.reserveCapacity(d.count)
        for x in d { guard let f = num(x) else { return nil }; out.append(Float(max(0, min(1, f)))) }
        return Cube(size: n, data: out)
    }

    /// Keys sorted by time, inside the reel, volumes 0…2; nil when they are not keys.
    static func keys(_ v: Any?, length: Double) -> [Key]? {
        guard let a = v as? [Any] else { return v == nil ? [] : nil }
        guard a.count <= maxRamps else { return nil }
        var out = [Key]()
        for x in a {
            guard let o = x as? [String: Any], let t = num(o["t"]), let g = num(o["v"]) else { return nil }
            out.append(Key(t: max(0, min(length, t)), v: Float(max(0, min(2, g)))))
        }
        return out.sorted { $0.t < $1.t }
    }

    /// "<name> reel.mov": the page's name for the reel, made safe for a file name.
    static func fileName(_ v: Any?) -> String {
        let raw = (v as? String) ?? ""
        let clean = raw.unicodeScalars.map { CharacterSet(charactersIn: "/:\\").contains($0) || $0.value < 32 ? " " : String($0) }.joined()
            .split(separator: " ").joined(separator: " ").trimmingCharacters(in: CharacterSet(charactersIn: ". "))
        let stem = String((clean.isEmpty ? "Lumina" : clean).prefix(80))
        return stem + " reel.mov"
    }

    static func plan(_ body: [String: Any]) -> Plan? {
        guard let s = body["shots"] as? [Any], !s.isEmpty, s.count <= maxShots else { return nil }
        let cubes: [Cube]
        if let c = body["cubes"] as? [Any] { guard c.count <= maxCubes else { return nil }; let p = c.compactMap(cube); guard p.count == c.count else { return nil }; cubes = p } else { cubes = [] }
        var shots = [Shot]()
        for x in s {
            guard let o = x as? [String: Any], let path = o["path"] as? String, !path.isEmpty, path.utf8.count <= 4096,
                  let a = num(o["a"]), a >= 0, let len = num(o["len"]), len >= shortest else { return nil }
            var k: Int?
            if let c = num(o["cube"]) { let i = Int(c); guard i >= 0, i < cubes.count else { return nil }; k = i }
            var inside: Int?, matte: String?
            if o["inside"] != nil || o["matte"] != nil {
                guard let c = num(o["inside"]), let m = SkimFollow.trackID(o["matte"]) else { return nil }
                let i = Int(c); guard i >= 0, i < cubes.count else { return nil }; inside = i; matte = m
            }
            let e = SkimFollow.edge(grow: o["grow"], soft: o["soft"])
            var patch: String?
            if o["patch"] != nil { guard let pp = o["patch"] as? String, !pp.isEmpty, pp.utf8.count <= 4096, pp.lowercased().hasSuffix(".mov") else { return nil }; patch = pp }
            var steady: String?
            if let st = o["steady"] { guard let v = st as? String, v == "calm" || v == "locked" || v == "off" else { return nil }; steady = v == "off" ? nil : v }
            var speed = 1.0
            if o["speed"] != nil { guard let v = num(o["speed"]), speeds.contains(v) else { return nil }; speed = v }
            shots.append(Shot(path: path, from: a, length: len, cube: k, inside: inside, matte: matte, grow: e.grow, soft: e.soft, patch: patch, steady: steady, speed: speed))
        }
        let total = shots.reduce(0) { $0 + $1.length }
        guard total <= longest, let cg = keys(body["clipGain"], length: total), let mg = keys(body["musicGain"], length: total) else { return nil }
        return Plan(name: fileName(body["name"]), shots: shots, cubes: cubes, clipGain: cg, musicGain: mg, musicFrom: max(0, num(body["musicFrom"]) ?? 0))
    }

    /// The frame length for frames a second `fps` as (value, timescale): the NTSC rates exact, others whole.
    static func frameLength(_ fps: Double) -> (Int64, Int32) {
        for (r, d) in [(23.976, 24000), (29.97, 30000), (59.94, 60000), (47.952, 48000), (119.88, 120000)] where abs(fps - r) < 0.02 { return (1001, Int32(d)) }
        return (1, Int32(max(1, min(240, fps.rounded()))))
    }

    /// The rate a shot asks the reel for: its own, or, slowed, the frames of its own it shows each second when those are
    /// still a film's worth (59.94 at 0.4 is 23.976: every frame once). Slowed further it asks for its own.
    static func playedRate(fps: Double, speed: Double) -> Double {
        speed < 1 && fps * speed >= 23.9 ? fps * speed : fps
    }

    /// The rate the reel plays at: the one most of its time was shot at.
    static func rate(_ shots: [(fps: Double, length: Double)]) -> Double {
        var by = [Int: (fps: Double, t: Double)]()
        for s in shots where s.fps > 0 { let k = Int((s.fps * 100).rounded()); by[k, default: (s.fps, 0)].t += s.length }
        return by.values.max { $0.t < $1.t }?.fps ?? 30
    }

    /// The reel's picture size: the largest upright clip, even numbers.
    static func size(_ sizes: [(w: Double, h: Double)]) -> (w: Int, h: Int) {
        let land = sizes.filter { $0.w >= $0.h }, pool = land.isEmpty ? sizes : land
        guard let m = pool.max(by: { $0.w * $0.h < $1.w * $1.h }) else { return (1920, 1080) }
        let e = { (v: Double) in max(2, Int((v / 2).rounded()) * 2) }
        return (e(m.w), e(m.h))
    }

    /// Where a clip of size `w × h` sits in a frame of `W × H`: scaled to fit, centred.
    static func fit(w: Double, h: Double, W: Double, H: Double) -> (scale: Double, x: Double, y: Double) {
        guard w > 0, h > 0 else { return (1, 0, 0) }
        let k = min(W / w, H / h)
        return (k, (W - w * k) / 2, (H - h * k) / 2)
    }
}
