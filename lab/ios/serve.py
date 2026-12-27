import http.server,sys,time
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.wasm':'application/wasm','.js':'text/javascript','.mjs':'text/javascript'}
    def do_POST(s):
        b=s.rfile.read(int(s.headers.get('content-length',0))).decode('utf8','replace'); open(sys.argv[2],'a').write(time.strftime('%H:%M:%S ')+b+'\n'); s.send_response(204); s.end_headers()
    def log_message(s,*a): pass
http.server.ThreadingHTTPServer(('127.0.0.1',int(sys.argv[1])),H).serve_forever()
