# Object removal for Lumina Dev (Debug only): a loopback helper the app's SetsRemoval calls, the way wide search calls
# siglip_server.py. Binds 127.0.0.1 only; the model is a folder on this Mac (HF_HUB_OFFLINE), so nothing is fetched and
# nothing leaves the Mac. Scripts/dev.sh starts it beside the app when the model is here; by hand:
#   ~/LuminaEvidence/object-removal/venv/bin/python Tools/removal/removal_server.py [port=1237] [model folder]
# GET  /health → {model, ready, loaded, busy, job, how, tries, step, steps, finishing}
# POST /remove   X-Lumina: base64 JSON {job, w, h, name}; body: w × h RGBA half floats, linear sRGB, alpha = the object
#              → X-Lumina: base64 JSON {box: [x, y, w, h] in the area's pixels, how, left, first, tries, px, ms}; body: the
#                patch over that box, RGBA half floats, linear, the colour not multiplied by the alpha
# POST /stop     X-Lumina: base64 JSON {job}: stops that job at its next step
# Every POST needs the X-Lumina header: a web page can't send one here without a preflight, which is refused.
# The model (7 GB in use) loads at the first job and is let go after IDLE seconds with none. One job at a time.
import base64, gc, json, os, queue, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1')
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import removal

port = int(sys.argv[1]) if len(sys.argv) > 1 else 1237
MODEL = os.path.expanduser(sys.argv[2] if len(sys.argv) > 2 else '~/LuminaEvidence/object-removal/models/klein-4b-q4')
FAKE = os.environ.get('LUMINA_REMOVAL_FAKE') == '1'      # the tests: no model, the hole filled from its surroundings
IDLE, MAX_PIXELS, STEPS = float(os.environ.get('LUMINA_REMOVAL_IDLE', '180')), 64_000_000, 4

def made():
    try: return tuple(os.stat(f).st_mtime_ns for f in (removal.__file__, os.path.abspath(__file__)))
    except OSError: return None          # being replaced right now


MADE = made()

state = dict(job='', how='', tries=0, step=0, finishing=False)
stopped = set()
jobs = queue.Queue()
lock = threading.Lock()


class Flux:
    """Everything MLX, on the one worker thread."""
    model = None
    used = 0.0

    def load(self):
        if self.model is not None: return
        import mlx.core as mx
        mx.set_cache_limit(400 * 1024 * 1024)
        from mflux.models.flux2.variants import Flux2KleinEdit
        from mflux.models.common.config.model_config import ModelConfig
        self.model = Flux2KleinEdit(model_path=MODEL, model_config=ModelConfig.flux2_klein_4b())
        self.model.callbacks.register(self)

    def call_in_loop(self, t, *a, **k):
        state['step'] = int(t) + 1
        if state['job'] in stopped: raise removal.Stopped()

    def drop(self):
        if self.model is None: return
        import mlx.core as mx
        self.model = None
        gc.collect()
        mx.clear_cache()

    def __call__(self, rgb, prompt):
        import cv2
        state['step'] = 0
        if state['job'] in stopped: raise removal.Stopped()
        if FAKE:
            for i in range(STEPS):
                time.sleep(float(os.environ.get('LUMINA_REMOVAL_FAKE_STEP', '0.05')))
                self.call_in_loop(i)
            hole = (np.abs(rgb.astype(int) - removal.MAGENTA).sum(2) < 12)
            return cv2.inpaint(rgb, hole.astype('uint8') * 255, 9, cv2.INPAINT_TELEA) if hole.any() else rgb
        self.load()
        h, w = rgb.shape[:2]
        with tempfile.TemporaryDirectory(prefix='lumina-removal-') as d:      # mflux takes a path; gone with the folder
            p = os.path.join(d, 'in.png')
            cv2.imwrite(p, cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR))
            g = self.model.generate_image(seed=42, prompt=prompt, num_inference_steps=STEPS, height=h, width=w, guidance=1.0, image_paths=[p])
        return np.array(g.image.convert('RGB'))


