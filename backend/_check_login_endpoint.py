import urllib.request, urllib.error, json, sys

print("=== [1] Testando GET / (health check) ===")
try:
    req = urllib.request.Request("http://127.0.0.1:5000/")
    with urllib.request.urlopen(req, timeout=10) as resp:
        print("STATUS:", resp.status)
        print("BODY:", resp.read().decode())
except Exception as e:
    print("FALHA GET /:", type(e).__name__, str(e))
    sys.exit(1)

print("\n=== [2] Testando POST /login demo@amp.com ===")
data = json.dumps({"email": "demo@amp.com", "password": "Demo@12345"}).encode()
req = urllib.request.Request(
    "http://127.0.0.1:5000/login",
    data=data,
    headers={"Content-Type": "application/json"},
)
try:
    with urllib.request.urlopen(req, timeout=25) as resp:
        body_raw = resp.read().decode()
        body = json.loads(body_raw)
        print("STATUS:", resp.status)
        user = body.get("user", {})
        print("USER.id:", user.get("id"))
        print("USER.email:", user.get("email"))
        print("USER.is_premium:", user.get("is_premium"))
        print("USER.plan_type:", user.get("plan_type"))
        print("USER.premium_expires_at:", user.get("premium_expires_at"))
        print("\n=== SUCESSO: LOGIN OK ===")
except urllib.error.HTTPError as e:
    print("HTTP ERROR:", e.code)
    try: print("BODY:", e.read().decode())
    except: pass
    sys.exit(2)
except Exception as e:
    print("FALHA POST /login:", type(e).__name__, str(e))
    import traceback; traceback.print_exc()
    sys.exit(3)
