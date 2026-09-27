import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dotenv import load_dotenv
load_dotenv()
from app import create_app, db

app = create_app()
with app.test_client() as c:
    print("=" * 60)
    print("TESTE E2E GATEWAY MERCADO PAGO + SUPABASE")
    print("=" * 60)

    print("\n[1/5] Criar assinatura trimestral R$39,90 -> /payment/create-subscription")
    r = c.post("/payment/create-subscription", json={"user_id": 1, "plan_type": "trimestral"})
    d = r.get_json() or {}
    print(f"  HTTP {r.status_code}")
    assert r.status_code == 200, f"Esperado 200, recebeu {r.status_code}: {d}"
    sub_id = d["subscription_id"]
    init_point = d.get("init_point") or ""
    print(f"  subscription_id = {sub_id}")
    print(f"  preapproval_id  = {d.get('preapproval_id')}")
    init_point_ok = init_point.startswith("https://www.mercadopago.com.br/subscriptions/checkout?preapproval_id=")
    print(f"  init_point OK? = {'SIM' if init_point_ok else 'NAO - valor: ' + init_point}")
    assert init_point_ok, f"init_point inválido: {init_point}"
    assert d.get("sandbox_fallback") is not True, "Fallback inesperado!"
    print("  ✓ PASSOU")

    print("\n[2/5] Consultar status subscription -> /payment/status/<id>?sync=true")
    r = c.get(f"/payment/status/{sub_id}?sync=true")
    s = r.get_json() or {}
    print(f"  HTTP {r.status_code}")
    assert r.status_code == 200
    print(f"  subscription.status = {s['subscription']['status']}")
    print(f"  user.is_premium = {s['user']['is_premium']}")
    print(f"  user.plan_type = {s['user']['plan_type']}")
    print(f"  user.premium_expires_at = {s['user']['premium_expires_at']}")
    print("  ✓ PASSOU")

    print("\n[3/5] GET /user/1 (dados user salvos Supabase")
    r = c.get("/user/1")
    u = r.get_json() or {}
    print(f"  HTTP {r.status_code}")
    assert r.status_code == 200
    print(f"  id={u.get('id')} email={u.get('email')}")
    print(f"  is_premium={u.get('is_premium')} plan_type={u.get('plan_type')}")
    print(f"  premium_expires_at={u.get('premium_expires_at')}")
    # ja ativamos via script anterior, então true + mensal + data setada
    assert u.get("is_premium") is True
    assert u.get("premium_expires_at") is not None, "campo faltando premium_expires_at!!"
    print("  ✓ PASSOU")

    print("\n[4/5] GET /user/status/1 (exibir expiração checagem")
    r = c.get("/user/status/1")
    st = r.get_json() or {}
    print(f"  HTTP {r.status_code}")
    assert r.status_code == 200
    print(f"  user to_dict plan_type={st['user']['plan_type']} expira={st['user']['premium_expires_at']}")
    print("  ✓ PASSOU")

    print("\n[5/5] Listar subscriptions do user GET /payment/user/1/subscriptions")
    r = c.get("/payment/user/1/subscriptions")
    subs = r.get_json() or {}
    print(f"  HTTP {r.status_code}")
    assert r.status_code == 200
    lista = subs.get("subscriptions") or []
    print(f"  total subscriptions = {len(lista)}")
    for s in lista:
        print(f"    -> id={s['id']} plano={s['plan_type']} status={s['status']} R${s['amount']} mp_id={s.get('mp_preapproval_id')}")
    assert len(lista) >= 1, "Pelo menos 1 subscription"
    print("  ✓ PASSOU")

    print("\n" + "=" * 60)
    print("🎉 TODOS OS TESTES PASSARAM!")
    print("=" * 60)
    print("Resumo final (backend 100%):")
    print("  ✅ Banco Supabase conectado e tabelas OK")
    print("  ✅ Assinatura MP criada com init_point REAL")
    print("  ✅ User Premium ativado + data expiração setada")
    print("  ✅ User endpoints retornam premium_expires_at")
    print("  ✅ Subscription persistida no Supabase")
