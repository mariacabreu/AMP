import urllib.request, json

data = json.dumps({"email": "demo@amp.com", "password": "Demo@12345"}).encode()
req = urllib.request.Request(
    "http://127.0.0.1:5000/login",
    data=data,
    headers={"Content-Type": "application/json"},
)
try:
    resp = urllib.request.urlopen(req, timeout=25)
    body = resp.read().decode()
    print("STATUS:", resp.status)
    print("BODY:", body[:3000])
except urllib.error.HTTPError as e:
    print("HTTP ERROR:", e.code)
    print("BODY:", e.read().decode())
except Exception as e:
    print("ERRO:", type(e).__name__, str(e))
