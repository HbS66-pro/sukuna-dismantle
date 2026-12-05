import http.server
import socket
import socketserver
import sys
import threading
import time
import webbrowser


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        '.js': 'application/javascript; charset=utf-8',
        '.mjs': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.html': 'text/html; charset=utf-8',
    }

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        super().end_headers()


class LocalTCPServer(socketserver.TCPServer):
    allow_reuse_address = True


def find_free_port(host='127.0.0.1', start=18765, end=18820):
    for port in range(start, end + 1):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind((host, port))
                return port
            except OSError:
                continue
    raise RuntimeError(f'No free port found in range {start}-{end}')


def main():
    host = '127.0.0.1'
    port = find_free_port(host)
    url = f'http://{host}:{port}/'

    with LocalTCPServer((host, port), NoCacheHandler) as httpd:
        print(f'==============================================')
        print(f'  Sukuna Net Dismantle Server Ready')
        print(f'  URL: {url}')
        print(f'  Press Ctrl+C or close this window to stop.')
        print(f'==============================================', flush=True)

        if '--no-open' not in sys.argv:
            def open_browser():
                time.sleep(0.5)
                webbrowser.open(url)
            threading.Thread(target=open_browser, daemon=True).start()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print('\nServer stopped.')


if __name__ == '__main__':
    main()
