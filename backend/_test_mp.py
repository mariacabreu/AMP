import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dotenv import load_dotenv
load_dotenv()

# =====================================================================
# 1) TESTE CONEXAO MERCADO PAGO SDK
# =====================================================================
print("=" * 60)
print("[1/4] Testando SDK Mercado Pago + Access Token...")
try:
    import mercadopago
    tk = os.getenv("MERCADOPAGO_ACCESS_TOKEN", "")
    print(f"    Access Token: {tk[:20]}...")
    sdk = mercadopago.SDK(tk)
    r = sdk.preapproval_plan().search({"limit": 1})
    status = r.get("status", "?")
    print(f"    SDK OK! status HTTP: {status}")
except Exception as e:
    print(f"    [FALHA SDK MP]: {type(e).__name__}: {e}")
    sdk = None

# =====================================================================
# 2) TESTE APP FLASK + CRIA USUARIO DEMO
# =====================================================================
print("\n" + "=" * 60)
print("[2/4] Criando usuario demo no banco Supabase...")
try:
    from app import create_app, db
    from app.models.models import User
    app = create_app()
    with app.app_context():
        u = User.query.filter_by(email="demo@amp.com").first()
        if not u:
            u = User(
                full_name="Usuario Demo AMP",
                email="demo@amp.com",
                password="Demo@12345",
                plan_type="free",
                is_premium=False,
                notifications_enabled=True,
            )
            db.session.add(u)
            db.session.commit()
            print(f"    Usuario demo criado! ID={u.id}")
        else:
            print(f"    Usuario demo ja existe. ID={u.id}")
        demo_id = u.id
except Exception as e:
    print(f"    [FALHA DB]: {type(e).__name__}: {e}")
    demo_id = None

# =====================================================================
# 3) TESTE ENDPOINT create-subscription (via test client Flask)
# =====================================================================
print("\n" + "=" * 60)
print(f"[3/4] Testando POST /payment/create-subscription (user_id={demo_id}, plano=mensal R$14,90)...")
with app.test_client() as cli:
    resp = cli.post("/payment/create-subscription",
                    json={"user_id": demo_id, "plan_type": "mensal"},
                    content_type="application/json")
    import json
    data = resp.get_json(silent=True) or {}
    print(f"    HTTP status: {resp.status_code}")
    if resp.status_code == 200:
        print(f"    subscription_id: {data.get('subscription_id')}")
        print(f"    preapproval_id:  {data.get('preapproval_id')}")
        print(f"    init_point (url checkout): {(data.get('init_point') or '')[:120]}...")
        if data.get("sandbox_fallback"):
            print("    [INFO] modo FALLBACK ativo (ou API MP retornou erro transiente)")
        else:
            print("    [OK] Mercado Pago respondeu com preapproval real!")
        sub_id = data.get("subscription_id")
    else:
        print(f"    ERRO: {json.dumps(data, indent=2)[:400]}")
        sub_id = None

# =====================================================================
# 4) TESTE FALLBACK: ATIVAR PREMIUM (simula pagamento aprovado)
# =====================================================================
print("\n" + "=" * 60)
print("[4/4] Testando fallback de ativacao (simula pagamento aprovado)...")
with app.test_client() as cli:
    if sub_id:
        resp = cli.post(f"/payment/activate-fallback/{sub_id}", content_type="application/json")
        d = resp.get_json(silent=True) or {}
        if resp.status_code == 200:
            user = d.get("user", {})
            print(f"    [OK] PREMIUM ATIVADO!")
            print(f"         is_premium: {user.get('is_premium')}")
            print(f"         plan_type:  {user.get('plan_type')}")
            print(f"         expires_at: {user.get('premium_expires_at')}")
        elif resp.status_code == 403:
            print(f"    [INFO] Fallback bloqueado pois SDK MP está configurado (status 403)")
            print("           Isso é CORRETO — em produção o webhook ativa o Premium.")
        else:
            print(f"    FALHA HTTP {resp.status_code}: {d}")

print("\n" + "=" * 60)
print("TESTE CONCLUIDO.")
print("=" * 60)
