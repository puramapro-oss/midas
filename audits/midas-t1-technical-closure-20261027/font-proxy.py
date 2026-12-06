#!/usr/bin/env python3
"""Private CONNECT relay, restricted to the two public Google Fonts hosts."""
import ipaddress
import os
from pathlib import Path
import select
import socket
import socketserver
import sys

SOCKET='/srv/purama-data/midas-technical-closure-f6d3c37-20261027/e2e-work/tools/font-proxy.sock'

def relay(left,right):
    while True:
        ready,_,_=select.select([left,right],[],[],30)
        if not ready:return
        for src in ready:
            data=src.recv(65536)
            if not data:return
            (right if src is left else left).sendall(data)

class FontHandler(socketserver.BaseRequestHandler):
    def handle(self):
        try:
            self.request.settimeout(15);header=b''
            while b'\r\n\r\n' not in header:
                header+=self.request.recv(1)
                if len(header)>4096:return
            method,target,version=header.split(b'\r\n',1)[0].decode('ascii').split(' ')
            if method!='CONNECT' or target not in ('fonts.googleapis.com:443','fonts.gstatic.com:443') or version not in ('HTTP/1.0','HTTP/1.1'):return
            host=target.split(':')[0]
            address=socket.getaddrinfo(host,443,socket.AF_INET,socket.SOCK_STREAM)[0][4]
            if not ipaddress.ip_address(address[0]).is_global:return
            with socket.create_connection(address,timeout=15) as upstream:
                self.request.sendall(b'HTTP/1.1 200 Connection Established\r\n\r\n')
                relay(self.request,upstream)
        except (OSError,ValueError):return

class Bridge(socketserver.BaseRequestHandler):
    def handle(self):
        try:
            with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as upstream:
                upstream.connect('/work/tools/font-proxy.sock');relay(self.request,upstream)
        except OSError:return

if __name__=='__main__':
    if sys.argv[1:] == ['--host']:
        assert not Path(SOCKET).exists(),'SOCKET_EXISTS'
        server=socketserver.ThreadingUnixStreamServer(SOCKET,FontHandler)
        os.chmod(SOCKET,0o600);os.chown(SOCKET,1000,1000)
    elif sys.argv[1:] == ['--bridge']:
        server=socketserver.ThreadingTCPServer(('127.0.0.1',4769),Bridge)
    else:raise SystemExit('mode required')
    server.daemon_threads=True;server.serve_forever()
