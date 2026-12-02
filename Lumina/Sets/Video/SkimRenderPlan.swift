import Foundation

/// What the Reel asks to render (`lumina.video.render`, `SkimRender`): the shots in order (a clip in the opened folder,
/// where it starts and how long it plays, the look it is drawn through as a colour cube), the clip sound's and the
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
            shots.append(Shot(path: path, from: a, length: len, cube: k))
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
