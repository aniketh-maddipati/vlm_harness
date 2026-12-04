import Foundation

// Stand-ins for the app types SkimRender's files name but the mask lab never calls: SkimRenders picks a free name
// through SkimExport, the tracker's files read previews through SetsIngest.
nonisolated enum SkimExport {
    static func free(in dir: URL, name: String) -> URL? { dir.appendingPathComponent(name) }
    static func safeName(_ suggested: String, allowed: Set<String> = []) -> String? { suggested }
}