def worker():
    flux = Flux()
    while True:
        try: head, body, out = jobs.get(timeout=5)
        except queue.Empty:
            if made() not in (MADE, None):      # hot/dev moved: start again on the new files
                print('new files: starting again', flush=True)
                os.execv(sys.executable, [sys.executable, os.path.abspath(__file__), str(port), MODEL])
            if flux.model is not None and time.time() - flux.used > IDLE: flux.drop()
            continue
        job = str(head.get('job', ''))
        try:
            if job in stopped: raise removal.Stopped()
            t0 = time.time()
            with lock: state.update(job=job, how='', tries=0, step=0, finishing=False)
            w, h = int(head['w']), int(head['h'])
            px = np.frombuffer(body, '<f2').reshape(h, w, 4).astype('float32')
            px = np.nan_to_num(px, nan=0, posinf=64, neginf=0)
            patch, box, facts = removal.remove(px[..., :3], px[..., 3], head.get('name', ''), flux, lambda **k: state.update(k))
            if job in stopped: raise removal.Stopped()
            facts.update(box=list(box), ms=round((time.time() - t0) * 1000))
            print(f"removed: {w} x {h} area, {facts['how']}, {facts['tries']} tries, left {facts['left']} %, {facts['ms'] / 1000:.1f} s", flush=True)
            out.put((200, facts, np.clip(patch, 0, 60000).astype('<f2').tobytes()))
        except removal.Stopped: out.put((409, {'error': 'stopped'}, b''))
        except ValueError as e: out.put((422, {'error': str(e)[:200]}, b''))
        except Exception as e:
            print('failed:', repr(e)[:400], flush=True)
            out.put((500, {'error': repr(e)[:200]}, b''))
        finally:
            flux.used = time.time()
            stopped.discard(job)
            with lock: state.update(job='', how='', tries=0, step=0, finishing=False)


class H(BaseHTTPRequestHandler):
    def send(self, code, head, body=None):
        raw = json.dumps(head).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json' if body is None else 'application/octet-stream')
        self.send_header('X-Lumina', base64.b64encode(raw).decode())
        self.send_header('Content-Length', str(len(raw if body is None else body)))
        self.end_headers()
        self.wfile.write(raw if body is None else body)

    def here(self): return (self.headers.get('Host') or '').split(':')[0] in ('127.0.0.1', 'localhost')

    def do_GET(self):
        if not self.here() or self.path != '/health': return self.send(404, {'error': 'not found'})
        with lock: s = dict(state)
        self.send(200, {'model': os.path.basename(MODEL), 'ready': FAKE or os.path.isdir(MODEL), 'busy': bool(s['job']), 'waiting': jobs.qsize(), 'steps': STEPS, **s})

    def do_POST(self):
        self.connection.settimeout(60)
        n = int(self.headers.get('Content-Length') or 0)
        try: head = json.loads(base64.b64decode(self.headers.get('X-Lumina') or '', validate=True))
        except Exception: head = None
        if not self.here() or not isinstance(head, dict):
            self.close_connection = True
            return self.send(403, {'error': 'refused'})
        if self.path == '/stop':
            job = str(head.get('job', ''))
            if job and len(stopped) < 64: stopped.add(job)
            return self.send(200, {'ok': True})
        if self.path != '/remove': return self.send(404, {'error': 'not found'})
        w, h = int(head.get('w') or 0), int(head.get('h') or 0)
        if min(w, h) < 64 or w * h > MAX_PIXELS or n != w * h * 8:
            self.close_connection = True
            return self.send(422, {'error': 'the area and its pixels do not match'})
        if not FAKE and not os.path.isdir(MODEL): return self.send(503, {'error': 'the model is not on this Mac'})
        out = queue.Queue()
        jobs.put((head, self.rfile.read(n), out))
        code, facts, body = out.get()
        try: self.send(code, facts, body if code == 200 else None)
        except OSError: pass                 # the app went away

    def log_message(self, *a): pass


if __name__ == '__main__':
    threading.Thread(target=worker, daemon=True).start()
    print(f'removal on 127.0.0.1:{port} ({"fake" if FAKE else os.path.basename(MODEL)}, idle {IDLE:.0f} s)', flush=True)
    ThreadingHTTPServer(('127.0.0.1', port), H).serve_forever()
