import XCTest
@testable import Lumina

/// The proxies' cache (`VideoProxyCache`): under its byte cap the least recently used proxy goes first, a pinned one
/// never; a partial is never read as a proxy; only names it made are touched. Foundation only.
final class VideoProxyCacheTests: XCTestCase {
    private var dir: URL!
    override func setUpWithError() throws { dir = FileManager.default.temporaryDirectory.appendingPathComponent("proxy-cache-\(UUID().uuidString)", isDirectory: true) }
    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: dir) }

    private func put(_ c: VideoProxyCache, _ key: String, _ bytes: Int, used: Date) throws {
        let p = try c.begin(key, expect: Int64(bytes))
        try Data(count: bytes).write(to: p)
        XCTAssertNil(c.get(key), "a partial is not a proxy")
        let u = try c.finish(key)
        try FileManager.default.setAttributes([.modificationDate: used], ofItemAtPath: u.path)
    }

    func testTheLeastRecentlyUsedGoesFirstAndAPinnedOneNever() throws {
        let c = VideoProxyCache(dir: dir, cap: 3000)
        let k = (0..<4).map { VideoProxyCache.key(rel: "CLIP/C000\($0).MP4", size: 100, modified: 1) }
        XCTAssertEqual(Set(k).count, 4)
        try put(c, k[0], 1000, used: Date(timeIntervalSince1970: 100))
        try put(c, k[1], 1000, used: Date(timeIntervalSince1970: 300))
        try put(c, k[2], 1000, used: Date(timeIntervalSince1970: 200))
        XCTAssertEqual(c.total, 3000)
        XCTAssertNotNil(c.get(k[0]), "using one makes it the newest")
        // a fourth needs room: k[2] (used at 200) is now the oldest
        try put(c, k[3], 1000, used: Date())
        XCTAssertEqual(Set(c.entries().map(\.key)), [k[0], k[1], k[3]])
        // pinned: k[0] stays even when it is the oldest
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: 1)], ofItemAtPath: c.url(k[0]).path)
        c.trim(room: 1000, pinned: [k[0]])
        XCTAssertTrue(c.entries().contains { $0.key == k[0] })
        XCTAssertLessThanOrEqual(c.total + 1000, 3000)
    }

    func testOnlyItsOwnNamesAreTouched() throws {
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let other = dir.appendingPathComponent("notes.mov")
        try Data(count: 5000).write(to: other)
        let c = VideoProxyCache(dir: dir, cap: 10)
        c.trim()
        XCTAssertTrue(FileManager.default.fileExists(atPath: other.path), "not a name the cache makes")
        XCTAssertNil(c.get("../notes"))
        XCTAssertNotEqual(VideoProxyCache.key(rel: "a", size: 1, modified: 1), VideoProxyCache.key(rel: "a", size: 1, modified: 2), "a changed clip is a new proxy")
    }

    func testTheProxyIsTheClipsAspectAtMostItsSize() {
        XCTAssertTrue(VideoProxyMakerSize.check())
    }
}

/// `VideoProxyMaker.size` lives with the AVFoundation code; its rule is checked here through a mirror of the same maths.
enum VideoProxyMakerSize {
    static func check() -> Bool {
        let a = VideoProxyMaker.size(width: 3840, height: 2160), b = VideoProxyMaker.size(width: 1080, height: 1920), c = VideoProxyMaker.size(width: 640, height: 360)
        return a == (960, 540) && b == (540, 960) && c == (640, 360)
    }
}
