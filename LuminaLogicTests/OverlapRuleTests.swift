import XCTest
@testable import Lumina

/// Which files on the phone, in Photos and in folders are one shot (`OverlapRule`).
final class OverlapRuleTests: XCTestCase {
    private typealias R = OverlapRule
    private let t0 = 1_796_000_000.0
    private func shot(_ name: String, _ place: OverlapRule.Place = .phone, at: Double? = 0, zoned: Bool = true, bytes: Int64 = 100, camera: String = "iPhone 15 Pro", pixels: Int = 0, print: String? = nil) -> OverlapRule.Shot {
        .init(id: "\(place.rawValue)/\(name)", place: place, name: name, bytes: bytes, at: at.map { t0 + $0 }, zoned: zoned, camera: camera, pixels: pixels, print: print)
    }

    func testStemsDropWhatCopyingAdds() {
        for n in ["IMG_1234.HEIC", "img_1234.jpeg", "IMG_1234 (1).HEIC", "IMG_1234(2).JPG", "IMG_1234-2.HEIC", "IMG_1234 2.HEIC", "IMG_1234 copy.HEIC", "IMG_1234 copy 2.HEIC", "IMG_E1234.HEIC"] {
            XCTAssertEqual(R.stem(n), "img_1234", n)
        }
        XCTAssertEqual(R.stem("beach-2.jpg"), "beach-2")
        XCTAssertEqual(R.stem("2026-11-28.jpg"), "2026-11-28")
        XCTAssertEqual(R.stem("IMG_12345.HEIC"), "img_12345")
        XCTAssertEqual(R.stem("Edited.jpg"), "edited")
    }

    func testTheSameNameAndSecondIsOneShotWhateverTheFormat() {
        XCTAssertEqual(R.compare(shot("IMG_1.HEIC"), shot("IMG_1.HEIC", .photos)), .same)
        XCTAssertEqual(R.compare(shot("IMG_1234.HEIC"), shot("IMG_1234 (1).jpeg", .folder, at: 0.6, bytes: 7)), .same)
        XCTAssertEqual(R.compare(shot("IMG_1234.HEIC", print: "a"), shot("IMG_1234.JPG", .photos, bytes: 7, print: "b")), .same, "other bytes, the same shot")
        XCTAssertEqual(R.compare(shot("IMG_1234.HEIC"), shot("IMG_1234.HEIC", .folder, at: 86_400 * 300)), .different, "the counter came round")
        XCTAssertEqual(R.compare(shot("IMG_1234.HEIC"), shot("IMG_1234.HEIC", .folder, camera: "iPhone 12")), .different, "someone else's phone")
        XCTAssertEqual(R.compare(shot("IMG_1234.HEIC"), shot("IMG_1234.MOV")), .different, "a photo and a clip")
    }

    func testALostTimeZoneIsWholeQuarterHours() {
        XCTAssertEqual(R.compare(shot("IMG_1234.HEIC"), shot("IMG_1234.HEIC", .folder, at: 5.5 * 3600, zoned: false)), .same)
        XCTAssertEqual(R.compare(shot("IMG_1234.HEIC"), shot("IMG_1234.HEIC", .folder, at: 5.5 * 3600)), .different, "both clocks are sure")
        XCTAssertEqual(R.compare(shot("IMG_1234.HEIC"), shot("IMG_1234.HEIC", .folder, at: 5.5 * 3600 + 40, zoned: false)), .different)
        XCTAssertEqual(R.compare(shot("IMG_1234.HEIC"), shot("IMG_1234.HEIC", .folder, at: 48 * 3600, zoned: false)), .different)
    }

    func testABurstIsNeverOneShotAndNothingIsRead() {
        // compressed ARWs of one burst: same second, same size, same camera
        XCTAssertEqual(R.compare(shot("DSC00001.ARW", .folder), shot("DSC00002.ARW", .folder)), .different)
        XCTAssertEqual(R.match((1 ... 30).map { shot(String(format: "DSC%05d.ARW", $0), .folder) }).groups.count, 30)
    }

