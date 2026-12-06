"""ATEM connection diagnostic (read-only, about 25 s). Usage: python atem\\diag.py 192.168.0.245
Writes everything to atem_diag.txt next to where you run it, and prints it."""
import logging, socket, sys, time

ip = sys.argv[1] if len(sys.argv) > 1 else "192.168.0.245"
out = open("atem_diag.txt", "w", encoding="utf-8")

def say(*a):
    s = " ".join(str(x) for x in a)
    print(s, flush=True); out.write(s + "\n"); out.flush()

say("python", sys.version.split()[0], "target", ip)
# 1) raw UDP hello: does the ATEM answer at all on UDP 9910?
hello = bytes([0x10, 0x14, 0x53, 0xAB, 0, 0, 0, 0, 0, 0x3A, 0, 0, 0x01, 0, 0, 0, 0, 0, 0, 0])
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
s.settimeout(4)
try:
    s.sendto(hello, (ip, 9910))
    d, addr = s.recvfrom(2048)
    say("UDP 9910: reply OK,", len(d), "bytes from", addr[0])
except socket.timeout:
    say("UDP 9910: NO reply in 4 s  (firewall, wrong IP, or the ATEM is not accepting clients)")
except Exception as e:
    say("UDP 9910: error", repr(e))
s.close()

# 2) the library
import PyATEMMax
class H(logging.Handler):
    def emit(self, r): say("LOG", r.levelname, r.getMessage())
logging.basicConfig(level=logging.DEBUG, handlers=[H()])
sw = PyATEMMax.ATEMMax()
sw.setLogLevel(logging.DEBUG)
sw.connect(ip)
t0 = time.time()
while time.time() - t0 < 20:
    if sw.connected:
        break
    time.sleep(1)
    say(f"t={int(time.time()-t0)}s connected={sw.connected} handshakeStarted={getattr(sw,'handshakeStarted',None)}")
say("RESULT connected =", sw.connected, "| model =", sw.atemModel,
    "| MEs =", sw.topology.mEs, "| DSKs =", sw.topology.downstreamKeyers)
sw.disconnect()
say("done - nothing was sent to the switcher except the connection handshake")
