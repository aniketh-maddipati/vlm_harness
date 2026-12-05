import AppKit
import AVFoundation
import CoreImage
import Metal
import MetalKit
import QuartzCore

/// The video canvas: a Metal view laid over the Skim page's viewer rect, the Edit canvas's pattern for video (Debug
/// builds, `skimCanvas`). Pixels only: it takes no input, draws nothing of its own and hides whenever the page says the
/// viewer isn't showing. Each display refresh asks `VideoEngine` for the picture (the proxy while scrubbing, the source
/// at rest and while playing, a photo while one is held), draws it through `look` at the canvas's size, fitted, and
/// presents. Full resolution only at rest and export: the picture is never rendered larger than the canvas.
@MainActor
final class VideoCanvasView: MTKView {
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
    override var acceptsFirstResponder: Bool { false }
    override var isOpaque: Bool { false }
}

@MainActor
final class VideoCanvasController: NSObject {
    let engine = VideoEngine()
    /// The look a shot is drawn through (the sliders' pipeline plugs in here); nil draws the picture as it is.
    var look: ((CIImage, VideoEngine.Segment?) -> CIImage)?

    struct Stats: Codable {
        var visible = false
        var canvas = [0, 0]
        var ticks = 0
        var renders = 0
        var renderMs: [Double] = []
        var fromProxy = 0
    }
    private(set) var stats = Stats()

    private let view: VideoCanvasView?
    private let queue: MTLCommandQueue?
    private let context: CIContext?
    private var link: CADisplayLink?
    private var placed: (rect: CGRect, dpr: CGFloat, vh: CGFloat?)?
    private var lastShown: (time: CMTime, proxy: Bool, image: ObjectIdentifier?, steady: Int)?
    private let space = CGColorSpace(name: CGColorSpace.displayP3) ?? CGColorSpaceCreateDeviceRGB()

    init(host: NSView?) {
        if let dev = MTLCreateSystemDefaultDevice(), let host {
            let v = VideoCanvasView(frame: .zero, device: dev)
            v.colorPixelFormat = .bgra8Unorm
            v.framebufferOnly = false
            v.isPaused = true
            v.enableSetNeedsDisplay = false
            v.autoResizeDrawable = false
            v.isHidden = true
            v.layer?.isOpaque = false
            (v.layer as? CAMetalLayer)?.maximumDrawableCount = 2
            v.autoresizingMask = [.maxXMargin, .minYMargin]
            host.addSubview(v)
            view = v
            queue = dev.makeCommandQueue()
            context = CIContext(mtlDevice: dev, options: [.cacheIntermediates: false, .workingFormat: CIFormat.RGBAh, .name: "video-canvas"])
        } else {
            view = nil; queue = nil; context = nil
        }
        super.init()
    }

    /// The page's viewer rect (CSS px, the viewport's top-left), whether it shows, the pixel ratio and the page's
    /// `innerHeight`: the Edit canvas's placement rules (`LookCanvasController.frame`).
    func layout(rect: CGRect, visible: Bool, dpr: CGFloat, viewportHeight: CGFloat?) {
        guard let view, let host = view.superview, LookCanvasController.layable(rect, dpr: dpr) else { hide(); return }
        let r = LookCanvasController.frame(for: rect, hostHeight: host.bounds.height, viewportHeight: viewportHeight)
        let px = CGSize(width: min(LookCanvasController.maxDrawableEdge, max(1, (rect.width * dpr).rounded())),
                        height: min(LookCanvasController.maxDrawableEdge, max(1, (rect.height * dpr).rounded())))
        view.frame = r
        view.drawableSize = px
        stats.canvas = [Int(px.width), Int(px.height)]
        engine.photoEdge = Int(max(px.width, px.height))
        let show = visible && rect.width >= 2 && rect.height >= 2
        view.isHidden = !show
        stats.visible = show
        placed = (rect, dpr, viewportHeight)
        lastShown = nil
        if show { startLink() } else { stopLink() }
    }

    func hide() { view?.isHidden = true; stats.visible = false; stopLink() }

    private func startLink() {
        guard link == nil, let view else { return }
        let l = view.displayLink(target: self, selector: #selector(tick(_:)))
        l.add(to: .main, forMode: .common)
        link = l
    }

    private func stopLink() { link?.invalidate(); link = nil }

    @objc private func tick(_ l: CADisplayLink) {
        stats.ticks += 1
        guard let f = engine.frame() else { return }
        // The same picture as last time: nothing to draw (a paused frame stays on the drawable).
        let id = ObjectIdentifier(f.image)
        if let s = lastShown, s.time == f.time, s.proxy == f.fromProxy, s.image == id, s.steady == engine.steadyGeneration { return }
        draw(f)
        lastShown = (f.time, f.fromProxy, id, engine.steadyGeneration)
    }

    private func draw(_ f: VideoEngine.Frame) {
        guard let view, let queue, let context, let drawable = (view.layer as? CAMetalLayer)?.nextDrawable(), let cb = queue.makeCommandBuffer() else { return }
        let t0 = CACurrentMediaTime()
        let w = view.drawableSize.width, h = view.drawableSize.height
        var img = look?(f.image, f.segment) ?? f.image
        let e = img.extent
        guard e.width > 0, e.height > 0 else { return }
        let s = min(w / e.width, h / e.height)
        img = img.transformed(by: CGAffineTransform(translationX: -e.minX, y: -e.minY).scaledBy(x: s, y: s))
        if let m = f.steady { img = VideoSteadyWarp.apply(img, VideoSteadyWarp.scaled(m, by: s)) }
        img = img.transformed(by: CGAffineTransform(translationX: ((w - e.width * s) / 2).rounded(), y: ((h - e.height * s) / 2).rounded()))
        let dest = CIRenderDestination(mtlTexture: drawable.texture, commandBuffer: cb)
        dest.colorSpace = space
        do {
            try context.startTask(toClear: dest)
            try context.startTask(toRender: img, from: CGRect(x: 0, y: 0, width: w, height: h), to: dest, at: .zero)
        } catch { return }
        cb.present(drawable)
        cb.commit()
        stats.renders += 1
        if f.fromProxy { stats.fromProxy += 1 }
        stats.renderMs.append((CACurrentMediaTime() - t0) * 1000)
        if stats.renderMs.count > 600 { stats.renderMs.removeFirst(stats.renderMs.count - 600) }
    }

    /// What the page and the probe read: the canvas's and the engine's numbers.
    func snapshot() -> [String: Any] {
        let e = engine.stats
        func p(_ a: [Double], _ q: Double) -> Double { let s = a.sorted(); return s.isEmpty ? 0 : (s[min(s.count - 1, Int(Double(s.count) * q))] * 10).rounded() / 10 }
        return ["visible": stats.visible, "canvas": stats.canvas, "ticks": stats.ticks, "renders": stats.renders, "fromProxy": stats.fromProxy,
                "renderP95Ms": p(stats.renderMs, 0.95), "mode": engine.mode.rawValue, "film": engine.duration.seconds,
                "scrubs": e.scrubs, "scrubLatencyP95Ms": p(e.scrubLatencyMs, 0.95), "scrubTicksBehindP95": p(e.scrubTicksBehind.map(Double.init), 0.95),
                "played": e.played, "dropped": e.dropped, "droppedBy": e.droppedBy, "restMs": e.restMs.suffix(8).map { ($0 * 10).rounded() / 10 },
                "steady": engine.steadyFacts()]
    }

    func stop() { engine.stop(); hide() }
}