    func testOnlyTheBytesSettleARenamedFile() {
        let a = shot("IMG_1234.HEIC"), b = shot("Sunset.heic", .folder)
        XCTAssertEqual(R.compare(a, b), .unclear)
        XCTAssertEqual(R.compare(shot("IMG_1234.HEIC", print: "x"), shot("Sunset.heic", .folder, print: "x")), .same)
        XCTAssertEqual(R.compare(shot("IMG_1234.HEIC", print: "x"), shot("Sunset.heic", .folder, print: "y")), .different)
        XCTAssertEqual(R.compare(a, shot("Sunset.heic", .folder, bytes: 99)), .different)
        XCTAssertEqual(R.compare(a, shot("IMG_1234.HEIC", .folder, at: nil)), .unclear, "no time in the copy")
        XCTAssertEqual(R.compare(shot("a.heic", at: nil, bytes: 0), shot("b.heic", at: nil, bytes: 0)), .different, "no size is no evidence")
    }

    func testOneGroupWithEveryPlaceAndTheBestOriginalFirst() {
        let list = [shot("IMG_1234.HEIC", bytes: 3000, pixels: 12), shot("IMG_1234.JPG", .photos, bytes: 900, pixels: 12), shot("IMG_1234.DNG", .folder, bytes: 9000, pixels: 48),
                    shot("IMG_1235.HEIC", at: 4), shot("Sunset.heic", .folder, at: 4)]
        let r = R.match(list)
        XCTAssertEqual(r.groups.count, 3)
        XCTAssertEqual(r.groups[r.of[0]].shots, [2, 0, 1], "RAW, HEIC, JPEG")
        XCTAssertEqual(r.ask.count, 1)
        XCTAssertEqual(r.groups[r.of[3]].maybe, [4])
        XCTAssertEqual(R.onMac(0, r, list), .here)
        XCTAssertEqual(R.onMac(3, r, list), .maybe)
    }

    func testWhatThePhoneStillHasForThisMac() {
        func state(_ mac: OverlapRule.Shot?) -> OverlapRule.OnMac {
            let l = [shot("IMG_1234.HEIC", bytes: 3000, pixels: 12)] + (mac.map { [$0] } ?? [])
            return R.onMac(0, R.match(l), l)
        }
        XCTAssertEqual(state(nil), .new)
        XCTAssertEqual(state(shot("IMG_1234.JPG", .photos, bytes: 900, pixels: 12)), .better)
        XCTAssertEqual(state(shot("IMG_1234.HEIC", .photos, bytes: 0, pixels: 12)), .here, "Photos may not know the size")
        XCTAssertEqual(state(shot("IMG_1234.HEIC", .folder, bytes: 900, pixels: 3)), .better)
        let clips = [shot("IMG_9.MOV", bytes: 1000), shot("IMG_9.MOV", .photos, bytes: 200)]
        XCTAssertEqual(R.onMac(0, R.match(clips), clips), .better)
    }

    func testEditedVersionStaysBehindItsOriginal() {
        let l = [shot("IMG_E1234.HEIC", bytes: 9000, pixels: 12), shot("IMG_1234.HEIC", bytes: 3000, pixels: 12)]
        XCTAssertEqual(R.match(l).groups[0].shots, [1, 0])
    }

    func testAWholePhoneIsMatchedQuickly() {
        var l: [OverlapRule.Shot] = []
        for i in 0 ..< 20_000 { l.append(shot(String(format: "IMG_%04d.HEIC", i % 10_000), at: Double(i) * 60, bytes: Int64(1000 + i))) }
        for i in stride(from: 0, to: 20_000, by: 2) { l.append(shot(String(format: "IMG_%04d.HEIC", i % 10_000), .photos, at: Double(i) * 60, bytes: Int64(1000 + i))) }
        let t = Date(), r = R.match(l)
        XCTAssertEqual(r.groups.count, 20_000)
        XCTAssertLessThan(Date().timeIntervalSince(t), 10)
    }
}
