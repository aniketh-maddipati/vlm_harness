#!/usr/bin/env python3
"""Read-only App Store Connect checks for Lumina's TestFlight builds. A dev tool, not app code.

    python3 Scripts/asc.py status [--version 1.0.0] [--json]
        the version's builds (processing, TestFlight state, expiry), beta review, the groups
        (internal / external, the public link and its limit), tester counts
    python3 Scripts/asc.py wait --build 2101 [--timeout 2700] [--every 30]
        polls one build until App Store Connect has processed it; prints its state and the public
        link; exit 0 VALID, 1 FAILED/INVALID, 2 timed out, 3 the API refused (agreement, key)

Only GET requests: the request function refuses any other method. Nothing is uploaded, created
or changed. The token is an ES256 JWT signed by `openssl dgst` from the key file, which is passed
by path and never read here (Python's stdlib has no ECDSA; this keeps the script dependency-free).

Credentials (docs/release/APP-STORE.md): ASC_KEY_ID and ASC_ISSUER_ID from the environment, else
from ~/.appstoreconnect/lumina.env (KEY=VALUE lines, outside the repo). The key file is
ASC_KEY_PATH or ~/.appstoreconnect/private_keys/AuthKey_<ASC_KEY_ID>.p8. ASC_APP_ID defaults to
Lumina's record (6819339938, com.aniketh.lumina).
"""
import argparse, base64, json, os, subprocess, sys, tempfile, time, urllib.error, urllib.parse, urllib.request

API = 'https://api.appstoreconnect.apple.com'
APP_ID_DEFAULT = '6819339938'
ENV_FILE = os.path.expanduser('~/.appstoreconnect/lumina.env')


class Refused(Exception):
    """The API answered 401/403 (a missing agreement, a revoked key, a role without access)."""


def creds():
    env = {}
    if os.path.isfile(ENV_FILE):
        for line in open(ENV_FILE):
            line = line.strip()
            if line and not line.startswith('#') and '=' in line:
                k, v = line.split('=', 1)
                env[k.strip().removeprefix('export ').strip()] = v.strip().strip('"\'')
    get = lambda k, d=None: os.environ.get(k) or env.get(k) or d
    key_id, issuer = get('ASC_KEY_ID'), get('ASC_ISSUER_ID')
    if not key_id or not issuer:
        sys.exit(f'asc: set ASC_KEY_ID and ASC_ISSUER_ID (environment or {ENV_FILE})')
    path = os.path.expanduser(get('ASC_KEY_PATH', f'~/.appstoreconnect/private_keys/AuthKey_{key_id}.p8'))
    if not os.path.isfile(path):
        sys.exit(f'asc: no API key file at {path}')
    return key_id, issuer, path, get('ASC_APP_ID', APP_ID_DEFAULT)


def b64(b):
    return base64.urlsafe_b64encode(b).rstrip(b'=').decode()


def der_to_raw(der):
    # ECDSA-Sig-Value ::= SEQUENCE { r INTEGER, s INTEGER } → r || s, 32 bytes each (JWS ES256)
    assert der[0] == 0x30
    i = 2 if der[1] < 0x80 else 2 + (der[1] & 0x7f)
    out = b''
    for _ in range(2):
        assert der[i] == 0x02
        n = der[i + 1]
        v = der[i + 2:i + 2 + n].lstrip(b'\x00')
        out += v.rjust(32, b'\x00')
        i += 2 + n
    return out


def token(key_id, issuer, path):
    now = int(time.time())
    head = b64(json.dumps({'alg': 'ES256', 'kid': key_id, 'typ': 'JWT'}).encode())
    body = b64(json.dumps({'iss': issuer, 'iat': now, 'exp': now + 15 * 60, 'aud': 'appstoreconnect-v1'}).encode())
    signing = f'{head}.{body}'.encode()
    with tempfile.NamedTemporaryFile() as f:
        f.write(signing); f.flush()
        der = subprocess.run(['openssl', 'dgst', '-sha256', '-sign', path, f.name],
                             capture_output=True, check=True).stdout
    return f'{head}.{body}.{b64(der_to_raw(der))}'


class ASC:
    def __init__(self):
        self.key_id, self.issuer, self.path, self.app = creds()
        self._tok, self._at = None, 0

    def get(self, path, **params):
        method = 'GET'  # read-only by construction: there is no other method here
        if not self._tok or time.time() - self._at > 600:
            self._tok, self._at = token(self.key_id, self.issuer, self.path), time.time()
        url = path if path.startswith('http') else API + path
        if params:
            url += ('&' if '?' in url else '?') + urllib.parse.urlencode(params, safe='[],')
        req = urllib.request.Request(url, method=method, headers={'Authorization': f'Bearer {self._tok}'})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            text = e.read().decode(errors='replace')
            try:
                errs = json.loads(text).get('errors', [])
                msg = '; '.join(f"{x.get('code')}: {x.get('detail') or x.get('title')}" for x in errs) or text
            except ValueError:
                msg = text[:300]
            if e.code in (401, 403):
                raise Refused(f'HTTP {e.code} {msg}')
            raise RuntimeError(f'HTTP {e.code} on {path}: {msg}')

    def total(self, path, **params):
        d = self.get(path, limit=1, **params)
        return d.get('meta', {}).get('paging', {}).get('total', len(d.get('data', [])))


