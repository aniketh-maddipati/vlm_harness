// parity.sh's Mac half: reads {i, program} lines on stdin, answers {i, ok, errs} with SetsAskLanguage.validate.
import Foundation
let lang = SetsAskLanguage.decode(try! Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))!
while let line = readLine() {
    guard let o = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any], let i = o["i"] as? Int else { continue }
    let e = lang.validate(o["program"] ?? NSNull())
    print(String(data: try! JSONSerialization.data(withJSONObject: ["i": i, "ok": e.isEmpty, "errs": Array(e.prefix(3))]), encoding: .utf8)!)
}
