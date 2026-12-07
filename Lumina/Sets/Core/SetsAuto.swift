import Foundation

/// Edit's Auto from the RAW itself (`lumina.auto`, bridge op `auto`).
///
/// The page's own Auto reads the camera's embedded JPEG. Lightroom's reads its render of the RAW,
/// and so does this: the photo is developed small (256 px, `LookPipeline.autoStats`), with no
/// look, and the rules' `auto` stage (`LookMath.autoLook`, fitted to the owner's finished edits
/// by `Tools/parity/auto_fit.py`) turns its stats into Exposure, Highlights, Shadows, Whites,
/// Blacks, Contrast and Vibrance. White balance is not set: it stays as shot. On the owner's
/// exports the Exposure it picks leaves a quarter less brightness spread than the preview's
/// (2026-12-07: ten shoots, leave one day out, ΔE2000 3.96 / 10.66 → 3.96 / 9.54; held-out shoot
/// 4.38 / 10.03 → 3.88 / 9.49).
///
/// One measure at a time, off the main thread, remembered per file (path, size, date) and rules.
/// Nil (not a RAW, the card is out, no `auto` stage) and the page keeps its estimate from the
/// preview. It reads the file only; nothing is written.
nonisolated final class SetsAuto: @unchecked Sendable {
    private let queue = DispatchQueue(label: "com.lumina.auto", qos: .userInitiated)
    private var pipe: LookPipeline?          // only on `queue`
    private var done: [String: [String: Double]] = [:]

    func look(_ url: URL, rules: LookRules) async -> [String: Double]? {
        await withCheckedContinuation { c in
            queue.async { c.resume(returning: self.measure(url, rules)) }
        }
    }

    private func measure(_ url: URL, _ rules: LookRules) -> [String: Double]? {
        guard LookPipeline.isRAW(url), let c = rules.stages["auto"]?.coefficients, !c.isEmpty else { return nil }
        let v = try? url.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey])
        let key = "\(url.path)|\(v?.fileSize ?? 0)|\(v?.contentModificationDate?.timeIntervalSince1970 ?? 0)|\(rules.profileSignature)|\(c.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value)" }.joined(separator: ","))"
        if let hit = done[key] { return hit }
        if pipe == nil || pipe?.rules != rules { pipe = try? LookPipeline(rules: rules, cacheIntermediates: false) }
        guard let pipe, let st = try? pipe.autoStats(raw: url), let look = LookMath.autoLook(st, rules) else { return nil }
        if done.count > 4096 { done.removeAll() }
        done[key] = look
        return look
    }
}