def builds(asc, version, limit=20):
    d = asc.get('/v1/builds', **{
        'filter[app]': asc.app, 'filter[preReleaseVersion.version]': version, 'sort': '-uploadedDate',
        'limit': limit, 'include': 'buildBetaDetail,betaAppReviewSubmission',
        'fields[builds]': 'version,uploadedDate,processingState,expired,expirationDate,buildBetaDetail,betaAppReviewSubmission',
    })
    inc = {(x['type'], x['id']): x.get('attributes', {}) for x in d.get('included', [])}
    out = []
    for b in d.get('data', []):
        a, rel = b['attributes'], b.get('relationships', {})
        ref = lambda name: ((rel.get(name) or {}).get('data') or {})
        det = inc.get(('buildBetaDetails', ref('buildBetaDetail').get('id')), {})
        rev = inc.get(('betaAppReviewSubmissions', ref('betaAppReviewSubmission').get('id')), {})
        out.append({'id': b['id'], 'build': a.get('version'), 'uploaded': a.get('uploadedDate'),
                    'processing': a.get('processingState'), 'expired': a.get('expired'),
                    'expires': a.get('expirationDate'), 'internal': det.get('internalBuildState'),
                    'external': det.get('externalBuildState'), 'review': rev.get('betaReviewState')})
    return out


def groups(asc):
    d = asc.get(f'/v1/apps/{asc.app}/betaGroups', limit=50)
    out = []
    for g in d.get('data', []):
        a = g['attributes']
        out.append({'id': g['id'], 'name': a.get('name'), 'internal': a.get('isInternalGroup'),
                    'publicLinkEnabled': a.get('publicLinkEnabled'), 'publicLink': a.get('publicLink'),
                    'publicLinkLimit': a.get('publicLinkLimit') if a.get('publicLinkLimitEnabled') else None,
                    'testers': asc.total(f"/v1/betaGroups/{g['id']}/betaTesters"),
                    'builds': [x['attributes'].get('version') for x in
                               asc.get(f"/v1/betaGroups/{g['id']}/builds", limit=5, **{'fields[builds]': 'version'}).get('data', [])]})
    return out


def public_link(gs):
    for g in gs:
        if g.get('publicLinkEnabled') and g.get('publicLink'):
            return g['publicLink']
    return None


def cmd_status(asc, a):
    rep = {'app': asc.app}
    try:
        app = asc.get(f'/v1/apps/{asc.app}', **{'fields[apps]': 'name,bundleId'})['data']['attributes']
        rep['name'], rep['bundleId'] = app.get('name'), app.get('bundleId')
        rep['builds'] = builds(asc, a.version)
        rep['groups'] = groups(asc)
        rep['testers'] = asc.total('/v1/betaTesters', **{'filter[apps]': asc.app})
        rep['publicLink'] = public_link(rep['groups'])
    except Refused as e:
        rep['refused'] = str(e)
    if a.json:
        print(json.dumps(rep, indent=2)); return 3 if 'refused' in rep else 0
    print(f"app {asc.app} {rep.get('name', '?')} ({rep.get('bundleId', '?')})")
    if 'refused' in rep:
        print(f"REFUSED by App Store Connect: {rep['refused']}")
        if 'AGREEMENT' in rep['refused'].upper():
            print('→ the account holder must accept the pending agreement (App Store Connect ▸ Business, or developer.apple.com/account)')
        return 3
    print(f"\n{a.version} builds (newest first): {len(rep['builds'])}")
    for b in rep['builds']:
        print(f"  ({b['build']}) uploaded {b['uploaded']} · processing {b['processing']} · internal {b['internal']} · "
              f"external {b['external']} · beta review {b['review'] or '—'} · {'EXPIRED' if b['expired'] else 'expires ' + str(b['expires'])}")
    print('\ngroups:')
    for g in rep['groups']:
        kind = 'internal' if g['internal'] else 'external'
        link = g['publicLink'] if g['publicLinkEnabled'] else ('off' if not g['internal'] else '—')
        lim = f" (limit {g['publicLinkLimit']})" if g['publicLinkLimit'] else ''
        print(f"  {g['name']} · {kind} · testers {g['testers']} · public link {link}{lim} · builds {', '.join(g['builds']) or 'none'}")
    print(f"\ntesters on the app: {rep['testers']}")
    print(f"public link: {rep['publicLink'] or 'none'}")
    return 0


def cmd_wait(asc, a):
    deadline, last = time.time() + a.timeout, None
    while True:
        try:
            bs = [b for b in builds(asc, a.version, limit=10) if b['build'] == str(a.build)]
            b = bs[0] if bs else None
            state = b['processing'] if b else 'NOT_YET_LISTED'
            if state != last:
                print(f"{time.strftime('%H:%M:%S')} ({a.build}) {state}" + (f" · external {b['external']}" if b else ''), flush=True)
                last = state
            if state in ('VALID', 'FAILED', 'INVALID'):
                link = public_link(groups(asc))
                print(f"RESULT build={a.build} processing={state} external={b['external']} link={link or 'none'}")
                return 0 if state == 'VALID' else 1
        except Refused as e:
            print(f'RESULT build={a.build} processing=UNKNOWN refused="{e}"'); return 3
        if time.time() > deadline:
            print(f'RESULT build={a.build} processing={last} timed-out after {a.timeout}s'); return 2
        time.sleep(a.every)


def main():
    p = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = p.add_subparsers(dest='cmd', required=True)
    s = sub.add_parser('status'); s.add_argument('--version', default='1.0.0'); s.add_argument('--json', action='store_true')
    w = sub.add_parser('wait'); w.add_argument('--build', required=True); w.add_argument('--version', default='1.0.0')
    w.add_argument('--timeout', type=int, default=2700); w.add_argument('--every', type=int, default=30)
    a = p.parse_args()
    asc = ASC()
    try:
        return {'status': cmd_status, 'wait': cmd_wait}[a.cmd](asc, a)
    except Refused as e:
        print(f'REFUSED by App Store Connect: {e}'); return 3


if __name__ == '__main__':
    sys.exit(main())
