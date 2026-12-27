import http.server,sys,time,os,urllib.parse
class H(http.server.SimpleHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.wasm':'application/wasm','.js':'text/javascript','.mjs':'text/javascript','.webp':'image/webp','.woff2':'font/woff2'}
    def do_POST(s):
        b=s.rfile.read(int(s.headers.get('content-length',0))); u=urllib.parse.urlparse(s.path)
        if u.path=='/pcm': open(os.path.join(os.path.dirname(sys.argv[2]),os.path.basename(urllib.parse.parse_qs(u.query)['n'][0])),'wb').write(b)
        elif u.path=='/log': open(sys.argv[2],'a').write(time.strftime('%H:%M:%S ')+b.decode('utf8','replace')+'\n')
        s.send_response(200); s.send_header('content-length','2'); s.send_header('content-type','application/json'); s.end_headers(); s.wfile.write(b'{}')
    def log_message(s,*a): pass
http.server.ThreadingHTTPServer(('127.0.0.1',int(sys.argv[1])),H).serve_forever()
